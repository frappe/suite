"""Reading conversations: the one place JMAP queries turn into conversations.

A list reads every message of a page's conversations as a skeleton - ids, folders, keywords, the
sender, the size - and, for the message a row's snippet comes from, its indexed preview and
recipients, until the snippet read from its full body is kept (`Entity.EMAIL_PREVIEW`). So a list read costs the same
however long its conversations are (wayfinder/mail-large-conversations/implementation.md §Decisions).

A skeleton names no body part. Stalwart answers what it indexes at delivery (headers, keywords,
size, preview) at about a millisecond a message, but has to parse the message for any part of its
body structure, at about 55 ms each (implementation.md §Stage 0: server checks). The one thing a
list needs a body part for is telling a reaction from a reply, and whether a message is a reaction
never changes: it is worked out once, for the small replies that could be one, and kept
(`Entity.EMAIL_REACTION`).

Every round trip to the mail server is one jmaplib batch, later calls back-referencing earlier ones.
A back-referenced /get is not chunked, and the server fails one that resolves to more than
`maxObjectsInGet` ids with `requestTooLarge`, that call alone: the skeletons are then asked for again
by literal id, which jmaplib splits into calls the server takes. Those chunks are read one by one
rather than merged, so a mailbox changing during the read can't abort a list that the change sync
corrects anyway.

Skeletons are kept with the Email state they were read at, and brought up to date by what changed
since (see suite.mail.kept_threads): Thread/get costs with the size of the account, not of the
conversation.
"""

import hashlib
from collections.abc import Iterable
from dataclasses import dataclass
from typing import Any, TypedDict

import frappe
from bs4 import BeautifulSoup
from frappe import _
from frappe.utils import create_batch
from jmap.chunking import ChunkedHandle

from suite.mail import classification, kept_queries
from suite.mail.doctype.mail_message.mail_message import (
    PREVIEW_MAX_LENGTH,
    format_attachment_parts,
    get_messages,
    mutable_fields,
    recipients_of,
)
from suite.mail.doctype.user_account.user_account import get_user_for_jmap_account
from suite.mail.jmap import SuiteJMAPClient, get_account_client, get_cached_mailboxes
from suite.mail.kept_threads import (
    Kept,
    brought_up,
    catch_up_limit,
    forget,
    held,
    is_read_today,
    keep,
)
from suite.mail.store import Entity, get_data_store
from suite.mail.utils.dt import normalize_utc_z
from suite.mail.utils.reaction import is_emoji, read_reactions
from suite.utils import clean_text, enqueue_job

NEWEST_FIRST = [{"property": "receivedAt", "isAscending": False}]

SKELETON_PROPERTIES = [
    "id",
    "threadId",
    "mailboxIds",
    "keywords",
    "receivedAt",
    "subject",
    "from",
    "messageId",
    "inReplyTo",
    "size",
    "hasAttachment",
]
# A reaction is a line of emoji in a small reply. Gmail's, with its JSON part and Google's headers,
# runs to a few kilobytes; anything past this is a message.
REACTION_MAX_SIZE = 16 * 1024
# What telling a reaction from a reply takes of a message, read only for the few that could be one.
REACTION_PROPERTIES = ["id", "inReplyTo", "textBody", "attachments", "bodyValues"]
REACTION_BODY_PROPERTIES = ["partId", "type", "disposition", "name"]
# A reaction is one line of emoji, so a text part cut here that was cut is no reaction.
REACTION_TEXT_BYTES = 256

# The server's answer to a back-referenced /get that names more ids than it takes in one.
TOO_LARGE = "requestTooLarge"


class Snippet(TypedDict):
    """What a row says of the message it describes, read once and kept (see get_snippets)."""

    preview: str
    recipients: list[dict]
    attachments: list[dict]


@dataclass(frozen=True)
class Conversation:
    """One row's conversation: every message of it, as skeletons, oldest first."""

    thread_id: str
    # The message the query matched, which placed the conversation where it is in the list.
    match_id: str
    messages: list[dict]


