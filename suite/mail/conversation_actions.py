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
"""

import json
from typing import Literal, TypedDict
from uuid import uuid7

import frappe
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

# How long an action can be undone.
UNDO_SECONDS = 10 * 60


class Acted(TypedDict):
    """What an action did: the messages it reached, and the token that undoes it."""

    ids: list[str]
    undo: str | None
    # Of a filing: some mail left the Inbox (see suite.mail.filing.Filed).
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

    if view == "search":
        messages = conversations.read_skeletons(account, list(dict.fromkeys(ids or [])))
        reached = reached_in_search(action, messages, mailbox)
    else:
        messages = conversations.read_threads(account, list(dict.fromkeys(thread_ids)))
        reached = reached_by(action, messages, view, mailbox, get_cached_mailboxes(account))
    if not reached:
        return Acted(ids=[], undo=None, left_inbox=False)
    senders = screened_senders(account, action, reached) if screen_action else []
    kept = {
        "account": account,
        "user": frappe.session.user,
        "snapshot": snapshot_of(reached),
        "senders": senders,
        "screen_action": REVERSED_SCREENING.get(screen_action or ""),
    }
    reached_ids = [message["id"] for message in reached]
    try:
        left_inbox, waited = apply(account, action, reached_ids, mailbox, until)
    except Exception:
        # A write refused part way leaves some messages changed: they are put back as they were,
        # or they would stay so with no Undo to take them back.
        restore_messages(account, kept["snapshot"])
        raise
    screen_senders(account, senders, screen_action)
    token = keep_for_undo({**kept, "waited": waited})
    return Acted(ids=reached_ids, undo=token, left_inbox=left_inbox)


def reached_in_search(action: Action, messages: list[dict], mailbox: str | None) -> list[dict]:
    """Of a search's matched messages, those an action reaches: all, but for the actions that are
    about one folder's mail or about drafts."""

    if action == "remove_from_folder":
        return [message for message in messages if removable_from(message, mailbox)]
    if action == "discard":
        return [message for message in messages if message.get("draft")]
    return messages


# A screening and the one that takes it back.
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
    account: str, action: Action, ids: list[str], mailbox: str | None, until: str | None
) -> tuple[bool, list[Waited]]:
    """Make the change, through the workflow that owns it. Whether mail left the Inbox, and of an
    unsnooze what each conversation was waiting for, which its Undo waits for again."""

    if action in ("read", "unread"):
        set_seen_status(account, ids, action == "read")
    elif action in ("star", "unstar"):
        set_flagged_status(account, ids, action == "star")
    elif action in ("pin", "unpin"):
        set_pinned_status(account, ids, action == "pin", mailbox)
    elif action in ("archive", "unarchive", "move", "junk", "not_junk", "trash"):
        return file_messages(account, ids, action, mailbox)["left_inbox"], []
    elif action == "snooze":
        return snooze(account, ids, until or "")["left_inbox"], []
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
    """

    kept = frappe.cache.get_value(_undo_key(token))
    if not kept or kept.get("user") != frappe.session.user:
        frappe.throw(_("This can no longer be undone."), frappe.ValidationError)
    frappe.cache.delete_value(_undo_key(token))
    account = kept["account"]
    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    restored = restore_messages(account, kept["snapshot"])
    screen_senders(account, kept.get("senders") or [], kept.get("screen_action"))
    # Back in Snoozed, each conversation waits again for when it was due, if that is still ahead.
    for waited in kept.get("waited") or []:
        if get_datetime(from_utc_z(waited["until"])) > now_datetime():
            snooze(account, waited["ids"], waited["until"])
    return restored
