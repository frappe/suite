"""How an import is started, resumed, cancelled, tried again, and cleared away once it ends."""

import json
import os
from collections.abc import Callable, Iterable, Mapping
from datetime import datetime
from uuid import uuid7

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.query_builder.functions import Max
from frappe.utils import add_days, add_to_date, get_datetime, now_datetime
from redis.exceptions import RedisError

from suite.mail.account_import import holdings, oauth, states, transfer, uploads, vandelay
from suite.mail.account_import.records import ACTIVE, DOCTYPE, NOT_RESUMED, NOT_RETRIED
from suite.mail.account_import.sources import (
    DESK_AUTHENTICATIONS,
    FILE_SOURCES,
    PRESETS,
    Authentication,
    get_source,
)

ARCHIVE_KEPT_DAYS = 7
ROOM_WAIT = 60 * 60
KEPT_FIELDS = ("name", "account", "creation", "status", "failure", "modified", "retries", "max_retries")
TITLE_LENGTH = 140
CLIENT_FIELDS = ("authorization_url", "token_url", "client_id", "scope")
SERVICE_ACCOUNT_KEY = ("client_email", "private_key")


def queue(doc: Document, *, acting_user: str) -> None:
    """Admits a new import, before its row is inserted: names it, makes its upload its own and
    queues its job to run once the row is committed.

    ``acting_user`` is who asks: the importer, or a System Manager inserting the row for them.
    An upload may be either's. Refuses an account that is not the importer's, a machine with no
    Vandelay build, an account with an import under way, an upload Suite cannot use, and a
    server with nothing to sign in with.
    """

    require_free(doc.user, doc.account)
    upload = None
    if doc.source in FILE_SOURCES:
        upload = uploads.find(doc.file, {doc.user, acting_user})
    else:
        require_usable_secret(doc.authentication, doc.password)
    doc.update({"status": "Queued", "stage": "", "failure": "", "retries": 0, "progress": 0})
    doc.name = str(uuid7())
    doc.flags.name_set = doc.flags.queued = True
    if upload:
        uploads.attach(upload, doc.name)
    transfer.enqueue(doc.name)


def require_free(user: str, account: str) -> None:
    """Refuses an import into ``account`` unless it is ``user``'s own, this machine can run one,
    and no other import of the account is under way."""

    from suite.mail.doctype.user_account.user_account import is_jmap_account_belongs_to_user

    if not is_jmap_account_belongs_to_user(account, user):
        frappe.throw(_("You can import only into your own accounts."), frappe.PermissionError)
    require_available()
    require_idle(account)


def fill_source(doc: Document) -> None:
    """Checks the source ``doc`` names and how it signs in there, and writes both back as the
    import will read them, with a title that names it in the desk: an upload has no sign-in name
    to go by, and a long one is cut to fit. Only an OAuth import at a server of one's own keeps
    an OAuth client."""

    if doc.source not in PRESETS:
        doc.provider = "Other"
    source = get_source(
        doc.source,
        doc.provider,
        doc.email_address,
        doc.host,
        doc.port,
        doc.url,
        doc.authentication or "Password",
        doc.act_as,
    )
    doc.update({"email_address": source.login, "host": source.host, "port": source.port})
    doc.update({"url": source.url, "file": doc.file if source.is_file else None})
    doc.update({"authentication": source.authentication, "act_as": source.act_as or None})
    client = oauth.get_client(doc) if source.authentication == "OAuth" else None
    if client and doc.provider == "Other":
        doc.update({field: getattr(client, field) or None for field in CLIENT_FIELDS})
    else:
        doc.update(dict.fromkeys((*CLIENT_FIELDS, "client_secret")))
    kind = f" ({doc.source})"
    room = TITLE_LENGTH - len(kind)
    login = source.login if len(source.login) <= room else f"{source.login[: room - 1]}…"
    doc.title = f"{login}{kind}" if source.login else doc.source
    if source.is_file:
        doc.password = None


def get_requeue_values(*, retries: int) -> dict[str, object]:
    """What queuing a failed import again sets: the last run's failure and log are cleared."""

    return {"status": "Queued", "retries": retries, "failure": "", "log": ""}