@dataclass(frozen=True)
class Page:
    """A window of a list, in the query's order."""

    conversations: list[Conversation]
    # How many conversations match.
    total: int
    query_state: str | None
    # Judged by the query's own ids, so a conversation that can't be read doesn't end the list.
    has_more: bool
    # Where the next window starts: the last message this one's query matched, while there is more.
    next_anchor: str | None = None
    # How many conversations the query listed in this window, read or not.
    listed: int = 0


class ListMoved(frappe.ValidationError):
    """A list's next window was asked from a message that no longer stands for its conversation in
    the list (a reply came, it was read or filed elsewhere), so the server can't say where it was.
    The list is to be read again from its top."""


@dataclass(frozen=True)
class Window:
    """One window of one account's list: what `list_page` and `list_pages` read."""

    account: str
    filter: dict | None
    sort: list[dict] | None = None
    position: int = 0
    # The matched message of the last row already listed: the window starts after it.
    anchor: str | None = None
    limit: int = 50


def list_page(
    account: str,
    filter: dict | None,
    *,
    sort: list[dict] | None = None,
    position: int = 0,
    anchor: str | None = None,
    limit: int = 50,
) -> Page:
    """The conversations of one window of a list, every message of each read as a skeleton.

    `anchor` names the matched message of the last row already listed: the window starts after it,
    so mail arriving between two windows can't repeat or skip a row the way an offset would. One
    round trip, two when a conversation on the page is longer than the server reads at once.
    """

    (page,) = list_pages([Window(account, filter, sort, position, anchor, limit)])
    if page is None:
        raise RuntimeError("a window read without isolation is never left unread")
    return page


def list_pages(windows: list[Window], *, isolate: bool = False) -> list[Page | None]:
    """Several lists' windows, of one account or several, in the round trips one of them takes.

    Calls to different accounts share a request (each names its account), so All Inboxes reads
    every account's window at once rather than one after another (P12). With `isolate`, a window
    that can't be read is None rather than a failure of them all, and a request that fails is made
    again a window at a time, so one account the server can't answer for costs only its own rows (B1).

    Two round trips: what the page's conversations are, then their messages, those kept only for
    what changed since (see suite.mail.kept_threads). A window asked before is answered as it was
    while the account's mail hasn't moved (see suite.mail.kept_queries); one more round trip asks
    again those whose mail has.
    """

    if not windows:
        return []
    try:
        client = get_account_client(windows[0].account)
        limit = _get_limit(client)
        held = [kept_queries.held(window) for window in windows]
        with client.batch() as b:
            asked = [
                _queue_query(b, window, answer is None) for window, answer in zip(windows, held, strict=True)
            ]
        if moved := [
            i for i, answer in enumerate(held) if answer and answer["state"] != asked[i].state.result.state
        ]:
            with client.batch() as b:
                for i in moved:
                    asked[i] = _queue_query(b, windows[i], True)
                    held[i] = None
        answers = [
            _answer(window, query, answer) for window, query, answer in zip(windows, asked, held, strict=True)
        ]
        with client.batch() as b:
            reads = [
                _queue_threads(b, window.account, _thread_ids(answer), limit)
                for window, answer in zip(windows, answers, strict=True)
            ]
    except ListMoved:
        raise
    except Exception:
        if not isolate:
            raise
        if len(windows) == 1:
            return [None]
        return [page for window in windows for page in list_pages([window], isolate=True)]
    pages: list[Page | None] = []
    for window, answer, read in zip(windows, answers, reads, strict=True):
        try:
            pages.append(_read_window(window, answer, read))
        except Exception:
            if not isolate:
                raise
            pages.append(None)
    return pages


@dataclass(frozen=True)
class ThreadsRead:
    """The calls one round trip makes for some conversations' messages (see `_queue_threads`)."""

    account: str
    # An Email/get whose state the conversations read whole hold every change up to.
    at: Any
    # Thread/get and the skeletons of its messages, for the conversations not kept: a pair for each
    # `maxObjectsInGet` of them, as a back-reference can't follow a /get split into several calls.
    threads: list[tuple[Any, Any]]
    kept: dict[str, Kept]
    # Per state the kept conversations are at: their ids, Email/changes since, and the skeletons of
    # the mail created and updated since.
    catch_ups: list[tuple[list[str], Any, Any, Any]]


