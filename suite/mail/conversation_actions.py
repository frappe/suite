"""Acting on conversations: the server expands a conversation into its messages and acts on those.

A list's rows no longer carry every message of their conversation (wayfinder/mail-large-conversations/
implementation.md §Decisions, D5), so an action names conversations and this module finds what it
reaches, by the rules the browser used to apply:

- most reach every copy of every message, the server's filing rules deciding what each one does
  (`suite.mail.filing`): sent mail keeps Sent, a draft stays in Drafts;
- starring marks the row's own message, and unstarring clears every starred copy;
- deleting forever reaches the copies in the folder it is done from, removing from a folder the
  copies in that folder and another, adding to one every copy but the drafts (your own mail never to
  the Inbox or Archive), and discarding the drafts.

A search acts on its matched messages, not on conversations (D4): it names them by `ids`.

Every action keeps what it changed as it was, each message's folders and keywords, for ten minutes:
`undo` puts each back exactly, the conversation's every message included.

An action that reaches more than `BACKGROUND_OVER` messages takes seconds (about 7 ms a message), so
it runs as a job, a chunk at a time: `act` answers at once with `running`, `progress` says how far
it is, and `undo` stops it and puts back what it had changed. Its Undo runs as a job too.
"""

import json
import pickle
from itertools import batched
from typing import Literal, TypedDict
from uuid import uuid7

import frappe
import redis
from frappe import _
from frappe.utils import get_datetime, now_datetime

from suite.mail import conversations
from suite.mail.doctype.mail_message.mail_message import (
    add_messages_to_mailbox,
    delete_messages,
    remove_messages_from_mailbox,
    restore_messages,
    set_flagged_status,
    set_pinned_status,
    set_seen_status,
)
from suite.mail.doctype.user_account.user_account import get_user_for_jmap_account
from suite.mail.filing import file_messages
from suite.mail.jmap import get_cached_mailboxes
from suite.mail.reminders import Waited, snooze, unsnooze
from suite.mail.row_summary import is_received, visible_in_mailbox, written_messages
from suite.mail.utils.dt import from_utc_z
from suite.utils import enqueue_job

Action = Literal[
    "read",
    "unread",
    "star",
    "unstar",
    "pin",
    "unpin",
    "archive",
    "unarchive",
    "move",
    "junk",
    "not_junk",
    "trash",
    "snooze",
    "unsnooze",
    "add_to_folder",
    "remove_from_folder",
    "delete",
    "discard",
]
ACTIONS: tuple[Action, ...] = Action.__args__  # type: ignore[attr-defined]

UNDO_SECONDS = 10 * 60

BACKGROUND_OVER = 200
CHUNK = 200
PROGRESS_SECONDS = 60 * 60
STALLED_SECONDS = 120
JOB_TIMEOUT = 30 * 60

State = Literal["running", "done", "failed", "undoing", "undone"]


class Acted(TypedDict):
    """What an action did: the messages it reached, and the token that undoes it. `running` when
    the change is still being made by a job: `progress` of the token says when it is done, and
    only then is `left_inbox` known."""

    ids: list[str]
    undo: str | None
    left_inbox: bool
    running: bool


class Progress(TypedDict):
    """How far a running action or its Undo is: `done` of `total` messages."""

    state: State
    done: int
    total: int
    left_inbox: bool


