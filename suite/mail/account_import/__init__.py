"""Copies a person's mail, calendars, contacts or filters from elsewhere straight into one of
their accounts.

One import reads one source: a mail server over IMAP, a calendar or contacts server over CalDAV
or CardDAV, a filter server over ManageSieve, or an archive the person uploads, either a Maildir
folder or a Google Takeout. A Suite export is laid out as a Takeout, and the filters it carries
are copied too, each turned off. For a server the person signs in one of the ways it takes: with
the name they sign in with and an app password, which at a mail or filter server of their own may
be a master user's that acts as the mailbox; with OAuth, in a browser window at the provider; or
with an access token they hold. A Google Workspace mailbox can also be read with a service
account's key, which reads any mailbox of its domain: only a System Manager starts such an
import, from the desk, and ``start`` refuses one with ``frappe.PermissionError``. A
background job reads the source into an archive on this server, then writes that into the Suite
account through that person's own sign-in: no admin of either side need take part, and no
whitelisted method answers the provider password, token or key, not even to a System Manager.
Items already in the account are skipped, so an import that failed part-way is resumed, never
started over. ADR 0002 records why Vandelay does the reading and writing.

- An import is a ``Account Import`` row. ``start`` queues one for the person; a System Manager
  can insert one for anyone from the desk, and ``queue`` admits that row with the same checks.
- ``get_imports`` answers what one account's import screen shows, with the kinds of source a
  person can choose from, the ways to sign in to each, and where an OAuth client of their own
  must send people back; ``get_history`` pages through every import of the person's, whichever
  account it went into. Neither shows anyone else's.
- An OAuth import starts in two calls: ``sign_in`` checks the import and answers where to send
  the person to sign in, and ``finish_sign_in`` starts it once their provider sends them back,
  keeping the sign-in the provider handed over. A provider Suite names is signed in to through
  this site's own OAuth client, entered in Mail Settings, and says itself whose account it is;
  a server of one's own through a client the person enters. ``finish_sign_in`` raises
  ``oauth.Refused`` when the provider turns the sign-in down and ``oauth.Unreachable`` when it
  cannot be asked; ``abandon_sign_in`` forgets one the person did not finish.
- An archive arrives in chunks: ``open_upload`` opens an upload of a declared size and
  ``receive_upload`` writes each chunk in order, taking the last chunk sent again as received;
  ``start`` then takes the upload's id. A person holds one upload no import was started from:
  opening another deletes it. Both refuse with
  ``frappe.ValidationError`` a type Suite does not extract, a size over 5 GB, a chunk out of
  order, and a disk that would be left with less than 2 GB free; ``receive_upload`` refuses
  with ``frappe.DoesNotExistError`` an upload that is not the person's or is in an import.
- ``start`` and ``resume`` refuse with ``frappe.ValidationError`` when Vandelay has no build for
  this machine, the account already has an import queued, running or still stopping, or the
  source is malformed; ``frappe.PermissionError`` when the account is not the person's own and
  ``frappe.DoesNotExistError`` when the import is not. Each locks the account's ``JMAP Account``
  row before it looks for an import under way, so two at once cannot both find the account idle.
  Neither commits.
- A row under way says how far it is: ``progress`` out of a hundred over the whole import, the
  messages found, read and written, and ``seconds_left`` for the step it is in, which is None
  until that step has a pace to go by. Only a mail server can be counted before it is read: any
  other source finds its messages as its read ends, and is halfway then.
- A row that ended says in ``results`` what became of each kind of item the import wrote, the
  folders, calendars and address books it made included. The message counts are for mail alone,
  and stay at nought for any other source.
- A failed import is queued again by ``retry`` until its ``retries`` reach its ``max_retries``;
  ``retries_left`` says how many of those remain, and is nought for an import ``retry`` will
  not queue again: one whose upload was refused, whose source is gone, that failed over a week
  ago, that a newer import of its account came after, whose server address was refused, or
  whose sign-in was refused: that one is never tried again with the same password, which could
  lock the account at the provider, and asks for it, or the token, again. An OAuth sign-in or
  a service account's key that was refused is not asked for again: a new import is started. Resuming an
  import by hand starts the count over. ``is_upload`` says whether the import reads an uploaded archive rather than a server.
  An import that failed as ``No Room``, the disk too full to extract its upload or to hold its
  archive, is retried an hour later at the soonest.
- The person is emailed when an import completes, or fails with no retry to follow, with a link
  to where they see what it brought. A failure Suite will try again, and a cancelled import, send
  nothing.
- ``cancel`` ends an import that is queued or running, and commits so its job sees it. A
  cancelled import stays cancelled whatever its job was doing. A person does not delete an
  import: a cancelled, failed or completed one stays as a record, until ``forget_account`` or
  ``forget_user`` deletes every import into an account, or of a person, as they are deleted. A
  job whose import is deleted stops as a cancelled one does, once the deletion is committed.
- The archive, the upload with what was extracted from it, and the encrypted provider password
  are deleted as the import completes, is cancelled, fails with no retries left, or its upload
  is refused. ``expire`` deletes what an import left behind, what a failed one with retries left
  still holds after a week or once a newer import of its account has started, and an upload no
  import was started from after a day.
  ``can_resume`` says whether a failed import can still be resumed: one from an upload cannot
  once its upload is deleted, nor one whose server address was refused.
- How a server import failed is one ``failure``: ``Provider Refused`` when the server refused
  the sign-in; ``Unreachable`` when Suite could not reach it, its name did not resolve, or the
  connection failed, which ``retry`` tries again with the password kept; and ``Address Refused``
  when the server is looked up again before a run reads it and its name has come to resolve off
  the public internet. A calendar or contacts read reaches the network only through a proxy that
  connects to public addresses alone, and a redirect into Suite's own network fails it as
  ``Unreachable``: the proxy refuses it as it refuses a name that does not resolve.
- ``run``, ``retry`` and ``expire`` are job entry points: they commit as they go, each import on
  its own.
"""

