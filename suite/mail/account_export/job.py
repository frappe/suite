"""The work of one export's job: read the account into an archive, pack the archive into a zip, and
say how far it is while it runs."""

import contextlib
import os
import shutil
import subprocess
import time
from collections.abc import Callable

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import add_days, cint, get_url, now_datetime

from suite.mail.account_export.packing import Packed, pack
from suite.mail.account_export.records import ACTIVE, DOCTYPE, OBJECTS, Content, Failure, Status
from suite.mail.provider_import import disk, vandelay

TIMEOUT = 6 * 60 * 60
JOB_GRACE = 5 * 60
KEPT_DAYS = 7
HALFWAY = 50
ALMOST_DONE = 99
EVENT = "account_export_updated"
ENDED = (vandelay.ExitStatus.OK, vandelay.ExitStatus.PARTIAL)


class Cancelled(Exception):
    """The export was cancelled, or deleted, while it ran."""


class StepFailedError(Exception):
    """A Vandelay step ended without reading the account."""


def get_directory(name: str) -> str:
    """Where an export keeps its archive and its zip: outside ``private/files``, so no backup
    carries them, and no File row serves them to anyone but the person."""

    return frappe.get_site_path("private", "account_exports", name)


def get_package(name: str) -> str:
    return os.path.join(get_directory(name), "export.zip")


def get_job_id(name: str) -> str:
    return f"account_export::{name}"


def enqueue(name: str) -> None:
    frappe.enqueue(
        "suite.mail.account_export.run",
        queue="long",
        timeout=TIMEOUT + JOB_GRACE,
        job_id=get_job_id(name),
        deduplicate=True,
        enqueue_after_commit=True,
        name=name,
    )


def run(name: str) -> None:
    """Carries out the export, unless something else moved it out of the queue first."""

    if not move(name, ("Queued",), status="In Progress", stage="Reading", started_at=now_datetime()):
        return
    doc = frappe.get_doc(DOCTYPE, name)
    record(doc)
    try:
        export(doc, time.monotonic() + TIMEOUT)
    except Cancelled:
        forget_files(name)
    except subprocess.TimeoutExpired, TimeoutError:
        fail(doc, "Timed Out")
    except disk.NoRoomError as refusal:
        fail(doc, "No Room", log=str(refusal))
    except StepFailedError as failed:
        fail(doc, "Unexpected", log=str(failed))
    except Exception:
        frappe.db.rollback()
        frappe.log_error(title="Account export failed", reference_doctype=DOCTYPE, reference_name=name)
        fail(doc, "Unexpected")


def export(doc: Document, deadline: float) -> None:
    """Reads the account into the archive and packs it. A retry reads into the archive the failed
    run left, so it reads only what that run did not."""

    directory = get_directory(doc.name)
    os.makedirs(directory, exist_ok=True)
    forget_package(doc.name)
    archive = os.path.join(directory, "archive.sqlite")
    read = read_account(doc, archive, deadline)
    stop_if_cancelled(doc)
    record(doc, stage="Packing", progress=max(doc.progress or 0, HALFWAY))
    packed = pack(archive, get_package(doc.name), mail_format=doc.mail_format, watch=follow_packing(doc))
    for leftover in (archive, f"{archive}-wal", f"{archive}-shm"):
        with contextlib.suppress(FileNotFoundError):
            os.remove(leftover)
    complete(doc, packed, failed=sum(counts.get("Failed", 0) for counts in read.counts.values()))


def read_account(doc: Document, archive: str, deadline: float) -> vandelay.Run:
    """Reads what the export takes from the account into ``archive``, after counting its messages
    when it takes mail: those the archive holds already, from a run that failed, count as read.
    Raises ``StepFailedError`` when a step does not end."""

    from suite.mail.utils import get_config

    settings = frappe.get_doc("User Settings", {"user": doc.user})
    url, verify_ssl = get_config(("server_url", "verify_ssl"))
    target = vandelay.Target(url, settings.username, doc.account, bool(verify_ssl))
    password = settings.get_password("app_password")
    objects = ",".join(OBJECTS[content] for content in get_contents(doc))
    threads = get_read_threads(doc.user)
    held = 0
    if doc.include_mail:
        counted = vandelay.count_account(
            target, password, archive, objects=objects, threads=threads, timeout=deadline - time.monotonic()
        )
        require_ended(counted, archive)
        held = counted.count("Emails", "Present")
        record(doc, messages_found=held + counted.count("Emails", "New"), messages_read=held)
    read = vandelay.read_account(
        target,
        password,
        archive,
        objects=objects,
        threads=threads,
        timeout=deadline - time.monotonic(),
        watch=follow_reading(doc, held),
    )
    require_ended(read, archive)
    record(doc, messages_read=held + read.count("Emails", "Fetched"))
    return read


def get_read_threads(user: str) -> int:
    """How many workers a count or read of the account runs: Mail Settings' number, but never more
    requests at once than the mail server lets one account make."""

    from suite.mail.jmap import get_jmap_client
    from suite.mail.utils import get_config

    allowed = get_jmap_client(user, ignore_permissions=True).capabilities.limits.max_concurrent_requests
    return min(cint(get_config("account_export_read_threads")), allowed)