def resume(doc: Document, *, password: str | None) -> None:
    """Queues a failed import again, with a new provider password or token when one is given.

    One is required once the kept one is gone. An import whose server address was refused is
    refused, as resuming would read the same address, and so is one from an upload once its
    upload is gone, or that signed in with OAuth or a service account's key once Suite no
    longer holds that: a new one is started.
    """

    if doc.status != "Failed":
        frappe.throw(_("Only an import that failed can be resumed."))
    if doc.failure in NOT_RESUMED:
        frappe.throw(
            _("Suite can't reach that server address. Start a new import with a different server address.")
        )
    require_available()
    require_idle(doc.account)
    replaces_secret = bool(password) and is_secret_entered(doc)
    if not replaces_secret and not holdings.has_source(doc):
        frappe.throw(describe_lost_source(doc))
    if transfer.has_job(doc.name) or not states.move(doc.name, ("Failed",), **get_requeue_values(retries=0)):
        frappe.throw(_("This import is being tried again already."))
    if replaces_secret:
        holdings.keep_secret(doc.name, password)
    transfer.enqueue(doc.name)


def is_secret_entered(row: Document | frappe._dict) -> bool:
    """Whether the import signs in with something a person can enter again: a password or a
    token. An upload, an OAuth sign-in and a key only the desk takes are made anew with a new
    import."""

    return row.source not in FILE_SOURCES and row.authentication not in ("OAuth", *DESK_AUTHENTICATIONS)


def describe_lost_source(doc: Document) -> str:
    if doc.source in FILE_SOURCES:
        return _("Suite no longer has the file. Start a new import and upload it again.")
    if doc.authentication == "OAuth":
        return _("Suite is no longer signed in there. Start a new import and sign in again.")
    if doc.authentication == "Access Token":
        return _("Enter an access token again: Suite no longer has it.")
    if doc.authentication == "Service Account":
        return _("Suite no longer has the service account key. Ask your administrator to import again.")
    return _("Enter the app password again: Suite no longer has it.")


def require_usable_secret(authentication: Authentication, secret: str | None) -> None:
    """Refuses a server import with nothing to sign in with, and a service account key that is
    not one: Vandelay would only say so once the import had started."""

    if authentication == "Service Account":
        try:
            key = json.loads(secret or "")
        except ValueError:
            key = None
        is_key = isinstance(key, dict) and key.get("type") == "service_account"
        if not (is_key and all(isinstance(key.get(part), str) for part in SERVICE_ACCOUNT_KEY)):
            frappe.throw(_("Enter the JSON key of a Google service account."))
    elif not secret:
        frappe.throw(
            {
                "OAuth": _("Sign in to the account you are importing."),
                "Access Token": _("Enter an access token for the account you are importing."),
            }.get(authentication, _("Enter the app password of the account you are importing."))
        )


def cancel(doc: Document) -> None:
    """Ends an import that is queued or running, and commits so its job sees it.

    A queued import has no job running it: what it held is deleted now, and its job is taken out
    of the queue, so the account is free for the next import at once. A running one's job stops
    within seconds and deletes what it held. A queue that cannot be reached is logged, not
    raised: the cancel is committed by then, and a job that runs later finds its import ended.
    """

    ended = {"stage": "", "failure": "", "completed_at": now_datetime(), "estimated_end": None}
    if states.move(doc.name, ("Queued",), status="Cancelled", **ended):
        holdings.forget_source(doc.name)
    elif not states.move(doc.name, ("In Progress",), status="Cancelled", **ended):
        frappe.throw(_("Only an import that is running can be cancelled."))
    doc.reload()
    states.record(doc)
    try:
        transfer.drop_job(doc.name)
    except RedisError:
        frappe.log_error(title=f"Account import {doc.name} could not leave the queue")


def retry() -> None:
    """Queues again every failed import that has retries left, one at a time.

    Only the newest import of an account is retried, only while its source is kept, only when no
    job of it is still queued or running, and only while no other import of the account is under
    way or stopping. One that failed for want of room on the disk waits ``ROOM_WAIT`` seconds
    first, so a full disk does not spend its retries in minutes. A refused sign-in, server address
    or upload is never retried, nor an import whose source has been kept longer than a week.
    """

    room_wait = add_to_date(now_datetime(), seconds=-ROOM_WAIT)
    filters = {"status": "Failed", "modified": [">=", add_days(now_datetime(), -ARCHIVE_KEPT_DAYS)]}
    failed = frappe.get_all(DOCTYPE, filters, KEPT_FIELDS)
    newest = get_newest(row.account for row in failed)
    due = [
        row.name
        for row in failed
        if (row.failure != "No Room" or row.modified < room_wait) and awaits_retry(row, newest)
    ]
    each(due, retry_one, "retry")


def retry_one(name: str) -> None:
    doc = frappe.get_doc(DOCTYPE, name)
    if not holdings.has_source(doc) or transfer.has_job(name):
        return
    if not is_idle(doc.account) or is_stopping(doc.account):
        return
    if states.move(name, ("Failed",), **get_requeue_values(retries=doc.retries + 1)):
        transfer.enqueue(name)
        doc.status = "Queued"
        states.record(doc)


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
    states.finish(frappe.get_doc(DOCTYPE, name), states.Outcome(failure="Timed Out"))