from collections.abc import Mapping
from datetime import datetime
from typing import Literal, TypedDict

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import now_datetime, time_diff_in_seconds

from suite.mail.account_import.records import DOCTYPE, RESULT_DOCTYPE, Failure, Result, Stage, Status
from suite.mail.account_import.sources import (
    FILE_SOURCES,
    Authentication,
    Provider,
    SourceKind,
    SourceOption,
)

__all__ = [
    "AccountImport",
    "AccountImportPage",
    "AccountImports",
    "Authentication",
    "Provider",
    "SignIn",
    "SourceKind",
    "Status",
    "Upload",
    "abandon_sign_in",
    "cancel",
    "expire",
    "fetch_tool",
    "fill_source",
    "finish_sign_in",
    "forget_account",
    "forget_source",
    "forget_user",
    "get_history",
    "get_imports",
    "open_upload",
    "queue",
    "receive_upload",
    "resume",
    "retry",
    "run",
    "sign_in",
    "start",
]

FIELDS = (
    "name",
    "account",
    "source",
    "provider",
    "authentication",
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
    "modified",
    "completed_at",
    "password",
)
RESULT_FIELDS = ("parent", "item", "copied", "skipped", "failed")
OAUTH_CLIENT_FIELDS = ("authorization_url", "token_url", "client_id", "client_secret", "scope")
MAX_PAGE_LENGTH = 500


class AccountImport(TypedDict):
    name: str
    account: str
    source: SourceKind
    provider: Provider
    authentication: Authentication
    email_address: str
    status: Status
    stage: Stage | Literal[""]
    failure: Failure | Literal[""]
    results: list[Result]
    progress: int
    messages_found: int
    messages_read: int
    messages_written: int
    seconds_left: int | None
    retries_left: int
    can_resume: bool
    is_upload: bool
    creation: str
    completed_at: str | None


class AccountImports(TypedDict):
    is_available: bool
    sources: list[SourceOption]
    redirect_uri: str
    rows: list[AccountImport]


class AccountImportPage(TypedDict):
    items: list[AccountImport]
    total: int


class SignIn(TypedDict):
    """Where to send a person to sign in at the source of the import they asked for."""

    authorize_url: str


class Upload(TypedDict):
    """An upload session, and how many of its bytes Suite holds."""

    upload_id: str
    received: int


def fetch_tool() -> None:
    """Fetches Vandelay ahead of the first import, as the app is installed.

    Nothing here fails the install: a fetch that fails for any reason is logged, and the first
    import fetches it again, failing loudly then.
    """

    from suite.mail.account_import import vandelay

    if not vandelay.is_supported():
        return
    try:
        vandelay.get_binary()
    except Exception:
        frappe.log_error(title="Vandelay was not fetched at install")


def get_imports(user: str, account: str) -> AccountImports:
    """The person's imports into ``account``, newest first, with what they can import from."""

    from suite.mail.account_import import oauth, sources, vandelay

    rows = frappe.get_all(DOCTYPE, {"user": user, "account": account}, FIELDS, order_by="creation desc")
    return {
        "is_available": vandelay.is_supported(),
        "sources": sources.get_options(oauth.get_site_providers()),
        "redirect_uri": oauth.get_redirect_uri(),
        "rows": _shape_all(rows),
    }


def get_history(
    user: str,
    *,
    status: Status | None = None,
    source: SourceKind | None = None,
    start: int = 0,
    page_length: int = 100,
) -> AccountImportPage:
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
        limit=max(1, min(page_length, MAX_PAGE_LENGTH)),
    )
    return {"items": _shape_all(rows), "total": frappe.db.count(DOCTYPE, filters)}


