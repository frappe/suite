"""Copies a person's mail, calendars, contacts or filters from elsewhere straight into one of
their accounts.

One import reads one source: a mail server over IMAP, a calendar or contacts server over CalDAV
or CardDAV, a filter server over ManageSieve, or an archive the person uploads, either a Maildir
folder or a Google Takeout. For a server the person gives the name they sign in with and an app
password. A background job reads the source into an archive on this server, then writes that
into the Suite account through that person's own sign-in: no admin of either side takes part.
Items already in the account are skipped, so an import that failed part-way is resumed, never
started over.

- An import is a ``Provider Import`` row, and inserting one queues it: ``start`` does so
  for the person, and a System Manager can insert one for anyone from the desk. Both pass the
  same checks.
- ``get_imports`` answers what one account's import screen shows; ``get_history`` pages through
  every import of the person's, whichever account it went into. Neither shows anyone else's.
- ``start`` and ``resume`` refuse with ``frappe.ValidationError`` when Vandelay has no build for
  this machine,
  the account already has an import under way, or the source is malformed; ``frappe.PermissionError``
  when the account or the import is not the person's own. Neither commits.
- A row under way says how far it is: ``progress`` out of a hundred over the whole import, the
  messages found, read and written, and ``seconds_left`` for the step it is in, which is None
  until that step has a pace to go by. Only a mail server can be counted before it is read: any
  other source finds its messages as its read ends, and is halfway then.
- A row that ended says in ``results`` what became of each kind of item the import wrote, the
  folders, calendars and address books it made included. The message counts are for mail alone,
  and stay at nought for any other source.
- A failed import is queued again by ``retry`` until its ``retries`` reach its ``max_retries``;
  ``retries_left`` says how many of those remain. Resuming it by hand starts the count over.
- ``cancel`` ends an import that is queued or running, and commits so its job sees it. Nobody
  deletes an import from here: a cancelled, failed or completed one stays as a record.
- The archive, the upload with what was extracted from it, and the encrypted provider password
  are deleted by the import itself as it completes, is cancelled, fails with no retries left, or
  its upload is refused. ``expire`` deletes what an import left behind, and what a failed one
  with retries left still holds after a week. ``can_resume`` says whether a failed import can
  still be resumed: one from an upload cannot once its upload is deleted.
- ``run``, ``retry`` and ``expire`` are job entry points: they commit as they go.
"""

from typing import Literal, TypedDict, get_args

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import now_datetime, time_diff_in_seconds

from suite.mail.provider_import.sources import FILE_SOURCES, PROVIDERS, Provider, SourceKind

__all__ = [
    "PROVIDERS",
    "Provider",
    "ProviderImport",
    "ProviderImportPage",
    "ProviderImports",
    "Result",
    "SourceKind",
    "Status",
    "cancel",
    "expire",
    "fetch_tool",
    "get_history",
    "get_imports",
    "is_available",
    "resume",
    "retry",
    "run",
    "start",
]

DOCTYPE = "Provider Import"
RESULT_DOCTYPE = "Provider Import Result"
FIELDS = (
    "name",
    "account",
    "source",
    "provider",
    "email_address",
    "status",
    "stage",
    "failure",
    "file",
    "progress",
    "messages_found",
    "messages_read",
    "messages_written",
    "estimated_end",
    "retries",
    "max_retries",
    "creation",
    "completed_at",
)
RESULT_FIELDS = ("parent", "item", "copied", "skipped", "failed")


Status = Literal["Queued", "In Progress", "Completed", "Failed", "Cancelled"]
Item = Literal[
    "Mailboxes", "Emails", "Calendars", "Calendar events", "Address books", "Contact cards", "Sieve scripts"
]
ITEMS: tuple[Item, ...] = get_args(Item)


class Result(TypedDict):
    """What became of the items of one kind: copied, already in the account, or left behind."""

    type: Item
    copied: int
    skipped: int
    failed: int


class ProviderImport(TypedDict):
    name: str
    account: str
    source: SourceKind
    provider: Provider
    email_address: str
    status: str
    stage: str
    failure: str
    results: list[Result]
    progress: int
    messages_found: int
    messages_read: int
    messages_written: int
    seconds_left: int | None
    retries_left: int
    can_resume: bool
    creation: str
    completed_at: str | None


class ProviderImports(TypedDict):
    is_available: bool
    rows: list[ProviderImport]


class ProviderImportPage(TypedDict):
    items: list[ProviderImport]
    total: int


def is_available() -> bool:
    """Whether this site can import from a provider: Vandelay must have a build for its machine."""

    from suite.mail.provider_import import vandelay

    return vandelay.is_supported()


def fetch_tool() -> None:
    """Fetches Vandelay ahead of the first import, as the app is installed.

    A machine that cannot reach the release now is left alone: the first import fetches it.
    """

    import requests

    from suite.mail.provider_import import vandelay

    if not vandelay.is_supported():
        return
    try:
        vandelay.get_binary()
    except requests.RequestException:
        frappe.log_error(title="Vandelay was not fetched at install")


def get_imports(user: str, account: str) -> list[ProviderImport]:
    """The person's imports into ``account``, newest first."""

    rows = frappe.get_all(DOCTYPE, {"user": user, "account": account}, FIELDS, order_by="creation desc")
    return _shape_all(rows)


