"""Takes a copy of one of a person's accounts out of Suite, as a zip to download.

One export takes any of the account's mail, calendars, contacts and filters. A background job reads
them through the person's own sign-in into an archive on this server with Vandelay, as an import
does, then packs that archive into a zip: mail as a Maildir++ tree or one mbox file per folder,
each calendar as an iCalendar file, each address book as a vCard file and each filter as a Sieve
script. ADR 0003 records why.

- An export is an ``Account Export`` row. ``start`` queues one for the person, and ``queue`` admits
  one a System Manager inserts from the desk for them, as ``start`` does; ``get_exports``
  answers one account's exports, newest first, and ``get_history`` pages through every export of
  the person's. Neither shows anyone else's.
- ``start`` refuses with ``frappe.ValidationError`` when Vandelay has no build for this machine,
  nothing is chosen to export, or the account already has an export queued or running; and with
  ``frappe.PermissionError`` when the account is not the person's own. It locks the account's
  ``JMAP Account`` row before it looks for an export under way, so two at once cannot both find
  the account idle. It does not commit.
- A row under way says how far it is: ``progress`` out of a hundred, and the messages found and
  read. Only an export that takes mail is counted before it is read. A completed row says how many
  messages, events, contacts and filters it packed, a message once for each folder it is in, and
  how many items the account could not give.
- ``get_download`` answers where a completed export's zip is and what to name it, for
  ``KEPT_DAYS`` days after it completes; after that, or for an export that is not the person's,
  it refuses with ``frappe.DoesNotExistError``.
- ``cancel`` ends an export that is queued or running, and commits so its job sees it.
  ``force_retry`` queues a failed export again whatever its retries, for a System Manager in the
  desk, and its retries count from nought again.
- A failed export is queued again by ``retry`` until its ``retries`` reach its ``max_retries``,
  and keeps its archive meanwhile, so the next run reads only what the last did not. One that
  failed for want of room waits an hour first. An export that failed over ``KEPT_DAYS`` days ago,
  or that a newer export of its account came after, is not tried again. ``retries_left`` says how
  many tries remain, and is nought for an export ``retry`` will not queue again. The person is
  emailed only once no try is left.
- ``run``, ``retry`` and ``expire`` are job entry points that commit as they go. ``expire`` fails
  an export whose job died and deletes zips past their days and files no export holds.
- ``forget_account`` and ``forget_user`` delete every export of an account or of a person, with
  its files, as they are deleted.
"""

import os
from collections.abc import Mapping
from datetime import datetime
from typing import Literal, TypedDict

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import add_to_date, get_datetime, now_datetime

from suite.mail.account_export.records import (
    ACTIVE,
    CONTENTS,
    DOCTYPE,
    FIELDS,
    MAIL_FORMATS,
    Content,
    Failure,
    MailFormat,
    Stage,
    Status,
)

__all__ = [
    "AccountExport",
    "AccountExportPage",
    "AccountExports",
    "Content",
    "MailFormat",
    "Status",
    "cancel",
    "expire",
    "force_retry",
    "forget_account",
    "forget_user",
    "get_download",
    "get_exports",
    "get_history",
    "queue",
    "retry",
    "run",
    "start",
]

COLUMNS = (
    "name",
    "account",
    "status",
    "stage",
    "failure",
    *FIELDS.values(),
    "mail_format",
    "progress",
    "messages_found",
    "messages_read",
    "messages",
    "events",
    "contacts",
    "filters",
    "items_failed",
    "size",
    "creation",
    "modified",
    "completed_at",
    "expires_at",
    "retries",
    "max_retries",
)
MAX_PAGE_LENGTH = 500


class AccountExport(TypedDict):
    name: str
    account: str
    status: Status
    stage: Stage | Literal[""]
    failure: Failure | Literal[""]
    contents: list[Content]
    mail_format: MailFormat
    progress: int
    messages_found: int
    messages_read: int
    messages: int
    events: int
    contacts: int
    filters: int
    items_failed: int
    size: int
    is_downloadable: bool
    retries_left: int
    creation: str
    completed_at: str | None
    expires_at: str | None


class AccountExports(TypedDict):
    is_available: bool
    rows: list[AccountExport]


class AccountExportPage(TypedDict):
    items: list[AccountExport]
    total: int


