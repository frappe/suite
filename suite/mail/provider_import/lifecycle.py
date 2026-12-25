"""How an import is started, resumed, cancelled, tried again, and cleared away once it ends."""

import os
from collections.abc import Callable, Iterable
from uuid import uuid7

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import add_days, add_to_date, get_datetime, now_datetime
from frappe.utils.password import set_encrypted_password
from redis.exceptions import RedisError

from suite.mail.provider_import import transfer, uploads, vandelay
from suite.mail.provider_import.records import ACTIVE, DOCTYPE
from suite.mail.provider_import.sources import FILE_SOURCES, PRESETS, get_source

ARCHIVE_KEPT_DAYS = 7
ROOM_WAIT = 60 * 60
KEPT_FIELDS = ("name", "account", "creation", "status", "failure", "modified", "retries", "max_retries")


def queue(doc: Document, *, acting_user: str) -> None:
    """Admits a new import, before its row is inserted: names it, makes its upload its own and
    queues its job to run once the row is committed.

    ``acting_user`` is who asks: the importer, or a System Manager inserting the row for them.
    An upload may be either's. Refuses an account that is not the importer's, a machine with no
    Vandelay build, an account with an import under way, an upload Suite cannot use, and a
    server with no app password.
    """

    from suite.mail.doctype.user_account.user_account import is_jmap_account_belongs_to_user

    if not is_jmap_account_belongs_to_user(doc.account, doc.user):
        frappe.throw(_("You can import only into your own accounts."), frappe.PermissionError)
    require_available()
    require_idle(doc.account)
    upload = None
    if doc.source in FILE_SOURCES:
        upload = uploads.find(doc.file, {doc.user, acting_user})
    elif not doc.password:
        frappe.throw(_("Enter the app password of the account you are importing."))
    doc.update({"status": "Queued", "stage": "", "failure": "", "retries": 0, "progress": 0})
    doc.name = str(uuid7())
    doc.flags.name_set = doc.flags.queued = True
    if upload:
        uploads.attach(upload, doc.name)
    transfer.enqueue(doc.name)


def fill_source(doc: Document) -> None:
    """Checks the source ``doc`` names and writes it back as the import will read it."""

    if doc.source not in PRESETS:
        doc.provider = "Other"
    source = get_source(doc.source, doc.provider, doc.email_address, doc.host, doc.port, doc.url)
    doc.update({"email_address": source.login, "host": source.host, "port": source.port})
    doc.update({"url": source.url, "file": doc.file if source.is_file else None})
    if source.is_file:
        doc.password = None


def resume(doc: Document, *, password: str | None) -> None:
    """Queues a failed import again, with a new provider password when one is given.

    A password is required once the kept one is gone. An import from an upload is refused once
    its upload is gone: the person starts a new one.
    """

    if doc.status != "Failed":
        frappe.throw(_("Only an import that failed can be resumed."))
    require_available()
    require_idle(doc.account)
    replaces_password = bool(password) and doc.source not in FILE_SOURCES
    if not replaces_password and not transfer.has_source(doc):
        frappe.throw(
            _("Suite no longer has the file. Start a new import and upload it again.")
            if doc.source in FILE_SOURCES
            else _("Enter the app password again: Suite no longer has it.")
        )
    if transfer.has_job(doc.name) or not transfer.move(doc.name, ("Failed",), status="Queued", retries=0):
        frappe.throw(_("This import is being tried again already."))
    if replaces_password:
        set_encrypted_password(DOCTYPE, doc.name, password, "password")
        frappe.db.set_value(DOCTYPE, doc.name, "password", "*" * len(password), update_modified=False)
    transfer.enqueue(doc.name)


def cancel(doc: Document) -> None:
    """Ends an import that is queued or running, and commits so its job sees it.

    A queued import has no job running it: what it held is deleted now, and its job is taken out
    of the queue, so the account is free for the next import at once. A running one's job stops
    within seconds and deletes what it held. A queue that cannot be reached is logged, not
    raised: the cancel is committed by then, and a job that runs later finds its import ended.
    """

    ended = {"stage": "", "completed_at": now_datetime(), "estimated_end": None}
    if transfer.move(doc.name, ("Queued",), status="Cancelled", **ended):
        transfer.forget_source(doc.name)
    elif not transfer.move(doc.name, ("In Progress",), status="Cancelled", **ended):
        frappe.throw(_("Only an import that is running can be cancelled."))
    doc.reload()
    transfer.record(doc)
    try:
        transfer.drop_job(doc.name)
    except RedisError:
        frappe.log_error(title=f"Provider import {doc.name} could not leave the queue")


def retry() -> None:
    """Queues again every failed import that has retries left, one at a time.

    Only the newest import of an account is retried, only while its source is kept, only when no
    job of it is still queued or running, and only while no other import of the account is under
    way or stopping. One that failed for want of room on the disk waits ``ROOM_WAIT`` seconds
    first, so a full disk does not spend its retries in minutes. An upload that was refused is
    never retried, nor an import whose source has been kept longer than a week.
    """

    room_wait = add_to_date(now_datetime(), seconds=-ROOM_WAIT)
    filters = {"status": "Failed", "modified": [">=", add_days(now_datetime(), -ARCHIVE_KEPT_DAYS)]}
    due = [
        row.name
        for row in frappe.get_all(DOCTYPE, filters, KEPT_FIELDS)
        if (row.failure != "No Room" or row.modified < room_wait) and awaits_retry(row)
    ]
    each(due, retry_one, "retry")