def _queue_threads(b: Any, account: str, thread_ids: list[str], limit: int) -> ThreadsRead:
    """Ask for the messages of the conversations `thread_ids` names: those kept only for what
    changed since, the rest whole."""

    kept = held(account, thread_ids)
    fresh = [id for id in thread_ids if id not in kept]
    at = b.mail.email.get(ids=[], properties=["id"], accountId=account)
    threads = []
    for chunk in create_batch(fresh, limit):
        thread = b.mail.thread.get(ids=chunk, properties=["id", "emailIds"], accountId=account)
        threads.append((thread, _queue_skeletons(b, thread.ref_list("emailIds"), accountId=account)))
    catch_ups = []
    for state in dict.fromkeys(conversation["state"] for conversation in kept.values()):
        ids = [thread_id for thread_id, conversation in kept.items() if conversation["state"] == state]
        max_changes = catch_up_limit([kept[thread_id] for thread_id in ids], limit)
        changes = b.mail.email.changes(since_state=state, max_changes=max_changes, accountId=account)
        created = _queue_skeletons(b, changes.ref("/created"), accountId=account)
        updated = _queue_skeletons(b, changes.ref("/updated"), accountId=account)
        catch_ups.append((ids, changes, created, updated))
    return ThreadsRead(account, at, threads, kept, catch_ups)


def _read_threads(client: SuiteJMAPClient, read: ThreadsRead) -> tuple[dict[str, list[str]], dict[str, dict]]:
    """Each conversation's message ids and every message's skeleton, of what `read` asked for. The
    conversations are kept as they now are; one kept that can't be brought up to date is read again
    whole, in one more round trip."""

    email_ids: dict[str, list[str]] = {}
    skeletons: dict[str, dict] = {}
    for thread, handle in read.threads:
        ids_of = {th["id"]: th.get("emailIds", []) for th in (t.to_wire() for t in thread.result.items)}
        email_ids |= ids_of
        skeletons |= _skeletons_of(client, handle, [id for ids in ids_of.values() for id in ids])
    if read.threads:
        skeletons = _with_short_threads_read_again(client, email_ids, skeletons)
    state = read.at.result.state
    changed = {
        thread_id: Kept(state=state, emails=[skeletons[id] for id in ids if id in skeletons])
        for thread_id, ids in email_ids.items()
    }

    caught, stale = _caught_up(read)
    for thread_id, conversation in caught.items():
        email_ids[thread_id] = [email["id"] for email in conversation["emails"]]
        skeletons.update((email["id"], email) for email in conversation["emails"])
        kept = read.kept[thread_id]
        if conversation["state"] != kept["state"] or not is_read_today(kept):
            changed[thread_id] = conversation
    keep(read.account, changed)

    if stale:
        forget(read.account, stale)
        with client.batch() as b:
            again = _queue_threads(b, read.account, stale, _get_limit(client))
        stale_ids, stale_skeletons = _read_threads(client, again)
        email_ids.update(stale_ids)
        skeletons.update(stale_skeletons)
    return {thread_id: ids for thread_id, ids in email_ids.items() if ids}, skeletons


def _caught_up(read: ThreadsRead) -> tuple[dict[str, Kept], list[str]]:
    """The kept conversations brought up to date, and those that couldn't be: the server can't say
    what changed since their state, or more changed than it tells at once."""

    caught: dict[str, Kept] = {}
    stale: list[str] = []
    for thread_ids, changes, created, updated in read.catch_ups:
        if changes.error or created.error or updated.error or changes.result.has_more_changes:
            stale += thread_ids
            continue
        result = changes.result
        kept = {thread_id: read.kept[thread_id] for thread_id in thread_ids}
        caught |= brought_up(kept, result.destroyed, _items(created) + _items(updated), result.new_state)
    return caught, stale


def _get_limit(client: SuiteJMAPClient) -> int:
    return client.capabilities.limits.max_objects_in_get


@dataclass(frozen=True)
class QueryAsked:
    """The calls asking for a window's conversations: the account's Email state, and unless a kept
    answer may still hold, the query and the thread of each message it matched."""

    state: Any
    query: Any | None = None
    threads: Any | None = None


