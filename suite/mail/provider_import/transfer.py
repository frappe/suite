"""The work of one provider import: read from the source, write into the account, record the end."""

import contextlib
import functools
import os
import shutil
import subprocess
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime

import frappe
from frappe.model.document import Document
from frappe.utils import add_to_date, now_datetime
from frappe.utils.password import remove_encrypted_password
from redis.exceptions import RedisError

from suite.mail.provider_import import archives, uploads, vandelay
from suite.mail.provider_import.records import ACTIVE, DOCTYPE, ITEMS, RESULT_DOCTYPE, Failure, Result, Status
from suite.mail.provider_import.sources import FILE_SOURCES, Source, is_public

EVENT = "provider_import_updated"
TIMEOUT = 6 * 60 * 60
JOB_GRACE = 5 * 60
ENDED = (vandelay.ExitStatus.OK, vandelay.ExitStatus.PARTIAL)
HALFWAY = 50
ALMOST_DONE = 99
DELETING = ".deleting-"
DELETE_TIMEOUT = 60 * 60


class Cancelled(Exception):
    """The person cancelled the import while it ran."""


class SourceUnreachableError(Exception):
    """The source's server no longer resolves only to the public internet."""


@dataclass(frozen=True)
class Outcome:
    """How a transfer ended. ``failure`` is None when every item reached the account."""

    failure: Failure | None = None
    results: tuple[Result, ...] = ()
    log: str = ""


def get_job_id(name: str) -> str:
    return f"provider_import::{name}"


def has_job(name: str) -> bool:
    """Whether a job of the import is queued or running."""

    from frappe.utils.background_jobs import is_job_enqueued

    return is_job_enqueued(get_job_id(name))


def is_job_running(name: str) -> bool:
    """Whether a worker is running a job of the import now."""

    from frappe.utils.background_jobs import get_job_status
    from rq.job import JobStatus

    return get_job_status(get_job_id(name)) == JobStatus.STARTED


def drop_job(name: str) -> None:
    """Takes the import's job out of the queue, unless a worker has started it already."""

    from frappe.utils.background_jobs import get_job
    from rq.exceptions import InvalidJobOperation
    from rq.job import JobStatus

    job = get_job(get_job_id(name))
    if job and job.get_status() == JobStatus.QUEUED:
        with contextlib.suppress(InvalidJobOperation):
            job.cancel()


def enqueue(name: str) -> None:
    frappe.enqueue(
        "suite.mail.provider_import.run",
        queue="long",
        timeout=TIMEOUT + JOB_GRACE,
        job_id=get_job_id(name),
        deduplicate=True,
        enqueue_after_commit=True,
        name=name,
    )


def run(name: str) -> None:
    """Carries out the import, unless something else moved it out of the queue first.

    An import cancelled while it runs ends as cancelled whatever the step was doing then.
    """

    claimed = move(
        name,
        ("Queued",),
        status="In Progress",
        stage="Reading",
        started_at=now_datetime(),
        failure="",
        estimated_end=None,
    )
    if not claimed:
        return
    doc = frappe.get_doc(DOCTYPE, name)
    record(doc)
    try:
        outcome = transfer(doc, time.monotonic() + TIMEOUT)
        stop_if_cancelled(doc)
    except Cancelled:
        outcome = None
    except (subprocess.TimeoutExpired, TimeoutError):
        outcome = Outcome(failure="Timed Out")
    except archives.NoRoomError as refusal:
        outcome = Outcome(failure="No Room", log=str(refusal))
    except archives.UploadRefusedError as refusal:
        outcome = Outcome(failure="File Refused", log=str(refusal))
    except SourceUnreachableError as refusal:
        outcome = Outcome(failure="Provider Refused", log=str(refusal))
    except Exception:
        frappe.db.rollback()
        frappe.log_error(title="Mail provider import failed", reference_doctype=DOCTYPE, reference_name=name)
        outcome = Outcome(failure="Unexpected")
    if outcome is None or not finish(doc, outcome):
        forget_source(name)
        frappe.db.commit()


def transfer(doc: Document, deadline: float) -> Outcome:
    directory = get_directory(doc.name, create=True)
    path = os.path.join(directory, "archive.sqlite")
    source = prepare_source(doc, directory, deadline)
    read = read_from_source(doc, source, path, deadline)
    if read.status == vandelay.ExitStatus.CONNECTION:
        return Outcome(failure="Provider Refused", log=read.output)
    if read.status not in ENDED:
        return get_failure(directory, read)

    written = write_into_account(doc, source, path, deadline)
    if written.status not in ENDED:
        return get_failure(directory, written)
    partial = vandelay.ExitStatus.PARTIAL in (read.status, written.status)
    return Outcome(
        failure="Incomplete" if partial else None,
        results=get_results(read, written),
        log=f"{read.output}\n{written.output}" if partial else "",
    )


