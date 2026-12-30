"""The work of one account import's job: read from the source, write into the account, and say
how far it is while it runs."""

import contextlib
import os
import sqlite3
import subprocess
import time
from collections.abc import Callable
from datetime import datetime

import frappe
from frappe.model.document import Document
from frappe.utils import add_to_date, cint, now_datetime

from suite.mail.account_import import archives, disk, filters, oauth, uploads, vandelay
from suite.mail.account_import.holdings import forget_source, get_directory, keep_secret
from suite.mail.account_import.records import DOCTYPE, ITEMS, Result
from suite.mail.account_import.sources import (
    FILE_SOURCES,
    LookupFailedError,
    PrivateAddressError,
    Source,
    require_public,
)
from suite.mail.account_import.states import Outcome, finish, move, record

TIMEOUT = 6 * 60 * 60
JOB_GRACE = 5 * 60
ENDED = (vandelay.ExitStatus.OK, vandelay.ExitStatus.PARTIAL)
HALFWAY = 50
ALMOST_DONE = 99
KEY_FILE = "service-account.json"
TOKEN_MARGIN = 5 * 60
MIN_TOKEN_LIFE = 60
MARK_DRAFTS = """
    UPDATE emails SET keywords = json_insert(keywords, '$[#]', '$draft')
    WHERE EXISTS (
        SELECT 1 FROM json_each(emails.mailbox_ids) AS box
        JOIN mailboxes ON mailboxes.id = box.value
        WHERE mailboxes.role = 'drafts'
    )
    AND NOT EXISTS (SELECT 1 FROM json_each(emails.keywords) WHERE value = '$draft')
"""


class Cancelled(Exception):
    """The import was cancelled, or deleted, while it ran."""


class SignIn:
    """What an import's steps sign in with at its source.

    An OAuth import keeps a refresh token and swaps it for an access token before each step:
    Vandelay signs in with the token it is started with and never renews it, so a step that
    outlasts its token is refused, and is run again with a new one. A token is taken to last a
    minute at the least, however short the provider says its life is: one refused as soon as it
    is used was refused for itself, and is not asked for again.
    """

    def __init__(self, doc: Document) -> None:
        self.doc = doc
        self.expires_at: float | None = None

    def get_secret(self) -> str:
        """The password or token to start a step with: for OAuth a new access token, and nothing
        for a service account, whose key Vandelay reads from its file.

        Raises ``oauth.Refused`` when the provider no longer takes the sign-in, or this site no
        longer holds the client it was made through, and ``oauth.Unreachable`` when the provider
        could not be asked. A refresh token the provider replaces is kept in place of the old.
        """

        if self.doc.authentication == "Service Account":
            return ""
        held = self.doc.get_password("password", raise_exception=False) or ""
        if self.doc.authentication != "OAuth":
            return held
        secret = self.doc.get_password("client_secret", raise_exception=False) or ""
        try:
            client = oauth.get_client(self.doc, secret, is_kept=True)
        except frappe.ValidationError as refusal:
            raise oauth.Refused(str(refusal)) from refusal
        token = oauth.refresh(client, held)
        if token.refresh_token and token.refresh_token != held:
            keep_secret(self.doc.name, token.refresh_token)
            frappe.db.commit()
        self.expires_at = time.monotonic() + max(token.lifetime - TOKEN_MARGIN, MIN_TOKEN_LIFE)
        return token.access_token

    @property
    def has_expired(self) -> bool:
        """Whether the access token last handed out has run out, or is about to."""

        return self.expires_at is not None and time.monotonic() >= self.expires_at


def get_job_id(name: str) -> str:
    return f"account_import::{name}"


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
        "suite.mail.account_import.run",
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
    except disk.NoRoomError as refusal:
        outcome = Outcome(failure="No Room", log=str(refusal))
    except archives.UploadRefusedError as refusal:
        outcome = Outcome(failure="File Refused", log=str(refusal))
    except LookupFailedError as failure:
        outcome = Outcome(failure="Unreachable", log=f"the server name {failure} did not resolve")
    except PrivateAddressError as refusal:
        outcome = Outcome(failure="Address Refused", log=f"{refusal} resolves off the public internet")
    except oauth.Refused as refusal:
        outcome = Outcome(failure="Provider Refused", log=str(refusal))
    except oauth.Unreachable as failure:
        outcome = Outcome(failure="Unreachable", log=str(failure))
    except Exception:
        frappe.db.rollback()
        frappe.log_error(title="Mail account import failed", reference_doctype=DOCTYPE, reference_name=name)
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
        return Outcome(
            failure="Provider Refused" if read.is_sign_in_refused else "Unreachable", log=read.output
        )
    if read.status not in ENDED:
        return get_failure(directory, read)

    if source.kind == "Takeout":
        mark_drafts(path)
    written = write_into_account(doc, source, path, deadline)
    if written.status not in ENDED:
        return get_failure(directory, written)
    copied = filters.copy_scripts(doc.account, source.path) if source.kind == "Takeout" else None
    refused = "\n".join(copied.failed) if copied else ""
    partial = vandelay.ExitStatus.PARTIAL in (read.status, written.status) or bool(refused)
    return Outcome(
        failure="Incomplete" if partial else None,
        results=get_results(read, written) + ((copied.result,) if copied else ()),
        log="\n".join(filter(None, (read.output, written.output, refused))) if partial else "",
    )