def act(
    account: str,
    view: str,
    thread_ids: list[str],
    action: Action,
    *,
    mailbox: str | None = None,
    until: str | None = None,
    ids: list[str] | None = None,
    screen_action: str | None = None,
) -> Acted:
    """Act on the conversations `thread_ids`, as listed in `view` (a folder's id, or "starred"), or
    in a search on the messages `ids` it found.

    `mailbox` names the folder of a move, a pin or a folder change; `until` when a snooze ends.
    `screen_action` (Spam, Accepted) screens the senders of what is reached as well, which Undo
    reverses.
    """

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    if action not in ACTIONS:
        frappe.throw(_("Unknown action: {0}").format(action), frappe.ValidationError)
    if not (ids if view == "search" else thread_ids):
        frappe.throw(_("Choose a conversation to act on."), frappe.ValidationError)

    _refuse_if_busy(acting(account, thread_ids))
    if view == "search":
        messages = conversations.read_skeletons(account, list(dict.fromkeys(ids or [])))
        reached = reached_in_search(action, messages, mailbox)
    else:
        messages = conversations.read_threads(account, list(dict.fromkeys(thread_ids)))
        reached = reached_by(action, messages, view, mailbox, get_cached_mailboxes(account))
    if not reached:
        return Acted(ids=[], undo=None, left_inbox=False, running=False)
    senders = screened_senders(account, action, reached) if screen_action else []
    kept = {
        "account": account,
        "user": frappe.session.user,
        "snapshot": snapshot_of(reached),
        "senders": senders,
        "screen_action": REVERSED_SCREENING.get(screen_action or ""),
    }
    reached_ids = [message["id"] for message in reached]
    if len(reached_ids) > BACKGROUND_OVER:
        token = keep_for_undo(
            {
                **kept,
                "waited": [],
                "action": action,
                "mailbox": mailbox,
                "until": until,
                "screening": screen_action,
            }
        )
        _note(
            token,
            "running",
            0,
            len(reached_ids),
            start={
                "account": account,
                "action": action,
                "mailbox": mailbox,
                "thread_ids": list(dict.fromkeys(message["thread_id"] for message in reached)),
            },
        )
        enqueue_job(run, queue="default", timeout=JOB_TIMEOUT, token=token)
        return Acted(ids=reached_ids, undo=token, left_inbox=False, running=True)
    try:
        left_inbox, waited = apply(account, action, reached_ids, mailbox, until)
    except Exception:
        restore_messages(account, kept["snapshot"])
        raise
    screen_senders(account, senders, screen_action)
    token = keep_for_undo({**kept, "waited": waited})
    return Acted(ids=reached_ids, undo=token, left_inbox=left_inbox, running=False)


def run(token: str) -> None:
    """Make a kept action's change a chunk at a time, saying how far it is. A stop asked for
    meanwhile, or a chunk refused, puts back what was changed."""

    kept = _read(_undo_key(token))
    if not kept:
        return
    account, snapshot = kept["account"], kept["snapshot"]
    total, done, left_inbox = len(snapshot), 0, False
    try:
        for chunk in batched(snapshot, CHUNK, strict=False):
            if _stopped(token):
                return put_back(token, snapshot[:done], waited=kept["waited"])
            left, waited = apply(
                account,
                kept["action"],
                [message["id"] for message in chunk],
                kept["mailbox"],
                kept.get("until"),
                part=True,
            )
            kept["waited"] += waited
            left_inbox = left_inbox or left
            done += len(chunk)
            _note(token, "running", done, total, left_inbox)
        if _stopped(token):
            return put_back(token, snapshot, waited=kept["waited"])
        screen_senders(account, kept["senders"], kept["screening"])
    except Exception:
        frappe.log_error(title="Mail action failed part way")
        restore_messages(account, snapshot[: done + CHUNK])
        snooze_again(account, kept["waited"])
        frappe.cache.delete_value(_undo_key(token))
        _note(token, "failed", done, total)
        return
    frappe.cache.set_value(_undo_key(token), kept, expires_in_sec=UNDO_SECONDS)
    _note(token, "done", total, total, left_inbox)
    if _stopped(token):
        put_back(token, snapshot, screened=True)


def put_back(
    token: str, snapshot: list[dict], screened: bool = False, waited: list[Waited] | None = None
) -> None:
    """Put the messages of `snapshot` back as they were a chunk at a time, saying how far it is;
    with `screened`, take back the screening the action did as well. An unsnooze's conversations
    are snoozed again until when they waited for: `waited`, or what the finished job kept."""

    kept = _read(_undo_key(token))
    if not kept:
        return
    waited = kept.get("waited") or [] if waited is None else waited
    frappe.cache.delete_value(_undo_key(token))
    account, total, done = kept["account"], len(snapshot), 0
    _note(token, "undoing", 0, total)
    try:
        for chunk in batched(snapshot, CHUNK, strict=False):
            restore_messages(account, list(chunk))
            done += len(chunk)
            _note(token, "undoing", done, total)
        snooze_again(account, waited)
        if screened:
            screen_senders(account, kept.get("senders") or [], kept.get("screen_action"))
    except Exception:
        frappe.log_error(title="Mail undo failed part way")
        _note(token, "failed", done, total)
        return
    _note(token, "undone", total, total)


def progress(token: str) -> Progress:
    """How far the running action `token`, or its Undo, is. One whose job has said nothing for
    two minutes is stopped and reported as failed."""

    noted = _read(_progress_key(token))
    if not noted or noted["user"] != frappe.session.user:
        frappe.throw(_("This action is no longer running."), frappe.DoesNotExistError)
    state: State = noted["state"]
    if state in ("running", "undoing") and (now_datetime() - noted["at"]).total_seconds() > STALLED_SECONDS:
        _stop(token)
        state = "failed"
    return Progress(state=state, done=noted["done"], total=noted["total"], left_inbox=noted["left_inbox"])


