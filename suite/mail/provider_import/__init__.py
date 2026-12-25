"""Copies a person's mail from another provider straight into one of their accounts.

The person gives the email address and an app password of the account at the provider. A
background job reads its folders and messages over IMAP into an archive on this server, then
writes them into the Suite account through that person's own sign-in: no admin of either side
takes part. Messages already in the account are skipped, so an import that failed part-way is
resumed, never started over.

- ``start`` and ``resume`` refuse with ``frappe.ValidationError`` when Vandelay has no build for
  this machine,
  the account already has an import under way, or the source is malformed; ``frappe.PermissionError``
  when the account or the import is not the person's own. Neither commits.
- A row under way says how far it is: ``progress`` out of a hundred over the whole import, the
  messages found, read and written, and ``seconds_left`` for the step it is in, which is None
  until that step has a pace to go by.
- A failed import is queued again by ``retry`` until its ``retries`` reach its ``max_retries``;
  ``retries_left`` says how many of those remain. Resuming it by hand starts the count over.
- ``cancel`` ends an import that is queued or running, and commits so its job sees it. Nobody
  deletes an import from here: a cancelled, failed or completed one stays as a record.
- The archive and the encrypted provider password are deleted by the import itself as it
  completes, is cancelled, or fails with no retries left. ``expire`` deletes what an import
  left behind, and what a failed one with retries left still holds after a week.
- ``run``, ``retry`` and ``expire`` are job entry points: they commit as they go.
"""

from typing import TypedDict

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import now_datetime, time_diff_in_seconds

from suite.mail.provider_import.sources import PROVIDERS, Provider

__all__ = [
    "PROVIDERS",
    "Provider",
    "ProviderImport",
    "ProviderImports",
    "cancel",
    "expire",
    "fetch_tool",
    "get_imports",
    "is_available",
    "resume",
    "retry",
    "run",
    "start",
]

DOCTYPE = "Mail Provider Import"
FIELDS = (
    "name",
    "account",
    "provider",
    "email_address",
    "status",
    "stage",
    "failure",
    "folders_created",
    "messages_copied",
    "messages_skipped",
    "messages_failed",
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


class ProviderImport(TypedDict):
    name: str
    account: str
    provider: Provider
    email_address: str
    status: str
    stage: str
    failure: str
    folders_created: int
    messages_copied: int
    messages_skipped: int
    messages_failed: int
    progress: int
    messages_found: int
    messages_read: int
    messages_written: int
    seconds_left: int | None
    retries_left: int
    creation: str
    completed_at: str | None


class ProviderImports(TypedDict):
    is_available: bool
    rows: list[ProviderImport]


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
    return [_shape(row) for row in rows]


def start(
    *,
    user: str,
    account: str,
    provider: Provider,
    email_address: str,
    password: str,
    host: str | None = None,
    port: int | None = None,
) -> ProviderImport:
    """Queues an import of the provider account into ``account``, one of ``user``'s own."""

    from suite.mail.doctype.user_account.user_account import is_jmap_account_belongs_to_user
    from suite.mail.provider_import import transfer

    if not is_jmap_account_belongs_to_user(account, user):
        frappe.throw(_("You can only import into one of your own accounts."), frappe.PermissionError)
    if not is_available():
        frappe.throw(_("Importing from another account is not available on this server."))
    if frappe.db.exists(DOCTYPE, {"account": account, "status": ["in", transfer.ACTIVE]}):
        frappe.throw(_("This account already has an import under way. Wait for it to finish."))
    if not password:
        frappe.throw(_("Enter the app password of the account you are importing."))

    doc = frappe.new_doc(DOCTYPE)
    doc.update({"user": user, "account": account, "provider": provider, "email_address": email_address})
    doc.update({"host": host, "port": port, "password": password, "status": "Queued"})
    doc.insert(ignore_permissions=True)
    transfer.enqueue(doc.name)
    return _shape(doc)


def resume(*, user: str, name: str, password: str | None = None) -> ProviderImport:
    """Queues a failed import again, with a new provider password when one is given.

    A password is required once the kept one is gone.
    """

    from suite.mail.provider_import import transfer

    doc = _own(user, name)
    if doc.status != "Failed":
        frappe.throw(_("Only an import that failed can be resumed."))
    if not is_available():
        frappe.throw(_("Importing from another account is not available on this server."))
    if password:
        doc.password = password
    elif not doc.get_password("password", raise_exception=False):
        frappe.throw(_("Enter the app password again: Suite no longer has it."))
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


def _shape(row: Document | frappe._dict) -> ProviderImport:
    completed_at = row.get("completed_at")
    estimated_end = row.get("estimated_end")
    return ProviderImport(
        name=row.get("name"),
        account=row.get("account"),
        provider=row.get("provider"),
        email_address=row.get("email_address"),
        status=row.get("status"),
        stage=row.get("stage") or "",
        failure=row.get("failure") or "",
        folders_created=row.get("folders_created") or 0,
        messages_copied=row.get("messages_copied") or 0,
        messages_skipped=row.get("messages_skipped") or 0,
        messages_failed=row.get("messages_failed") or 0,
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
        creation=str(row.get("creation")),
        completed_at=str(completed_at) if completed_at else None,
    )