def get_exports(user: str, account: str) -> AccountExports:
    """The person's exports of ``account``, newest first, and whether this server can export."""

    from suite.mail.account_export.retries import get_newest
    from suite.mail.account_import import vandelay

    rows = frappe.get_all(DOCTYPE, {"user": user, "account": account}, COLUMNS, order_by="creation desc")
    newest = get_newest([account])
    return {"is_available": vandelay.is_supported(), "rows": [shape(row, newest) for row in rows]}


def get_history(
    user: str, *, status: Status | None = None, start: int = 0, page_length: int = 100
) -> AccountExportPage:
    """One page of the person's exports of any of their accounts, newest first. ``total`` counts
    every export that matches, not the page. A page holds 500 at most."""

    from suite.mail.account_export.retries import get_newest

    filters = {"user": user, **({"status": status} if status else {})}
    rows = frappe.get_all(
        DOCTYPE,
        filters,
        COLUMNS,
        order_by="creation desc, name desc",
        offset=max(start, 0),
        limit=max(1, min(page_length, MAX_PAGE_LENGTH)),
    )
    newest = get_newest(row.account for row in rows)
    return {"items": [shape(row, newest) for row in rows], "total": frappe.db.count(DOCTYPE, filters)}


def start(
    *, user: str, account: str, contents: list[Content], mail_format: MailFormat = "Maildir"
) -> AccountExport:
    """Queues an export of ``contents`` of ``account``, one of ``user``'s own."""

    if not contents or not set(contents) <= set(CONTENTS):
        frappe.throw(_("Choose what to export."))
    doc = frappe.new_doc(DOCTYPE)
    doc.update({"user": user, "account": account, "mail_format": mail_format})
    doc.update({FIELDS[content]: content in contents for content in CONTENTS})
    queue(doc)
    doc.insert(ignore_permissions=True)
    return shape(doc, {account: get_datetime(doc.creation)})


def queue(doc: Document) -> None:
    """Admits a new export, before its row is inserted: names it and queues its job to run once
    the row is committed. Refuses an account that is not the person's, a machine with no Vandelay
    build, an export with nothing in it or an unknown mail format, and an account with an export
    under way."""

    from uuid import uuid7

    from suite.mail.account_export import job
    from suite.mail.account_import import vandelay
    from suite.mail.doctype.user_account.user_account import is_jmap_account_belongs_to_user

    if not is_jmap_account_belongs_to_user(doc.account, doc.user):
        frappe.throw(_("You can export only your own accounts."), frappe.PermissionError)
    if not vandelay.is_supported():
        frappe.throw(_("Exporting is not available on this server."))
    if not any(doc.get(field) for field in FIELDS.values()):
        frappe.throw(_("Choose what to export."))
    if doc.mail_format not in MAIL_FORMATS:
        frappe.throw(_("Choose Maildir or mbox for your mail."))
    address = frappe.db.get_value("JMAP Account", doc.account, "_name", for_update=True)
    if frappe.db.exists(DOCTYPE, {"account": doc.account, "status": ["in", ACTIVE]}):
        frappe.throw(_("This account already has an export under way. Wait for it to finish."))
    contents = ", ".join(content for content, field in FIELDS.items() if doc.get(field))
    doc.title = f"{address} ({contents})"
    doc.update({"status": "Queued", "stage": "", "failure": "", "retries": 0, "progress": 0})
    doc.name = str(uuid7())
    doc.flags.name_set = doc.flags.queued = True
    job.enqueue(doc.name)


def cancel(*, user: str, name: str) -> AccountExport:
    """Ends one of the person's exports that is queued or running, and deletes what it holds."""

    from suite.mail.account_export import job

    doc = get_own(user, name)
    ended = {"stage": "", "completed_at": now_datetime()}
    if not job.move(name, ACTIVE, status="Cancelled", **ended):
        frappe.throw(_("Only an export that is under way can be cancelled."))
    job.forget_files(name)
    doc.reload()
    job.record(doc)
    return shape(doc, {doc.account: get_datetime(doc.creation)})


def force_retry(doc: Document) -> AccountExport:
    """Queues a failed export again whatever its retries; the desk asks, for a System Manager."""

    from suite.mail.account_export import retries

    retries.force_retry(doc)
    return shape(doc, retries.get_newest([doc.account]))