def prepare_source(doc: Document, directory: str, deadline: float) -> Source:
    """What the import reads. An upload is extracted first, unless an earlier run already did."""

    if doc.source not in FILE_SOURCES:
        return Source(doc.source, doc.email_address, doc.host or "", doc.port or 0, doc.url or "")
    upload = uploads.get_attached_path(doc.name)
    tree = archives.extract(upload, directory, watch=lambda: stop_if_cancelled(doc), deadline=deadline)
    if doc.source == "Maildir":
        tree = archives.find_maildir(tree, deadline=deadline)
    return Source(doc.source, path=tree)


def get_failure(directory: str, step: vandelay.Run) -> Outcome:
    """How a step that failed ends the import: for want of room when the disk is full now, which
    is the likeliest reason it failed then."""

    if not archives.has_room(directory, 0):
        return Outcome(failure="No Room", log=step.output)
    return Outcome(failure="Unexpected", log=step.output)


def get_results(read: vandelay.Run, written: vandelay.Run) -> tuple[Result, ...]:
    """What became of each kind of item the write reported, with what the read left behind."""

    return tuple(
        Result(
            type=item,
            copied=written.count(item, "Created"),
            skipped=written.count(item, "Matched"),
            failed=read.count(item, "Failed") + written.count(item, "Failed"),
        )
        for item in ITEMS
        if item in written.counts
    )


def require_public(source: Source) -> None:
    if not is_public(source):
        raise SourceUnreachableError("the server no longer resolves only to the public internet")


def read_from_source(doc: Document, source: Source, path: str, deadline: float) -> vandelay.Run:
    """Reads the source into the archive, after counting its messages when it can be counted.

    The count is what the progress of the whole import is measured against. A count the provider
    refuses is returned as it is: the read would be refused the same way. A source that cannot be
    counted says how many messages it held only once it is read. The server is looked up again
    before each step, so a name that has come to point inside Suite's network is not read.
    """

    password = doc.get_password("password", raise_exception=False) or ""
    held = doc.messages_read or 0
    if source.is_counted:
        require_public(source)
        counted = vandelay.count(
            source,
            password,
            path,
            timeout=deadline - time.monotonic(),
            watch=lambda _moved: stop_if_cancelled(doc),
        )
        if counted.status not in ENDED:
            return counted
        held = counted.count("Emails", "Present")
        note(doc, messages_found=held + counted.count("Emails", "New"), messages_read=held)
    require_public(source)
    read = vandelay.read(
        source,
        password,
        path,
        timeout=deadline - time.monotonic(),
        watch=follow(doc, "messages_read") if source.is_counted else lambda _moved: stop_if_cancelled(doc),
    )
    if read.status in ENDED:
        held += read.count("Emails", "Fetched")
        note(doc, messages_found=held, messages_read=held, estimated_end=None)
    return read


def write_into_account(doc: Document, source: Source, path: str, deadline: float) -> vandelay.Run:
    """Writes the archive into the account with new-mail notices held back, then has Suite read
    the account afresh: the mail arrived around Suite's own cache."""

    from suite.mail.doctype.push_subscription.push_subscription import (
        freeze_jmap_push_notifications,
        unfreeze_jmap_push_notifications,
    )
    from suite.mail.jmap import invalidate_jmap_mailboxes_cache
    from suite.mail.utils import get_config
    from suite.mail.utils.user import clear_sync_state

    settings = frappe.get_doc("User Settings", {"user": doc.user})
    url, verify_ssl = get_config(("server_url", "verify_ssl"))
    target = vandelay.Target(url, settings.username, doc.account, bool(verify_ssl))
    record(doc, stage="Copying", progress=max(doc.progress or 0, HALFWAY))
    freeze_jmap_push_notifications(doc.user)
    try:
        written = vandelay.write(
            target,
            settings.get_password("app_password"),
            path,
            objects=source.objects,
            timeout=deadline - time.monotonic(),
            watch=follow(doc, "messages_written"),
        )
    finally:
        unfreeze_jmap_push_notifications(doc.user)
        invalidate_jmap_mailboxes_cache(doc.account)
        clear_sync_state(doc.account, type="email")
    if written.status == vandelay.ExitStatus.OK:
        note(doc, messages_written=doc.messages_found)
    return written


def follow(doc: Document, moving: str) -> Callable[[int], None]:
    """What a running step calls with the messages it has moved, to record how far the import is.

    ``moving`` is the count the step adds to: an import that is resumed carries on from what its
    earlier run recorded. The time left is for the step alone, at the pace it has kept so far:
    how fast the next step goes is not known until it starts. A cancelled import stops the step.
    """

    started = time.monotonic()
    first = doc.get(moving) or 0
    told = 0

    def watch(moved: int) -> None:
        nonlocal told
        stop_if_cancelled(doc)
        if moved == told:
            return
        told = moved
        done = min(first + moved, doc.messages_found)
        left = (doc.messages_found - done) * (time.monotonic() - started) / moved
        ends_at = add_to_date(now_datetime(), seconds=round(left)) if left else None
        note(doc, **{moving: done}, estimated_end=ends_at)

    return watch


