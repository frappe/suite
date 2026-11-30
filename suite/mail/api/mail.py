import hashlib
import heapq
import io
import json
import os
import re
import zipfile
from dataclasses import asdict, dataclass
from datetime import datetime
from itertools import islice
from typing import TypedDict

import frappe
import pydenticon
import requests
from frappe import _
from frappe.model.document import bulk_insert
from frappe.rate_limiter import rate_limit
from frappe.utils import add_to_date, cint, now, random_string
from jmap import MethodError, RequestError, TransportError
from jmap.core.errors import CapabilityNotSupportedError
from werkzeug.wrappers import Response

from suite.mail import classification, conversations, row_summary, unsubscribe
from suite.mail.api.contacts import (
    create_contacts_if_not_exists,
    enrich_contacts_with_user_images,
)
from suite.mail.api.utils import get_avatar_url
from suite.mail.bounces import dsn_blob_id, get_delivery_report
from suite.mail.classification import Category, tab_filter
from suite.mail.doctype.mail_message.mail_message import (
    ListChanges,
    add_messages_to_mailbox,
    delete_messages,
    empty_mailbox,
    fetch_blob,
    fetch_blobs,
    get_messages,
    get_messages_mailboxes,
    is_unscreened_message,
    merge_list_changes,
    move_messages_to_mailbox,
    no_list_changes,
    query_message_ids,
    remove_messages_from_mailbox,
    set_flagged_status,
    set_messages_mailboxes,
    set_pinned_status,
    set_seen_status,
    set_spam_status,
    set_unscreened_status,
    sync_account_changes,
    try_move_messages,
    try_set_seen,
)
from suite.mail.doctype.mail_queue.mail_queue import MailQueue
from suite.mail.doctype.mailbox.mailbox import add_mailbox, delete_mailboxes, fetch_mailboxes
from suite.mail.doctype.mailbox_settings.mailbox_settings import (
    automation_rules_to_settings,
    set_mailbox_settings,
)
from suite.mail.doctype.push_subscription.push_subscription import is_jmap_push_notifications_frozen
from suite.mail.doctype.screened_email_address.screened_email_address import (
    get_global_accepted_values,
    get_global_screened_email_addresses,
    get_screened_email_addresses,
    is_globally_accepted,
)
from suite.mail.doctype.sieve_script.sieve_script import (
    UNSCREENED_KEYWORD,
    build_automation_sieve,
    pause_automation_sieve_build,
)
from suite.mail.doctype.user_account.user_account import (
    get_account_apps,
    get_user_for_jmap_account,
    get_user_personal_jmap_account,
    is_jmap_account_belongs_to_user,
)
from suite.mail.email_suggestions import EmailSuggestions
from suite.mail.filing import Filed, file_messages
from suite.mail.http.shapes import AttachedFile
from suite.mail.jmap import (
    SuiteJMAPClient,
    get_account_client,
    get_cached_identities,
    get_cached_mailboxes,
    get_identities,
    get_mailbox_id_by_name,
    get_mailbox_id_by_role,
)
from suite.mail.pins import (
    INBOX_SORT,
    PINNED_KEYWORD,
    is_no_reply,
    is_pinned,
    is_returned,
    pin_keyword,
    pinned_in,
    pinned_sort,
    takes_pins,
)
from suite.mail.reminders import (
    Unsnoozed,
    add_reply_reminders,
    add_return_times,
    add_snooze_times,
    cancel_no_reply,
    check_reminder_time,
    dismiss_returned,
    get_no_reply,
    remind_after_send,
    remind_no_reply,
    restore_returned,
    snooze,
    unsnooze,
)
from suite.mail.row_summary import in_mailbox_view, visible_in_mailbox, written_messages
from suite.mail.utils import get_config, log_mail_error
from suite.mail.utils.dt import from_utc_z, normalize_utc_z, to_user_timezone, to_utc_z
from suite.mail.utils.logger import count_read, get_push_logger, logs_read
from suite.mail.utils.reaction import (
    MAILING_LIST_PROPERTIES,
    emoji_key,
    from_mailing_list,
    is_emoji,
    reaction_bodies,
    reaction_refusal,
    read_reactions,
)
from suite.mail.utils.user import can_use_mail, get_account_emails, get_undo_send_period, is_jmap_configured
from suite.mail.utils.validation import normalize_screened_value, validate_screened_value
from suite.utils.rate_limiter import dynamic_rate_limit
from suite.utils.validation import JSONList

AVATAR_CACHE_TTL = 60 * 60 * 24

# Undo send: the composer's default Send holds delivery (FUTURERELEASE) for the sender's
# undo window (User Settings.undo_send_period, which also times the toast in
# useComposeMail.ts) plus a grace that covers request latency, so an Undo clicked at the
# last moment still reaches the server before the hold elapses. Computed on the server
# clock: a skewed client clock must not be able to shorten (or invalidate) the hold.
UNDO_SEND_GRACE_SECONDS = 3

# Unified folder bounds. limit/start are user-supplied, and per_account_limit (= start + limit) is fetched
# from *every* account and merged in memory, so both are clamped. MAX_FETCH caps the deepest reachable
# position (page length ~25 → ~20 pages), which is far beyond any real unified-list scroll.
ALL_INBOX_MAX_LIMIT = 100
ALL_INBOX_MAX_FETCH = 500

# Starred is a keyword rather than a mailbox, so it has no slug of its own; it is the one unified
# folder named outright.
STARRED_FOLDER = "starred"

# The order the system folders take in the unified folder list; any other role follows them.
UNIFIED_ROLE_ORDER = ("inbox", "sent", "drafts", "important", "snoozed", "junk", "archive", "trash")


def get_undo_send_hold() -> tuple[int, datetime]:
    """Returns the session user's undo-send period and the time a plain Send made now is held until.

    The period goes back to the composer with the send result, so the Undo toast is timed from
    the hold the server applied rather than from whatever copy of the setting the client holds.
    """

    period = get_undo_send_period(frappe.session.user)
    return period, add_to_date(now(), seconds=period + UNDO_SEND_GRACE_SECONDS)


@frappe.whitelist()
def get_mailboxes(account: str) -> list[dict]:
    """Serializes and returns the user's mailboxes."""

    user = frappe.session.user
    if not is_jmap_configured(user):
        return []

    # Whose account it is, not merely whether the caller has one of their own. Everything
    # below reads the local tables through frappe.get_all, which bypasses permissions by
    # design, and nothing here goes near a JMAP service — so unlike the endpoints that do,
    # there is no ownership check further down to fall back on. Without this an account id
    # was enough to read another user's mailbox names, counts and automation rules, and
    # those rules carry the addresses and subjects they filter on.
    is_jmap_account_belongs_to_user(account, raise_exception=True)

    mailboxes = get_user_mailboxes(account)
    if not mailboxes:
        return []

    # total_emails rides along for the pollers: it moves on a reply into an existing thread, which
    # total_threads doesn't.
    fields = ["name", "id", "_name", "role", "total_emails", "total_threads", "unread_threads", "subscribed"]

    mailbox_settings = frappe.db.get_all(
        "Mailbox Settings",
        filters={
            "account": account,
            "mailbox_id": ["in", [m["id"] for m in mailboxes]],
        },
        fields=[
            "mailbox_id",
            "icon",
            "color",
            "disable_push_notification",
            "emails_from",
            "subject_contains",
            "match_if",
            "mark_as_read",
            "add_star",
        ],
    )

    settings_map = {
        s.mailbox_id: {
            "icon": s.icon,
            "color": s.color,
            "disable_push_notification": s.disable_push_notification,
            # The automation rules backup, surfaced so the UI reads it instead of parsing the sieve.
            # None when the mailbox has no automation, so the UI shows defaults.
            "automation_rules": (
                {
                    "emails_from": s.emails_from or "",
                    "subject_contains": s.subject_contains or "",
                    "match_if": s.match_if or "any",
                    "mark_as_read": bool(s.mark_as_read),
                    "add_star": bool(s.add_star),
                }
                if (s.emails_from or s.subject_contains)
                else None
            ),
        }
        for s in mailbox_settings
    }

    result = []
    for mailbox in mailboxes:
        mailbox_data = {field: mailbox[field] for field in fields}
        # What the folder is called in the unified views, so switching between an account and all of
        # them can keep the reader in the same folder without the client re-deriving the rule.
        mailbox_data["slug"] = mailbox_slug({"role": mailbox["role"], "name": mailbox["_name"]})
        mailbox_data.update(settings_map.get(mailbox["id"], {}))
        result.append(mailbox_data)

    return result


def get_user_mailboxes(account: str) -> list[dict]:
    """Returns the user's mailboxes.

    Straight to fetch_mailboxes rather than through frappe.get_all("Mailbox"): Mailbox is a virtual
    doctype, so a list query is routed to Mailbox.get_list, and frappe fixes the page length there
    at `page_length or limit or limit_page_length or 20`. get_all asks for everything by passing
    limit_page_length=0, which is falsy and so loses to the 20 — accounts with more folders than
    that silently lost the ones sorting last (the Screener among them, since it sorts after the
    named folders).
    """

    return fetch_mailboxes(account, limit=None)


def add_user_images_to_emails(account: str, mails: list[dict], is_thread: bool = False) -> list[dict]:
    """Append avatar URLs to the given list of emails."""

    if not mails:
        return mails

    email_map: dict[str, str] = {}
    rcpt_order = {"To": 0, "Cc": 1, "Bcc": 2}
    user_emails = {e.lower() for e in get_account_emails(account)}

    for mail in mails:
        name = mail["name"]
        if not name:
            continue

        from_email = (mail.get("from_email") or "").lower()

        if not from_email:
            continue

        selected_email = from_email

        if not is_thread and from_email in user_emails:
            recipients = sorted(mail["recipients"], key=lambda r: rcpt_order[r["type"] or 99])

            for rcpt in recipients:
                rcpt_email = (rcpt.get("email") or "").lower()
                if rcpt_email and rcpt_email not in user_emails:
                    selected_email = rcpt_email
                    break

        email_map[name] = selected_email

    unique_emails = {e for e in email_map.values() if e}

    user_image_map = {}
    if unique_emails:
        user_data = frappe.db.get_all(
            "User",
            filters={"name": ["in", list(unique_emails)]},
            fields=["name", "user_image"],
        )
        user_image_map = {u.name: u.user_image for u in user_data if u.user_image}

    images = {email: user_image_map.get(email) or get_avatar_url(email) for email in unique_emails}

    for mail in mails:
        email = email_map.get(mail["name"])
        mail["user_image"] = images.get(email) if email else None

    return mails


def valid_limit(limit: int | str) -> int:
    """A list's page size, refused outside 1 to ALL_INBOX_MAX_LIMIT rather than quietly taken (B4):
    none answered an empty page that said there was more, and a negative one failed at the server."""

    size = cint(limit)
    if not 1 <= size <= ALL_INBOX_MAX_LIMIT:
        frappe.throw(
            _("A page holds 1 to {0} conversations.").format(ALL_INBOX_MAX_LIMIT), frappe.ValidationError
        )
    return size


def all_of(conditions: list[dict]) -> dict | None:
    """A JMAP filter matching every one of `conditions`, or None for none."""

    if len(conditions) > 1:
        return {"operator": "AND", "conditions": conditions}
    return conditions[0] if conditions else None


def list_filter(filter_by: str | None, skip: tuple[str, ...] = ()) -> dict | None:
    """The condition a list's filter (`filter_by`) adds to what it shows, if any.

    `filter_by` is one key or several, comma-joined: each narrows the list further. A key in `skip`
    is left out (Starred inside the Starred list), and an unknown one is ignored.
    """

    conditions_by_key = {
        "starred": {"someInThreadHaveKeyword": "$flagged"},
        "unread": {"notKeyword": "$seen"},
        "has_attachments": {"hasAttachment": True},
        # Mail from senders nobody has decided on yet (see the screening gate).
        "unscreened": {"hasKeyword": UNSCREENED_KEYWORD},
        # A category is asked for by its keyword: "category_promotions".
        **{category.keyword: {"hasKeyword": category.keyword} for category in Category},
    }
    return all_of(
        [
            conditions_by_key[key]
            for key in dict.fromkeys((filter_by or "").split(","))
            if key in conditions_by_key and key not in skip
        ]
    )


def summarize_rows(page: dict) -> dict:
    rows = page["rows"]
    return {"conversations": len(rows), "messages": sum(row.get("message_count") or 0 for row in rows)}


@frappe.whitelist()
@logs_read("mail-list-read", summarize_rows)
def get_threads(
    account: str,
    mailbox: str,
    limit: int,
    start: int = 0,
    filter_by: str | None = None,
    category: str | None = None,
    cursor: str | None = None,
) -> dict:
    """Returns a page of threads from the selected mailbox for the account.

    `category` narrows the list to one of the Inbox's tabs (see `classification.inbox_tabs`). A page
    after the first starts at `cursor`, the `next_cursor` the one before it answered: the message
    its last row was listed by. Mail arriving between the two can't repeat or skip a row, as an
    offset (`start`) could.
    """

    page = list_rows(
        account, mailbox, limit, start=start, cursor=cursor, filter_by=filter_by, category=category
    )
    add_user_images_to_emails(account, page["rows"], is_thread=False)
    return page


@dataclass(frozen=True)
class ListView:
    """A folder's list as it is read: the window asked of the server, and what its rows go by."""

    account: str
    mailbox: str
    window: conversations.Window
    ids_by_role: dict[str, str]
    in_inbox: bool
    # The folder's own pin, where it takes one (see suite.mail.pins).
    pin: str | None


def list_rows(
    account: str,
    mailbox: str,
    limit: int,
    *,
    start: int = 0,
    cursor: str | None = None,
    filter_by: str | None = None,
    category: str | None = None,
    pins: bool = True,
) -> dict:
    """`get_threads`' page, without avatars. Without `pins`, a folder that takes pins lists by date
    alone, as a merged folder other than the Inbox does (see get_unified_threads)."""

    view = list_view(
        account, mailbox, limit, start=start, cursor=cursor, filter_by=filter_by, category=category, pins=pins
    )
    return rows_of(view, conversations.list_page(**asdict(view.window)))


def list_view(
    account: str,
    mailbox: str,
    limit: int,
    *,
    start: int = 0,
    cursor: str | None = None,
    filter_by: str | None = None,
    category: str | None = None,
    pins: bool = True,
) -> ListView:
    """How a folder's list window is read: its filter, its order and where it starts."""

    # Refused here as the conversation and its content are: an account's mail is its own users'
    # alone, a System Manager's included, so a list never reads half of it before failing (B7).
    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    limit = valid_limit(limit)
    # Four roles are needed below, so they come off one cached mailbox list rather than a lookup each:
    # every `get_mailbox_id_by_role` resolves the account's user and client again on the way in.
    cached_mailboxes = get_cached_mailboxes(account)
    ids_by_role = {(m.get("role") or "").lower(): m["id"] for m in cached_mailboxes}
    if mailbox == "starred":
        # Looked up, never made: reading a list creates no folder (B5). Without one, there is no mail
        # in it to leave out.
        binned = [ids_by_role[role] for role in ("junk", "trash") if ids_by_role.get(role)]
        conditions = [{"inMailboxOtherThan": binned}] if binned else []
        conditions.append({"someInThreadHaveKeyword": "$flagged"})
    else:
        conditions = [{"inMailbox": mailbox}]

    if condition := list_filter(filter_by, skip=("starred",) if mailbox == "starred" else ()):
        conditions.append(condition)
    if category:
        conditions.append(tab_filter(validate_tab(category), classification.inbox_tabs()))

    in_inbox = mailbox == ids_by_role.get("inbox")
    pin = (
        pin_keyword(mailbox, ids_by_role.get("inbox"))
        if pins and any(m["id"] == mailbox and takes_pins(m) for m in cached_mailboxes)
        else None
    )
    window = conversations.Window(
        account,
        all_of(conditions),
        sort=INBOX_SORT if in_inbox and pins else pinned_sort(pin) if pin else None,
        position=start,
        anchor=cursor,
        limit=limit,
    )
    return ListView(account, mailbox, window, ids_by_role, in_inbox, pin)