# A running action is told apart by other requests, so what it reads of it must come from Redis,
# never from what this request read before.
def _read(key: str):
    return frappe.cache.get_value(key, use_local_cache=False)


def _note(
    token: str, state: State, done: int, total: int, left_inbox: bool = False, start: dict | None = None
) -> None:
    noted = _read(_progress_key(token)) or {"user": frappe.session.user, **(start or {})}
    frappe.cache.set_value(
        _progress_key(token),
        {
            **noted,
            "state": state,
            "done": done,
            "total": total,
            "left_inbox": left_inbox,
            "at": now_datetime(),
        },
        expires_in_sec=PROGRESS_SECONDS,
    )
    account, thread_ids = noted.get("account"), noted.get("thread_ids") or []
    if not account:
        return
    keys = [_acting_key(account, thread_id) for thread_id in thread_ids]
    if state in ("running", "undoing"):
        frappe.cache.set_value(_account_acting_key(account), 1, expires_in_sec=PROGRESS_SECONDS)
        for key in keys:
            frappe.cache.set_value(key, token, expires_in_sec=PROGRESS_SECONDS)
    else:
        for key, thread_id in zip(keys, thread_ids, strict=True):
            if _read(key) == token:
                frappe.cache.delete_value(_acting_key(account, thread_id))


class Acting(TypedDict):
    """A conversation a job is changing: the token of its action, which, and how far it is."""

    token: str
    action: str
    mailbox: str | None
    state: State
    done: int
    total: int


def acting(account: str, thread_ids: list[str]) -> dict[str, Acting]:
    """Of `thread_ids`, those a job is changing now, and how far it is. A job gone quiet for two
    minutes no longer holds its conversations."""

    thread_ids = list(dict.fromkeys(thread_ids))
    if not thread_ids:
        return {}
    tokens = _read_many([_acting_key(account, thread_id) for thread_id in thread_ids])
    held = {thread_id: token for thread_id, token in zip(thread_ids, tokens, strict=True) if token}
    noted = dict(
        zip(held.values(), _read_many([_progress_key(token) for token in held.values()]), strict=True)
    )
    found: dict[str, Acting] = {}
    for thread_id, token in held.items():
        progress = noted.get(token)
        if (
            not progress
            or progress["state"] not in ("running", "undoing")
            or (now_datetime() - progress["at"]).total_seconds() > STALLED_SECONDS
        ):
            frappe.cache.delete_value(_acting_key(account, thread_id))
            continue
        found[thread_id] = Acting(
            token=token,
            action=progress.get("action") or "",
            mailbox=progress.get("mailbox"),
            state=progress["state"],
            done=progress["done"],
            total=progress["total"],
        )
    return found


def refuse_while_acting_on_messages(account: str, ids: list[str]) -> None:
    """Refuse to change messages one at a time while a job changes their conversation: the job's
    Undo would put them back as they were before it. Costs one cache read while no job runs."""

    if not ids or not _read(_account_acting_key(account)):
        return
    skeletons = conversations.read_skeletons(account, ids)
    thread_ids = [message["thread_id"] for message in skeletons if message.get("thread_id")]
    _refuse_if_busy(acting(account, thread_ids))


def _refuse_if_busy(busy: dict) -> None:
    if busy:
        frappe.throw(
            _("This conversation is still being changed. Try again once it is done.")
            if len(busy) == 1
            else _("These conversations are still being changed. Try again once they are done."),
            frappe.ValidationError,
        )


def mark_acting(account: str, rows: list[dict]) -> None:
    """Mark each row whose conversation a job is changing with how far it is, as `acting`."""

    found = acting(account, [row["thread_id"] for row in rows if row.get("thread_id")])
    for row in rows:
        row["acting"] = found.get(row.get("thread_id") or "")


def _read_many(keys: list[str]) -> list:
    """Many cache values in one round trip, read from Redis as `_read` reads one."""

    values = redis.Redis.mget(frappe.cache, [frappe.cache.make_key(key) for key in keys])
    return [pickle.loads(value) if value is not None else None for value in values]


def _account_acting_key(account: str) -> str:
    """Set while any job of the account runs, so a message changed one at a time looks no further
    in the common case. Left to expire: a stale one only costs a read of the messages' skeletons."""

    return f"mail:acting-account:{account}"


def _acting_key(account: str, thread_id: str) -> str:
    return f"mail:acting:{account}:{thread_id}"