def open_upload(user: str, *, filename: str, size: int) -> Upload:
    """Opens an upload of an archive of ``size`` bytes for ``user`` to import from."""

    from suite.mail.account_import import uploads

    return {"upload_id": uploads.open_session(user, filename, size), "received": 0}


def receive_upload(user: str, *, upload_id: str, offset: int, chunk: bytes) -> Upload:
    """Writes one chunk of ``user``'s upload at ``offset``."""

    from suite.mail.account_import import uploads

    return {"upload_id": upload_id, "received": uploads.receive(user, upload_id, offset, chunk)}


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
    upload_id: str | None = None,
    authentication: Authentication = "Password",
    act_as: str | None = None,
    oauth_client: Mapping[str, str | None] | None = None,
) -> AccountImport:
    """Queues an import of ``source`` into ``account``, one of ``user``'s own.

    A server takes the name to sign in with and, as ``password``, what ``authentication`` signs
    in with: the app password, an access token, or the refresh token of an OAuth sign-in, with
    the ``oauth_client`` it was made through when the person entered one. A service account's
    key is taken only on the desk. A password that is not the mailbox's own takes the mailbox as ``act_as``. A server
    ``provider`` does not name takes its ``host`` and ``port`` or its ``url``. An archive takes
    ``upload_id``, of an upload ``user`` finished.
    """

    from suite.mail.account_import import sources, uploads

    if authentication in sources.DESK_AUTHENTICATIONS:
        frappe.throw(
            _("Only a System Manager can import with a service account key, from the desk."),
            frappe.PermissionError,
        )
    doc = frappe.new_doc(DOCTYPE)
    doc.update({"user": user, "account": account, "source": source, "provider": provider})
    doc.update({"email_address": email_address, "password": password})
    doc.update({"authentication": authentication, "act_as": act_as})
    doc.update({"host": host, "port": port, "url": url})
    doc.update({field: (oauth_client or {}).get(field) for field in OAUTH_CLIENT_FIELDS})
    doc.file = uploads.get_url(upload_id) if upload_id else None
    queue(doc, acting_user=user)
    doc.insert(ignore_permissions=True)
    return _shape_one(doc)


def sign_in(
    *,
    user: str,
    account: str,
    source: SourceKind = "IMAP",
    provider: Provider = "Other",
    email_address: str | None = None,
    host: str | None = None,
    port: int | None = None,
    url: str | None = None,
    authorization_url: str | None = None,
    token_url: str | None = None,
    client_id: str | None = None,
    client_secret: str | None = None,
    scope: str | None = None,
) -> SignIn:
    """Where to send ``user`` to sign in with OAuth at the source of an import into ``account``.

    The import is checked as ``start`` checks one, and starts in ``finish_sign_in``, once the
    provider sends the person back. A provider Suite names takes nothing more: it says whose
    account it is. A server of one's own takes the sign-in name and the OAuth client.
    """

    from suite.mail.account_import import lifecycle, oauth, sources

    if source in FILE_SOURCES:
        frappe.throw(_("An uploaded archive needs no sign-in."))
    lifecycle.require_free(user, account)
    provider = provider if source in sources.PRESETS else "Other"
    if provider == "Other":
        sources.get_source(source, provider, email_address, host, port, url, "OAuth")
    pending = {"account": account, "source": source, "provider": provider}
    pending.update({"email_address": email_address, "host": host, "port": port, "url": url})
    pending.update({"authorization_url": authorization_url, "token_url": token_url})
    pending.update({"client_id": client_id, "client_secret": client_secret, "scope": scope})
    client = oauth.get_client(pending, client_secret or "")
    return {"authorize_url": oauth.begin(user, client, pending)}


def finish_sign_in(*, user: str, state: str | None, code: str) -> AccountImport:
    """Starts the import ``user`` signed in for, with the ``code`` their provider sent back.

    Refuses with ``frappe.ValidationError`` a sign-in ``user`` did not start here, or started
    over ten minutes ago, and whatever ``start`` refuses. The person's open windows are told of
    the import once it is committed: it was started from another window than the one they
    import from, which would otherwise learn of it only as its job runs.
    """

    from suite.mail.account_import import oauth, states

    pending, token = oauth.redeem(oauth.take(user, state), code)
    started = start(
        user=user,
        account=pending["account"],
        source=pending["source"],
        provider=pending["provider"],
        email_address=pending["email_address"],
        password=token.refresh_token,
        host=pending["host"],
        port=pending["port"],
        url=pending["url"],
        authentication="OAuth",
        oauth_client=pending,
    )
    told = {"name": started["name"], "status": started["status"]}
    frappe.publish_realtime(states.EVENT, told, user=user, after_commit=True)
    return started