def rows_of(view: ListView, page: conversations.Page) -> dict:
    """The rows of one window of a folder's list, read as `view` says."""

    account, mailbox, ids_by_role, in_inbox, pin = (
        view.account,
        view.mailbox,
        view.ids_by_role,
        view.in_inbox,
        view.pin,
    )

    trash_mailbox = ids_by_role.get("trash")
    junk_mailbox = ids_by_role.get("junk")
    # Sent and Drafts are about the message you wrote, so their rows describe the latest message in
    # the folder itself; every other view describes the conversation's most recent activity. What the
    # row is dated by is a separate question, answered per mailbox in serialize_thread.
    outgoing_mailboxes = {ids_by_role[role] for role in ("sent", "drafts") if role in ids_by_role}

    summaries = []
    misdated = 0
    unread_reactions: list[str] = []
    for conversation in page.conversations:
        messages = conversation.messages
        visible = visible_in_mailbox(messages, mailbox, trash_mailbox, junk_mailbox)

        # The row describes what was written: reacting to a thread must not redate it, rename its
        # sender or replace its preview with an emoji the pane then folds away. The reactions stay
        # in `visible`, which is what the pane is built from (see collapse_reactions).
        # Judged against the whole conversation, not what this view shows: a reaction to a message
        # now in Trash or Junk is still a reaction, and must not stand in for the mail thrown away.
        written_all = written_messages(messages)
        folded = {m["id"] for m in messages} - {m["id"] for m in written_all}
        written = [m for m in visible if m["id"] not in folded]

        # A reaction is delivered to the Inbox like any mail, but it doesn't bring back a thread
        # you archived or trashed, or show mail you only sent there as if it had come in. The row
        # stays on the page, marked for the client to leave out: the next page starts at this page's
        # row count. Nothing here can be opened to read it, so a reaction that missed `fetch_changes`
        # is read here, or the mailbox would count it unread with no row to clear it.
        reaction_only = not any(in_mailbox_view(m, mailbox) for m in written) and any(
            in_mailbox_view(m, mailbox) for m in visible
        )
        if reaction_only:
            unread_reactions += [
                m["id"] for m in visible if in_mailbox_view(m, mailbox) and not m.get("seen")
            ]

        # The summary row is derived from the thread's messages in the current mailbox (falling back
        # to the whole conversation for cross-mailbox views like "starred").
        written = written or visible
        in_mailbox = [m for m in written if in_mailbox_view(m, mailbox)] or written

        # The preview and sender reflect the latest message in the conversation (the most recent
        # activity) everywhere except Sent and Drafts, which show the latest message in the folder
        # itself: a draft reply must keep its own recipients and its "Draft" badge when the thread it
        # answers receives a newer mail. The row's date is not read off this message.
        latest = in_mailbox[-1] if mailbox in outgoing_mailboxes else written[-1]
        summaries.append((conversation.match_id, in_mailbox, visible, latest, written_all[0], reaction_only))
        # The query placed the row by its matched message; a row dated by another (a reaction, junk)
        # sits out of its date's order (B11). Counted, to decide which date is right.
        match = next((m for m in messages if m["id"] == conversation.match_id), None)
        if match and in_mailbox and match["received_at"] != in_mailbox[-1]["received_at"]:
            misdated += 1

    # A row led by a draft says what it reads as once that draft is discarded: the written message
    # before it, which the list shows while the discard waits out its Undo.
    before_drafts = [
        next((m for m in reversed(written_messages(summary[2])) if not m.get("draft")), None)
        if summary[3].get("draft")
        else None
        for summary in summaries
    ]
    snippets = conversations.get_snippets(
        account, [summary[3]["id"] for summary in summaries] + [m["id"] for m in before_drafts if m]
    )
    in_drafts = mailbox == ids_by_role.get("drafts")
    drafts = (
        with_draft_content(account, [m for summary in summaries for m in summary[2]]) if in_drafts else {}
    )
    threads = []
    for (match_id, in_mailbox, visible, latest, first, reaction_only), before in zip(
        summaries, before_drafts, strict=True
    ):
        threads.append(
            {
                **serialize_thread(
                    [drafts.get(m["id"], m) for m in in_mailbox],
                    [drafts.get(m["id"], m) for m in visible],
                    {**latest, **snippets.get(latest["id"], {})},
                    first=first,
                    sent_mailbox=ids_by_role.get("sent"),
                    inbox_mailbox=ids_by_role.get("inbox"),
                    roles=ids_by_role,
                    with_draft=in_drafts,
                ),
                # The message the folder's query listed the row by: where the next page starts after it.
                "match_id": match_id,
                "reaction_only": cint(reaction_only),
                # Pinned in this folder: asked of the mail it holds, under its own pin, as its sort does.
                "pinned": cint(bool(pin) and any(is_pinned(m, pin) for m in in_mailbox)),
                "returned": cint(in_inbox and any(is_returned(m) for m in in_mailbox)),
                "no_reply": cint(in_inbox and any(is_no_reply(m) for m in in_mailbox)),
                "before_draft": before and before_draft_of({**before, **snippets.get(before["id"], {})}),
            }
        )

    if unread_reactions:
        try_set_seen(account, unread_reactions, True)
    count_read(misdated_rows=misdated)

    if threads and mailbox == ids_by_role.get("snoozed"):
        add_snooze_times(account, threads)
    if threads and mailbox == ids_by_role.get("sent"):
        add_reply_reminders(account, threads)
    if any(thread["returned"] for thread in threads):
        add_return_times(account, threads)

    return {
        "rows": threads,
        "mailbox": mailbox,
        "has_more": page.has_more,
        "next_cursor": page.next_anchor,
        "query_state": page.query_state,
    }


def before_draft_of(message: dict) -> dict:
    """What a row says of the message before its leading draft."""

    return {
        "from_name": message.get("from_name"),
        "from_email": message.get("from_email"),
        "preview": message.get("preview") or "",
        "recipients": message.get("recipients") or [],
    }


def with_draft_content(account: str, messages: list[dict]) -> dict[str, dict]:
    """The drafts among `messages`, read in full, by id.

    The Drafts list carries its drafts' content, the only content a list carries: a row there opens
    its composer straight from the list. There are few of them.
    """

    ids = list(dict.fromkeys(m["id"] for m in messages if m.get("draft") and not m.get("has_body", 1)))
    return {message["id"]: message for message in get_messages(account, ids)} if ids else {}


# Of a message's copies, the one kept carries these fields of the ones it stands in for — what an
# action needs to reach them, and what an undo needs to put them back exactly as they were. Never a
# body: the copies are the same message, and a second copy of it is only weight on the wire.
DUPLICATE_COPY_FIELDS = (
    "name",
    "id",
    "thread_id",
    "from_name",
    "from_email",
    "received_at",
    "mailboxes",
    "seen",
    "junk",
    "flagged",
    "draft",
)


def collapse_duplicate_copies(mails: list[dict], sent_mailbox: str | None) -> list[dict]:
    """Collapse the copies one message left in the account back into the single message they are.

    Mail you send to yourself — directly, by copying yourself, or through a list you are on — leaves
    the account holding two JMAP Emails: the copy saved in Sent, and the copy the delivery filed.
    They share a Message-ID because they are one message, and the thread was showing both, as was
    the list row's message count, which is read off this same list.

    The delivered copy is the one kept, in every view: it is the message as it actually arrived,
    headers and unread state and all, and choosing it by what the message *is* rather than by which
    mailbox is being looked at means the same copy survives in Sent as in Inbox — nothing swaps under
    the reader when they change view, and nothing swaps between one request and the next. Where that
    doesn't decide it (no copy in Sent, or both there), received time and then id settle it.

    What is collapsed away is not dropped. Those are real messages on the server, and an action on
    the survivor has to reach them, or trashing a mail to yourself would leave its twin sitting in
    Sent and unstarring it would leave the thread starred. They ride along under `duplicates`, which
    is what the client fans its actions out over (see utils/mailCopies); only the display reads the
    collapsed list.

    Drafts and mail with no Message-ID are left alone: a draft has no delivered twin, and an absent
    header is not an identity.
    """

    groups: dict[str, list[dict]] = {}
    for mail in mails:
        if mail.get("draft") or not mail.get("message_id"):
            continue
        groups.setdefault(mail["message_id"], []).append(mail)

    duplicated = [group for group in groups.values() if len(group) > 1]
    if not duplicated:
        return mails

    def in_sent(mail: dict) -> bool:
        return any(mb["mailbox_id"] == sent_mailbox for mb in mail["mailboxes"])

    merged: dict[str, dict] = {}
    absorbed: set[str] = set()
    for group in duplicated:
        survivor = min(group, key=lambda mail: (in_sent(mail), str(mail["received_at"] or ""), mail["id"]))
        copies = [mail for mail in group if mail["id"] != survivor["id"]]
        merged[survivor["id"]] = {
            **survivor,
            "duplicates": [{field: mail[field] for field in DUPLICATE_COPY_FIELDS} for mail in copies],
        }
        absorbed.update(mail["id"] for mail in copies)

    return [merged.get(mail["id"], mail) for mail in mails if mail["id"] not in absorbed]


def collapse_reactions(mails: list[dict]) -> list[dict]:
    """Fold each reaction onto the message it reacts to, and out of the thread.

    A reaction is a real mail, so a thread that leaves it in place reads as a run of near-empty
    replies between the messages people wrote. What the sender meant was a mark on one message, so
    that is where it goes: onto the target its `in_reply_to` names, under `reactions`, one entry for
    each person and emoji. Reactions add up rather than replace each other (see utils/reaction).

    What is folded away is not dropped, for the reason collapse_duplicate_copies gives: an action on
    the conversation has to reach it, or archiving a thread would leave a reaction behind in the
    Inbox. So it rides along under the target's `duplicates` as well.

    A reaction whose target is not in the list is left alone to render as an ordinary message: the
    pane hides junked and trashed mail, and a chip with nothing to sit on would lose it.
    """

    targets = {
        mail["message_id"]: mail for mail in mails if mail.get("message_id") and not mail["reacts_with"]
    }

    reactions: dict[str, dict[tuple[str, str], dict]] = {}
    copies: dict[str, list[dict]] = {}
    folded: set[str] = set()
    for mail in sorted(mails, key=lambda m: (str(m["received_at"] or ""), m["id"])):
        target = targets.get(mail.get("in_reply_to"))
        if not mail["reacts_with"] or not target:
            continue

        folded.add(mail["id"])
        copies.setdefault(target["id"], []).extend(
            [
                {field: mail[field] for field in DUPLICATE_COPY_FIELDS},
                *mail.get("duplicates", []),
            ]
        )
        sender = (mail.get("from_email") or "").lower()
        for emoji in mail["reacts_with"]:
            reactions.setdefault(target["id"], {}).setdefault(
                (sender, emoji_key(emoji)),
                {
                    "emoji": emoji,
                    "from_name": mail.get("from_name"),
                    "from_email": mail.get("from_email"),
                },
            )

    if not folded:
        return mails

    return [
        {
            **mail,
            "reactions": list(reactions[mail["id"]].values()),
            "duplicates": [*mail.get("duplicates", []), *copies[mail["id"]]],
        }
        if mail["id"] in reactions
        else mail
        for mail in mails
        if mail["id"] not in folded
    ]


def get_user_jmap_accounts() -> list[dict]:
    """Return the current user's JMAP accounts (id + display name), personal first.

    Ordered personal-first, then by name, so the merged All Inboxes list has a stable tie-break when
    two accounts have threads at the same timestamp.
    """

    # Only the accounts with mail for the user: one that shares just a calendar has no inbox.
    apps = get_account_apps()
    account_names = [account for account, has in apps.items() if has["mail"]]
    if not account_names:
        return []

    accounts = frappe.db.get_all(
        "JMAP Account",
        filters={"name": ["in", account_names]},
        fields=["name", "_name"],
    )
    personal = get_user_personal_jmap_account()
    accounts.sort(key=lambda a: (a["name"] != personal, a["_name"] or ""))
    return accounts


class SyncedChanges(ListChanges):
    """What a sync found for the lists, and whether some account's changes could not be fetched."""

    # The client waits longer before it asks again.
    failed: bool


@frappe.whitelist(methods=["POST"])
def sync_changes() -> SyncedChanges:
    """Catch the user's open lists up with their mail server now.

    What arrived or changed since the last look reaches every open list as a push's changes do,
    through the socket, and is returned for the one that asked. Mailbox ids are per account, so
    `new_mail_in` can name another account's folder; a list that reads one as its own only reads
    again for nothing.

    While an import has push frozen it does nothing, as a push does nothing then: the imported mail
    would be announced, and notified, as new mail arriving.

    An account that fails leaves the others to sync, and is answered as `failed` rather than as an
    error: the client asks every few seconds, and an error would log each ask.
    """

    found, failed = no_list_changes(), False
    user = frappe.session.user
    if not is_jmap_configured(user) or is_jmap_push_notifications_frozen(user):
        return SyncedChanges(**found, failed=failed)

    for account in get_user_jmap_accounts():
        try:
            found = merge_list_changes(found, sync_account_changes(user, account["name"]))
        except Exception:
            # To the push log rather than as an Error Log row, which would pile up on each ask.
            get_push_logger({"source": "sync", "account": account["name"]}).exception("sync-account-failed")
            failed = True
    return SyncedChanges(**found, failed=failed)


def mailbox_slug(mailbox: dict) -> str | None:
    """The name a folder goes by across accounts, from its JMAP wire object.

    Mailbox ids are per account, so they can't name "the same folder" in several of them. A system
    folder goes by its role, so "Sent" and "Sent Items" are one folder; any other goes by its name,
    lowercased with every run of other characters folded into a hyphen. Worked out from the live
    name rather than stored, so a rename made in any client is picked up as soon as it is fetched.

    None for a name with nothing left to route by.
    """

    if role := (mailbox.get("role") or "").lower():
        return role

    name = mailbox.get("name") or ""
    return re.sub(r"[\W_]+", "-", name.lower()).strip("-") or None


def is_empty_snoozed(mailbox: dict) -> bool:
    return (mailbox.get("role") or "").lower() == "snoozed" and not mailbox.get("totalThreads")


def is_listed_mailbox(mailbox: dict) -> bool:
    """Whether a mailbox shows in the folder list: system folders always, others while subscribed."""

    return bool(mailbox.get("role") or mailbox.get("isSubscribed"))


def unified_order(thread: dict) -> tuple:
    """Where a row sorts in a merged Inbox, as each account's own Inbox sorts it (see INBOX_SORT): by
    the date of the message its query placed it by, which a row dated by another (B11) differs from."""

    return (thread["pinned"], thread["returned"], thread.get("placed_at") or thread["received_at"])