def _queue_query(b: Any, window: Window, ask: bool) -> QueryAsked:
    # The state before the query: mail that changes between the two moves the state past the one
    # kept with the answer, so the answer is asked again rather than held past it.
    state = b.mail.email.get(ids=[], properties=["id"], accountId=window.account)
    if not ask:
        return QueryAsked(state)
    at = {"anchor": window.anchor, "anchor_offset": 1} if window.anchor else {"position": window.position}
    q = b.mail.email.query(
        filter=window.filter or {},
        sort=window.sort or NEWEST_FIRST,
        collapseThreads=True,
        limit=window.limit,
        calculate_total=True,
        accountId=window.account,
        **at,
    )
    g = b.mail.email.get(ids=q.ref_ids(), properties=["id", "threadId"], accountId=window.account)
    return QueryAsked(state, q, g)


def _answer(window: Window, asked: QueryAsked, held: kept_queries.Answer | None) -> kept_queries.Answer:
    """The window's query answer: the one kept, or the server's, kept for the next read. A query
    the server failed raises what failed."""

    if held is not None:
        return held
    if window.anchor and asked.query.error is not None and asked.query.error.type == "anchorNotFound":
        raise ListMoved(_("The list changed while it was read. Read it again."))
    query = asked.query.result
    answer = kept_queries.Answer(
        state=asked.state.result.state,
        ids=list(query.ids),
        threads={email["id"]: email["threadId"] for email in _items(asked.threads)},
        total=query.total or 0,
        position=query.position,
        query_state=query.query_state,
    )
    kept_queries.keep(window, answer)
    return answer


def _thread_ids(answer: kept_queries.Answer) -> list[str]:
    return list(dict.fromkeys(answer["threads"][id] for id in answer["ids"] if id in answer["threads"]))


def _read_window(window: Window, answer: kept_queries.Answer, read: ThreadsRead) -> Page:
    client = get_account_client(window.account)
    email_ids, skeletons = _read_threads(client, read)
    ids = answer["ids"]
    conversations = _conversations(window.account, client, ids, answer["threads"], email_ids, skeletons)
    has_more = answer["position"] + len(ids) < answer["total"]
    next_anchor = ids[-1] if has_more and ids else None
    return Page(conversations, answer["total"], answer["query_state"], has_more, next_anchor, len(ids))


def read_conversation(account: str, thread_id: str) -> list[dict]:
    """Every message of one conversation, as skeletons, oldest first. Empty when it is gone."""

    client = get_account_client(account)
    with client.batch() as b:
        read = _queue_threads(b, account, [thread_id], _get_limit(client))
    _email_ids, skeletons = _read_threads(client, read)
    return _formatted(
        account, client, [email for email in skeletons.values() if email["threadId"] == thread_id]
    )


def read_threads(account: str, thread_ids: list[str]) -> list[dict]:
    """Every message of each conversation `thread_ids` names, as skeletons: what acting on them
    reaches (see suite.mail.conversation_actions). One round trip, two for one kept too far behind."""

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    if not thread_ids:
        return []
    client = get_account_client(account)
    with client.batch() as b:
        read = _queue_threads(b, account, thread_ids, _get_limit(client))
    _email_ids, skeletons = _read_threads(client, read)
    wanted = set(thread_ids)
    return _formatted(account, client, [email for email in skeletons.values() if email["threadId"] in wanted])


def read_skeletons(account: str, ids: list[str]) -> list[dict]:
    """The messages `ids` name, as skeletons, in that order; those gone are left out."""

    get_user_for_jmap_account(account, allow_system_manager=False, raise_exception=True)
    if not ids:
        return []
    client = get_account_client(account)
    skeletons = _read_skeletons(client, ids)
    return _formatted(account, client, [skeletons[id] for id in ids if id in skeletons])


