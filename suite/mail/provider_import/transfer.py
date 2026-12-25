"""The work of one provider import: read from the source, write into the account, record the end."""

import json
import os
import shutil
import subprocess
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import datetime
from typing import Literal

import frappe
from frappe.model.document import Document
from frappe.utils import add_days, add_to_date, now_datetime
from frappe.utils.password import remove_encrypted_password

from suite.mail.provider_import import ITEMS, Result, uploads, vandelay
from suite.mail.provider_import.sources import FILE_SOURCES, Source

DOCTYPE = "Provider Import"
EVENT = "provider_import_updated"
TIMEOUT = 6 * 60 * 60
JOB_GRACE = 5 * 60
ARCHIVE_KEPT_DAYS = 7
ACTIVE = ("Queued", "In Progress")
ENDED = (vandelay.ExitStatus.OK, vandelay.ExitStatus.PARTIAL)
HALFWAY = 50
ALMOST_DONE = 99

Failure = Literal["Provider Refused", "File Refused", "Incomplete", "Timed Out", "Unexpected"]


class Cancelled(Exception):
    """The person cancelled the import while it ran."""


@dataclass(frozen=True)
class Outcome:
    """How a transfer ended. ``failure`` is None when every item reached the account."""

    failure: Failure | None = None
    folders_created: int = 0
    messages_copied: int = 0
    messages_skipped: int = 0
    messages_failed: int = 0
    results: tuple[Result, ...] = ()
    log: str = ""


def enqueue(name: str) -> None:
    frappe.enqueue(
        "suite.mail.provider_import.run",
        queue="long",
        timeout=TIMEOUT + JOB_GRACE,
        job_id=f"provider_import::{name}",
        deduplicate=True,
        enqueue_after_commit=True,
        name=name,
    )


def run(name: str) -> None:
    doc = frappe.get_doc(DOCTYPE, name)
    if doc.status != "Queued":
        return
    record(
        doc, status="In Progress", stage="Reading", started_at=now_datetime(), failure="", estimated_end=None
    )
    try:
        outcome = transfer(doc, time.monotonic() + TIMEOUT)
        stop_if_cancelled(doc)
    except Cancelled:
        forget_source(name)
        frappe.db.commit()
        return
    except subprocess.TimeoutExpired:
        outcome = Outcome(failure="Timed Out")
    except uploads.UploadRefusedError as refusal:
        outcome = Outcome(failure="File Refused", log=str(refusal))
    except Exception:
        frappe.log_error(title="Mail provider import failed", reference_doctype=DOCTYPE, reference_name=name)
        outcome = Outcome(failure="Unexpected")
    finish(doc, outcome)


def transfer(doc: Document, deadline: float) -> Outcome:
    directory = get_directory(doc.name, create=True)
    path = os.path.join(directory, "archive.sqlite")
    source = prepare_source(doc, directory)
    read = read_from_source(doc, source, path, deadline)
    if read.status not in ENDED:
        refused = read.status == vandelay.ExitStatus.CONNECTION
        return Outcome(failure="Provider Refused" if refused else "Unexpected", log=read.output)

    written = write_into_account(doc, source, path, deadline)
    if written.status not in ENDED:
        return Outcome(failure="Unexpected", log=written.output)
    results = get_results(read, written)
    mail = next((result for result in results if result["type"] == "Emails"), None)
    partial = vandelay.ExitStatus.PARTIAL in (read.status, written.status)
    return Outcome(
        failure="Incomplete" if partial else None,
        folders_created=written.count("Mailboxes", "Created"),
        messages_copied=mail["copied"] if mail else 0,
        messages_skipped=mail["skipped"] if mail else 0,
        messages_failed=mail["failed"] if mail else 0,
        results=results,
        log=f"{read.output}\n{written.output}" if partial else "",
    )


def prepare_source(doc: Document, directory: str) -> Source:
    """What the import reads. An upload is extracted first, unless an earlier run already did."""

    if doc.source not in FILE_SOURCES:
        return Source(doc.source, doc.email_address, doc.host or "", doc.port or 0, doc.url or "")
    upload = uploads.get_path(doc.name)
    tree = uploads.extract(upload, directory, watch=lambda: stop_if_cancelled(doc))
    return Source(doc.source, path=uploads.find_maildir(tree) if doc.source == "Maildir" else tree)


def get_results(read: vandelay.Run, written: vandelay.Run) -> tuple[Result, ...]:
    """What became of each type of item the write reported, with what the read left behind."""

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


