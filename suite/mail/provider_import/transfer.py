"""The work of one provider import: read from the provider, write into the account, record the end."""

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

from suite.mail.provider_import import vandelay
from suite.mail.provider_import.sources import Source

DOCTYPE = "Mail Provider Import"
EVENT = "mail_provider_import_updated"
TIMEOUT = 6 * 60 * 60
JOB_GRACE = 5 * 60
ARCHIVE_KEPT_DAYS = 7
ACTIVE = ("Queued", "In Progress")
ENDED = (vandelay.ExitStatus.OK, vandelay.ExitStatus.PARTIAL)
ALMOST_DONE = 99

Failure = Literal["Provider Refused", "Incomplete", "Timed Out", "Unexpected"]


class Cancelled(Exception):
    """The person cancelled the import while it ran."""


@dataclass(frozen=True)
class Outcome:
    """How a transfer ended. ``failure`` is None when every message reached the account."""

    failure: Failure | None = None
    folders_created: int = 0
    messages_copied: int = 0
    messages_skipped: int = 0
    messages_failed: int = 0
    log: str = ""


def enqueue(name: str) -> None:
    frappe.enqueue(
        "suite.mail.provider_import.run",
        queue="long",
        timeout=TIMEOUT + JOB_GRACE,
        job_id=f"mail_provider_import::{name}",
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
    except Exception:
        frappe.log_error(title="Mail provider import failed", reference_doctype=DOCTYPE, reference_name=name)
        outcome = Outcome(failure="Unexpected")
    finish(doc, outcome)


def transfer(doc: Document, deadline: float) -> Outcome:
    path = os.path.join(get_directory(doc.name, create=True), "archive.sqlite")
    read = read_from_provider(doc, path, deadline)
    if read.status not in ENDED:
        refused = read.status == vandelay.ExitStatus.CONNECTION
        return Outcome(failure="Provider Refused" if refused else "Unexpected", log=read.output)

    written = write_into_account(doc, path, deadline)
    if written.status not in ENDED:
        return Outcome(failure="Unexpected", log=written.output)
    partial = vandelay.ExitStatus.PARTIAL in (read.status, written.status)
    return Outcome(
        failure="Incomplete" if partial else None,
        folders_created=written.count("Mailboxes", "Created"),
        messages_copied=written.count("Emails", "Created"),
        messages_skipped=written.count("Emails", "Matched"),
        messages_failed=read.count("Emails", "Failed") + written.count("Emails", "Failed"),
        log=f"{read.output}\n{written.output}" if partial else "",
    )


def read_from_provider(doc: Document, path: str, deadline: float) -> vandelay.Run:
    """Counts the messages at the provider, then reads them into the archive.

    The count is what the progress of the whole import is measured against. A count the provider
    refuses is returned as it is: the read would be refused the same way.
    """

    source = Source(doc.host, doc.port, doc.email_address)
    password = doc.get_password("password")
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
        watch=follow(doc, "messages_read"),
    )
    if read.status in ENDED:
        held += read.count("Emails", "Fetched")
        note(doc, messages_found=held, messages_read=held, estimated_end=None)
    return read


def write_into_account(doc: Document, path: str, deadline: float) -> vandelay.Run:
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
    record(doc, stage="Copying")
    freeze_jmap_push_notifications(doc.user)
    try:
        written = vandelay.write(
            target,
            settings.get_password("app_password"),
            path,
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
    Only an import that completed is at a hundred percent.
    """

    found, read, written = (
        values.get(count, doc.get(count)) or 0
        for count in ("messages_found", "messages_read", "messages_written")
    )
    progress = min(50 * (read + written) // found, ALMOST_DONE) if found else 0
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

    Only the newest import of an account is retried, and only while its provider password is kept.
    """

    fields = ["name", "account", "creation", "retries", "max_retries"]
    for row in frappe.get_all(DOCTYPE, {"status": "Failed"}, fields):
        if row.retries >= row.max_retries:
            continue
        if frappe.db.exists(DOCTYPE, {"account": row.account, "creation": [">", row.creation]}):
            continue
        doc = frappe.get_doc(DOCTYPE, row.name)
        if not doc.get_password("password", raise_exception=False):
            continue
        enqueue(doc.name)
        record(doc, status="Queued", retries=doc.retries + 1)


def finish(doc: Document, outcome: Outcome) -> None:
    """Records how an import ended, and forgets its source unless a retry will need it."""

    if not outcome.failure or doc.retries >= doc.max_retries:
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
        log=outcome.log,
    )


def record(doc: Document, **values: object) -> None:
    """Saves ``values`` at once and tells every open window, so a long import shows where it is
    while it runs."""

    doc.db_set(values, notify=True, commit=True)
    frappe.publish_realtime(EVENT, {"name": doc.name, "status": doc.status}, user=doc.user)


def get_directory(name: str, *, create: bool = False) -> str:
    """Where an import keeps its archive: outside ``private/files``, so no backup carries it."""

    directory = frappe.get_site_path("private", "provider_imports", name)
    if create:
        os.makedirs(directory, exist_ok=True)
    return directory


def forget_source(name: str) -> None:
    """Deletes the archive and the provider password an import held."""

    shutil.rmtree(get_directory(name), ignore_errors=True)
    remove_encrypted_password(DOCTYPE, name, "password")


def expire() -> None:
    """Fails imports whose job died, and forgets every source its import did not forget itself.

    A source is kept only for an import under way, and for a week for a failed one with retries
    left.
    """

    stalled = add_to_date(now_datetime(), seconds=-(TIMEOUT + 2 * JOB_GRACE))
    for name in frappe.get_all(DOCTYPE, {"status": ["in", ACTIVE], "modified": ["<", stalled]}, pluck="name"):
        finish(frappe.get_doc(DOCTYPE, name), Outcome(failure="Timed Out"))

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