def note(doc: Document, **values: int | datetime | None) -> None:
    """Records ``values`` with how far they put the import.

    Every message is read once and written once, so the whole import is twice the messages found.
    An import with no messages to go by stays where its step put it. Only an import that
    completed is at a hundred percent.
    """

    found, read, written = (
        values.get(count, doc.get(count)) or 0
        for count in ("messages_found", "messages_read", "messages_written")
    )
    progress = min(HALFWAY * (read + written) // found, ALMOST_DONE) if found else doc.progress
    record(doc, progress=progress, **values)


def stop_if_cancelled(doc: Document) -> None:
    """Raises ``Cancelled`` once the import is. Commits, to read the row as it is now."""

    frappe.db.commit()
    if frappe.db.get_value(DOCTYPE, doc.name, "status") == "Cancelled":
        raise Cancelled


def finish(doc: Document, outcome: Outcome) -> bool:
    """Records how an import under way ended, and forgets its source unless a retry will need it.

    Answers False, and records nothing, when the import is no longer under way: it was
    cancelled meanwhile.
    """

    status: Status = "Failed" if outcome.failure else "Completed"
    if not move(doc.name, ACTIVE, status=status, completed_at=now_datetime()):
        return False
    if outcome.failure in (None, "File Refused") or doc.retries >= doc.max_retries:
        forget_source(doc.name)
    replace_results(doc, outcome.results)
    record(
        doc,
        status=status,
        stage="",
        estimated_end=None,
        progress=doc.progress if outcome.failure else 100,
        failure=outcome.failure or "",
        log=outcome.log,
    )
    return True


def move(name: str, statuses: tuple[Status, ...], **values: object) -> bool:
    """Sets ``values`` on the import only while its status is one of ``statuses``, and answers
    whether it did. Two jobs, or a job and a person, that move the same import at once cannot
    both move it."""

    table = frappe.qb.DocType(DOCTYPE)
    update = frappe.qb.update(table).set(table.modified, now_datetime())
    for field, value in values.items():
        update = update.set(getattr(table, field), value)
    update.where(table.name == name).where(table.status.isin(statuses)).run()
    return frappe.db._cursor.rowcount == 1


def replace_results(doc: Document, results: tuple[Result, ...]) -> None:
    """Writes ``results`` in place of what an earlier run of the import recorded. ``record`` saves
    no child rows, so they are written here, to be committed with it."""

    frappe.db.delete(RESULT_DOCTYPE, {"parenttype": DOCTYPE, "parent": doc.name})
    doc.set("results", [])
    for result in results:
        counts = {"copied": result["copied"], "skipped": result["skipped"], "failed": result["failed"]}
        doc.append("results", {"item": result["type"], **counts}).db_insert()


def record(doc: Document, **values: object) -> None:
    """Saves ``values`` at once and tells every open window, so a long import shows where it is
    while it runs."""

    if values:
        doc.db_set(values, notify=True)
    frappe.db.commit()
    frappe.publish_realtime(EVENT, {"name": doc.name, "status": doc.status}, user=doc.user)


def get_directory(name: str, *, create: bool = False) -> str:
    """Where an import keeps its archive and what it extracted from an upload: outside
    ``private/files``, so no backup carries it."""

    directory = frappe.get_site_path("private", "provider_imports", name)
    if create:
        os.makedirs(directory, exist_ok=True)
    return directory


def has_source(row: Document | frappe._dict) -> bool:
    """Whether the import still holds what it reads with: its upload, or the provider password,
    whose masked stand-in the row keeps for as long as Suite keeps it."""

    return bool(row.get("file") if row.get("source") in FILE_SOURCES else row.get("password"))


def forget_source(name: str) -> None:
    """Deletes what an import held: its archive, its upload with the files extracted from it, and
    the provider password, with the row's masked stand-in for it, which is as long as it was.

    The import's directory is moved aside at once and deleted once the transaction ends, so no
    lock is held while a large tree is deleted: by a job of its own when a web request ends it, so
    the request does not wait for the disk. When the queue cannot take that job, ``expire``
    deletes the directory instead. A deletion cut short never leaves part of the directory where
    a later run would take it for whole: ``expire`` finds what is left, and deletes a directory
    already moved aside as it is.
    """

    directory = get_directory(name)
    if DELETING in name:
        shutil.rmtree(directory, ignore_errors=True)
        return
    deleting = f"{directory}{DELETING}{frappe.generate_hash(length=8)}"
    with contextlib.suppress(FileNotFoundError):
        os.rename(directory, deleting)
    if frappe.request:
        try:
            frappe.enqueue(
                shutil.rmtree,
                timeout=DELETE_TIMEOUT,
                enqueue_after_commit=True,
                path=deleting,
                ignore_errors=True,
            )
        except (RedisError, frappe.QueueOverloaded):
            frappe.log_error(title="Mail provider import files left for the hourly clean-up")
    else:
        delete = functools.partial(shutil.rmtree, deleting, ignore_errors=True)
        frappe.db.after_commit.add(delete)
        frappe.db.after_rollback.add(delete)
    remove_encrypted_password(DOCTYPE, name, "password")
    frappe.db.set_value(DOCTYPE, name, "password", None, update_modified=False)
    uploads.forget(name)