def get_snippets(account: str, ids: list[str]) -> dict[str, Snippet]:
    """The snippet of each message `ids` name: from the cache, or read once and kept for good, as a
    message's content never changes in JMAP.

    A snippet not kept yet is read from what the server indexed at delivery: its preview and
    recipients, at about 1 ms a message; only a message with attachments has its structure read, at
    about 24 ms. It is kept, and its full body, 60 ms and some 25 KB, read after in the background
    for the snippet read from it to take its place (see keep_snippets).
    """

    if not ids:
        return {}
    store = get_data_store(account)
    snippets = {id: snippet for id, snippet in store.get_many(Entity.EMAIL_PREVIEW, ids).items() if snippet}
    if missing := [id for id in ids if id not in snippets]:
        read = _read_snippets(account, missing)
        store.set_many(Entity.EMAIL_PREVIEW, read)
        snippets.update(read)
        # Read again from the full body and kept in its place (see keep_snippets), off the list's way.
        enqueue_job(
            keep_snippets,
            job_id=f"mail-snippets::{account}::{hashlib.sha256(','.join(sorted(missing)).encode()).hexdigest()[:16]}",
            deduplicate=True,
            queue="short",
            account=account,
            ids=missing,
        )
    return snippets


def keep_snippets(account: str, ids: list[str]) -> None:
    """Keep each message's snippet, read from its full body: Stalwart's preview runs an HTML
    message's blocks together ("Product updateWe shipped three things"), which the reader's own
    reading of the body doesn't. The read keeps the content too, so the conversation opens on it."""

    snippets = {message["id"]: snippet_of(message) for message in get_messages(account, ids)}
    get_data_store(account).set_many(Entity.EMAIL_PREVIEW, snippets)


def snippet_of(message: dict) -> Snippet:
    """A full message's snippet."""

    return Snippet(
        preview=message.get("preview") or "",
        recipients=message.get("recipients") or [],
        attachments=message.get("attachments") or [],
    )


def _read_snippets(account: str, ids: list[str]) -> dict[str, Snippet]:
    client = get_account_client(account)
    with client.batch() as b:
        indexed = b.mail.email.get(ids=ids, properties=["id", "preview", "to", "cc", "bcc", "hasAttachment"])
    emails = _items(indexed)
    parts: dict[str, list[dict]] = {}
    if attached := [email["id"] for email in emails if email.get("hasAttachment")]:
        with client.batch() as b:
            structure = b.mail.email.get(ids=attached, properties=["id", "attachments"])
        parts = {email["id"]: email.get("attachments") or [] for email in _items(structure)}
    return {
        email["id"]: Snippet(
            preview=clean_text(email.get("preview") or "")[:PREVIEW_MAX_LENGTH],
            recipients=recipients_of(email),
            attachments=format_attachment_parts(account, parts.get(email["id"], [])),
        )
        for email in emails
    }


def format_skeleton(account: str, mailbox_map: dict, email: dict, reacts_with: list[str]) -> dict:
    """A skeleton in the fields `format_message` gives a full message, as far as it holds them.

    `has_body` is 0: there is no body, recipients, reply-to or attachments here. `reacts_with` is
    what `read_reactions` found in it (see `_reactions`), and stands in for that reading.
    """

    sender = (email.get("from") or [{}])[0]
    return {
        "account": account,
        "name": f"{account}|{email['id']}",
        "id": email["id"],
        "thread_id": email["threadId"],
        "subject": email.get("subject"),
        "from_name": sender.get("name"),
        "from_email": sender.get("email"),
        "received_at": normalize_utc_z(email["receivedAt"]),
        "message_id": (email.get("messageId") or [None])[0],
        "in_reply_to": (email.get("inReplyTo") or [None])[0],
        "size": email.get("size"),
        "has_attachment": int(bool(email.get("hasAttachment"))),
        "reacts_with": reacts_with,
        "has_body": 0,
        **mutable_fields(account, mailbox_map, email.get("keywords") or {}, email.get("mailboxIds") or {}),
    }


def _queue_skeletons(b: Any, ids: Any, **extra: Any) -> Any:
    return b.mail.email.get(ids=ids, properties=SKELETON_PROPERTIES, **extra)


def _items(handle: Any) -> list[dict]:
    """The emails of a /get, chunk by chunk when jmaplib split it (see the module docstring)."""

    chunks = handle.chunks if isinstance(handle, ChunkedHandle) else (handle,)
    return [item.to_wire() for chunk in chunks for item in chunk.result.items]


def _read_skeletons(client: SuiteJMAPClient, ids: list[str]) -> dict[str, dict]:
    if not ids:
        return {}
    with client.batch() as b:
        h = _queue_skeletons(b, list(ids))
    return {email["id"]: email for email in _items(h)}