@frappe.whitelist()
@logs_read("mail-list-read", summarize_rows)
def get_unified_threads(
    folder: str,
    limit: int,
    start: int = 0,
    filter_by: str | None = None,
    category: str | None = None,
    cursor: str | None = None,
) -> dict:
    """Returns a merged, newest-first page of a folder's threads across all of the user's accounts.

    `folder` is a slug (see mailbox_slug) or "starred". Each account contributes the threads of every
    listed mailbox with that slug; an account without one contributes nothing. Each thread is tagged
    with its owning account (`account`, `account_name`), the mailbox it was listed from
    (`view_mailbox`) and that account's Archive/Trash ids, so the client can open it in — and act on it
    within — the correct JMAP account.

    Each account's list is read on from where the page before left it: `cursor`, the `next_cursor`
    that page answered, holds where each account's list stands (see unified_anchors). The windows are
    merged by the order every account sorts by, so a row left out of one page leads the next, and no
    account is read again from its start.
    """

    accounts = get_user_jmap_accounts()
    limit = valid_limit(limit)
    if not accounts or not folder:
        return {"rows": [], "has_more": False, "next_cursor": None, "unavailable_accounts": []}
    anchors = parse_unified_cursor(cursor)
    sources = []
    unavailable: list[str] = []
    for account in accounts:
        account_id = account["name"]
        try:
            mailboxes = get_cached_mailboxes(account_id)
        except Exception:
            # One account the server can't answer for costs the merged list only its rows (B1).
            log_mail_error(
                _("Failed to read an account for All Inboxes"), frappe.get_traceback(with_context=True)
            )
            unavailable.append(account_id)
            continue
        view_mailboxes = [STARRED_FOLDER] if folder == STARRED_FOLDER else folder_mailboxes(mailboxes, folder)
        for view_mailbox in view_mailboxes:
            key = f"{account_id}|{view_mailbox}"
            if anchors.get(key) is False:
                continue
            # Only the merged Inbox holds pins at its top: any other merged folder lists by date, and
            # so must each account's list that feeds it, or its pins would lead it out of turn.
            view = list_view(
                account_id,
                view_mailbox,
                limit,
                cursor=anchors.get(key) or None,
                filter_by=filter_by,
                category=category,
                pins=folder == "inbox",
            )
            sources.append((key, account, view))

    # Every account's window in one round trip (P12), then each one's rows.
    pages = conversations.list_pages([view.window for _key, _account, view in sources], isolate=True)
    listings = []
    failed = []
    for (key, account, view), read in zip(sources, pages, strict=True):
        if read is None:
            log_mail_error(_("Failed to read an account for All Inboxes"), view.account)
            unavailable.append(view.account)
            failed.append(key)
            continue
        page = rows_of(view, read)
        placed_at = {
            conversation.thread_id: next(
                (m["received_at"] for m in conversation.messages if m["id"] == conversation.match_id), None
            )
            for conversation in read.conversations
        }
        for thread in page["rows"]:
            thread["placed_at"] = placed_at.get(thread["thread_id"])
            thread["account"] = view.account
            thread["account_name"] = account["_name"]
            thread["view_mailbox"] = view.mailbox
            # The account's own folders, which the row is filed by (see suite.mail.filing): the merged
            # list spans accounts, and Sent tells your mail from what you received.
            for role in ("inbox", "sent", "archive", "trash"):
                thread[role] = view.ids_by_role.get(role)
        listings.append((key, page))

    # Two folders of one account can share a slug ("Receipts" and "receipts"), and a thread can sit in
    # both — it is listed once, from the first. A reaction-only row is never shown (see get_threads).
    listed: set[tuple[str, str]] = set()
    listed_by_account: list[list[dict]] = []
    for _key, page in listings:
        kept = []
        for thread in page["rows"]:
            if thread["reaction_only"] or (thread["account"], thread["thread_id"]) in listed:
                thread["skipped"] = True
                continue
            listed.add((thread["account"], thread["thread_id"]))
            kept.append(thread)
        listed_by_account.append(kept)

    # Each account pins first (see suite.mail.pins), so the merged list does too. The merge only
    # interleaves the accounts' lists, each in the order its query placed it, by the date it placed
    # each row by: sorted all together by the rows' own dates, a row placed by one message and dated
    # by another (B11) went out of its turn, the rows taken of its list were no longer its first, and
    # the next page showed some again.
    rows = list(islice(heapq.merge(*listed_by_account, key=unified_order, reverse=True), limit))
    taken = {id(thread) for thread in rows}
    # A list that could not be read stays where it stood, or the next page started it over.
    next_anchors = {key: anchor for key, anchor in anchors.items() if anchor is False or (key in failed)}
    for key, page in listings:
        if (anchor := unified_anchor(page, taken, anchors.get(key))) is not None:
            next_anchors[key] = anchor
    for thread in (t for _key, page in listings for t in page["rows"]):
        thread.pop("skipped", None)
        thread.pop("placed_at", None)

    for account in {thread["account"] for thread in rows}:
        add_user_images_to_emails(account, [thread for thread in rows if thread["account"] == account])
    has_more = any(anchor is not False for anchor in next_anchors.values()) or len(listings) > len(
        [key for key, _page in listings if key in next_anchors]
    )
    return {
        "rows": rows,
        "has_more": has_more,
        "next_cursor": json.dumps(next_anchors, separators=(",", ":")) if has_more else None,
        "unavailable_accounts": list(dict.fromkeys(unavailable)),
    }


def parse_unified_cursor(cursor: str | None) -> dict[str, str | bool]:
    """Where each account's list stands in a merged folder: an anchor (see list_page) for a list
    read part way, `False` for one read to its end. Absent, a list starts from its top."""

    if not cursor:
        return {}
    try:
        anchors = json.loads(cursor)
    except ValueError:
        anchors = None
    if not isinstance(anchors, dict) or not all(
        isinstance(key, str) and (isinstance(value, str) or value is False) for key, value in anchors.items()
    ):
        frappe.throw(_("The list's position is not one it gave out."), frappe.ValidationError)
    return anchors


def unified_anchor(page: dict, taken: set[int], before: str | bool | None) -> str | bool | None:
    """Where one account's list stands once the merged page has taken what it took of it.

    The rows taken are the first of its own order, since the merge keeps every account's order; the
    rows it never shows (`skipped`) right after them go with them. Taken to its end, the list stands
    where its page ended, or at its end; with nothing taken, where it stood.
    """

    rows = page["rows"]
    through = -1
    for index, thread in enumerate(rows):
        if id(thread) not in taken and not thread.get("skipped"):
            break
        through = index
    if through == len(rows) - 1:
        return page["next_cursor"] if page["has_more"] else False
    return rows[through]["match_id"] if through >= 0 else before


def validate_tab(category: str) -> Category:
    """The Inbox tab `category` names, or a ValidationError if it names none."""

    tab = next((tab for tab in classification.inbox_tabs() if tab.value == category), None)
    if not tab:
        frappe.throw(_("{0} is not a tab of the Inbox.").format(category), frappe.ValidationError)
    return tab


# How many of a tab's newest conversations its card names the senders of (see useCategoryCards).
TAB_NEWEST = 10


class TabMail(TypedDict):
    """One of a tab's newest conversations, as its card names it: when its newest mail came, and
    who from."""

    received_at: str
    from_name: str | None
    from_email: str


class TabState(TypedDict):
    unread: int
    # Newest first; none for Primary, which has no card.
    newest: list[TabMail]


def read_tabs(account: str, mailboxes: list[str]) -> dict[Category, TabState]:
    """Each Inbox tab of an account's `mailboxes`: how many of its threads are unread (a thread is
    when a message of it in the mailboxes is), and its newest conversations. One batch asks for
    every tab, so a phone's cards and a desktop's tab order cost no read of their own."""

    tabs = classification.inbox_tabs()
    if not tabs or not mailboxes:
        return {}

    in_mailboxes = (
        {"inMailbox": mailboxes[0]}
        if len(mailboxes) == 1
        else {"operator": "OR", "conditions": [{"inMailbox": mailbox} for mailbox in mailboxes]}
    )
    client = get_account_client(account)
    with client.batch() as b:
        unread = {
            tab: b.mail.email.query(
                filter={
                    "operator": "AND",
                    "conditions": [in_mailboxes, {"notKeyword": "$seen"}, tab_filter(tab, tabs)],
                },
                collapseThreads=True,
                calculate_total=True,
                limit=0,
            )
            for tab in tabs
        }
        newest = {}
        for tab in tabs:
            if tab == Category.PRIMARY:
                continue
            query = b.mail.email.query(
                filter={"operator": "AND", "conditions": [in_mailboxes, tab_filter(tab, tabs)]},
                sort=conversations.NEWEST_FIRST,
                collapseThreads=True,
                limit=TAB_NEWEST,
            )
            newest[tab] = b.mail.email.get(ids=query.ref_ids(), properties=["id", "from", "receivedAt"])
    return {
        tab: TabState(
            unread=query.result.total or 0,
            newest=[tab_mail(email.to_wire()) for email in newest[tab].result.items] if tab in newest else [],
        )
        for tab, query in unread.items()
    }


def tab_mail(email: dict) -> TabMail:
    sender = (email.get("from") or [{}])[0]
    return TabMail(
        received_at=normalize_utc_z(email["receivedAt"]),
        from_name=sender.get("name"),
        from_email=sender.get("email") or "",
    )


def tab_counts(states: dict[Category, TabState]) -> list[dict]:
    """The Inbox's tabs, in order, each with its unread count and newest conversations in `states`."""

    return [
        {
            "category": tab.value,
            "unread_threads": states[tab]["unread"] if tab in states else 0,
            "newest": states[tab]["newest"] if tab in states else [],
        }
        for tab in classification.inbox_tabs()
    ]


@frappe.whitelist()
def get_tab_counts(account: str, mailbox: str) -> list[dict]:
    """The Inbox's tabs, in order, each with how many of its threads in `mailbox` are unread and its
    newest conversations.

    Empty when the Inbox isn't split into tabs. Only for the account's own users: the newest
    conversations name who wrote, which a System Manager outside the account may not read (B7).
    """

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    return tab_counts(read_tabs(account, [mailbox]))


def folder_mailboxes(mailboxes: list[dict], folder: str) -> list[str]:
    """The ids among an account's `mailboxes` that make up a merged `folder`, a slug as for
    `get_unified_threads`."""

    return [m["id"] for m in mailboxes if is_listed_mailbox(m) and mailbox_slug(m) == folder]


@frappe.whitelist()
def get_unified_tab_counts(folder: str) -> list[dict]:
    """The Inbox's tabs, in order, each with how many of its threads are unread across the user's
    accounts, and its newest conversations of them all.

    `folder` is a slug, as for `get_unified_threads`. An account that answers with an error is left out
    rather than failing the rest.
    """

    merged: dict[Category, TabState] = {}
    for account in get_user_jmap_accounts():
        account_id = account["name"]
        try:
            states = read_tabs(account_id, folder_mailboxes(get_cached_mailboxes(account_id), folder))
        except MethodError:
            continue
        for tab, state in states.items():
            held = merged.setdefault(tab, TabState(unread=0, newest=[]))
            held["unread"] += state["unread"]
            held["newest"] = sorted(
                held["newest"] + state["newest"], key=lambda mail: mail["received_at"], reverse=True
            )[:TAB_NEWEST]

    return tab_counts(merged)


# How many messages a clearing takes at a time. It goes on, a batch at a time, until none are left.
CLEAR_BATCH = 1000


def clearing_filter(
    mailbox: str, tab: Category | None, read: bool, filter_by: str | None, pin: str = PINNED_KEYWORD
) -> dict:
    """The messages a clearing takes from a `mailbox`: those its list shows (the Inbox `tab`, as far as
    the list's filter, `filter_by`, shows it), only the unread ones when marking `read`. `pin` is the
    folder's pin (see suite.mail.pins), the Inbox's unless it is another's."""

    conditions: list[dict] = [{"inMailbox": mailbox}]
    if tab:
        conditions.append(tab_filter(tab, classification.inbox_tabs()))
    if condition := list_filter(filter_by):
        conditions.append(condition)
    # Reading a pinned conversation takes nothing away; clearing it away would undo the pin's point.
    conditions.append({"notKeyword": "$seen"} if read else {"notKeyword": pin})
    return all_of(conditions)


@frappe.whitelist()
def clear_list(
    action: str,
    account: str | None = None,
    mailbox: str | None = None,
    folder: str | None = None,
    category: str | None = None,
    filter_by: str | None = None,
) -> dict:
    """Clears a list in one go: marks its unread mail read (`read`), or archives it or moves it to Trash.

    The list is an account's `mailbox`, or a `folder` across every account (a slug, as for
    `get_unified_threads`), narrowed as it shows to an Inbox `category` and by its filter
    (`filter_by`). Only reading reaches Primary or a whole mailbox: archiving or trashing everything
    at once is for the tabs that hold bulk mail, not the mail that needs you.

    It goes a batch at a time until nothing is left. Returns what each account cleared, for Undo (and
    for a move, where each message was), and the accounts that failed part way: what they cleared
    before failing is kept, so it can still be undone.
    """

    if action not in ("read", "archive", "trash"):
        frappe.throw(_("Unknown clearing: {0}").format(action), frappe.ValidationError)
    read = action == "read"
    tab = validate_tab(category) if category else None
    if not read and tab in (None, Category.PRIMARY):
        frappe.throw(_("Only a category other than Primary is cleared all at once."), frappe.ValidationError)
    if folder:
        accounts = [a["name"] for a in get_user_jmap_accounts()]
    elif account and mailbox:
        accounts = [account]
    else:
        frappe.throw(_("A mailbox or a folder is required."), frappe.ValidationError)

    cleared: list[dict] = []
    failed: list[str] = []
    for account_id in accounts:
        done: dict = {"account": account_id, "ids": []}
        if not read:
            done["mails"] = []
        # A message the clear left where it was is not taken again, so the clearing ends.
        taken: set[str] = set()
        try:
            # Only a move spares the pins, so reading needs no Inbox to tell whose keyword they carry.
            inbox = None if read else get_mailbox_id_by_role(account_id, "inbox")
            for mailbox_id in (
                folder_mailboxes(get_cached_mailboxes(account_id), folder) if folder else [mailbox]
            ):
                filter = clearing_filter(mailbox_id, tab, read, filter_by, pin_keyword(mailbox_id, inbox))
                while ids := [
                    id
                    for id in query_message_ids(account_id, filter, 0, CLEAR_BATCH)["ids"]
                    if id not in taken
                ]:
                    taken.update(ids)
                    if read:
                        # Only what the server marked read counts, so Undo marks unread nothing else.
                        changed, complete = try_set_seen(account_id, ids, True)
                        done["ids"].extend(changed)
                        if not complete:
                            raise frappe.ValidationError(_("Not all mail could be marked as read."))
                        continue
                    before = get_messages_mailboxes(account_id, ids)
                    moved, complete = try_move_messages(
                        account_id,
                        ids,
                        get_mailbox_id_by_role(
                            account_id, action, create_if_not_exists=True, raise_exception=True
                        ),
                    )
                    # Where each moved message was, for Undo to put it back: only the ones moved, so
                    # Undo never touches mail the clearing left alone.
                    done["ids"].extend(moved)
                    moved_ids = set(moved)
                    done["mails"].extend(m for m in before if m["id"] in moved_ids)
                    if not complete:
                        raise frappe.ValidationError(_("Not all mail could be moved."))
        except (MethodError, frappe.ValidationError):
            failed.append(account_id)
        if done["ids"]:
            cleared.append(done)
    return {"cleared": cleared, "failed": failed}


