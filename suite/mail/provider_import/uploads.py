"""The archive a person uploads for an import: its upload session, and which file it is.

An archive is far larger than what one request may carry or a worker should hold in memory, so
it comes in chunks through an upload session and is written straight to disk, in order. The
session is a private File, made the import's own once an import starts from it.
"""

import functools
import os
import re

import frappe
from frappe import _

from suite.mail.provider_import.archives import UploadRefusedError
from suite.mail.provider_import.disk import has_room
from suite.mail.provider_import.records import DOCTYPE

EXTENSIONS = (".zip", ".tgz", ".tar.gz")
MAX_UPLOAD_BYTES = 5 * 1024**3
UPLOAD_KEPT_HOURS = 24
CONTROL_CHARACTERS = re.compile(r"[\x00-\x1f\x7f]")
UNUSED = {"attached_to_doctype": DOCTYPE, "attached_to_name": ("is", "not set")}


def open_session(user: str, filename: str, size: int) -> str:
    """Opens an upload of ``size`` bytes for ``user`` and answers its id.

    A person holds one upload that no import was started from: opening another deletes the
    earlier one, finished or not. Refuses a name with control characters, a type Suite does not
    extract, an empty archive, one over ``MAX_UPLOAD_BYTES``, and one the disk has no room for.
    """

    from frappe.core.doctype.file.utils import get_safe_file_name
    from frappe.utils import get_files_path, now_datetime

    if CONTROL_CHARACTERS.search(filename or ""):
        frappe.throw(_("Rename the file without special characters, then upload it again."))
    name = get_safe_file_name(os.path.basename(filename or ""))
    if not name.lower().endswith(EXTENSIONS):
        frappe.throw(_("Only .zip, .tgz and .tar.gz files can be imported."))
    if size <= 0:
        frappe.throw(_("{0} is empty.").format(name))
    if size > MAX_UPLOAD_BYTES:
        frappe.throw(
            _("{0} is larger than {1} GB, the largest file Suite can import.").format(
                name, MAX_UPLOAD_BYTES // 1024**3
            )
        )
    require_room(size)
    for earlier in frappe.get_all("File", {**UNUSED, "owner": user}, pluck="name"):
        discard(earlier)

    kept = f"{frappe.generate_hash(length=10)}-{name}"
    open(get_files_path(kept, is_private=True), "wb").close()
    file = frappe.new_doc("File")
    file.update({"file_name": kept, "file_url": f"/private/files/{kept}", "is_private": 1})
    file.update({"file_size": size, "folder": "Home", "attached_to_doctype": DOCTYPE})
    file.update({"owner": user, "modified_by": user, "creation": now_datetime(), "modified": now_datetime()})
    file.db_insert()
    return file.name


def receive(user: str, upload_id: str, offset: int, chunk: bytes) -> int:
    """Writes ``chunk`` at ``offset`` of ``user``'s upload and answers how many bytes it holds.

    A chunk is written at its offset, not after what the file holds: two requests that carry the
    same chunk at once write it once. The last chunk sent again, as a client does when its answer
    was lost, is taken as received. Refuses an upload that is not theirs or already in an import,
    a chunk out of order or past the declared size, and one the disk has no room for.
    """

    size = frappe.db.get_value("File", {**UNUSED, "name": upload_id, "owner": user}, "file_size")
    if size is None:
        frappe.throw(_("Upload the file again: Suite does not have it."), frappe.DoesNotExistError)
    path = get_path(upload_id)
    held = os.path.getsize(path)
    if offset < held == offset + len(chunk):
        return held
    if offset != held:
        frappe.throw(_("The upload was interrupted. Upload the file again."))
    if held + len(chunk) > size:
        frappe.throw(_("The file is larger than it said it was. Upload it again."))
    require_room(size - held)
    with open(path, "r+b") as written:
        written.seek(offset)
        written.write(chunk)
    return held + len(chunk)


def require_room(size: int) -> None:
    from frappe.utils import get_files_path

    if not has_room(get_files_path(is_private=True), size):
        frappe.throw(_("Suite has no room for this file right now. Try again later."))


def get_stale() -> list[str]:
    """Uploads nobody started an import from within a day, finished or not."""

    from frappe.utils import add_to_date, now_datetime

    stale = add_to_date(now_datetime(), hours=-UPLOAD_KEPT_HOURS)
    return frappe.get_all("File", {**UNUSED, "creation": ("<", stale)}, pluck="name")


def get_url(upload_id: str) -> str | None:
    return frappe.db.get_value("File", {"name": upload_id, "attached_to_doctype": DOCTYPE}, "file_url")


def find(file_url: str | None, owners: set[str]) -> str:
    """The private File behind ``file_url``: one of ``owners``' own, uploaded in full, and not
    attached elsewhere.

    Refuses a missing file, one of a type Suite does not extract, one still being uploaded, and
    one that is somebody else's or already belongs to another document.
    """

    if not file_url:
        frappe.throw(_("Upload the file to import."))
    if not file_url.lower().endswith(EXTENSIONS):
        frappe.throw(_("Only .zip, .tgz and .tar.gz files can be imported."))
    fields = ["name", "owner", "file_size", "attached_to_doctype", "attached_to_name"]
    for file in frappe.get_all("File", {"file_url": file_url, "is_private": 1}, fields):
        attached = file.attached_to_doctype and file.attached_to_name
        elsewhere = attached and (
            file.attached_to_doctype != DOCTYPE or frappe.db.exists(DOCTYPE, file.attached_to_name)
        )
        if file.owner in owners and not elsewhere:
            if os.path.getsize(get_path(file.name)) != file.file_size:
                frappe.throw(_("Wait for the file to finish uploading."))
            return file.name
    frappe.throw(_("Upload the file again: Suite does not have it."))


def attach(file: str, name: str) -> None:
    """Makes the File the import's own, so it is deleted with the import's source."""

    attachment = {"attached_to_doctype": DOCTYPE, "attached_to_name": name, "attached_to_field": "file"}
    frappe.db.set_value("File", file, attachment)


def forget(name: str) -> None:
    """Deletes the Files an import holds, and with them the upload itself."""

    frappe.db.set_value(DOCTYPE, name, "file", None, update_modified=False)
    attached = {"attached_to_doctype": DOCTYPE, "attached_to_name": name}
    for file in frappe.get_all("File", attached, pluck="name"):
        discard(file)


def discard(file: str) -> None:
    """Deletes a File, and what it holds on disk once the transaction commits, unless another File
    holds the same bytes by then. A File made by ``open_session`` was never read into Frappe's
    file storage, which then leaves its bytes behind."""

    path = get_path(file)
    file_url = frappe.db.get_value("File", file, "file_url")
    frappe.delete_doc("File", file, ignore_permissions=True, force=True)
    frappe.db.after_commit.add(functools.partial(remove_unshared, path, file_url))


def remove_unshared(path: str, file_url: str) -> None:
    if os.path.isfile(path) and not frappe.db.exists("File", {"file_url": file_url}):
        os.remove(path)


def get_path(file: str) -> str:
    return frappe.get_doc("File", file).get_full_path()


def get_attached_path(name: str) -> str:
    """Where the upload of import ``name`` is on disk."""

    attached = {"attached_to_doctype": DOCTYPE, "attached_to_name": name, "attached_to_field": "file"}
    file = frappe.db.get_value("File", attached)
    path = get_path(file) if file else None
    if not path or not os.path.isfile(path):
        raise UploadRefusedError("the uploaded file is gone")
    return path