def _skeletons_of(client: SuiteJMAPClient, handle: Any, ids: list[str]) -> dict[str, dict]:
    """What a back-referenced skeleton /get read, or the same read again by literal id when the
    server refused it as too large (expected for a page holding a long conversation)."""

    if handle.error is not None:
        if handle.error.type != TOO_LARGE:
            raise handle.error
        return _read_skeletons(client, ids)
    return {email["id"]: email for email in _items(handle)}


def _with_short_threads_read_again(
    client: SuiteJMAPClient, email_ids: dict[str, list[str]], skeletons: dict[str, dict]
) -> dict[str, dict]:
    """The skeletons, with each conversation read again once when some of its mail went missing.

    A message destroyed between Thread/get and the read is missing from it, and so is a draft saved
    again meanwhile: the save replaces it under a new id, in the same conversation, which Thread/get
    came too early to list, and the conversation lost its draft until the next read.
    """

    short = [thread_id for thread_id, ids in email_ids.items() if not skeletons.keys() >= set(ids)]
    if not short:
        return skeletons

    with client.batch() as b:
        # A Thread/get each, as `_queue_threads` asks them.
        reads = []
        for chunk in create_batch(short, _get_limit(client)):
            t = b.mail.thread.get(ids=chunk, properties=["id", "emailIds"])
            reads.append((t, _queue_skeletons(b, t.ref_list("emailIds"))))
    latest: dict[str, list[str]] = {}
    again: dict[str, dict] = {}
    for t, s in reads:
        ids_of = {
            thread["id"]: thread.get("emailIds", []) for thread in (th.to_wire() for th in t.result.items)
        }
        latest |= ids_of
        again |= _skeletons_of(client, s, [id for ids in ids_of.values() for id in ids])
    for thread_id in short:
        email_ids[thread_id] = latest.get(thread_id, [])
    return {**skeletons, **again}


def _formatted(account: str, client: SuiteJMAPClient, emails: Iterable[dict]) -> list[dict]:
    mailboxes = get_cached_mailboxes(account)
    mailbox_map = {mailbox["id"]: mailbox["name"] for mailbox in mailboxes}
    emails = list(emails)
    classification.classify_later(account, emails, mailboxes)
    reactions = _reactions(account, client, emails)
    return sorted(
        (format_skeleton(account, mailbox_map, email, reactions.get(email["id"], [])) for email in emails),
        key=lambda message: (message["received_at"], message["id"]),
    )


def could_be_reaction(email: dict) -> bool:
    """Whether a skeleton is small enough a reply to be a reaction (see REACTION_MAX_SIZE)."""

    return bool(email.get("inReplyTo")) and (email.get("size") or 0) <= REACTION_MAX_SIZE


def _reactions(account: str, client: SuiteJMAPClient, emails: list[dict]) -> dict[str, list[str]]:
    """What each skeleton that is a reaction reacts with, by id.

    Asked once per message and kept: a message's content never changes. Of the small replies not
    yet asked about, the preview says which open with emoji, and only those have their structure
    read, the read that costs.
    """

    ids = [email["id"] for email in emails if could_be_reaction(email)]
    if not ids:
        return {}
    store = get_data_store(account)
    known = {id: held for id, held in store.get_many(Entity.EMAIL_REACTION, ids).items() if held is not None}
    if unknown := [id for id in ids if id not in known]:
        with client.batch() as b:
            h = b.mail.email.get(ids=unknown, properties=["id", "preview"])
        maybe = [
            email["id"]
            for email in _items(h)
            if is_emoji(next(iter((email.get("preview") or "").split()), ""))
        ]
        found = {id: [] for id in unknown} | _read_reactions(client, maybe)
        store.set_many(Entity.EMAIL_REACTION, found)
        known.update(found)
    return {id: emoji for id, emoji in known.items() if emoji}


def _read_reactions(client: SuiteJMAPClient, ids: list[str]) -> dict[str, list[str]]:
    if not ids:
        return {}
    with client.batch() as b:
        h = b.mail.email.get(
            ids=ids,
            properties=REACTION_PROPERTIES,
            bodyProperties=REACTION_BODY_PROPERTIES,
            fetchTextBodyValues=True,
            maxBodyValueBytes=REACTION_TEXT_BYTES,
        )
    return {email["id"]: read_reactions(_reaction_fields(email)) for email in _items(h)}


