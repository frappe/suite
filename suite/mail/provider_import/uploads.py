"""The archive a person uploads for an import: which file it is, and its safe extraction.

An upload is somebody else's bytes. Only plain files and folders come out of it, into the
import's own directory, and never more of them than the limits here allow.
"""

import gzip
import hashlib
import os
import shutil
import stat
import tarfile
import time
import zipfile
import zlib
from collections import deque
from collections.abc import Callable, Iterator
from pathlib import PurePosixPath
from typing import IO

import frappe
from frappe import _

DOCTYPE = "Provider Import"
EXTENSIONS = (".zip", ".tgz", ".tar.gz")
MAX_UPLOAD_BYTES = 5 * 1024**3
UPLOAD_KEPT_HOURS = 24
MAX_ENTRIES = 500_000
MAX_BYTES = 10 * 1024**3
CHUNK = 1024 * 1024
WATCH_EVERY = 5
EXTRACTED = "files"
PARTIAL = ".provider-import-"
UNREADABLE = (
    zipfile.BadZipFile,
    tarfile.TarError,
    gzip.BadGzipFile,
    zlib.error,
    EOFError,
    RuntimeError,
    NotImplementedError,
    FileExistsError,
    IsADirectoryError,
    NotADirectoryError,
)
Entry = tuple[str, IO[bytes] | None]


class UploadRefusedError(Exception):
    """The upload is not an archive Suite will extract. Trying it again ends the same way."""


def receive(filename: str, part: bytes, *, offset: int, size: int) -> frappe._dict | None:
    """Takes the part of an upload that starts at ``offset``, and answers the private File once
    the last part is in.

    An archive is far larger than what one request may carry or a worker should hold in memory,
    so it comes in parts that are written straight to disk, in order. Refuses a type Suite does
    not extract, a part out of order, and an upload over ``MAX_UPLOAD_BYTES``.
    """

    from frappe.core.doctype.file.utils import get_safe_file_name
    from frappe.utils import get_files_path

    name = get_safe_file_name(os.path.basename(filename or ""))
    if not name.lower().endswith(EXTENSIONS):
        frappe.throw(_("Only .zip, .tgz and .tar.gz files can be imported."))
    if size > MAX_UPLOAD_BYTES or offset + len(part) > size:
        frappe.throw(
            _("{0} is larger than {1} GB, the largest file Suite can import.").format(
                name, MAX_UPLOAD_BYTES // 1024**3
            )
        )
    key = hashlib.sha256(f"{frappe.session.user}:{name}:{size}".encode()).hexdigest()[:32]
    partial = get_files_path(f"{PARTIAL}{key}", is_private=True)
    held = os.path.getsize(partial) if offset and os.path.exists(partial) else 0
    if offset != held:
        frappe.throw(_("The upload was interrupted. Upload the file again."))
    with open(partial, "ab" if offset else "wb") as file:
        file.write(part)
    if offset + len(part) < size:
        return None

    kept = f"{frappe.generate_hash(length=10)}-{name}"
    os.rename(partial, get_files_path(kept, is_private=True))
    file = frappe.new_doc("File")
    file.update({"file_name": kept, "file_url": f"/private/files/{kept}", "is_private": 1})
    file.update({"file_size": size, "folder": "Home", "attached_to_doctype": DOCTYPE})
    file.db_insert()
    return frappe._dict(name=file.name, file_name=name, file_url=file.file_url, is_private=1)


def expire() -> None:
    """Deletes uploads nobody started an import from, and parts of uploads that never finished."""

    from frappe.utils import add_to_date, get_files_path, now_datetime

    stale = add_to_date(now_datetime(), hours=-UPLOAD_KEPT_HOURS)
    unused = {"attached_to_doctype": DOCTYPE, "attached_to_name": ("is", "not set"), "creation": ("<", stale)}
    for file in frappe.get_all("File", unused, pluck="name"):
        discard(file)
    folder = get_files_path(is_private=True)
    for name in os.listdir(folder) if os.path.isdir(folder) else []:
        path = os.path.join(folder, name)
        if name.startswith(PARTIAL) and os.path.getmtime(path) < stale.timestamp():
            os.remove(path)


def find(file_url: str | None, owners: set[str]) -> str:
    """The private File behind ``file_url``: one of ``owners``' own, not attached elsewhere.

    Refuses a missing file, one of a type Suite does not extract, and one that is somebody
    else's or already belongs to another document.
    """

    if not file_url:
        frappe.throw(_("Upload the file to import."))
    if not file_url.lower().endswith(EXTENSIONS):
        frappe.throw(_("Only .zip, .tgz and .tar.gz files can be imported."))
    fields = ["name", "owner", "attached_to_doctype", "attached_to_name"]
    for file in frappe.get_all("File", {"file_url": file_url, "is_private": 1}, fields):
        attached = file.attached_to_doctype and file.attached_to_name
        elsewhere = attached and (
            file.attached_to_doctype != DOCTYPE or frappe.db.exists(DOCTYPE, file.attached_to_name)
        )
        if file.owner in owners and not elsewhere:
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
    """Deletes a File and what it holds on disk. A File made by ``receive`` was never read into
    Frappe's file storage, which then leaves its bytes behind."""

    path = frappe.get_doc("File", file).get_full_path()
    frappe.delete_doc("File", file, ignore_permissions=True, force=True)
    if os.path.isfile(path):
        os.remove(path)


