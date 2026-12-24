"""The work of one provider import: read from the provider, write into the account, record the end."""

import os
import shutil
import subprocess
import time
from dataclasses import dataclass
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

Failure = Literal["Provider Refused", "Incomplete", "Timed Out", "Unexpected"]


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
    record(doc, status="In Progress", stage="Reading", started_at=now_datetime(), failure="")
    try:
        outcome = transfer(doc, time.monotonic() + TIMEOUT)
    except subprocess.TimeoutExpired:
        outcome = Outcome(failure="Timed Out")
    except Exception:
        frappe.log_error(title="Mail provider import failed", reference_doctype=DOCTYPE, reference_name=name)
        outcome = Outcome(failure="Unexpected")
    finish(doc, outcome)


def transfer(doc: Document, deadline: float) -> Outcome:
    archive = os.path.join(get_directory(doc.name, create=True), "archive.sqlite")
    source = Source(doc.host, doc.port, doc.email_address)
    password = doc.get_password("password")
    read = vandelay.read(source, password, archive, timeout=deadline - time.monotonic())
    if read.status not in (vandelay.ExitStatus.OK, vandelay.ExitStatus.PARTIAL):
        refused = read.status == vandelay.ExitStatus.CONNECTION
        return Outcome(failure="Provider Refused" if refused else "Unexpected", log=read.output)

    record(doc, stage="Copying")
    written = write_into_account(doc, archive, deadline)
    if written.status not in (vandelay.ExitStatus.OK, vandelay.ExitStatus.PARTIAL):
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


def write_into_account(doc: Document, archive: str, deadline: float) -> vandelay.Run:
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
    freeze_jmap_push_notifications(doc.user)
    try:
        return vandelay.write(
            target, settings.get_password("app_password"), archive, timeout=deadline - time.monotonic()
        )
    finally:
        unfreeze_jmap_push_notifications(doc.user)
        invalidate_jmap_mailboxes_cache(doc.account)
        clear_sync_state(doc.account, type="email")


def finish(doc: Document, outcome: Outcome) -> None:
    if not outcome.failure:
        forget_source(doc.name)
    record(
        doc,
        status="Failed" if outcome.failure else "Completed",
        stage="",
        completed_at=now_datetime(),
        failure=outcome.failure or "",
        folders_created=outcome.folders_created,
        messages_copied=outcome.messages_copied,
        messages_skipped=outcome.messages_skipped,
        messages_failed=outcome.messages_failed,
        log=outcome.log,
    )


def record(doc: Document, **values: object) -> None:
    """Saves ``values`` at once and tells the person's open windows, so a long import shows where
    it is while it runs."""

    doc.db_set(values, commit=True)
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
    """Fails imports whose job died, and forgets the source of imports nobody resumed."""

    stalled = add_to_date(now_datetime(), seconds=-(TIMEOUT + 2 * JOB_GRACE))
    for name in frappe.get_all(DOCTYPE, {"status": ["in", ACTIVE], "modified": ["<", stalled]}, pluck="name"):
        finish(frappe.get_doc(DOCTYPE, name), Outcome(failure="Timed Out"))

    root = frappe.get_site_path("private", "provider_imports")
    abandoned = add_days(now_datetime(), -ARCHIVE_KEPT_DAYS)
    for name in os.listdir(root) if os.path.isdir(root) else []:
        row = frappe.db.get_value(DOCTYPE, name, ["status", "modified"], as_dict=True)
        if not row or (row.status == "Failed" and row.modified < abandoned):
            forget_source(name)
            frappe.db.commit()