@frappe.whitelist()
def get_unified_folders() -> list[dict]:
    """Returns the folders of all of the user's accounts, merged by slug, with their unread counts summed.

    Mailbox is a JMAP-backed virtual DocType, so it can't be queried across accounts with a table
    filter. Each account's mailboxes are fetched live (a fresh Mailbox/get, bypassing the 1-hour
    mailboxes cache) — the same source the per-account badges use. A folder takes its name, icon and
    colour from the first account that has it, personal first.
    """

    if not can_use_mail(frappe.session.user):
        return []

    folders: dict[str, dict] = {}
    for account in get_user_jmap_accounts():
        client = get_account_client(account["name"])
        try:
            with client.batch() as b:
                h = b.mail.mailbox.get()
            mailboxes = [m.to_wire() for m in h.result.items]
        except MethodError:
            # A stale/revoked account answers with a method-level error; keep the list working for
            # the rest.
            continue

        for mailbox in mailboxes:
            slug = mailbox_slug(mailbox)
            # Snoozed shows only while it holds something (see isHiddenFolder).
            if not slug or not is_listed_mailbox(mailbox) or is_empty_snoozed(mailbox):
                continue

            folder = folders.setdefault(
                slug,
                {
                    "slug": slug,
                    "name": mailbox["name"],
                    "role": (mailbox.get("role") or "").lower() or None,
                    "unread_threads": 0,
                    "unread_by_account": {},
                    "accounts": [],
                    "_mailbox": (account["name"], mailbox["id"]),
                },
            )
            unread = cint(mailbox.get("unreadThreads"))
            folder["unread_threads"] += unread
            # What each account adds to the sum, for the account switcher to say where the unread
            # mail is. Two folders of one account can share a slug, so this adds up too.
            by_account = folder["unread_by_account"]
            by_account[account["name"]] = by_account.get(account["name"], 0) + unread
            if account["name"] not in folder["accounts"]:
                folder["accounts"].append(account["name"])

    # Icon and colour are Mailbox Settings, kept per account; the folder wears its first account's.
    owners = [folder.pop("_mailbox") for folder in folders.values()]
    if owners:
        settings = frappe.db.get_all(
            "Mailbox Settings",
            filters={
                "account": ["in", list({account for account, _id in owners})],
                "mailbox_id": ["in", list({mailbox_id for _account, mailbox_id in owners})],
            },
            fields=["account", "mailbox_id", "icon", "color"],
        )
        by_owner = {(s.account, s.mailbox_id): s for s in settings}
        for folder, owner in zip(folders.values(), owners, strict=False):
            s = by_owner.get(owner)
            folder["icon"] = s.icon if s else None
            folder["color"] = s.color if s else None

    def order(folder: dict) -> tuple:
        role = folder["role"]
        if role:
            rank = UNIFIED_ROLE_ORDER.index(role) if role in UNIFIED_ROLE_ORDER else len(UNIFIED_ROLE_ORDER)
            return (0, rank, "")
        return (1, 0, folder["name"].lower())

    return sorted(folders.values(), key=order)


def get_inbox_unread_by_account() -> list[dict]:
    """Returns the unread Inbox thread count of each of the user's accounts, personal first.

    Each entry is the account's id (`account`), its address (`name`) and its count (`unread`). An
    account whose mailboxes cannot be read is left out.

    Mailbox is a JMAP-backed virtual DocType, so it can't be queried across accounts with a table
    filter. Each account's Inbox unread count is fetched live (a fresh Mailbox/get, bypassing the
    1-hour mailboxes cache) — the same source the per-account inbox badge uses.
    """

    if not can_use_mail(frappe.session.user):
        return []

    unread: list[dict] = []
    for account in get_user_jmap_accounts():
        client = get_account_client(account["name"])
        try:
            with client.batch() as b:
                h = b.mail.mailbox.get()
            mailboxes = h.result.items
        except MethodError:
            # A stale/revoked account answers with a method-level error; the old client
            # treated that as "no mailboxes" — keep the badge working for the rest.
            continue
        for mailbox in mailboxes:
            wire = mailbox.to_wire()
            if (wire.get("role") or "").lower() == "inbox":
                unread.append(
                    {
                        "account": account["name"],
                        "name": account["_name"],
                        "unread": cint(wire.get("unreadThreads")),
                    }
                )
                break

    return unread


@frappe.whitelist()
def get_all_inbox_unread_count() -> int:
    """Returns the total unread Inbox thread count across all of the user's accounts (sidebar badge)."""

    return sum(account["unread"] for account in get_inbox_unread_by_account())


# Of a message, what changes: what the view's index carries, and the only part of a message any
# change to it touches. What a message says (`content_of`) never changes (RFC 8621 §4.1).
INDEX_FIELDS = ("id", "received_at", "seen", "draft", "flagged", "junk", "unscreened")


def relevant_in_view(
    messages: list[dict], view: str | None, trash: str | None, junk: str | None
) -> list[dict]:
    """The messages of a conversation a view shows, as the pane has always chosen them.

    Junk and Trash show their own mail; every other view leaves theirs out, and a search shows the
    lot. Unlike a list row (`visible_in_mailbox`) nothing stands in when nothing is left: the view
    has nothing to show, and says so.
    """

    def is_in(message: dict, mailbox: str | None) -> bool:
        return bool(mailbox) and any(mb["mailbox_id"] == mailbox for mb in message["mailboxes"])

    if not view or view == "search":
        return messages
    if trash and view == trash:
        return [m for m in messages if is_in(m, trash)]
    if junk and view == junk:
        return [m for m in messages if m.get("junk") or is_in(m, junk)]
    return [m for m in messages if not is_in(m, trash) and not m.get("junk")]


def index_entry(message: dict, inbox: str | None = None) -> dict:
    """A message of a conversation as the view's index lists it, every copy of it beside it."""

    entry = {
        **{field: message.get(field) for field in INDEX_FIELDS},
        "unscreened": cint(message.get("unscreened")),
        "mailbox_ids": [mb["mailbox_id"] for mb in message["mailboxes"]],
    }
    if pinned := message.get("pinned_in"):
        entry["pinned_in"] = pinned
    if reactions := message.get("reactions"):
        entry["reactions"] = reactions
    if copies := message.get("duplicates"):
        entry["duplicates"] = [
            {
                **{field: copy.get(field) for field in INDEX_FIELDS if field != "unscreened"},
                "mailbox_ids": [mb["mailbox_id"] for mb in copy["mailboxes"]],
            }
            for copy in copies
        ]
    return entry


def content_of(message: dict, *, full: bool = False) -> dict:
    """What a message read in full says, its body cut to `CLIP_BYTES` unless `full` or a draft: a
    draft opens in the composer, which saves and sends what it was given, so a draft cut short would
    lose its end for good."""

    serialized = serialize_mail(message)
    content = {
        field: value
        for field, value in serialized.items()
        if field not in ("seen", "junk", "flagged", "draft", "mailboxes", "unscreened", "pinned_in")
    }
    content["clipped"] = 0
    if not (full or message.get("draft")) and (
        clipped := conversations.clip_html(content.get("html_body") or "")
    ):
        content["html_body"] = clipped
        content["clipped"] = 1
    return content


def read_contents(account: str, ids: list[str], *, full: bool = False) -> list[dict]:
    """The content of each message `ids` name that the account holds, in that order."""

    contents = [content_of(message, full=full) for message in get_messages(account, ids)]
    add_reaction_refusals(account, contents)
    return add_user_images_to_emails(account, contents, is_thread=True)


@frappe.whitelist()
@logs_read(
    "mail-conversation-open",
    lambda opened: {"messages": len(opened["index"]), "heads": len(opened["messages"])},
)
def open_conversation(
    account: str,
    thread_id: str,
    view: str | None = None,
    match: str | None = None,
    contents: bool = True,
) -> dict:
    """A conversation as a view opens it: an index of every message it shows, oldest first, and the
    content of those it opens on (`open_ids`).

    The index is what the fold and the view's actions work from, a few dozen bytes a message, so
    opening costs the same few requests however long the conversation is; the rest of its content
    comes from `read_messages` as the fold is opened. `view` is the folder it is opened from, or
    "search" (`match` naming the message it was found by), and decides which mail it shows, as the
    view's list does.
    """

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    ids_by_role = {(m.get("role") or "").lower(): m["id"] for m in get_cached_mailboxes(account)}
    inbox, sent = ids_by_role.get("inbox"), ids_by_role.get("sent")
    skeletons = conversations.read_conversation(account, thread_id)
    shown = relevant_in_view(skeletons, view, ids_by_role.get("trash"), ids_by_role.get("junk"))
    if not shown:
        return {"thread_id": thread_id, "subject": None, "index": [], "messages": []}

    collapsed = collapse_reactions(collapse_duplicate_copies([serialize_mail(m, inbox) for m in shown], sent))
    index = [index_entry(message) for message in collapsed]
    return {
        "thread_id": thread_id,
        "subject": written_messages(skeletons)[0]["subject"],
        "index": index,
        # Read again while open, the reader holds the content already (`contents` false).
        "messages": read_contents(account, conversations.open_ids(index, match))
        if cint(contents) or str(contents).lower() == "true"
        else [],
    }


@frappe.whitelist()
def read_messages(account: str, ids: list[str], full: bool = False) -> list[dict]:
    """The content of up to `READ_LIMIT` messages of the account, each body cut to `CLIP_BYTES`
    unless `full`. An id the account doesn't hold is left out.

    Content never changes, so a message once read is kept by the browser for the session and by the
    cache for good: reading it again costs no request to the mail server.
    """

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    ids = list(dict.fromkeys(ids or []))
    if len(ids) > conversations.READ_LIMIT:
        frappe.throw(
            _("At most {0} messages can be read at once.").format(conversations.READ_LIMIT),
            frappe.ValidationError,
        )
    return read_contents(account, ids, full=cint(full) == 1 or str(full).lower() == "true")


@frappe.whitelist()
def get_attachment(account: str, blob_id: str, filename: str | None = None) -> None:
    """Fetches and returns the attachment."""

    if not blob_id:
        frappe.throw(_("Blob ID is required."))

    content = fetch_blob(account, blob_id, filename)

    frappe.local.response.filename = filename or blob_id
    frappe.local.response.filecontent = content
    frappe.local.response.type = "download"


def serialize_thread(
    messages: list[dict],
    thread_messages: list[dict],
    latest: dict | None = None,
    first: dict | None = None,
    sent_mailbox: str | None = None,
    inbox_mailbox: str | None = None,
    roles: dict[str, str] | None = None,
    match_id: str | None = None,
    with_draft: bool = False,
) -> dict:
    """Serializes a thread for response.

    Both `messages` (the thread's messages within the current mailbox) and `thread_messages` (the
    conversation this view can show — see `visible_in_mailbox`) are expected ordered oldest to newest.
    The list-view summary fields are derived from `latest` (defaulting to the latest of `messages`),
    except `subject`, which comes from `first`, the conversation's opening message (the thread's
    original subject, without the "Re:" its replies carry — it defaults to the earliest message given,
    which is only the true first when nothing has been filtered out), and the row's date, which comes
    from the latest of `messages` so that a mailbox dates a thread by its own newest message. The
    row carries none of the messages, whose number has no bound: its cast, count, folders and what
    Archive would do are worked out from them (see suite.mail.row_summary), by the account's folders
    `roles`. `with_draft` (Drafts) adds its newest draft, which opens from the list; `match_id` (a
    search) the copies of the message it found, which its actions reach.
    """

    first = first or thread_messages[0]
    latest = latest or messages[-1]
    # The row's identity, state and date come from the thread's representative message in the CURRENT
    # mailbox (`messages` is scoped to it), so its folder tags, junk/flag/seen and its place in the list
    # reflect THIS view — not a sibling message that was moved to Junk/Trash/Sent. The remaining display
    # fields (preview/sender) come from `latest` (most recent activity across the whole conversation).
    # For single-mailbox threads `current` and `latest` are the same message, so nothing changes.
    current = messages[-1]

    # From the current-mailbox message: identity + state (so star/junk actions target the right mail),
    # and the date. Dating a row by the whole conversation moved a thread the moment you answered it:
    # the reply lands in Sent, never in the Inbox, yet it redated the Inbox row to now and carried it
    # out of the day the mail it answers arrived on. A mailbox orders its rows by this date — the server
    # pages them mailbox-scoped and the client re-sorts by the same field — so it has to be the newest
    # message the mailbox itself holds.
    current_fields = ["name", "id", "mailboxes", "seen", "junk", "flagged", "received_at"]
    shown = collapse_reactions(
        collapse_duplicate_copies(
            [serialize_mail(message, inbox_mailbox) for message in thread_messages], sent_mailbox
        )
    )
    # From the most recent activity: what the row says the conversation is about.
    activity_fields = [
        "thread_id",
        "from_name",
        "from_email",
        "recipients",
        "draft",
        "preview",
    ]
    return {
        **{field: current[field] for field in current_fields},
        **{field: latest[field] for field in activity_fields},
        # Starred while any message the view shows is — what the Starred folder lists by
        # (someInThreadHaveKeyword). Read off the row's own message, a thread starred by an older one
        # sat in Starred with a hollow star.
        "flagged": cint(any(message.get("flagged") for message in thread_messages)),
        # A thread waits on a decision while any of its mail here is from an unscreened sender; these are
        # those senders, in the order they first wrote, so deciding the thread can decide them all.
        "unscreened": cint(any(is_unscreened_message(message) for message in messages)),
        "unscreened_senders": list(
            dict.fromkeys(
                message["from_email"]
                for message in messages
                if is_unscreened_message(message) and message.get("from_email")
            )
        ),
        "subject": first["subject"],
        "attachments": serialize_attachments(latest.get("attachments", [])),
        **row_summary.summary_of(shown, latest, {"sent": sent_mailbox, **(roles or {})}),
        **(
            {"draft_message": next((m for m in reversed(shown) if m.get("draft")), None)}
            if with_draft
            else {}
        ),
        **(
            {
                "match_copies": [
                    {field: copy[field] for field in DUPLICATE_COPY_FIELDS}
                    for copy in row_summary.match_copies_of(shown, match_id)
                ]
            }
            if match_id
            else {}
        ),
    }


# What every message carries, its skeleton included (see suite.mail.conversations).
MESSAGE_FIELDS = (
    "name",
    "message_id",
    "id",
    "thread_id",
    "from_name",
    "from_email",
    "subject",
    "received_at",
    "draft",
    "seen",
    "junk",
    "flagged",
    "mailboxes",
)
# What only a message read in full carries.
CONTENT_FIELDS = ("html_body", "preview", "recipients", "reply_to")