def _stop(token: str) -> None:
    frappe.cache.set_value(_stop_key(token), 1, expires_in_sec=PROGRESS_SECONDS)


def _stopped(token: str) -> bool:
    return bool(_read(_stop_key(token)))


def _progress_key(token: str) -> str:
    return f"mail:act:{token}"


def _stop_key(token: str) -> str:
    return f"mail:act:stop:{token}"


def reached_in_search(action: Action, messages: list[dict], mailbox: str | None) -> list[dict]:
    """Of a search's matched messages, those an action reaches: all, but for the actions that are
    about one folder's mail or about drafts."""

    if action == "remove_from_folder":
        return [message for message in messages if removable_from(message, mailbox)]
    if action == "discard":
        return [message for message in messages if message.get("draft")]
    return messages


REVERSED_SCREENING = {"Spam": "Accepted", "Accepted": "Spam"}


def screened_senders(account: str, action: Action, messages: list[dict]) -> list[str]:
    """Who a Junk or Not junk screens: the senders of the received mail it changes. Not junk changes
    what is junk, Junk what isn't; your own mail is in Sent, and never either."""

    roles = {(m.get("role") or "").lower(): m["id"] for m in get_cached_mailboxes(account)}

    def is_junk(message: dict) -> bool:
        return bool(message.get("junk")) or in_folder(message, roles.get("junk"))

    changed = [
        m
        for m in messages
        if m.get("from_email") and is_received(m, roles.get("sent")) and is_junk(m) == (action == "not_junk")
    ]
    return list(dict.fromkeys(m["from_email"] for m in changed))


def screen_senders(account: str, senders: list[str], screen_action: str | None) -> None:
    """Screen `senders` with `screen_action`, as Junk and Not junk do."""

    from suite.mail.api.mail import _screen_email_addresses

    if screen_action and senders:
        _screen_email_addresses(account, senders, action=screen_action)


def reached_by(
    action: Action, messages: list[dict], view: str, mailbox: str | None, mailboxes: list[dict]
) -> list[dict]:
    """The messages an action reaches, of the conversations' every copy (see the module docstring).

    What the view shows of each conversation, as its row and pane do (`visible_in_mailbox`): outside
    Trash and Junk, never their mail, or archiving a conversation took a deleted reply back out of
    Trash; inside them, only their own. A star goes on the row's own message, every copy of it; an
    unstar takes every star off, hidden copies too, or the conversation stayed in Starred.
    """

    roles = {(m.get("role") or "").lower(): m["id"] for m in mailboxes}
    threads = by_thread(messages)
    shown = [
        message
        for thread in threads.values()
        for message in visible_in_mailbox(thread, view, roles.get("trash"), roles.get("junk"))
    ]
    if action == "star":
        return [
            message for thread in threads.values() for message in own_copies(thread, view, roles, mailboxes)
        ]
    if action == "unstar":
        return [message for message in messages if message.get("flagged")]
    if action == "delete":
        return [message for message in shown if in_view(message, view, mailboxes)]
    if action == "remove_from_folder":
        return [message for message in shown if removable_from(message, mailbox)]
    if action == "add_to_folder":
        return [message for message in shown if addable_to(message, mailbox, mailboxes)]
    if action == "discard":
        return [message for message in shown if message.get("draft")]
    return shown


def own_copies(thread: list[dict], view: str, roles: dict[str, str], mailboxes: list[dict]) -> list[dict]:
    """The row's own message and every copy of it: the newest written one the view lists, as
    `list_rows` picks it, never a reaction the pane folds away."""

    visible = visible_in_mailbox(thread, view, roles.get("trash"), roles.get("junk"))
    written_ids = {message["id"] for message in written_messages(thread)}
    written = [message for message in visible if message["id"] in written_ids] or visible
    own = ([message for message in written if in_view(message, view, mailboxes)] or written)[-1]
    copies = [m for m in thread if own.get("message_id") and m.get("message_id") == own["message_id"]]
    return copies or [own]


def removable_from(message: dict, mailbox: str | None) -> bool:
    """Whether a folder can let go of a message: it is there, and somewhere else too."""

    return in_folder(message, mailbox) and len(message["mailboxes"]) > 1


def addable_to(message: dict, mailbox: str | None, mailboxes: list[dict]) -> bool:
    """Whether a message can be added to a folder: never a draft, and into the Inbox or Archive,
    which are for mail you received, never your own (suite.mail.filing)."""

    roles = {(m.get("role") or "").lower(): m["id"] for m in mailboxes}
    if message.get("draft"):
        return False
    return mailbox not in (roles.get("inbox"), roles.get("archive")) or is_received(
        message, roles.get("sent")
    )