def require_ended(step: vandelay.Run, archive: str) -> None:
    """Raises when a step did not end: for want of room when the disk is full now, which is the
    likeliest reason it failed then."""

    if step.status in ENDED:
        return
    if not disk.has_room(os.path.dirname(archive), 0):
        raise disk.NoRoomError(step.output)
    raise StepFailedError(step.output)


def get_contents(doc: Document) -> list[Content]:
    from suite.mail.account_export.records import CONTENTS, FIELDS

    return [content for content in CONTENTS if doc.get(FIELDS[content])]


def follow_reading(doc: Document, held: int) -> Callable[[int], None]:
    """What the read calls with the messages it has downloaded, on top of the ``held`` the archive
    had already: the first half of the export."""

    def watch(downloaded: int) -> None:
        stop_if_cancelled(doc)
        read = held + downloaded
        if downloaded and doc.messages_found:
            progress = HALFWAY * min(read, doc.messages_found) // doc.messages_found
            record(doc, messages_read=read, progress=max(progress, doc.progress or 0))

    return watch


def follow_packing(doc: Document) -> Callable[[int], None]:
    """What the packing calls with the messages it has packed: the second half of the export."""

    def watch(packed: int) -> None:
        stop_if_cancelled(doc)
        if doc.messages_found:
            progress = HALFWAY + HALFWAY * packed // doc.messages_found
            record(doc, progress=min(max(progress, doc.progress or 0), ALMOST_DONE))

    return watch


def complete(doc: Document, packed: Packed, *, failed: int) -> None:
    """Records the zip as ready to download for ``KEPT_DAYS`` days, and tells the person."""

    ended = {"completed_at": now_datetime(), "expires_at": add_days(now_datetime(), KEPT_DAYS)}
    if not move(doc.name, ACTIVE, status="Completed", **ended):
        raise Cancelled
    doc.reload()
    record(
        doc,
        stage="",
        progress=100,
        messages=packed.messages,
        events=packed.events,
        contacts=packed.contacts,
        filters=packed.filters,
        items_failed=failed,
        size=os.path.getsize(get_package(doc.name)),
    )
    notify(doc, succeeded=True)


def fail(doc: Document, failure: Failure, *, log: str = "") -> None:
    """Fails the export. One with retries left keeps its archive for the next run and tells no one
    yet; the last failure deletes what it held and tells the person."""

    is_retried = doc.retries < doc.max_retries
    if is_retried:
        forget_package(doc.name)
    else:
        forget_files(doc.name)
    ended = {"stage": "", "failure": failure, "log": log, "completed_at": now_datetime()}
    if move(doc.name, ACTIVE, status="Failed", **ended):
        doc.reload()
        record(doc)
        if not is_retried:
            notify(doc, succeeded=False)
    frappe.db.commit()


def notify(doc: Document, *, succeeded: bool) -> None:
    """Emails the person that the export ended, with a link to where they download it."""

    from suite.mail.utils.user import get_user_email_address
    from suite.suite_core import suite_email

    if not (email := get_user_email_address(doc.user)):
        return
    subject = _("Your export is ready") if succeeded else _("Your export failed")
    link = get_url("/mail/imports-exports?tab=export")
    suite_email.enqueue(
        "data-exchange",
        email,
        {"app": "Mail", "action": "Export", "succeeded": succeeded, "link": link},
        local={
            "subject": subject,
            "template": "generic",
            "args": {
                "title": subject,
                "description": _("Download it within {0} days.").format(KEPT_DAYS)
                if succeeded
                else _("Start a new export to try again."),
                "button": _("View exports"),
                "link": link,
            },
        },
    )


def forget_files(name: str) -> None:
    shutil.rmtree(get_directory(name), ignore_errors=True)


def forget_package(name: str) -> None:
    with contextlib.suppress(FileNotFoundError):
        os.remove(get_package(name))


def move(name: str, statuses: tuple[Status, ...], **values: object) -> bool:
    """Sets ``values`` on the export only while its status is one of ``statuses``, and answers
    whether it did, so a job and a person that move the same export at once cannot both move it."""

    table = frappe.qb.DocType(DOCTYPE)
    update = frappe.qb.update(table).set(table.modified, now_datetime())
    for field, value in values.items():
        update = update.set(getattr(table, field), value)
    update.where(table.name == name).where(table.status.isin(statuses)).run()
    return frappe.db._cursor.rowcount == 1


def record(doc: Document, **values: object) -> None:
    """Saves ``values`` at once and tells the person's open windows where the export is."""

    if values:
        doc.db_set(values, notify=True)
    frappe.db.commit()
    frappe.publish_realtime(EVENT, {"name": doc.name, "status": doc.status}, user=doc.user)


def stop_if_cancelled(doc: Document) -> None:
    """Raises ``Cancelled`` once the export is cancelled or deleted. Commits, to read the row as it
    is now."""

    frappe.db.commit()
    if frappe.db.get_value(DOCTYPE, doc.name, "status") in (None, "Cancelled"):
        raise Cancelled