def serialize_mail(mail: dict, inbox_mailbox: str | None = None) -> dict:
    """Serializes mail for response. `inbox_mailbox`, the account's Inbox, tells its pin apart.

    A skeleton (`has_body` 0) is serialized without content: no body, recipients, reply-to or
    attachments, which only a full read holds.
    """

    has_body = cint(mail.get("has_body", 1))
    serialized = {
        **{field: mail[field] for field in MESSAGE_FIELDS},
        "has_body": has_body,
        "in_reply_to": mail.get("in_reply_to"),
        "reacts_with": read_reactions(mail),
        "unscreened": cint(is_unscreened_message(mail)),
        # The folders it is pinned in, by id (see suite.mail.pins).
        "pinned_in": pinned_in(mail, inbox_mailbox),
    }
    if not has_body:
        return serialized

    # text_body is only rendered as a fallback when html_body is empty (the UI renders
    # `html_body || text_body`), so omit the redundant copy whenever there's HTML.
    html = mail.get("html_body") or ""
    return {
        **serialized,
        **{field: mail[field] for field in CONTENT_FIELDS},
        "text_body": "" if html else mail.get("text_body", ""),
        "mailing_list": cint(mail.get("mailing_list")),
        "attachments": serialize_attachments(mail.get("attachments", [])),
        # The part has no filename, so it never survives `serialize_attachments`: the UI asks for
        # the parsed report by the message's id instead (see DeliveryStatusBanner).
        "dsn_blob_id": dsn_blob_id(mail),
    }


def serialize_attachments(attachments: list[dict]) -> list[dict]:
    """Serializes attachment for response."""

    attachment_fields = ["filename", "type", "size", "blob_id", "disposition", "cid", "url"]

    return [
        {field: attachment[field] for field in attachment_fields}
        for attachment in attachments
        if attachment.get("filename")
    ]


@frappe.whitelist()
def get_delivery_status(account: str, id: str) -> dict:
    """Returns the delivery report bounce `id` carries, linked to the sent message it is about."""

    return get_delivery_report(account, id)


@frappe.whitelist()
def fetch_attachment(account: str, blob_id: str) -> Response:
    """Returns the content of an attachment."""

    return Response(fetch_blob(account, blob_id), mimetype="application/octet-stream")


@frappe.whitelist()
def fetch_attachments_as_zip(account: str, attachments: JSONList[dict]) -> Response:
    """Returns the provided attachments bundled into a ZIP archive."""

    attachments = [a for a in attachments if a.get("blob_id")]
    if not attachments:
        frappe.throw(_("No attachments to download."))

    blobs = [(a["blob_id"], a.get("filename")) for a in attachments]
    contents = fetch_blobs(account, blobs)

    buffer = io.BytesIO()
    used_names = {}
    with zipfile.ZipFile(buffer, "w", zipfile.ZIP_DEFLATED) as zf:
        for attachment in attachments:
            content = contents.get(attachment["blob_id"])
            if content is None:
                continue

            filename = _get_unique_filename(attachment.get("filename") or "attachment", used_names)
            zf.writestr(filename, content)

    return Response(buffer.getvalue(), mimetype="application/zip")


def _get_unique_filename(filename: str, used_names: dict[str, int]) -> str:
    """Returns a unique filename, appending a counter to duplicates (e.g. "file (1).pdf")."""

    if filename not in used_names:
        used_names[filename] = 0
        return filename

    used_names[filename] += 1
    name, ext = os.path.splitext(filename)
    return f"{name} ({used_names[filename]}){ext}"


@frappe.whitelist()
def fetch_mail_as_eml(name: str) -> Response:
    """Returns the MIME message content of the mail as bytes for EML download."""

    doc = frappe.get_doc("Mail Message", name)
    doc.check_permission(permtype="read")

    content = doc.message or doc.get_mime_message()
    if isinstance(content, str):
        content = content.encode("utf-8")
    return Response(content, mimetype="message/rfc822")


def attachment_rows(attachments: list[dict] | None, held: dict | None = None) -> list[dict]:
    """The attachment rows of a new or updated draft, from what the composer sends.

    On an update, a row whose ``cid`` is in ``held``, the draft's current attachments, keeps the
    draft's own bytes: each save replaces the draft, so a blob id the composer read from an earlier
    version may no longer exist. A new upload under a held ``cid`` replaces them. Any other row names its bytes once: a blob already on the mail
    server (``blob_id``: a forwarded attachment) or a site file just uploaded (``file_url``). A
    blob wins over a file URL, so a download link riding along is never read as an upload.
    """

    rows = []
    for d in attachments or []:
        is_new_upload = d.get("file_url") and not d.get("blob_id")
        existing = (held or {}).get(d.get("cid"))
        if existing and not is_new_upload:
            d = {**existing.as_dict(), "cid": d["cid"]}
        elif not (d.get("blob_id") or d.get("file_url")):
            frappe.throw(_("Attachment with cid {0} not found in the current draft.").format(d.get("cid")))
        rows.append(
            {
                "file_url": "" if d.get("blob_id") else d.get("file_url", ""),
                "blob_id": d.get("blob_id") or "",
                "filename": d.get("file_name") or d.get("filename") or "",
                "type": d.get("type") or "",
                "size": d.get("size") or "",
                "disposition": d.get("disposition"),
                "cid": d.get("cid") or random_string(10),
            }
        )
    return rows


@frappe.whitelist()
def react(account: str, id: str, emoji: str) -> dict:
    """React to a message with an emoji.

    The client names the message and the emoji; everything else is read off the message. A reaction
    goes where a reply-all would, as Gmail's does, and goes now: Undo, the only way to take one back
    (see utils/reaction), is the client holding this call until its window closes. A hold on the
    server would make it a pending send, and bring the Outbox out to show it.
    """

    emoji = (emoji or "").strip()
    if not is_emoji(emoji):
        frappe.throw(_("A reaction has to be a single emoji."))

    target = next(iter(get_messages(account, [id])), None)
    if not target or target.get("draft") or not target.get("message_id"):
        frappe.throw(_("This message can't be reacted to."))

    identities = get_identities(account)
    if not identities:
        frappe.throw(_("This account has no address to send from."))

    # Asked of the server, not the cache: a message cached before this was read doesn't say.
    client = get_account_client(account)
    with client.batch() as b:
        h = b.mail.email.get(ids=[id], properties=MAILING_LIST_PROPERTIES)
    email = next(iter(h.result.items), None)
    own = {i["email"].lower() for i in identities}
    refusal = reaction_refusal(
        {**target, "mailing_list": bool(email and from_mailing_list(email.to_wire()))},
        own,
        _own_reactions_to(account, target, own),
    )
    if refusal:
        frappe.throw(refusal)

    from_email, from_name = reaction_identity(identities, account, target)
    recipients = reaction_recipients(identities, target, from_email)

    subject = target.get("subject") or ""
    text_body, html_body = reaction_bodies(
        emoji, _("{0} reacted via Frappe Mail").format(from_name or from_email)
    )

    doc = MailQueue._create(
        user=get_user_for_jmap_account(account, raise_exception=True),
        account=account,
        from_email=from_email,
        from_name=from_name,
        subject=subject if subject.lower().startswith("re:") else f"Re: {subject}",
        text_body=text_body,
        html_body=html_body,
        reaction=emoji,
        in_reply_to=target["message_id"],
        recipients=recipients,
    )
    if doc.status != "Submitted":
        frappe.throw(doc.error_message or _("Could not react to this message."))

    forget_submission(client, doc.submission_id)

    return {"id": doc.id, "thread_id": doc.thread_id}


def forget_submission(client: SuiteJMAPClient, submission_id: str | None) -> None:
    """Keep a reaction out of the Outbox's history, which lists what you sent, not what you marked.

    This removes the record and leaves the delivery alone (RFC 8621 7.5). The reaction has gone out
    by now, so failing here only leaves a row in the history, and must not report the reaction failed.
    """

    if not submission_id:
        return

    try:
        with client.batch() as b:
            b.submission.email_submission.set(destroy=[submission_id])
    except (MethodError, RequestError, TransportError):
        log_mail_error(
            _("Failed to remove a reaction from the Outbox"), frappe.get_traceback(with_context=True)
        )


def _own_reactions_to(account: str, target: dict, own: set[str]) -> int:
    """How many reactions the account has on this message already."""

    return sum(
        len(read_reactions(message))
        for message in conversations.read_conversation(account, target["thread_id"])
        if message.get("in_reply_to") == target["message_id"]
        and (message.get("from_email") or "").lower() in own
    )


def add_reaction_refusals(account: str, mails: list[dict]) -> None:
    """Say on each message why it can't be reacted to, for the button to show. `react` asks again.

    The list has its mail by now and this only annotates it, so identities that can't be read, as
    on an account shared without sending, leave the reader's own addresses unknown rather than
    failing the list.
    """

    try:
        own = {i["email"].lower() for i in get_cached_identities(account)}
    except (MethodError, RequestError, TransportError, CapabilityNotSupportedError, frappe.ValidationError):
        own = set()

    for mail in mails:
        own_reactions = sum(
            (reaction.get("from_email") or "").lower() in own for reaction in mail.get("reactions", [])
        )
        mail["cannot_react"] = reaction_refusal(mail, own, own_reactions)


def reaction_identity(identities: list[dict], account: str, target: dict) -> tuple[str, str]:
    """The address a reaction to this message is sent from, and its display name.

    The address the message reached is preferred, so the reaction goes out as the person the thread
    already knows; the account's default and then its first identity stand in otherwise.
    """

    by_email = {i["email"]: i for i in identities}
    addressed_to = [(r.get("email") or "").lower() for r in target.get("recipients") or []]
    default = (frappe.db.get_value("JMAP Account", account, "default_outgoing_email") or "").lower()

    identity = next(
        (by_email[email] for email in [*addressed_to, default] if email in by_email),
        identities[0],
    )
    return identity["email"], identity["_name"] or ""


def reaction_recipients(identities: list[dict], target: dict, from_email: str) -> list[dict]:
    """Everyone a reply-all to this message would reach, less the account itself.

    The author is addressed directly and the rest of the thread copied. Bcc recipients are not
    carried over: they were never visible to the thread. Mail you sent yourself has no other author,
    so the first of its recipients is addressed instead, and mail only to yourself goes back to you.
    """

    own = {i["email"].lower() for i in identities} | {from_email.lower()}
    author = target.get("reply_to") or [
        {"email": target.get("from_email"), "display_name": target.get("from_name")}
    ]
    others = [r for r in target.get("recipients") or [] if r.get("type") in ("To", "Cc")]

    recipients: dict[str, dict] = {}
    for type, candidates in (("To", author), ("Cc", others)):
        for candidate in candidates:
            email = (candidate.get("email") or "").lower()
            if email and email not in own and email not in recipients:
                recipients[email] = {
                    "type": type,
                    "email": email,
                    "display_name": candidate.get("display_name"),
                }

    rows = list(recipients.values())
    if not rows:
        return [{"type": "To", "email": from_email, "display_name": None}]
    rows[0]["type"] = "To"
    return rows


@frappe.whitelist()
def create_mail(
    account: str,
    from_email: str,
    to: list[dict],
    cc: list[dict],
    bcc: list[dict],
    subject: str | None,
    html_body: str | None,
    from_name: str = "",
    attachments: list[dict] | None = None,
    in_reply_to: str | None = None,
    in_reply_to_id: str | None = None,
    forwarded_from_id: str | None = None,
    save_as_draft: bool = False,
    send_at: str | None = None,
    undo_send: bool = False,
    remind_at: str | None = None,
) -> dict:
    """Creates new mail queue. `send_at` (UTC `...Z`) schedules delivery via FUTURERELEASE;
    `undo_send` instead holds delivery briefly so the sender can cancel from the undo toast.
    `remind_at` (UTC `...Z`) asks to be reminded then if nobody has answered (see suite.mail.reminders)."""

    remind_due = None if save_as_draft else check_reminder_time(remind_at, from_utc_z(send_at))
    doc_attachments = attachment_rows(attachments)

    recipients = []
    for type, emails in [("To", to), ("Cc", cc), ("Bcc", bcc)]:
        recipients += [
            {"type": type, "email": email.get("email"), "display_name": email.get("display_name")}
            for email in emails
        ]

    send_at = from_utc_z(send_at)
    undo_send_period = None
    if undo_send and not send_at and not save_as_draft:
        undo_send_period, send_at = get_undo_send_hold()

    doc = MailQueue._create(
        user=get_user_for_jmap_account(account, raise_exception=True),
        account=account,
        from_email=from_email,
        from_name=from_name,
        subject=subject,
        html_body=html_body,
        in_reply_to=in_reply_to,
        in_reply_to_id=in_reply_to_id,
        forwarded_from_id=forwarded_from_id,
        attachments=doc_attachments,
        recipients=recipients,
        save_as_draft=save_as_draft,
        send_at=send_at,
    )

    if not save_as_draft and doc.status == "Submitted":
        create_contacts_if_not_exists(account, doc.recipients)
        auto_accept_recipients(account, doc.recipients)
        remind_after_send(account, doc.thread_id, doc.id, remind_due)

    return {
        "name": doc.name,
        "id": doc.id,
        "status": doc.status,
        "error": doc.error_message,
        "thread_id": doc.thread_id,
        "submission_id": doc.submission_id,
        "send_at": to_utc_z(doc.send_at),
        "undo_send_period": undo_send_period,
    }


@frappe.whitelist()
def update_draft_mail(
    account: str,
    id: str,
    from_email: str,
    to: list[dict],
    cc: list[dict],
    bcc: list[dict],
    subject: str | None,
    html_body: str | None,
    from_name: str = "",
    attachments: list[dict] | None = None,
    submit: bool = False,
    send_at: str | None = None,
    undo_send: bool = False,
    remind_at: str | None = None,
) -> dict:
    """Creates new mail queue from existing draft message. `send_at` (UTC `...Z`) schedules delivery
    via FUTURERELEASE; `undo_send` instead holds delivery briefly so the sender can cancel from the
    undo toast. `remind_at` as in `create_mail`."""

    message = frappe.get_doc("Mail Message", f"{account}|{id}")
    message.check_permission(permtype="write")
    remind_due = check_reminder_time(remind_at, from_utc_z(send_at)) if submit else None

    message.from_email = from_email
    message.from_name = from_name
    message.subject = subject

    held = {a.cid: a for a in message.attachments if a.cid}
    message.attachments = []
    for row in attachment_rows(attachments, held):
        message.append("attachments", row)

    message.html_body = html_body

    message.recipients = []
    for type, emails in [("To", to), ("Cc", cc), ("Bcc", bcc)]:
        for email in emails:
            message.append(
                "recipients",
                {"type": type, "email": email.get("email"), "display_name": email.get("display_name")},
            )

    send_at = from_utc_z(send_at)
    undo_send_period = None
    if undo_send and submit and not send_at:
        undo_send_period, send_at = get_undo_send_hold()

    queue = message.submit(send_at=send_at) if submit else message.save_draft()

    if submit and queue.status == "Submitted":
        create_contacts_if_not_exists(account, message.recipients)
        auto_accept_recipients(account, message.recipients)
        remind_after_send(account, queue.thread_id, queue.id, remind_due)

    return {
        "name": queue.name,
        "id": queue.id,
        "status": queue.status,
        "error": queue.error_message,
        "thread_id": queue.thread_id,
        "submission_id": queue.submission_id,
        "send_at": to_utc_z(queue.send_at),
        "undo_send_period": undo_send_period,
    }


@frappe.whitelist()
def delete_mail(account: str, id: str) -> None:
    """Deletes the given mail."""

    delete_messages(account, [id])