def get_path(name: str) -> str:
    """Where the upload of import ``name`` is on disk."""

    attached = {"attached_to_doctype": DOCTYPE, "attached_to_name": name, "attached_to_field": "file"}
    file = frappe.db.get_value("File", attached)
    if not file:
        raise UploadRefusedError("the uploaded file is gone")
    return frappe.get_doc("File", file).get_full_path()


def extract(upload: str, directory: str, *, watch: Callable[[], None] | None = None) -> str:
    """Extracts ``upload`` under ``directory`` and answers where its files are.

    A tree that was extracted in full is used as it is, so an import that is tried again does
    not extract twice; one that was cut short is extracted afresh. ``watch`` is called every few
    seconds for as long as the extraction runs, and stops it by raising.
    """

    tree = os.path.join(directory, EXTRACTED)
    if os.path.isdir(tree):
        return tree
    partial = f"{tree}.partial"
    shutil.rmtree(partial, ignore_errors=True)
    os.makedirs(partial)
    try:
        if upload.lower().endswith(".zip"):
            with zipfile.ZipFile(upload) as archive:
                keep(read_zip(archive), partial, watch)
        else:
            with tarfile.open(upload, "r:gz") as archive:
                keep(read_tar(archive), partial, watch)
    except UNREADABLE as error:
        raise UploadRefusedError(f"the upload could not be read as an archive: {error}") from error
    os.rename(partial, tree)
    return tree


def read_zip(archive: zipfile.ZipFile) -> Iterator[Entry]:
    for member in archive.infolist():
        kind = stat.S_IFMT(member.external_attr >> 16)
        if member.is_dir():
            yield member.filename, None
        elif kind in (0, stat.S_IFREG):
            with archive.open(member) as content:
                yield member.filename, content
        else:
            raise UploadRefusedError(f"{member.filename!r} is a link or a special file")


def read_tar(archive: tarfile.TarFile) -> Iterator[Entry]:
    for member in archive:
        if member.isdir():
            yield member.name, None
        elif member.isfile():
            yield member.name, archive.extractfile(member)
        else:
            raise UploadRefusedError(f"{member.name!r} is a link or a special file")


def keep(entries: Iterator[Entry], tree: str, watch: Callable[[], None] | None) -> None:
    """Writes each entry under ``tree``, stopping at the first that is unsafe or one too many."""

    left = MAX_BYTES
    watched = time.monotonic()
    for count, (name, content) in enumerate(entries, start=1):
        if count > MAX_ENTRIES:
            raise UploadRefusedError(f"the upload holds more than {MAX_ENTRIES} files")
        path = os.path.join(tree, *_parts(name))
        if content is None:
            os.makedirs(path, exist_ok=True)
            continue
        os.makedirs(os.path.dirname(path), exist_ok=True)
        with open(path, "wb") as file:
            while chunk := content.read(CHUNK):
                left -= len(chunk)
                if left < 0:
                    raise UploadRefusedError(f"the upload extracts to more than {MAX_BYTES} bytes")
                file.write(chunk)
                if watch and time.monotonic() - watched >= WATCH_EVERY:
                    watch()
                    watched = time.monotonic()


def _parts(name: str) -> tuple[str, ...]:
    """The folders and file ``name`` names, refused when they could lead out of the tree."""

    parts = PurePosixPath(name).parts
    unsafe = not parts or name.startswith("/") or "\\" in name or "\x00" in name or ".." in parts
    if unsafe:
        raise UploadRefusedError(f"{name!r} is not a path inside the upload")
    return parts


def find_maildir(tree: str) -> str:
    """The Maildir in ``tree``: its shallowest folder that holds ``cur``, made complete."""

    folders = deque([tree])
    while folders:
        folder = folders.popleft()
        with os.scandir(folder) as found:
            inside = sorted(entry.name for entry in found if entry.is_dir(follow_symlinks=False))
        if "cur" in inside:
            for missing in ("new", "tmp"):
                os.makedirs(os.path.join(folder, missing), exist_ok=True)
            return folder
        folders.extend(os.path.join(folder, name) for name in inside)
    raise UploadRefusedError("the upload holds no Maildir: no folder in it has a cur folder")