def prepare_source(doc: Document, directory: str, deadline: float) -> Source:
    """What the import reads. An upload is extracted first, unless an earlier run already did."""

    if doc.source not in FILE_SOURCES:
        return Source(
            doc.source,
            doc.email_address,
            doc.host or "",
            doc.port or 0,
            doc.url or "",
            authentication=doc.authentication,
            act_as=doc.act_as or "",
            key_file=keep_key(doc, directory),
        )
    upload = uploads.get_attached_path(doc.name)
    tree = archives.extract(upload, directory, watch=lambda: stop_if_cancelled(doc), deadline=deadline)
    if doc.source == "Maildir":
        tree = archives.find_maildir(tree, deadline=deadline)
    return Source(doc.source, path=tree)


def keep_key(doc: Document, directory: str) -> str:
    """Writes a service account's key where Vandelay reads it, and answers where: a file only
    Suite's own user can read, deleted with the import's directory. Any other import has none."""

    if doc.authentication != "Service Account":
        return ""
    path = os.path.join(directory, KEY_FILE)
    with open(os.open(path, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as file:
        file.write(doc.get_password("password", raise_exception=False) or "")
    return path


def get_failure(directory: str, step: vandelay.Run) -> Outcome:
    """How a step that failed ends the import: for want of room when the disk is full now, which
    is the likeliest reason it failed then."""

    if not disk.has_room(directory, 0):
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


def read_from_source(doc: Document, source: Source, path: str, deadline: float) -> vandelay.Run:
    """Reads the source into the archive, after counting its messages when it can be counted.

    The count is what the progress of the whole import is measured against. A count the provider
    refuses is returned as it is: the read would be refused the same way. Once read, the messages
    found are those the read brought: a counted source may bring fewer than it was counted with,
    and one that cannot be counted says how many only then. The server is looked up again
    before each step, so a name that has come to point inside Suite's network is not read.

    A read refused once its OAuth access token has run out is run again with a new one, and
    carries on from what the archive holds: a large account takes longer than a token lasts.
    """

    sign_in = SignIn(doc)
    held = doc.messages_read or 0
    threads = get_read_threads()

    def read_on() -> vandelay.Run:
        require_public(source)
        return vandelay.read(
            source,
            sign_in.get_secret(),
            path,
            threads=threads,
            timeout=deadline - time.monotonic(),
            watch=follow(doc, "messages_read")
            if source.is_counted
            else lambda _moved: stop_if_cancelled(doc),
        )

    if source.is_counted:
        require_public(source)
        counted = vandelay.count(
            source,
            sign_in.get_secret(),
            path,
            threads=threads,
            timeout=deadline - time.monotonic(),
            watch=lambda _moved: stop_if_cancelled(doc),
        )
        if counted.status not in ENDED:
            return counted
        held = counted.count("Emails", "Present")
        note(doc, messages_found=held + counted.count("Emails", "New"), messages_read=held)
    read = read_on()
    while read.is_sign_in_refused and sign_in.has_expired:
        held = doc.messages_read or held
        read = read_on()
    if read.status in ENDED:
        held += read.count("Emails", "Fetched")
        note(doc, messages_found=held, messages_read=held, estimated_end=None)
    return read


def mark_drafts(archive: str) -> None:
    """Marks as drafts the messages a Takeout files in its Drafts folder. The folder is all a
    Takeout says of a draft, and Vandelay's reader sets no ``$draft`` keyword, which Suite tells a
    draft by: without it a draft arrives as a message that cannot be edited or sent."""

    with contextlib.closing(sqlite3.connect(archive)) as connection, connection:
        connection.execute(MARK_DRAFTS)


def write_into_account(doc: Document, source: Source, path: str, deadline: float) -> vandelay.Run:
    """Writes the archive into the account with new-mail notices held back, then has Suite read
    the account afresh: the mail arrived around Suite's own cache. A write that ends whole has
    written every message read."""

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
            threads=get_write_threads(doc.user),
            timeout=deadline - time.monotonic(),
            watch=follow(doc, "messages_written"),
        )
    finally:
        unfreeze_jmap_push_notifications(doc.user)
        invalidate_jmap_mailboxes_cache(doc.account)
        clear_sync_state(doc.account, type="email")
    if written.status == vandelay.ExitStatus.OK:
        note(doc, messages_written=doc.messages_read)
    return written


def get_read_threads() -> int:
    """How many workers a count or read of the source runs: Mail Settings' number."""

    from suite.mail.utils import get_config

    return cint(get_config("account_import_read_threads"))


def get_write_threads(user: str) -> int:
    """How many messages a write uploads at once: Mail Settings' number, but never more than the
    mail server lets one account upload at once."""

    from suite.mail.jmap import get_jmap_client
    from suite.mail.utils import get_config

    allowed = get_jmap_client(user, ignore_permissions=True).capabilities.limits.max_concurrent_upload
    return min(cint(get_config("account_import_write_threads")), allowed)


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
    completed is at a hundred percent. The progress never goes down, even as the messages found
    shrink to those read: a message counted and then deleted at the source is not brought.
    """

    found, read, written = (
        values.get(count, doc.get(count)) or 0
        for count in ("messages_found", "messages_read", "messages_written")
    )
    progress = min(HALFWAY * (read + written) // found, ALMOST_DONE) if found else doc.progress
    record(doc, progress=max(progress or 0, doc.progress or 0), **values)


def stop_if_cancelled(doc: Document) -> None:
    """Raises ``Cancelled`` once the import is cancelled or deleted. Commits, to read the row as it
    is now."""

    frappe.db.commit()
    if frappe.db.get_value(DOCTYPE, doc.name, "status") in (None, "Cancelled"):
        raise Cancelled