def retry_one(name: str) -> None:
    doc = frappe.get_doc(DOCTYPE, name)
    if not transfer.has_source(doc) or transfer.has_job(name):
        return
    if not is_idle(doc.account) or is_stopping(doc.account):
        return
    if transfer.move(name, ("Failed",), status="Queued", retries=doc.retries + 1):
        transfer.enqueue(name)
        doc.status = "Queued"
        transfer.record(doc)


def expire() -> None:
    """Fails imports whose job died, and deletes every source and upload nobody will use.

    A source is kept only for an import under way, and for a week for a failed one with retries
    left while no newer import of its account has started. An upload no import was started from
    is kept for a day.
    """

    stalled = add_to_date(now_datetime(), seconds=-(transfer.TIMEOUT + 2 * transfer.JOB_GRACE))
    dead = frappe.get_all(DOCTYPE, {"status": ["in", ACTIVE], "modified": ["<", stalled]}, pluck="name")
    each(dead, time_out, "fail")
    each(sorted(get_leftovers()), forget_leftover, "forget")
    each(uploads.get_stale(), uploads.discard, "discard the upload")


def time_out(name: str) -> None:
    transfer.finish(frappe.get_doc(DOCTYPE, name), transfer.Outcome(failure="Timed Out"))


def forget_leftover(name: str) -> None:
    """Forgets what import ``name`` holds, unless its row, read again under a lock, says it is
    kept after all: the person may have resumed it since it was listed."""

    if not is_kept(frappe.db.get_value(DOCTYPE, name, KEPT_FIELDS, as_dict=True, for_update=True)):
        transfer.forget_source(name)


def is_kept(row: frappe._dict | None) -> bool:
    """Whether an import will read its source again: it is under way, or ``retry`` will queue it."""

    return bool(row) and (row.status in ACTIVE or awaits_retry(row))


def awaits_retry(row: frappe._dict | Document) -> bool:
    """Whether ``retry`` will queue a failed import again: it failed within the week, for any
    reason but a refused upload, with retries left, and no newer import of its account has
    started since. ``retry`` also needs the source still held."""

    abandoned = add_days(now_datetime(), -ARCHIVE_KEPT_DAYS)
    return (
        row.status == "Failed"
        and row.failure != "File Refused"
        and row.retries < row.max_retries
        and get_datetime(row.modified) >= abandoned
        and is_newest(row)
    )


def is_newest(row: frappe._dict) -> bool:
    return not frappe.db.exists(DOCTYPE, {"account": row.account, "creation": [">", row.creation]})


def get_leftovers() -> set[str]:
    """Imports that hold a source they will not read again, by their row or by their directory."""

    held = frappe.get_all(
        DOCTYPE,
        filters={"status": ["not in", ACTIVE]},
        or_filters={"password": ["is", "set"], "file": ["is", "set"]},
        fields=KEPT_FIELDS,
    )
    leftovers = {row.name for row in held if not is_kept(row)}
    root = frappe.get_site_path("private", "provider_imports")
    for name in os.listdir(root) if os.path.isdir(root) else []:
        if not is_kept(frappe.db.get_value(DOCTYPE, name, KEPT_FIELDS, as_dict=True)):
            leftovers.add(name)
    return leftovers


def each(names: Iterable[str], step: Callable[[str], object], doing: str) -> None:
    """Runs ``step`` on each name in a transaction of its own: one that fails is rolled back and
    logged, and the rest carry on."""

    for name in names:
        try:
            step(name)
            frappe.db.commit()
        except Exception:
            frappe.db.rollback()
            frappe.log_error(title=f"Provider import could not {doing} {name}")


def require_available() -> None:
    if not vandelay.is_supported():
        frappe.throw(_("Importing from another account is not available on this server."))


def require_idle(account: str) -> None:
    if not is_idle(account):
        frappe.throw(_("This account already has an import under way. Wait for it to finish."))
    if is_stopping(account):
        frappe.throw(_("The last import is still stopping. Try again in a moment."))


def is_idle(account: str) -> bool:
    """Whether the account has no import queued or running. The account is locked first, so two
    requests or jobs that start, resume or retry at once cannot both find it idle."""

    frappe.db.get_value("JMAP Account", account, "name", for_update=True)
    return not frappe.db.exists(DOCTYPE, {"account": account, "status": ["in", ACTIVE]})


def is_stopping(account: str) -> bool:
    """Whether an import of the account that has ended still has a job running: a cancelled
    one's step stops within seconds of the cancel, and may write until then. A job still in the
    queue writes nothing: it finds its import ended and stops."""

    recent = add_to_date(now_datetime(), seconds=-(transfer.TIMEOUT + transfer.JOB_GRACE))
    ended = {"account": account, "status": ["not in", ACTIVE], "modified": [">=", recent]}
    return any(transfer.is_job_running(name) for name in frappe.get_all(DOCTYPE, ended, pluck="name"))