def by_thread(messages: list[dict]) -> dict[str, list[dict]]:
    threads: dict[str, list[dict]] = {}
    for message in messages:
        threads.setdefault(message["thread_id"], []).append(message)
    return threads


def in_folder(message: dict, mailbox: str | None) -> bool:
    return bool(mailbox) and any(mb["mailbox_id"] == mailbox for mb in message["mailboxes"])


def in_view(message: dict, view: str, mailboxes: list[dict]) -> bool:
    """Whether a message is listed in `view`: Starred holds every folder but Trash."""

    if view == "starred":
        trash = {m["id"] for m in mailboxes if (m.get("role") or "").lower() == "trash"}
        return any(mb["mailbox_id"] not in trash for mb in message["mailboxes"])
    return in_folder(message, view)


def apply(
    account: str,
    action: Action,
    ids: list[str],
    mailbox: str | None,
    until: str | None,
    part: bool = False,
) -> tuple[bool, list[Waited]]:
    """Make the change, through the workflow that owns it. Whether mail left the Inbox, and of an
    unsnooze what each conversation was waiting for, which its Undo waits for again. A `part` of a
    job's messages may hold none that a snooze moves."""

    if action in ("read", "unread"):
        set_seen_status(account, ids, action == "read")
    elif action in ("star", "unstar"):
        set_flagged_status(account, ids, action == "star")
    elif action in ("pin", "unpin"):
        set_pinned_status(account, ids, action == "pin", mailbox)
    elif action in ("archive", "unarchive", "move", "junk", "not_junk", "trash"):
        return file_messages(account, ids, action, mailbox)["left_inbox"], []
    elif action == "snooze":
        return snooze(account, ids, until or "", part=part)["left_inbox"], []
    elif action == "unsnooze":
        return False, unsnooze(account, ids)["waited"]
    elif action == "add_to_folder":
        add_messages_to_mailbox(account, ids, mailbox or "")
    elif action == "remove_from_folder":
        remove_messages_from_mailbox(account, ids, mailbox or "")
    elif action in ("delete", "discard"):
        delete_messages(account, ids)
    return False, []


def _undo_key(token: str) -> str:
    return f"mail:undo:{token}"


def snapshot_of(messages: list[dict]) -> list[dict]:
    """Each message's folders and keywords as they are now."""

    return [
        {
            "id": message["id"],
            "mailbox_ids": [mb["mailbox_id"] for mb in message["mailboxes"]],
            "keywords": json.loads(message.get("keywords") or "{}"),
        }
        for message in messages
    ]


def keep_for_undo(kept: dict) -> str:
    """Keep what an action changed, for ten minutes; the token that puts it back."""

    token = str(uuid7())
    frappe.cache.set_value(_undo_key(token), kept, expires_in_sec=UNDO_SECONDS)
    return token


def undo(token: str) -> list[str]:
    """Put back every message an action changed, as it was; the ids put back.

    A deleted message can't come back: what an action deleted stays deleted, and what it only
    changed is restored. Taken once: a second undo of the same action does nothing.

    An action that ran as a job is put back by a job as well, and one still running is stopped
    first: `progress` says when the messages are back.
    """

    kept = frappe.cache.get_value(_undo_key(token))
    if not kept or kept.get("user") != frappe.session.user:
        frappe.throw(_("This can no longer be undone."), frappe.ValidationError)
    account = kept["account"]
    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    noted = _read(_progress_key(token))
    if noted:
        ids = [message["id"] for message in kept["snapshot"]]
        _stop(token)
        noted = _read(_progress_key(token))
        if noted["state"] == "done":
            _note(token, "undoing", 0, len(ids))
            enqueue_job(
                put_back,
                queue="default",
                timeout=JOB_TIMEOUT,
                token=token,
                snapshot=kept["snapshot"],
                screened=True,
            )
        return ids
    frappe.cache.delete_value(_undo_key(token))
    restored = restore_messages(account, kept["snapshot"])
    screen_senders(account, kept.get("senders") or [], kept.get("screen_action"))
    snooze_again(account, kept.get("waited") or [])
    return restored


def snooze_again(account: str, waited: list[Waited]) -> None:
    """Snooze again what an unsnooze brought back, until when it waited for, if that is still to come."""

    for each in waited:
        if get_datetime(from_utc_z(each["until"])) > now_datetime():
            snooze(account, each["ids"], each["until"])