def get_download(user: str, name: str) -> tuple[str, str]:
    """Where the zip of one of the person's completed exports is, under the site's private
    folder, and the name to download it as."""

    from suite.mail.account_export import job

    doc = get_own(user, name)
    if not (doc.status == "Completed" and is_downloadable(doc)):
        frappe.throw(_("This export is no longer available. Start a new one."), frappe.DoesNotExistError)
    login = frappe.db.get_value("JMAP Account", doc.account, "_name") or doc.account
    path = os.path.relpath(job.get_package(name), frappe.get_site_path("private"))
    return path, f"{login} {get_datetime(doc.completed_at):%Y-%m-%d}.zip"


def run(name: str) -> None:
    """Background job: carries out one queued export."""

    from suite.mail.account_export import job

    job.run(name)


def retry() -> None:
    """Scheduler job: queues failed exports again while they have retries left."""

    from suite.mail.account_export import retries

    retries.retry()


def expire() -> None:
    """Scheduler job: fails exports whose job died, and deletes zips past their days and every
    directory no export under way, downloadable or awaiting a retry holds."""

    import shutil

    from suite.mail.account_export import job
    from suite.mail.account_export.retries import RETRY_FIELDS, awaits_retry, get_newest

    stalled = add_to_date(now_datetime(), seconds=-(job.TIMEOUT + 2 * job.JOB_GRACE))
    for name in frappe.get_all(DOCTYPE, {"status": ["in", ACTIVE], "modified": ["<", stalled]}, pluck="name"):
        job.fail(frappe.get_doc(DOCTYPE, name), "Timed Out")
    root = os.path.dirname(job.get_directory("_"))
    names = os.listdir(root) if os.path.isdir(root) else []
    if not names:
        return
    rows = frappe.get_all(DOCTYPE, {"name": ["in", names]}, [*RETRY_FIELDS, "expires_at"])
    newest = get_newest(row.account for row in rows)
    kept = {
        row.name
        for row in rows
        if row.status in ACTIVE
        or (row.expires_at and get_datetime(row.expires_at) > now_datetime())
        or awaits_retry(row, newest)
    }
    for name in set(names) - kept:
        shutil.rmtree(os.path.join(root, name), ignore_errors=True)


def forget_account(account: str) -> None:
    """Deletes every export of ``account``, with its files, as the account is deleted."""

    delete({"account": account})


def forget_user(user: str) -> None:
    """Deletes every export of ``user``'s, with its files, as the person is deleted."""

    delete({"user": user})


def delete(filters: dict[str, str]) -> None:
    from suite.mail.account_export import job

    for name in frappe.get_all(DOCTYPE, filters, pluck="name"):
        frappe.delete_doc(DOCTYPE, name, ignore_permissions=True, force=True, delete_permanently=True)
        job.forget_files(name)


def get_own(user: str, name: str) -> Document:
    """An export of ``user``'s; anyone else's answers as one that does not exist."""

    if frappe.db.get_value(DOCTYPE, name, "user") != user:
        frappe.throw(_("This export no longer exists."), frappe.DoesNotExistError)
    return frappe.get_doc(DOCTYPE, name)


def is_downloadable(row: Document | frappe._dict) -> bool:
    from suite.mail.account_export import job

    expires_at = row.get("expires_at")
    return bool(
        row.get("status") == "Completed"
        and expires_at
        and get_datetime(expires_at) > now_datetime()
        and os.path.exists(job.get_package(row.get("name")))
    )


def shape(row: Document | frappe._dict, newest: Mapping[str, datetime]) -> AccountExport:
    """The export as the person sees it. ``newest`` says when each account's newest export was
    made, which decides whether a failed one is still tried again."""

    from suite.mail.account_export.retries import get_retries_left

    completed_at, expires_at = row.get("completed_at"), row.get("expires_at")
    return AccountExport(
        name=row.get("name"),
        account=row.get("account"),
        status=row.get("status"),
        stage=row.get("stage") or "",
        failure=row.get("failure") or "",
        contents=[content for content in CONTENTS if row.get(FIELDS[content])],
        mail_format=row.get("mail_format"),
        progress=int(row.get("progress") or 0),
        messages_found=row.get("messages_found") or 0,
        messages_read=row.get("messages_read") or 0,
        messages=row.get("messages") or 0,
        events=row.get("events") or 0,
        contacts=row.get("contacts") or 0,
        filters=row.get("filters") or 0,
        items_failed=row.get("items_failed") or 0,
        size=row.get("size") or 0,
        is_downloadable=is_downloadable(row),
        retries_left=get_retries_left(row, newest),
        creation=str(row.get("creation")),
        completed_at=str(completed_at) if completed_at else None,
        expires_at=str(expires_at) if expires_at else None,
    )