@frappe.whitelist()
def get_mime_message(name: str) -> dict:
    """Fetches mail mime message and related data."""

    doc = frappe.get_doc("Mail Message", name)
    doc.check_permission(permtype="read")

    def get_mail_recipients(recipient_type):
        return ", ".join([d.email for d in doc.recipients if d.type == recipient_type])

    pass_or_fail = {1: _("'Pass'"), 0: _("'Fail'")}

    result = {
        "message": doc.message or doc.get_mime_message(),
        "message_id": {"label": _("Message ID"), "value": f"<{doc.message_id}>"},
        "created_at": {
            "label": _("Created at"),
            "value": _("{0} (Delivered after {1} seconds)").format(
                to_user_timezone(doc.sent_at).strftime("%a, %b %-d, %Y at %-I:%M %p"),
                round(doc.received_after),
            ),
        },
        "subject": {"label": _("Subject"), "value": doc.subject},
        "from": {"label": _("From"), "value": f"{doc.from_name} <{doc.from_email}>"},
        "to": {"label": _("To"), "value": get_mail_recipients("To")},
        "cc": {"label": _("CC"), "value": get_mail_recipients("Cc")},
        "bcc": {"label": _("BCC"), "value": get_mail_recipients("Bcc")},
    }

    if doc.spf_description:
        result["spf"] = {
            "label": _("SPF"),
            "value": _("{0} with IP {1}").format(pass_or_fail[doc.spf_pass], doc.from_ip),
            "description": doc.spf_description,
        }
    if doc.dkim_description:
        result["dkim"] = {
            "label": _("DKIM"),
            "value": pass_or_fail[doc.dkim_pass],
            "description": doc.dkim_description,
        }
    if doc.dmarc_description:
        result["dmarc"] = {
            "label": _("DMARC"),
            "value": pass_or_fail[doc.dmarc_pass],
            "description": doc.dmarc_description,
        }

    return result


@frappe.whitelist(methods=["POST"])
def act_on_conversations(
    account: str,
    view: str,
    thread_ids: list[str],
    action: str,
    mailbox: str | None = None,
    until: str | None = None,
    ids: list[str] | None = None,
    screen_action: str | None = None,
    leaves: str | None = None,
) -> dict:
    """Act on whole conversations, as listed in `view`, or in a search on the messages `ids` it found;
    the server finds the messages each reaches (see suite.mail.conversation_actions). Answers what it
    reached and the token that undoes it.

    `leaves` names the list the conversations leave, if they do: the client's hint, for taking rows
    off that list before the answer comes. The server has no use for it."""

    from suite.mail import conversation_actions

    return conversation_actions.act(
        account,
        view,
        thread_ids,
        action,
        mailbox=mailbox,
        until=until,
        ids=ids,
        screen_action=screen_action,
    )


@frappe.whitelist(methods=["POST"])
def undo_conversation_action(token: str) -> list[str]:
    """Put back what `act_on_conversations` changed, message by message; the ids put back."""

    from suite.mail import conversation_actions

    return conversation_actions.undo(token)


@frappe.whitelist()
def set_flagged(account: str, ids: list[str], flagged: bool) -> dict:
    """Sets flagged for mails."""

    set_flagged_status(account, ids, flagged)

    return {"ids": ids, "flagged": flagged}


@frappe.whitelist()
def pin_mails(account: str, ids: list[str], pinned: bool, mailbox: str | None = None) -> dict:
    """Pins or unpins a conversation in the folder it is pinned from, the Inbox unless `mailbox` names
    another, given its messages (see suite.mail.pins)."""

    # An action on a conversation that names none of its mail did nothing, and must not say it did.
    if not ids:
        frappe.throw(_("Account and Mail IDs are required."))
    return {"ids": set_pinned_status(account, ids, pinned, mailbox), "pinned": pinned}


@frappe.whitelist()
def snooze_mails(account: str, ids: list[str], until: str, leaves: str | None = None) -> Filed:
    """Hides a conversation until `until`, given its messages (see suite.mail.reminders). `leaves`
    names the list it leaves: the client's own hint, as in `file_mails`."""

    # An action on a conversation that names none of its mail did nothing, and must not say it did.
    if not ids:
        frappe.throw(_("Account and Mail IDs are required."))
    return snooze(account, ids, until)


@frappe.whitelist()
def unsnooze_mails(account: str, ids: list[str], leaves: str | None = None) -> Unsnoozed:
    """Brings a snoozed conversation back to the Inbox now (see suite.mail.reminders)."""

    # An action on a conversation that names none of its mail did nothing, and must not say it did.
    if not ids:
        frappe.throw(_("Account and Mail IDs are required."))
    return unsnooze(account, ids)


@frappe.whitelist()
def remind_if_no_reply(account: str, ids: list[str], remind_at: str) -> dict:
    """Reminds you at `remind_at` if nobody has answered the latest mail you sent in a conversation,
    given its messages (see suite.mail.reminders)."""

    return {"remind_at": remind_no_reply(account, ids, remind_at)}


@frappe.whitelist()
def cancel_reply_reminder(account: str, thread_id: str) -> None:
    cancel_no_reply(account, thread_id)


@frappe.whitelist()
def dismiss_returned_mail(account: str, thread_ids: list[str]) -> dict:
    """Takes returned conversations' marks off, so they fall back to their dates, and says which
    messages were marked for an Undo (see suite.mail.reminders)."""

    return dismiss_returned(account, thread_ids)


@frappe.whitelist()
def restore_returned_mail(account: str, ids: list[str], no_reply_ids: list[str]) -> None:
    """Puts back the marks `dismiss_returned_mail` took off: its Undo."""

    restore_returned(account, ids, no_reply_ids)


@frappe.whitelist()
def get_reply_reminder(account: str, thread_id: str) -> dict:
    """When you are to be reminded about a conversation if nobody answers, if you are."""

    return {"remind_at": get_no_reply(account, thread_id)}


@frappe.whitelist()
def set_mails_seen(account: str, ids: list[str], seen: bool) -> list[str]:
    """Sets seen status for the given mails."""

    set_seen_status(account, ids, seen)

    return ids


@frappe.whitelist()
def move_mails(account: str, ids: list[str], mailbox: str, clear_junk: bool = False) -> None:
    """Sets mailbox for mails."""

    if clear_junk:
        set_spam_status(account, ids, spam=False)
    move_messages_to_mailbox(account, ids, mailbox)


@frappe.whitelist()
def file_mails(
    account: str,
    ids: list[str],
    action: str,
    mailbox: str | None = None,
    screen_action: str | None = None,
    leaves: str | None = None,
    shows: dict | None = None,
) -> Filed:
    """Archives, unarchives, moves, junks, un-junks or trashes the given mails — a conversation's, usually — by
    the filing rules (see `suite.mail.filing`), optionally screening their senders with
    `screen_action` (Spam on Junk, Accepted on Not junk) in the same request.

    `leaves` names the list the conversation leaves (a mailbox id, or an All Inboxes folder), if it
    does, and `shows` the folders each message is expected in after: the client's own hints, for
    taking rows off that list and showing the rest refiled before the answer comes. The server has
    no use for either."""

    filed = file_messages(account, ids, action, mailbox)
    _screen_senders(account, filed["updated"], screen_action)
    return filed


@frappe.whitelist()
def add_mails_to_mailbox(account: str, ids: list[str], mailbox_id: str) -> None:
    """Adds mails to a mailbox without removing them from their existing mailboxes."""

    add_messages_to_mailbox(account, ids, mailbox_id)


@frappe.whitelist()
def remove_mails_from_mailbox(account: str, ids: list[str], mailbox_id: str) -> None:
    """Removes mails from a mailbox without deleting them."""

    remove_messages_from_mailbox(account, ids, mailbox_id)


def _screen_senders(account: str, ids: list[str], action: str | None) -> None:
    """Screen the senders of the given mails with `action` (Spam/Accepted), in the same request as
    the mail change — so marking junk/not-junk (and undoing it) updates the sender's rule atomically."""

    if not action:
        return

    from_emails = [m["from_email"] for m in conversations.read_skeletons(account, ids) if m.get("from_email")]
    if from_emails:
        _screen_email_addresses(account, from_emails, action=action)


@frappe.whitelist()
def set_mails_mailboxes(account: str, mails: list[dict], screen_action: str | None = None) -> None:
    """Restores each mail's exact mailbox membership and junk status (used to undo a move), optionally
    re-screening the senders with `screen_action` to reverse a junk/not-junk's screening on undo."""

    set_messages_mailboxes(account, mails)
    _screen_senders(account, [m["id"] for m in mails], screen_action)


@frappe.whitelist()
def set_mails_spam_status(
    account: str, ids: list[str], spam: bool, screen_action: str | None = None
) -> list[str]:
    """Sets spam status of the given mails, optionally screening their senders with `screen_action`
    (Spam on Junk, Accepted on Not Junk) in the same call."""

    set_spam_status(account, ids, spam)
    _screen_senders(account, ids, screen_action)

    return ids


@frappe.whitelist()
def empty_user_mailbox(account: str, mailbox: str) -> None:
    """Empties the given mailbox."""

    empty_mailbox(account, mailbox)


@frappe.whitelist()
def get_unsubscribe_options(account: str, ids: list[str]) -> dict:
    """How each of the given messages can be unsubscribed from (see suite.mail.unsubscribe)."""

    return unsubscribe.options(account, ids)


@frappe.whitelist(methods=["POST"])
@rate_limit(limit=30, seconds=60)
def unsubscribe_mail(account: str, id: str) -> str:
    """Unsubscribes from the list the message came from; returns which way went (see
    suite.mail.unsubscribe)."""

    return unsubscribe.unsubscribe(account, id)


@frappe.whitelist()
@logs_read("mail-list-read", summarize_rows)
def search_mails(
    account: str,
    filter: dict | None = None,
    limit: int = 5,
    start: int = 0,
    all_accounts: bool = False,
) -> dict:
    """Returns search results for the given query.

    By default the search is scoped to `account`. When `all_accounts` is truthy the query fans out
    across every JMAP account the user owns and the results are merged newest-first, so a mail can be
    found without remembering which account it landed in. Either way each result is tagged with its
    owning account (and that account's Inbox/Archive/Trash mailbox ids) so the client can open — and
    act on — it in the correct account.
    """

    limit = valid_limit(limit)
    if not filter:
        return {"rows": [], "total": 0}

    # `filter` may arrive carrying the search-page query blob (see MailboxView), which includes the
    # out-of-band `all_accounts` flag — drop it so it never becomes a bogus JMAP search condition.
    filter = {k: v for k, v in filter.items() if k != "all_accounts"}

    # The flag crosses the wire as a bool, an int, or a "true"/"1" string depending on the caller, so
    # normalize all truthy forms (cint("true") would be 0).
    if str(all_accounts).lower() in ("1", "true"):
        rows, total = _search_all_accounts(filter, limit=limit, start=start)
        return {"rows": rows, "total": total}

    rows, total = search_threads(account, normalize_filter(filter), start, limit)
    _tag_search_results(account, rows)

    return {"rows": rows, "total": total}


def search_threads(account: str, filter: dict, start: int, limit: int) -> tuple[list[dict], int]:
    """The conversations with mail matching a search, newest match first, and how many there are.

    A row is the whole conversation, as in a folder's list, but described by its newest matching
    message: the sender, snippet and date are the match's, so the snippet holds what was searched for
    and the row is dated when it happened. `match_id` names that message, for opening on it.
    """

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    page = conversations.list_page(account, filter, position=start, limit=limit)
    ids_by_role = {(m.get("role") or "").lower(): m["id"] for m in get_cached_mailboxes(account)}
    trash, junk = ids_by_role.get("trash"), ids_by_role.get("junk")

    found = []
    for conversation in page.conversations:
        messages = conversation.messages
        match = next((m for m in messages if m["id"] == conversation.match_id), None)
        if not match:
            continue
        # A reaction has no words to have matched but its fallback's, and the pane folds it away.
        written = written_messages(messages)
        if match not in written:
            match = written[-1]
        # Found in Trash or Junk, the conversation is shown as those folders show it; anywhere else,
        # as every other list does.
        if trash and any(mb["mailbox_id"] == trash for mb in match["mailboxes"]):
            where = trash
        elif junk and (match.get("junk") or in_mailbox_view(match, junk)):
            where = junk
        else:
            where = None
        visible = visible_in_mailbox(messages, where, trash, junk)
        found.append((match, written[0], visible))

    snippets = conversations.get_snippets(account, [match["id"] for match, _, _ in found])
    rows = []
    for match, first, visible in found:
        # A search row stands for the message it found, which its actions reach (D4): its read and
        # star state are that message's, any copy of it counting, not the conversation's newest.
        copies = [
            m for m in visible if match.get("message_id") and m.get("message_id") == match["message_id"]
        ]
        row = serialize_thread(
            [match],
            visible,
            {**match, **snippets.get(match["id"], {})},
            first=first,
            sent_mailbox=ids_by_role.get("sent"),
            inbox_mailbox=ids_by_role.get("inbox"),
            roles=ids_by_role,
            match_id=match["id"],
        )
        row["received_at"] = match["received_at"]
        row["match_id"] = match["id"]
        row["seen"] = cint(any(m.get("seen") for m in copies or [match]))
        row["flagged"] = cint(any(m.get("flagged") for m in copies or [match]))
        # What Archive and Unarchive would do to that message, which is all they reach.
        roles = {"sent": ids_by_role.get("sent"), **ids_by_role}
        row["can_archive"] = cint(row_summary.can_archive(copies or [match], roles))
        row["can_unarchive"] = cint(row_summary.can_unarchive(copies or [match], roles))
        rows.append(row)

    add_user_images_to_emails(account, rows, is_thread=False)
    # A conversation the query listed but the read could not show (its mail gone or replaced as it
    # was read) is not counted among the results either (B6).
    return rows, page.total - (page.listed - len(rows))


@frappe.whitelist()
def get_recent_threads_from(account: str, email: str, limit: int = 4) -> list[dict]:
    """The newest conversations with mail from one address, for the card about its sender, one
    message per conversation, newest first. Mail from them, not mail to them: the card is about what
    they have been sending, and your own mail to them read there as theirs.

    Summaries only, in one round trip: no bodies, avatars or account tags, which a card listing a
    few subjects has no use for. Mail only in Trash or Junk is left out, as are drafts — a discarded
    or unsent message to someone is not a conversation with them.
    """

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)

    email = (email or "").strip()
    if not email:
        return []
    limit = min(max(cint(limit), 1), 10)

    conditions = [{"from": email}, {"notKeyword": "$draft"}]
    binned = [m for m in (get_mailbox_id_by_role(account, r) for r in ("trash", "junk")) if m]
    if binned:
        conditions.append({"inMailboxOtherThan": binned})

    client = get_account_client(account)
    with client.batch() as b:
        q = b.mail.email.query(
            filter={"operator": "AND", "conditions": conditions},
            sort=[{"property": "receivedAt", "isAscending": False}],
            collapseThreads=True,
            limit=limit,
        )
        g = b.mail.email.get(ids=q.ref_ids(), properties=["threadId", "subject", "receivedAt", "mailboxIds"])

    rows = [
        {
            "thread_id": message["threadId"],
            "subject": message.get("subject"),
            "received_at": normalize_utc_z(message["receivedAt"]),
            "mailboxes": [{"mailbox_id": m} for m in (message.get("mailboxIds") or {})],
        }
        for message in (item.to_wire() for item in g.result.items)
    ]
    return sorted(rows, key=lambda row: row["received_at"], reverse=True)