def _reaction_fields(email: dict) -> dict:
    """A message's structure in the fields `read_reactions` reads, a text part cut short left out."""

    parts = email.get("textBody") or []
    values = email.get("bodyValues") or {}
    text = next(
        (
            value["value"]
            for part in parts
            if part.get("type") == "text/plain"
            and (value := values.get(part["partId"]))
            and not value.get("isTruncated")
        ),
        None,
    )
    return {
        "in_reply_to": (email.get("inReplyTo") or [None])[0],
        "text_body": text,
        "_text_body": [{"disposition": part.get("disposition")} for part in parts],
        "attachments": [
            {"filename": part.get("name"), "type": part.get("type")}
            for part in email.get("attachments") or []
        ],
    }


def _conversations(
    account: str,
    client: SuiteJMAPClient,
    query_ids: list[str],
    thread_of: dict[str, str],
    email_ids: dict[str, list[str]],
    skeletons: dict[str, dict],
) -> list[Conversation]:
    """The page's conversations in the query's order: Thread/get's own order is not promised."""

    messages = _formatted(account, client, skeletons.values())
    by_thread: dict[str, list[dict]] = {}
    for message in messages:
        by_thread.setdefault(message["thread_id"], []).append(message)

    conversations = []
    for match_id in query_ids:
        thread_id = thread_of.get(match_id)
        if thread_id in email_ids and by_thread.get(thread_id):
            conversations.append(Conversation(thread_id, match_id, by_thread[thread_id]))
    return conversations


# The conversation view (implementation.md §Decisions, D2). `utils/threadFolding.ts` runs
# the same rule in the browser; when the two disagree the cost is one `read_messages` call.
MAX_OPEN = 30
NEWEST_OPEN = 20
# The most messages `read_messages` reads in one call, and how many expanding the fold loads.
READ_LIMIT = 50
FOLD_BATCH = 25
# Gmail clips at about 102 KB; "View entire message" asks for the rest.
CLIP_BYTES = 100 * 1024


def is_seen(entry: dict) -> bool:
    """Whether a message of the index counts as read: any copy of it is (`isMailSeen`)."""

    return bool(entry.get("seen")) or any(copy.get("seen") for copy in entry.get("duplicates") or [])


def open_ids(index: list[dict], match: str | None = None) -> list[str]:
    """The messages of an index the view leaves open, oldest first; the rest fold to one row.

    Seen mail between the first seen and the newest two folds once there are four or more of it,
    as it always did. A conversation that leaves more than `MAX_OPEN` open that way (an unread
    flood) keeps its first message, its newest `NEWEST_OPEN`, its drafts and a search's match.
    """

    if not index:
        return []
    written = [entry for entry in index if not entry.get("draft")]
    last = written[-1] if written else index[-1]
    seen = [entry for entry in index if is_seen(entry) and not entry.get("draft") and entry is not last]
    folded = {entry["id"] for entry in seen[1:-1]} if len(seen) >= 4 else set()
    shown = [entry for entry in index if entry["id"] not in folded]
    if len(shown) <= MAX_OPEN:
        return [entry["id"] for entry in shown]

    def matches(entry: dict) -> bool:
        return bool(match) and match in {entry["id"], *(copy["id"] for copy in entry.get("duplicates") or [])}

    kept = {index[0]["id"], *(entry["id"] for entry in written[-NEWEST_OPEN:])}
    return [entry["id"] for entry in index if entry["id"] in kept or entry.get("draft") or matches(entry)]


def clip_html(html: str, limit: int = CLIP_BYTES) -> str | None:
    """`html` cut to about `limit` bytes at an element's end, or None when it is that short already.

    The cut is made at the last tag end before the limit and the rest parsed again, so every element
    left open is closed. The cache keeps the whole body; only what is sent is cut.
    """

    if len(html.encode()) <= limit:
        return None
    head = html.encode()[:limit].decode(errors="ignore")
    cut = head.rfind(">")
    return str(BeautifulSoup(head[: cut + 1] if cut != -1 else head, "html.parser"))