def get_history(
    user: str,
    *,
    status: Status | None = None,
    source: SourceKind | None = None,
    start: int = 0,
    page_length: int = 100,
) -> ProviderImportPage:
    """One page of the person's imports into any of their accounts, newest first.

    ``total`` counts every import that matches, not the page. A page holds 500 at most.
    """

    filters = {"user": user}
    if status:
        filters["status"] = status
    if source:
        filters["source"] = source
    rows = frappe.get_all(
        DOCTYPE,
        filters,
        FIELDS,
        order_by="creation desc, name desc",
        offset=max(start, 0),
        limit=max(1, min(page_length, 500)),
    )
    return {"items": _shape_all(rows), "total": frappe.db.count(DOCTYPE, filters)}


def start(
    *,
    user: str,
    account: str,
    source: SourceKind = "IMAP",
    provider: Provider = "Other",
    email_address: str | None = None,
    password: str | None = None,
    host: str | None = None,
    port: int | None = None,
    url: str | None = None,
    file: str | None = None,
) -> ProviderImport:
    """Queues an import of ``source`` into ``account``, one of ``user``'s own.

    A server takes the name and app password to sign in with, and its ``host`` and ``port`` or
    its ``url`` when ``provider`` does not name it. An archive takes ``file``, the address of a
    private file ``user`` uploaded.
    """

    doc = frappe.new_doc(DOCTYPE)
    doc.update({"user": user, "account": account, "source": source, "provider": provider})
    doc.update({"email_address": email_address, "password": password})
    doc.update({"host": host, "port": port, "url": url, "file": file})
    doc.insert(ignore_permissions=True)
    return _shape(doc)


def resume(*, user: str, name: str, password: str | None = None) -> ProviderImport:
    """Queues a failed import again, with a new provider password when one is given.

    A password is required once the kept one is gone. An import from an upload is refused once
    its upload is gone: the person starts a new one.
    """

    from suite.mail.provider_import import transfer

    doc = _own(user, name)
    if doc.status != "Failed":
        frappe.throw(_("Only an import that failed can be resumed."))
    if not is_available():
        frappe.throw(_("Importing from another account is not available on this server."))
    if password and doc.source not in FILE_SOURCES:
        doc.password = password
    elif not transfer.has_source(doc):
        frappe.throw(
            _("Suite no longer has the file. Start a new import and upload it again.")
            if doc.source in FILE_SOURCES
            else _("Enter the app password again: Suite no longer has it.")
        )
    doc.update({"status": "Queued", "retries": 0})
    doc.save(ignore_permissions=True)
    transfer.enqueue(doc.name)
    return _shape(doc)


def cancel(*, user: str, name: str) -> ProviderImport:
    """Ends one of the person's imports that is queued or running.

    Mail already copied into the account stays there.
    """

    from suite.mail.provider_import import transfer

    doc = _own(user, name)
    if doc.status not in transfer.ACTIVE:
        frappe.throw(_("Only an import that is running can be cancelled."))
    transfer.cancel(doc)
    return _shape(doc)


def run(name: str) -> None:
    """Background job: carries out one queued import."""

    from suite.mail.provider_import import transfer

    transfer.run(name)


def retry() -> None:
    """Scheduler job: queues failed imports again while they have retries left."""

    from suite.mail.provider_import import transfer

    if is_available():
        transfer.retry()


def expire() -> None:
    """Scheduler job: fails imports whose job died and forgets sources left behind."""

    from suite.mail.provider_import import transfer

    transfer.expire()


def _own(user: str, name: str) -> Document:
    """An import of ``user``'s; anyone else's answers as one that does not exist."""

    if frappe.db.get_value(DOCTYPE, name, "user") != user:
        frappe.throw(_("This import no longer exists."), frappe.DoesNotExistError)
    return frappe.get_doc(DOCTYPE, name)


def _shape_all(rows: list[frappe._dict]) -> list[ProviderImport]:
    """``rows`` shaped, with the results of them all read at once."""

    results: dict[str, list[frappe._dict]] = {row.name: [] for row in rows}
    if rows:
        filters = {"parenttype": DOCTYPE, "parent": ["in", list(results)]}
        for result in frappe.get_all(RESULT_DOCTYPE, filters, RESULT_FIELDS, order_by="idx"):
            results[result.parent].append(result)
    return [_shape(frappe._dict(row, results=results[row.name])) for row in rows]


def _shape(row: Document | frappe._dict) -> ProviderImport:
    completed_at = row.get("completed_at")
    estimated_end = row.get("estimated_end")
    return ProviderImport(
        name=row.get("name"),
        account=row.get("account"),
        source=row.get("source") or "IMAP",
        provider=row.get("provider"),
        email_address=row.get("email_address") or "",
        status=row.get("status"),
        stage=row.get("stage") or "",
        failure=row.get("failure") or "",
        results=[
            Result(
                type=result.get("item"),
                copied=result.get("copied") or 0,
                skipped=result.get("skipped") or 0,
                failed=result.get("failed") or 0,
            )
            for result in row.get("results") or []
        ],
        progress=int(row.get("progress") or 0),
        messages_found=row.get("messages_found") or 0,
        messages_read=row.get("messages_read") or 0,
        messages_written=row.get("messages_written") or 0,
        seconds_left=max(int(time_diff_in_seconds(estimated_end, now_datetime())), 0)
        if estimated_end
        else None,
        retries_left=max((row.get("max_retries") or 0) - (row.get("retries") or 0), 0)
        if row.get("status") == "Failed"
        else 0,
        can_resume=row.get("status") == "Failed"
        and (row.get("source") not in FILE_SOURCES or bool(row.get("file"))),
        creation=str(row.get("creation")),
        completed_at=str(completed_at) if completed_at else None,
    )