def _search_all_accounts(filter: dict, limit: int, start: int) -> tuple[list[dict], int]:
    """Search across every JMAP account the user owns, returning a merged newest-first page.

    Mirrors the unified folder fan-out (`get_unified_threads`): each account is over-fetched to the
    deepest global position this page can reach (`start + limit`, clamped), the results are tagged,
    merged, sorted newest-first, then sliced to the requested window. `total` is the summed match
    count across accounts.
    """

    accounts = get_user_jmap_accounts()
    if not accounts:
        return ([], 0)

    # Clamp user input before it fans out across accounts (see the All Inboxes bounds): limit to a sane
    # page size, and start so the per-account fetch (start + limit) can never exceed ALL_INBOX_MAX_FETCH.
    limit = min(max(cint(limit), 1), ALL_INBOX_MAX_LIMIT)
    start = max(cint(start), 0)
    if start >= ALL_INBOX_MAX_FETCH:
        return [], 0
    per_account_limit = min(start + limit, ALL_INBOX_MAX_FETCH)

    # Mailbox ids are account-specific, so a "Look In" folder filter can't carry across accounts.
    filter = {k: v for k, v in filter.items() if k != "inMailbox"}
    normalized_filter = normalize_filter(filter)

    merged: list[dict] = []
    total = 0
    for account in accounts:
        account_id = account["name"]
        try:
            rows, account_total = search_threads(account_id, normalized_filter, 0, per_account_limit)
        except Exception:
            # One account the server can't answer for costs the search only its results (B1).
            log_mail_error(_("Failed to search an account"), frappe.get_traceback(with_context=True))
            continue
        total += account_total
        _tag_search_results(account_id, rows, account_name=account["_name"])
        merged.extend(rows)

    merged.sort(key=lambda mail: mail["received_at"], reverse=True)
    return merged[start : start + limit], total


def _tag_search_results(account: str, mails: list[dict], account_name: str | None = None) -> None:
    """Tag each result with its owning account and that account's Inbox/Archive/Trash mailbox ids.

    Lets the client open a result in — and run per-row actions against — the correct JMAP account,
    which matters when results are merged across accounts (the `all_accounts` search path)."""

    if not mails:
        return

    if account_name is None:
        account_name = frappe.db.get_value("JMAP Account", account, "_name")

    inbox_id = get_mailbox_id_by_role(account, "inbox")
    sent_id = get_mailbox_id_by_role(account, "sent")
    archive_id = get_mailbox_id_by_role(account, "archive")
    trash_id = get_mailbox_id_by_role(account, "trash")

    for mail in mails:
        mail["account"] = account
        mail["account_name"] = account_name
        mail["inbox"] = inbox_id
        mail["sent"] = sent_id
        mail["archive"] = archive_id
        mail["trash"] = trash_id


def with_address(email: str) -> dict:
    """A JMAP condition for mail exchanged with an address: from it, or sent to it or copied to it."""

    return {"operator": "OR", "conditions": [{"from": email}, {"to": email}, {"cc": email}]}


def normalize_filter(filter: dict) -> dict:
    """Normalize and transform filter parameters for email search."""

    filter = filter.copy()
    # `with` is ours, not JMAP's: it stands for the three header conditions any one of which will do.
    exchanged_with = (filter.pop("with", None) or "").strip()

    if filter.get("hasAttachment") in ["true", "false"]:
        filter["hasAttachment"] = filter["hasAttachment"] == "true"

    if filter.get("isRead"):
        key = "hasKeyword" if filter["isRead"] == "true" else "notKeyword"
        filter[key] = "$seen"
        del filter["isRead"]

    # The API listens UTC: full timestamps pass through, a bare date is read as UTC midnight.
    for date_key in ["after", "before"]:
        if filter.get(date_key):
            filter[date_key] = normalize_utc_z(filter[date_key])

    conditions = [{k: v} for k, v in filter.items()]
    if exchanged_with:
        conditions.append(with_address(exchanged_with))
    return {"operator": "AND", "conditions": conditions}


@frappe.whitelist()
def get_avatar(email: str, size: int = 128, strict: bool = False) -> None:
    """Fetch and return avatar for the given email."""

    if not email:
        frappe.throw(_("Email is required to fetch avatar."))

    email = email.strip().lower()
    email_hash = hashlib.md5(email.encode()).hexdigest()

    cache_key = f"avatar:{email_hash}:{size}"

    # 1. Try cache
    avatar = frappe.cache.get_value(cache_key)

    if not avatar:
        # 2. Try Gravatar (opt-in: avoids leaking emails to a third party when disabled)
        if get_config("enable_gravatar"):
            # Gravatar's placeholder for unknown addresses. "404" makes it fail instead, which
            # is what routes us to the locally generated identicon below.
            default = get_config("default_gravatar")
            try:
                res = requests.get(
                    f"https://secure.gravatar.com/avatar/{email_hash}",
                    params={"d": default, "s": size},
                    timeout=3,
                )
                if res.ok:
                    avatar = res.content
            except requests.RequestException:
                pass

        # 3. Handle missing gravatar
        if not avatar:
            if strict:
                frappe.throw(_("Avatar not found."), frappe.DoesNotExistError)

            generator = pydenticon.Generator(
                5,
                5,
                foreground=[
                    "#1abc9c",
                    "#2ecc71",
                    "#3498db",
                    "#9b59b6",
                    "#e74c3c",
                ],
                background="#ffffff",
            )
            avatar = generator.generate(email_hash, size, size, output_format="png")

        # Cache the avatar for future requests
        frappe.cache.set_value(cache_key, avatar, expires_in_sec=AVATAR_CACHE_TTL)

    frappe.local.response.filename = f"{email_hash}.png"
    frappe.local.response.filecontent = avatar
    frappe.local.response.mimetype = "image/png"
    frappe.local.response.type = "binary"


@frappe.whitelist()
def get_email_suggestions(account: str, text: str, limit: int = 10) -> list[dict]:
    """Suggest up to `limit` {name, email, user_image} recipients matching `text`."""

    get_user_for_jmap_account(account, raise_exception=True)

    suggestions = EmailSuggestions(account).get_suggestions(text, cint(limit) or 10)
    enrich_contacts_with_user_images(suggestions)
    return suggestions


@frappe.whitelist()
def create_mailbox(
    account: str,
    name: str,
    parent: str | None = None,
    icon: str | None = None,
    color: str | None = None,
    disable_push_notification: bool = False,
    automation_rules: dict | None = None,
) -> str:
    """Creates a new mailbox and initializes its settings for the given account."""

    with pause_automation_sieve_build():
        mailbox_id = add_mailbox(account, name, None, parent)
        set_mailbox_settings(
            account,
            mailbox_id,
            icon=icon,
            color=color,
            disable_push_notification=disable_push_notification,
            **automation_rules_to_settings(automation_rules),
        )

    build_automation_sieve(account, activate=True)
    return mailbox_id


@frappe.whitelist()
def update_mailbox(
    account: str,
    id: str,
    name: str,
    old_name: str,
    role: str | None = None,
    parent: str | None = None,
    icon: str | None = None,
    color: str | None = None,
    disable_push_notification: bool = False,
    automation_rules: dict | None = None,
) -> None:
    """Updates Mailbox Settings for the given mailbox ID."""

    is_jmap_account_belongs_to_user(account, raise_exception=True)

    with pause_automation_sieve_build():
        set_mailbox_settings(
            account,
            id,
            _name=name,
            role=role,
            parent=parent,
            icon=icon,
            color=color,
            disable_push_notification=disable_push_notification,
            **automation_rules_to_settings(automation_rules),
        )

    build_automation_sieve(account, activate=True)


@frappe.whitelist()
def delete_mailbox(account: str, id: str, name: str) -> None:
    """Deletes the mailbox with the given mailbox ID, followed by its settings."""

    delete_mailboxes(account, [id])
    frappe.db.delete("Mailbox Settings", {"account": account, "mailbox_id": id})
    build_automation_sieve(account, activate=True)


@frappe.whitelist()
def get_screened_addresses(account: str) -> list[dict]:
    """Returns the screened email addresses (each with its `action`) for the given account."""

    is_jmap_account_belongs_to_user(account, raise_exception=True)

    return get_screened_email_addresses(account)


@frappe.whitelist()
def get_global_screened_addresses() -> list[dict]:
    """Returns the global screened email addresses — admin-managed rules applying to every account.

    Read-only: the frontend overlays these under the account's own rules (the account's rule wins)
    when deciding whether a sender is trusted for remote images, mirroring the merge the automation
    sieve is built from. The settings UI keeps using `get_screened_addresses`, which stays
    account-only so users never see or edit the global rules there.
    """

    return get_global_screened_email_addresses()


@frappe.whitelist()
def screen_email_address(account: str, email: str, action: str = "Spam") -> None:
    """Screens a single email address for the given account with the given action.

    `action` is Spam (block: future mail to Junk) or Accepted. Used by explicit user actions, so it overrides any
    existing rule for the sender.
    """

    is_jmap_account_belongs_to_user(account, raise_exception=True)

    _screen_email_addresses(account, [email], action)


@frappe.whitelist()
def screen_email_addresses(
    account: str, emails: list[str], action: str = "Spam", override: bool = True
) -> None:
    """Screens multiple email addresses for the given account in a single request.

    `action` is Spam (block: file future mail into Junk) or Accepted (let it reach the inbox; used by
    screening). New addresses are inserted in one batched query via
    `bulk_insert` (no per-document hooks); the sieve script is regenerated once at the end.

    A sender has at most one screening rule (uniqueness is on the address). `override` controls what
    happens when a rule already exists: explicit user actions (default `True`) overwrite it, while
    automated flows like auto-junk pass `override=False` so they never clobber a manual decision.
    """

    is_jmap_account_belongs_to_user(account, raise_exception=True)

    _screen_email_addresses(account, emails, action, override)


def _screen_email_addresses(
    account: str, emails: list[str], action: str = "Spam", override: bool = True
) -> None:
    """Core screening logic on the resolved account handle. Also called internally (the mark-as-junk
    flow and auto-accept already hold the handle), so it isn't whitelisted."""

    if action not in ("Spam", "Accepted"):
        frappe.throw(_("Invalid screening action: {0}").format(action))

    # Normalise + validate here too: bulk_insert below bypasses the doctype's validate hook, and this
    # is the choke point every screening flow (settings UI, mark-as-junk, auto-accept) funnels through.
    emails = [normalize_screened_value(email) for email in emails]
    emails = [email for email in dict.fromkeys(emails) if email]  # de-duplicate, drop empties
    if not emails:
        return

    for email in emails:
        validate_screened_value(email, raise_exception=True)

    existing = {
        row.email: row
        for row in frappe.db.get_all(
            "Screened Email Address",
            filters={"account": account, "email": ["in", emails]},
            fields=["name", "email", "action"],
        )
    }

    docs = []
    changed = False
    for email in emails:
        row = existing.get(email)
        if row:
            if override and row.action != action:
                frappe.db.set_value(
                    "Screened Email Address", row.name, "action", action, update_modified=True
                )
                changed = True
            continue
        # bulk_insert bypasses before_insert, so set the shared account (the key) explicitly.
        doc = frappe.get_doc(
            {
                "doctype": "Screened Email Address",
                "account": account,
                "email": email,
                "action": action,
            }
        )
        doc.set_new_name()
        docs.append(doc)

    if docs:
        bulk_insert("Screened Email Address", docs, ignore_duplicates=True)
        changed = True

    if changed:
        build_automation_sieve(account, activate=True)


def auto_accept_recipients(account: str, recipients: list | str) -> None:
    """When screening is enabled, allowlist the people you email so their replies reach the inbox.

    Non-overriding, so it never un-rejects a sender you deliberately blocked. Failures are logged and
    swallowed — auto-accept must never block sending.

    ``recipients`` arrives in whatever shape the caller holds: Mail Message child rows, plain dicts,
    or Mail Queue's JSON string field.
    """

    import json

    from suite.mail.doctype.sieve_script.sieve_script import is_screening_enabled

    try:
        if not is_screening_enabled(account):
            return

        if isinstance(recipients, str):
            recipients = json.loads(recipients)

        def get_email(recipient) -> str | None:
            if isinstance(recipient, dict):
                return recipient.get("email")
            return getattr(recipient, "email", None)

        emails = list({email for r in recipients if (email := get_email(r))})
        if emails:
            # Recipients a global Accepted rule already covers — their exact address or their
            # domain — need no account-level rule: the global rule already lets their replies through.
            accepted_values = get_global_accepted_values()
            emails = [e for e in emails if not is_globally_accepted(e, accepted_values)]
        if emails:
            _screen_email_addresses(account, emails, action="Accepted", override=False)
    except Exception:
        log_mail_error(
            _("Screening Auto-Accept Error"),
            _("Failed to auto-accept recipients for account {0}").format(account),
        )


@frappe.whitelist()
def unscreen_email_addresses(account: str, emails: list[str]) -> None:
    """Removes screening rules by deleting Screened Email Address records and regenerating the sieve.

    Scoped to the shared account (not the per-user handle), so a rule added by any user on a
    shared account can be removed. `frappe.db.delete` bypasses the doctype's `after_delete` hook, so
    the screening sieve blocks are rebuilt explicitly here.
    """

    is_jmap_account_belongs_to_user(account, raise_exception=True)

    if not emails:
        return

    deleted = frappe.db.get_all(
        "Screened Email Address",
        filters={"account": account, "email": ["in", emails]},
        pluck="name",
    )
    if not deleted:
        return

    frappe.db.delete("Screened Email Address", {"name": ["in", deleted]})
    build_automation_sieve(account, activate=True)


# --- Screening (the unscreened keyword) ------------------------------------------------------------


def _screening_filter(from_email: str | None = None) -> dict:
    """The JMAP filter for mail waiting on a screening decision, optionally from one sender."""

    unscreened = {"hasKeyword": UNSCREENED_KEYWORD}
    if not from_email:
        return unscreened
    return {"operator": "AND", "conditions": [unscreened, {"from": from_email}]}


def _screening_message_ids(account: str, from_email: str | None = None) -> list[str]:
    """Return ids of mail waiting on a screening decision, optionally only those from a given sender —
    an address, or everyone at a domain given as '@domain' (exactly that domain, as the screening
    rules match it: not its subdomains)."""

    client = get_account_client(account)
    sender = (from_email or "").strip().lower()
    query = sender[1:] if sender.startswith("@") else sender
    ids = _query_email_ids(
        account, _screening_filter(query or None), limit=client.capabilities.limits.max_objects_in_get
    )["ids"]
    if not sender or not ids:
        return ids

    # The JMAP `from` filter is a tokenized text match, so it can also return other senders whose From
    # header shares tokens. Keep only the sender asked about.
    def matches(address: str) -> bool:
        return address.endswith(sender) if sender.startswith("@") else address == sender

    return [
        m["id"]
        for m in conversations.read_skeletons(account, ids)
        if matches((m.get("from_email") or "").lower())
    ]


def _set_unscreened(account: str, ids: list[str], unscreened: bool) -> None:
    if ids:
        set_unscreened_status(account, ids, unscreened)