def forget_leftover(name: str) -> None:
    """Forgets what import ``name`` holds, unless its row, read again under a lock, says it is
    kept after all: the person may have resumed it since it was listed."""

    row = frappe.db.get_value(DOCTYPE, name, KEPT_FIELDS, as_dict=True, for_update=True)
    if not (row and is_kept(row, get_newest([row.account]))):
        holdings.forget_source(name)


def is_kept(row: frappe._dict, newest: Mapping[str, datetime]) -> bool:
    """Whether an import will read its source again: it is under way, or ``retry`` will queue it."""

    return row.status in ACTIVE or awaits_retry(row, newest)


def get_retries_left(row: frappe._dict | Document, newest: Mapping[str, datetime]) -> int:
    """How many more times ``retry`` will queue the import: none once it would not be retried."""

    if not (awaits_retry(row, newest) and holdings.has_source(row)):
        return 0
    return row.max_retries - row.retries


def can_resume(row: frappe._dict | Document) -> bool:
    """Whether ``resume`` takes a failed import: not one whose server address was refused, and one
    from an upload, an OAuth sign-in or a service account's key only while that is kept, as a
    password or token can be entered again."""

    return (
        row.status == "Failed"
        and row.failure not in NOT_RESUMED
        and (is_secret_entered(row) or holdings.has_source(row))
    )


def get_newest(accounts: Iterable[str]) -> dict[str, datetime]:
    """When the newest import of each of ``accounts`` was made, read in one query."""

    accounts = list(set(accounts))
    if not accounts:
        return {}
    table = frappe.qb.DocType(DOCTYPE)
    query = frappe.qb.from_(table).select(table.account, Max(table.creation)).groupby(table.account)
    rows = query.where(table.account.isin(accounts)).run()
    return {account: get_datetime(newest) for account, newest in rows}


def awaits_retry(row: frappe._dict | Document, newest: Mapping[str, datetime]) -> bool:
    """Whether ``retry`` will queue a failed import again: it failed within the week, for any
    reason but a refused sign-in, server address or upload, with retries left, and no newer
    import of its account has started since: ``newest`` says when each account's newest import
    was made. ``retry`` also needs the source still held.

    A refused sign-in is not tried again with the same password, which could lock the account at
    the provider: the person enters it again."""

    abandoned = add_days(now_datetime(), -ARCHIVE_KEPT_DAYS)
    return (
        row.status == "Failed"
        and row.failure not in NOT_RETRIED
        and row.retries < row.max_retries
        and get_datetime(row.modified) >= abandoned
        and get_datetime(row.creation) >= newest[row.account]
    )


def get_leftovers() -> set[str]:
    """Imports that hold a source they will not read again, by their row or by their directory."""

    held = frappe.get_all(
        DOCTYPE,
        filters={"status": ["not in", ACTIVE]},
        or_filters={"password": ["is", "set"], "client_secret": ["is", "set"], "file": ["is", "set"]},
        fields=KEPT_FIELDS,
    )
    root = frappe.get_site_path("private", "account_imports")
    names = os.listdir(root) if os.path.isdir(root) else []
    rows = [*held, *frappe.get_all(DOCTYPE, {"name": ["in", names]}, KEPT_FIELDS)] if names else held
    newest = get_newest(row.account for row in rows)
    leftovers = {row.name for row in rows if not is_kept(row, newest)}
    return leftovers | (set(names) - {row.name for row in rows})


def each(names: Iterable[str], step: Callable[[str], object], doing: str) -> None:
    """Runs ``step`` on each name in a transaction of its own: one that fails is rolled back and
    logged, and the rest carry on."""

    for name in names:
        try:
            step(name)
            frappe.db.commit()
        except Exception:
            frappe.db.rollback()
            frappe.log_error(title=f"Account import could not {doing} {name}")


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
    under_way = {"account": account, "status": ["in", ACTIVE]}
    return not frappe.db.get_value(DOCTYPE, under_way, "name", for_update=True)


def is_stopping(account: str) -> bool:
    """Whether an import of the account that has ended still has a job running: a cancelled
    one's step stops within seconds of the cancel, and may write until then. A job still in the
    queue writes nothing: it finds its import ended and stops."""

    recent = add_to_date(now_datetime(), seconds=-(transfer.TIMEOUT + transfer.JOB_GRACE))
    ended = {"account": account, "status": ["not in", ACTIVE], "modified": [">=", recent]}
    return any(transfer.is_job_running(name) for name in frappe.get_all(DOCTYPE, ended, pluck="name"))