def read_from_source(doc: Document, source: Source, path: str, deadline: float) -> vandelay.Run:
    """Reads the source into the archive, after counting its messages when it can be counted.

    The count is what the progress of the whole import is measured against. A count the provider
    refuses is returned as it is: the read would be refused the same way. A source that cannot be
    counted says how many messages it held only once it is read.
    """

    password = doc.get_password("password", raise_exception=False) or ""
    held = doc.messages_read or 0
    if source.is_counted:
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


def cancel(doc: Document) -> None:
    """Ends an import that is queued or running. Its job stops within seconds and forgets the
    source; mail already written into the account stays."""

    record(doc, status="Cancelled", stage="", completed_at=now_datetime(), estimated_end=None)


def retry() -> None:
    """Queues again every failed import that has retries left.

    Only the newest import of an account is retried, and only while its source is kept.
    """

    fields = ["name", "account", "creation", "retries", "max_retries"]
    for row in frappe.get_all(DOCTYPE, {"status": "Failed"}, fields):
        if row.retries >= row.max_retries:
            continue
        if frappe.db.exists(DOCTYPE, {"account": row.account, "creation": [">", row.creation]}):
            continue
        doc = frappe.get_doc(DOCTYPE, row.name)
        if not has_source(doc):
            continue
        enqueue(doc.name)
        record(doc, status="Queued", retries=doc.retries + 1)


def finish(doc: Document, outcome: Outcome) -> None:
    """Records how an import ended, and forgets its source unless a retry will need it."""

    if outcome.failure in (None, "File Refused") or doc.retries >= doc.max_retries:
        forget_source(doc.name)
    record(
        doc,
        status="Failed" if outcome.failure else "Completed",
        stage="",
        completed_at=now_datetime(),
        estimated_end=None,
        progress=doc.progress if outcome.failure else 100,
        failure=outcome.failure or "",
        folders_created=outcome.folders_created,
        messages_copied=outcome.messages_copied,
        messages_skipped=outcome.messages_skipped,
        messages_failed=outcome.messages_failed,
        results=json.dumps(outcome.results),
        log=outcome.log,
    )


def record(doc: Document, **values: object) -> None:
    """Saves ``values`` at once and tells every open window, so a long import shows where it is
    while it runs."""

    doc.db_set(values, notify=True, commit=True)
    frappe.publish_realtime(EVENT, {"name": doc.name, "status": doc.status}, user=doc.user)


def get_directory(name: str, *, create: bool = False) -> str:
    """Where an import keeps its archive and what it extracted from an upload: outside
    ``private/files``, so no backup carries it."""

    directory = frappe.get_site_path("private", "provider_imports", name)
    if create:
        os.makedirs(directory, exist_ok=True)
    return directory


def has_source(doc: Document) -> bool:
    """Whether the import still holds what it reads with: its upload, or the provider password."""

    if doc.source in FILE_SOURCES:
        return bool(doc.file)
    return bool(doc.get_password("password", raise_exception=False))


def forget_source(name: str) -> None:
    """Deletes what an import held: its archive, its upload with the files extracted from it, and
    the provider password, with the row's masked stand-in for it, which is as long as it was."""

    shutil.rmtree(get_directory(name), ignore_errors=True)
    remove_encrypted_password(DOCTYPE, name, "password")
    frappe.db.set_value(DOCTYPE, name, "password", None, update_modified=False)
    uploads.forget(name)


def expire() -> None:
    """Fails imports whose job died, and forgets every source its import did not forget itself.

    A source is kept only for an import under way, and for a week for a failed one with retries
    left.
    """

    stalled = add_to_date(now_datetime(), seconds=-(TIMEOUT + 2 * JOB_GRACE))
    for name in frappe.get_all(DOCTYPE, {"status": ["in", ACTIVE], "modified": ["<", stalled]}, pluck="name"):
        finish(frappe.get_doc(DOCTYPE, name), Outcome(failure="Timed Out"))

    uploads.expire()
    root = frappe.get_site_path("private", "provider_imports")
    abandoned = add_days(now_datetime(), -ARCHIVE_KEPT_DAYS)
    fields = ["status", "modified", "retries", "max_retries"]
    for name in os.listdir(root) if os.path.isdir(root) else []:
        row = frappe.db.get_value(DOCTYPE, name, fields, as_dict=True)
        awaits_retry = (
            row and row.status == "Failed" and row.retries < row.max_retries and row.modified >= abandoned
        )
        if not row or not (row.status in ACTIVE or awaits_retry):
            forget_source(name)
            frappe.db.commit()