def _query_email_ids(
    account: str,
    filter: dict | None = None,
    position: int = 0,
    limit: int = 50,
    sort: list[dict] | None = None,
) -> dict:
    """Pages Email/query until ``limit`` ids are collected; the total rides on the first page."""

    client = get_account_client(account)

    ids: list[str] = []
    total = None
    batch_size = min(limit, client.capabilities.limits.max_objects_in_get)
    sort = sort or [{"property": "receivedAt", "isAscending": False}]

    while len(ids) < limit:
        current_batch_size = min(batch_size, limit - len(ids))

        with client.batch() as b:
            h = b.mail.email.query(
                filter=filter or {},
                position=position,
                limit=current_batch_size,
                sort=sort,
                calculate_total=total is None,
            )

        result = h.result
        ids.extend(result.ids)

        if total is None:
            total = result.total

        if len(result.ids) < current_batch_size or (total is not None and len(ids) >= total):
            break

        position += len(result.ids)

    return {"ids": ids[:limit], "total": total}


# Where a sender's waiting mail is filed when you allow them in. The decision itself is the same
# either way — future mail always reaches the inbox — this only says what happens to what's waiting,
# which is already in the Inbox: it stays there, or goes straight to Archive/Trash.
ALLOW_DESTINATION_ROLES = ("inbox", "archive", "trash")


@frappe.whitelist()
def allow_screening_senders(
    account: str, from_emails: list[str], destination: str = "inbox"
) -> dict[str, list[str]]:
    """Allow senders in: accept them (future mail reaches the inbox), take the unscreened keyword off
    their waiting mail, and file it into `destination` — left in the inbox by default, or moved
    straight to Archive/Trash.

    Returns the ids decided, keyed by the sender they were decided for. Once the keyword is off there
    is no finding that mail from the sender again — the lookup below only finds unscreened mail — so
    the interface holds on to these to undo the verdict.
    """

    is_jmap_account_belongs_to_user(account, raise_exception=True)

    if not from_emails:
        return {}

    if destination not in ALLOW_DESTINATION_ROLES:
        frappe.throw(_("Invalid destination: {0}").format(destination))

    _screen_email_addresses(account, from_emails, action="Accepted")

    mailbox_id = (
        None
        if destination == "inbox"
        else get_mailbox_id_by_role(account, destination, create_if_not_exists=True, raise_exception=True)
    )
    decided: dict[str, list[str]] = {}
    for from_email in from_emails:
        ids = _screening_message_ids(account, from_email)
        if ids:
            _set_unscreened(account, ids, False)
            if mailbox_id:
                move_mails(account, ids, mailbox_id, clear_junk=True)
            decided[from_email] = ids

    return decided


@frappe.whitelist()
def screen_out_senders(account: str, from_emails: list[str]) -> dict[str, list[str]]:
    """Screen senders out: mark them Spam (future mail to Junk), take the unscreened keyword off their
    waiting mail and move it to Junk.

    Returns the ids junked, keyed by sender — see `allow_screening_senders` for why the interface
    needs them back.
    """

    is_jmap_account_belongs_to_user(account, raise_exception=True)

    if not from_emails:
        return {}

    _screen_email_addresses(account, from_emails, action="Spam")

    junked: dict[str, list[str]] = {}
    for from_email in from_emails:
        ids = _screening_message_ids(account, from_email)
        if ids:
            _set_unscreened(account, ids, False)
            set_mails_spam_status(account, ids, spam=True)
            junked[from_email] = ids

    return junked


def _inbox_ids_from(account: str, from_emails: list[str], exclude: list[str] | None = None) -> list[str]:
    """Ids of all the Inbox mail from these senders (exact addresses), leaving out `exclude`."""

    inbox_id = get_mailbox_id_by_role(account, "inbox", raise_exception=True)
    client = get_account_client(account)
    page_size = client.capabilities.limits.max_objects_in_get
    skip = set(exclude or [])
    ids: list[str] = []
    for from_email in from_emails:
        sender = from_email.strip().lower()
        # The JMAP `from` filter is a tokenized text match, so a page can be all other senders sharing
        # the tokens: read every page, keeping the sender asked about.
        position = 0
        while True:
            with client.batch() as b:
                h = b.mail.email.query(
                    filter={"operator": "AND", "conditions": [{"inMailbox": inbox_id}, {"from": sender}]},
                    sort=[{"property": "receivedAt", "isAscending": False}],
                    position=position,
                    limit=page_size,
                )
            page = list(h.result.ids)
            found = [id for id in page if id not in skip]
            if found:
                ids += [
                    m["id"]
                    for m in conversations.read_skeletons(account, found)
                    if (m.get("from_email") or "").lower() == sender
                ]
            if len(page) < page_size:
                break
            position += len(page)
    return list(dict.fromkeys(ids))


@frappe.whitelist()
def block_senders(account: str, from_emails: list[str], ids: list[str] | None = None) -> dict:
    """Block senders: their future mail goes to Junk, and `ids` — the mail being read when they were
    blocked — goes there now. The rest of what they sent stays where it is, but the answer says how
    much of it is in the Inbox, so the interface can offer to move that too."""

    is_jmap_account_belongs_to_user(account, raise_exception=True)
    if not from_emails:
        return {"inbox": 0}

    _screen_email_addresses(account, from_emails, action="Spam")
    if ids:
        set_spam_status(account, ids, True)

    return {"inbox": len(_inbox_ids_from(account, from_emails, exclude=ids))}


@frappe.whitelist()
def junk_senders_inbox_mail(account: str, from_emails: list[str]) -> list[str]:
    """Move these senders' Inbox mail to Junk — the rest of a blocked sender's mail, when asked to.
    Their mail in other folders is left alone. Returns the ids moved, for an undo."""

    is_jmap_account_belongs_to_user(account, raise_exception=True)
    if ids := _inbox_ids_from(account, from_emails):
        set_spam_status(account, ids, True)
    return ids


@frappe.whitelist()
def undo_screening_verdict(account: str, from_emails: list[str], ids: list[str]) -> None:
    """Reverse a screening verdict: drop the rules it wrote and put the mail back as waiting.

    `ids` are the ids the verdict returned. Restoring by id rather than by sender is the only correct
    way round: the sender's other mail may have been in the Inbox, decided, all along and mustn't be
    marked waiting with it. Waiting mail only ever lives in the Inbox, so the ids go back there with
    the keyword on — exactly where and what they were.
    """

    is_jmap_account_belongs_to_user(account, raise_exception=True)

    if from_emails:
        unscreen_email_addresses(account, [normalize_screened_value(e) for e in from_emails])

    if not ids:
        return

    # clear_junk because a denied sender's mail was marked spam on the way out.
    inbox_id = get_mailbox_id_by_role(account, "inbox", raise_exception=True)
    move_mails(account, ids, inbox_id, clear_junk=True)
    _set_unscreened(account, ids, True)


# B25: Mail compose attaches files through `upload_file` below. Frappe reads the
# whole form into memory before any Suite hook runs, and the site-wide
# `max_file_size` is 1 GB so Drive can take large files (`suite_core/file_size.py`;
# Drive uploads stream instead). A mail attachment has no reason to be that big:
# 25 MB is the common provider limit. `account.get_user_info` sends this value to
# the compose UI, which refuses a larger file before it uploads; this route
# refuses it again.
MAX_ATTACHMENT_SIZE = 25 * 1024 * 1024


def _refuse_oversized_attachment(filename: str) -> None:
    from frappe.core.doctype.file.exceptions import MaxFileSizeReachedError

    frappe.throw(
        _("{0} is larger than {1} MB, the largest file Mail can attach.").format(
            filename, MAX_ATTACHMENT_SIZE // (1024 * 1024)
        ),
        MaxFileSizeReachedError,
    )


# What one pick from Drive may bring in all: as much as one mail carries at the common provider limit
# above. Each copy is held in memory until all are read, so this bounds what one request holds.
MAX_DRIVE_ATTACHMENT_TOTAL = MAX_ATTACHMENT_SIZE


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def attach_drive_files(nodes: JSONList[str]) -> list[AttachedFile]:
    """Attach files from Drive to a mail being written, as copies.

    Each one is read through Drive, which refuses a file the user can't read, and saved as a private
    file as an upload from the device would be (see `upload_file`), under the same size limit, and
    together under `MAX_DRIVE_ATTACHMENT_TOTAL`. A copy rather than a link: the mail goes on carrying
    what was attached even if the Drive file changes, moves or goes. Every file is read before any is
    kept, so a refusal keeps none.
    """

    from contextlib import closing

    from frappe.core.doctype.file.exceptions import MaxFileSizeReachedError

    from suite import drive

    picked, total = [], 0
    for node in nodes:
        try:
            stream, mime = drive.read_file(node)
        except drive.DriveError as error:
            # Raised as it is, the refusal reaches the client as its type alone, so it is thrown
            # again with words. They name no file: the title of one the user can't read isn't
            # theirs to learn.
            gone = isinstance(error, drive.DriveNotFound | drive.DriveForbidden)
            frappe.throw(
                _("A file you picked is no longer in Drive, or no longer shared with you.")
                if gone
                else _("A file you picked could not be read from Drive. Try again."),
                type(error),
            )
        # After the read: `node_title` checks no role, and the read has just checked READ.
        filename = _drive_attachment_name(drive.node_title(node), mime)
        with closing(stream):
            content = stream.read(MAX_ATTACHMENT_SIZE + 1)
        if len(content) > MAX_ATTACHMENT_SIZE:
            _refuse_oversized_attachment(filename)
        total += len(content)
        if total > MAX_DRIVE_ATTACHMENT_TOTAL:
            frappe.throw(
                _("These files come to more than {0} MB together. Attach fewer at a time.").format(
                    MAX_DRIVE_ATTACHMENT_TOTAL // (1024 * 1024)
                ),
                MaxFileSizeReachedError,
            )
        picked.append((filename, content))

    attached = []
    for filename, content in picked:
        file = frappe.get_doc(
            {
                "doctype": "File",
                "folder": "Home/Frappe Mail",
                "file_name": filename,
                "is_private": 1,
                "content": content,
            }
        ).insert()
        attached.append(
            AttachedFile(
                name=file.name,
                file_name=file.file_name,
                file_url=file.file_url,
                file_size=file.file_size,
            )
        )
    return attached


def _drive_attachment_name(title: str, mime: str) -> str:
    """The attachment's file name: the Drive title, with an extension for its type when it has none.

    A sent attachment's type is read off its file name (`MailQueue`), and a Drive title need not end
    in one, so a PDF titled "Invoice" would otherwise go out as an unknown type.
    """

    from mimetypes import guess_extension, guess_type

    from frappe.core.doctype.file.utils import get_safe_file_name

    if (
        mime != "application/octet-stream"
        and not guess_type(title)[0]
        and (extension := guess_extension(mime))
    ):
        title += extension
    return get_safe_file_name(title)


@frappe.whitelist(allow_guest=True, methods=["POST"])
@dynamic_rate_limit()
def upload_file():
    from mimetypes import guess_type
    from pathlib import Path

    from frappe import is_whitelisted
    from frappe.core.doctype.file.utils import get_safe_file_name
    from frappe.handler import ALLOWED_MIMETYPES, check_write_permission
    from frappe.utils import cint, get_files_path
    from frappe.utils.image import optimize_image

    if frappe.session.user == "Guest":
        if frappe.get_system_settings("allow_guests_to_upload_files"):
            ignore_permissions = True
            # Kept in step with frappe.handler.upload_file: the file is saved with
            # ignore_permissions, so this allowlist is the only thing stopping a guest attaching
            # to an arbitrary doctype on a site that enables guest uploads.
            if guest_allowed_docs := frappe.get_system_settings("allowed_doctypes_for_guest_uploads"):
                target_doctype = frappe.form_dict.doctype
                allowed_docs = [doc.strip() for doc in guest_allowed_docs.splitlines() if doc.strip()]
                if allowed_docs and target_doctype not in allowed_docs:
                    frappe.throw(
                        _("Guests are not allowed to upload files for {0} Doctype").format(target_doctype),
                        frappe.PermissionError,
                    )
        else:
            raise frappe.PermissionError
    else:
        ignore_permissions = False

    files = frappe.request.files
    # Default to private, as upstream does. Reading the key directly yields None when it is absent,
    # which cint()s to 0 and would publish mail attachments to the world-readable files tree.
    is_private = frappe.form_dict.get("is_private", 1)
    doctype = frappe.form_dict.doctype
    docname = frappe.form_dict.docname
    fieldname = frappe.form_dict.fieldname
    file_url = frappe.form_dict.file_url
    folder = frappe.form_dict.folder or "Home"
    method = frappe.form_dict.method
    filename = frappe.form_dict.file_name
    optimize = frappe.form_dict.optimize
    content = None

    if library_file := frappe.form_dict.get("library_file_name"):
        frappe.has_permission("File", doc=library_file, throw=True)
        doc = frappe.get_value(
            "File",
            frappe.form_dict.library_file_name,
            ["is_private", "file_url", "file_name"],
            as_dict=True,
        )
        is_private = doc.is_private
        file_url = doc.file_url
        filename = doc.file_name

    if not ignore_permissions:
        check_write_permission(doctype, docname)

    if "file" in files:
        file = files["file"]
        filename = file.filename

        if frappe.form_dict.get("chunk_index") is not None:
            current_chunk = int(frappe.form_dict.chunk_index)
            total_chunks = int(frappe.form_dict.total_chunk_count)
            offset = int(frappe.form_dict.chunk_byte_offset)
        else:
            offset = 0
            current_chunk = 0
            total_chunks = 1

        temp_path = Path(get_files_path(".temp-" + get_safe_file_name(filename), is_private=is_private))
        total_file_size = cint(frappe.form_dict.total_file_size)
        chunk = file.stream.read()
        if max(total_file_size, offset + len(chunk)) > MAX_ATTACHMENT_SIZE:
            temp_path.unlink(missing_ok=True)
            _refuse_oversized_attachment(filename)
        with temp_path.open("ab" if current_chunk > 0 else "wb") as f:
            f.seek(offset)
            f.write(chunk)
            if not f.tell() >= total_file_size or current_chunk != total_chunks - 1:
                return

        content = temp_path.read_bytes()
        temp_path.unlink()
        content_type = guess_type(filename)[0]
        if optimize and content_type and content_type.startswith("image/"):
            args = {"content": content, "content_type": content_type}
            if frappe.form_dict.max_width:
                args["max_width"] = int(frappe.form_dict.max_width)
            if frappe.form_dict.max_height:
                args["max_height"] = int(frappe.form_dict.max_height)
            content = optimize_image(**args)

    frappe.local.uploaded_file_url = file_url
    frappe.local.uploaded_file = content
    frappe.local.uploaded_filename = filename

    if content is not None and (frappe.session.user == "Guest"):
        filetype = guess_type(filename)[0]
        if filetype not in ALLOWED_MIMETYPES:
            frappe.throw(_("You can only upload JPG, PNG, GIF, PDF, TXT, CSV or Microsoft documents."))

    if method:
        method = frappe.get_attr(method)
        is_whitelisted(method)
        return method()
    else:
        return frappe.get_doc(
            {
                "doctype": "File",
                "attached_to_doctype": doctype,
                "attached_to_name": docname,
                "attached_to_field": fieldname,
                "folder": folder,
                "file_name": filename,
                "file_url": file_url,
                "is_private": cint(is_private),
                "content": content,
            }
        ).save(ignore_permissions=ignore_permissions)