def abandon_sign_in(*, user: str, state: str | None) -> None:
    """Forgets a sign-in ``user`` began and did not finish at their provider."""

    from suite.mail.account_import import oauth

    oauth.take(user, state)


def queue(doc: Document, *, acting_user: str) -> None:
    """Admits a new ``Account Import`` row before it is inserted, for ``acting_user``.

    The desk's insert of a row calls this with whoever inserts it; ``start`` with the person.
    """

    from suite.mail.account_import import lifecycle

    lifecycle.queue(doc, acting_user=acting_user)


def fill_source(doc: Document) -> None:
    """Checks the source a ``Account Import`` row names, as its controller validates it, and
    writes it back as the import reads it: the server a named provider keeps, the sign-in name
    trimmed, and no password for an upload.

    Refuses with ``frappe.ValidationError`` a malformed source and a server that is not on the
    public internet.
    """

    from suite.mail.account_import import lifecycle

    lifecycle.fill_source(doc)


def forget_source(name: str) -> None:
    """Deletes what import ``name`` holds: its archive, its upload and its provider password."""

    from suite.mail.account_import import holdings

    holdings.forget_source(name)


def forget_account(account: str) -> None:
    """Deletes every import into ``account``, with what each holds, as the account is deleted."""

    _delete({"account": account})


def forget_user(user: str) -> None:
    """Deletes every import of ``user``'s, with what each holds, as the person is deleted."""

    _delete({"user": user})


def resume(*, user: str, name: str, password: str | None = None) -> AccountImport:
    """Queues a failed import again, with a new provider password or token when one is given.

    One is required once the kept one is gone. An import from an upload, an OAuth sign-in or a
    service account's key is refused once that is gone: a new one is started.
    """

    from suite.mail.account_import import lifecycle

    lifecycle.resume(_own(user, name), password=password)
    return _shape_one(frappe.get_doc(DOCTYPE, name))


def cancel(*, user: str, name: str) -> AccountImport:
    """Ends one of the person's imports that is queued or running.

    Mail already copied into the account stays there.
    """

    from suite.mail.account_import import lifecycle

    doc = _own(user, name)
    lifecycle.cancel(doc)
    return _shape_one(doc)


def run(name: str) -> None:
    """Background job: carries out one queued import."""

    from suite.mail.account_import import transfer

    transfer.run(name)


def retry() -> None:
    """Scheduler job: queues failed imports again while they have retries left."""

    from suite.mail.account_import import lifecycle, vandelay

    if vandelay.is_supported():
        lifecycle.retry()


def expire() -> None:
    """Scheduler job: fails imports whose job died and deletes sources and uploads left behind."""

    from suite.mail.account_import import lifecycle

    lifecycle.expire()


def _delete(filters: dict[str, str]) -> None:
    for name in frappe.get_all(DOCTYPE, filters, pluck="name"):
        frappe.delete_doc(DOCTYPE, name, ignore_permissions=True, force=True, delete_permanently=True)


def _own(user: str, name: str) -> Document:
    """An import of ``user``'s; anyone else's answers as one that does not exist."""

    if frappe.db.get_value(DOCTYPE, name, "user") != user:
        frappe.throw(_("This import no longer exists."), frappe.DoesNotExistError)
    return frappe.get_doc(DOCTYPE, name)


def _shape_all(rows: list[frappe._dict]) -> list[AccountImport]:
    """``rows`` shaped, with their results and their accounts' newest imports read at once."""

    from suite.mail.account_import import lifecycle

    results: dict[str, list[frappe._dict]] = {row.name: [] for row in rows}
    if rows:
        filters = {"parenttype": DOCTYPE, "parent": ["in", list(results)]}
        for result in frappe.get_all(RESULT_DOCTYPE, filters, RESULT_FIELDS, order_by="idx"):
            results[result.parent].append(result)
    newest = lifecycle.get_newest(row.account for row in rows)
    return [_shape(frappe._dict(row, results=results[row.name]), newest) for row in rows]


def _shape_one(doc: Document) -> AccountImport:
    from suite.mail.account_import import lifecycle

    return _shape(doc, lifecycle.get_newest([doc.account]))


def _shape(row: Document | frappe._dict, newest: Mapping[str, datetime]) -> AccountImport:
    from suite.mail.account_import import lifecycle

    completed_at = row.get("completed_at")
    estimated_end = row.get("estimated_end")
    return AccountImport(
        name=row.get("name"),
        account=row.get("account"),
        source=row.get("source"),
        provider=row.get("provider"),
        authentication=row.get("authentication") or "Password",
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
        retries_left=lifecycle.get_retries_left(row, newest),
        can_resume=lifecycle.can_resume(row),
        is_upload=row.get("source") in FILE_SOURCES,
        creation=str(row.get("creation")),
        completed_at=str(completed_at) if completed_at else None,
    )
