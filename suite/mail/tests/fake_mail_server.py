"""A stateful JMAP mail server for tests, on jmaplib's FakeJMAPServer.

It holds mailboxes and emails and answers the calls Suite's mail reads and writes make, as Stalwart
answers them where that matters: back-references resolve through jmaplib's own pointer evaluator, a
/get over `maxObjectsInGet` ids fails that call alone with `requestTooLarge`, threads list their
email ids oldest first, and `maxBodyValueBytes` truncates with `isTruncated`. Bodies are made when a
message is read, so a conversation of thousands of 25 KB messages costs no memory until it is read.

Every response's size is counted (`bytes_sent`), with every request (`requests`), so a test can hold
a read to a number of round trips and bytes.
"""

import hashlib
import json
from collections.abc import Callable, Iterator
from contextlib import ExitStack, contextmanager
from dataclasses import dataclass, field
from typing import Any
from unittest import mock

import httpx
from jmap.auth import BasicAuth
from jmap.core.retry import RetryPolicy
from jmap.testing.fake import FakeJMAPServer

from suite.utils import convert_html_to_text

CORE = "urn:ietf:params:jmap:core"
MAIL = "urn:ietf:params:jmap:mail"
ACCOUNT = "fake-account"
USER = "reader@example.test"

ROLES = ("inbox", "sent", "drafts", "archive", "junk", "trash", "snoozed")


@dataclass
class FakeEmail:
    """One email as the server holds it. `html`/`text` are made on read when they are callables."""

    id: str
    thread_id: str
    received_at: str
    mailbox_ids: dict[str, bool]
    keywords: dict[str, bool] = field(default_factory=dict)
    subject: str = "Hello"
    sender: tuple[str | None, str] = (None, "someone@example.test")
    to: list[tuple[str | None, str]] = field(default_factory=lambda: [(None, USER)])
    message_id: str | None = None
    in_reply_to: str | None = None
    html: str | Callable[[], str] | None = None
    text: str | Callable[[], str] | None = None
    text_disposition: str | None = None
    attachments: list[dict] = field(default_factory=list)
    headers: dict[str, str] = field(default_factory=dict)
    # What the server indexed as its preview, where a test says it read the body otherwise.
    preview: str | None = None

    def body(self, kind: str) -> str | None:
        value = self.html if kind == "html" else self.text
        return value() if callable(value) else value


class _Server(FakeJMAPServer):
    """jmaplib's fake, where a handler returning `{"_error": type}` is answered as that method error,
    as a real server renames the failed call (RFC 8620 §3.6.2)."""

    def _api(self, request: httpx.Request) -> httpx.Response:
        response = super()._api(request)
        body = json.loads(response.content)
        if "methodResponses" not in body:
            return response
        body["methodResponses"] = [
            ["error", {"type": args["_error"]}, call_id]
            if isinstance(args, dict) and "_error" in args
            else [name, args, call_id]
            for name, args, call_id in body["methodResponses"]
        ]
        return httpx.Response(200, content=json.dumps(body).encode(), headers=response.headers)


def _addresses(pairs: list[tuple[str | None, str]]) -> list[dict]:
    return [{"name": name, "email": email} for name, email in pairs]


class FakeMailServer:
    """A JMAP server with one account of mail, and the patches that stand it in for Stalwart."""

    def __init__(self, *, max_objects_in_get: int = 500, max_objects_in_set: int = 500) -> None:
        self.max_objects_in_get = max_objects_in_get
        self.emails: dict[str, FakeEmail] = {}
        self.mailboxes = [
            {"id": role, "name": role.title(), "role": role, "totalThreads": 0, "isSubscribed": True}
            for role in ROLES
        ]
        self.state = 1
        # (state, kind, id) for every change, for Email/changes.
        self.changes: list[tuple[int, str, str]] = []
        self.bytes_sent = 0

        self.server = _Server(
            capabilities={
                CORE: {
                    "maxObjectsInGet": max_objects_in_get,
                    "maxObjectsInSet": max_objects_in_set,
                    "maxCallsInRequest": 16,
                },
                MAIL: {},
            },
            accounts={ACCOUNT: {"name": USER, "isPersonal": True, "accountCapabilities": {MAIL: {}}}},
            primary_accounts={CORE: ACCOUNT, MAIL: ACCOUNT},
        )
        for method, handler in {
            "Email/query": self._query,
            "Email/get": self._get,
            "Email/set": self._set,
            "Email/changes": self._changes,
            "Email/queryChanges": self._query_changes,
            "Thread/get": self._thread_get,
            "Mailbox/get": self._mailbox_get,
        }.items():
            self.server.handle(method, handler)

    # -- building mail ---------------------------------------------------------------------- #
    def add(self, email: FakeEmail, *, as_change: bool = True) -> FakeEmail:
        email.message_id = email.message_id or f"<{email.id}@example.test>"
        self.emails[email.id] = email
        if as_change:
            self._bump("created", email.id)
        return email

    def thread(self, thread_id: str) -> list[FakeEmail]:
        """A thread's emails, oldest first, as Thread/get lists them (RFC 8621 §3)."""

        return sorted(self._threads().get(thread_id, []), key=lambda email: (email.received_at, email.id))

    def _bump(self, kind: str, id: str) -> None:
        self.state += 1
        self.changes.append((self.state, kind, id))

    @property
    def state_string(self) -> str:
        return f"s{self.state}"

    # -- counting ----------------------------------------------------------------------------- #
    def calls(self, method: str | None = None) -> list[dict]:
        """The arguments of every `method` call received, or of every call."""

        return [
            call[1]
            for request in self.server.requests
            for call in request["methodCalls"]
            if method is None or call[0] == method
        ]

    def reset_counts(self) -> None:
        self.server.requests.clear()
        self.bytes_sent = 0

    @property
    def request_count(self) -> int:
        return len(self.server.requests)

    # -- wiring ------------------------------------------------------------------------------- #
    def client(self):
        from suite.mail.jmap import SuiteJMAPClient

        route = self.server.route

        def counted(request: httpx.Request) -> httpx.Response:
            response = route(request)
            if request.url.path.rstrip("/").endswith("/jmap"):
                self.bytes_sent += len(response.content)
            return response

        http = httpx.Client(
            auth=BasicAuth(USER, "pw"), transport=httpx.MockTransport(counted), follow_redirects=True
        )
        return SuiteJMAPClient.connect(
            "https://jmap.example.com/.well-known/jmap",
            auth=BasicAuth(USER, "pw"),
            http=http,
            experimental=True,
            retry_policy=RetryPolicy(max_attempts=1),
        )

    @contextmanager
    def patched(self, *, cache: dict | None = None) -> Iterator[None]:
        """Stand this server in for Stalwart, and the account's owner in for the database.

        The message cache stays the real LMDB store, under this server's account, which the caller
        empties with `clear_store`. The conversations and query answers kept between reads are let go
        of here, before and after: they name states of another server than this one.
        """

        from suite.mail import conversation_actions, conversations, filing, kept_queries, reminders
        from suite.mail.api import mail as mail_api
        from suite.mail.doctype.mail_message import mail_message
        from suite.mail.jmap import account_view
        from suite.mail.store import Entity, get_data_store

        client = self.client()
        view = account_view(client, ACCOUNT)
        with ExitStack() as stack:
            for module in (mail_message, conversations, mail_api, conversation_actions, filing, reminders):
                for name, value in {
                    "get_account_client": mock.Mock(return_value=view),
                    "get_jmap_client": mock.Mock(return_value=client),
                    "get_cached_mailboxes": mock.Mock(return_value=self.mailboxes),
                    "get_user_for_jmap_account": mock.Mock(return_value=USER),
                    # Background jobs would run against the site, not this server: a test runs one
                    # itself (see conversations.keep_snippets).
                    "enqueue_job": mock.Mock(),
                }.items():
                    if hasattr(module, name):
                        stack.enter_context(mock.patch.object(module, name, value))
            for module in (mail_api, mail_message, filing):
                stack.enter_context(
                    mock.patch.object(
                        module, "get_mailbox_id_by_role", side_effect=lambda account, role, **_: role
                    )
                )
            stack.enter_context(mock.patch.object(mail_api, "get_cached_identities", return_value=[]))
            stack.enter_context(mock.patch.object(mail_message, "get_account_emails", return_value=[USER]))
            stack.enter_context(mock.patch.object(mail_api, "get_account_emails", return_value=[USER]))
            get_data_store(ACCOUNT).delete_all(Entity.KEPT_THREAD)
            stack.callback(get_data_store(ACCOUNT).delete_all, Entity.KEPT_THREAD)
            kept_queries.forget(ACCOUNT)
            stack.callback(kept_queries.forget, ACCOUNT)
            yield

    # -- handlers ----------------------------------------------------------------------------- #
    def _mailbox_get(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        return {"accountId": ACCOUNT, "state": self.state_string, "list": self.mailboxes, "notFound": []}

    def _thread_get(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        ids = arguments.get("ids") or []
        threads = self._threads()
        found = [id for id in ids if id in threads]
        ordered = {id: sorted(threads[id], key=lambda email: (email.received_at, email.id)) for id in found}
        return {
            "accountId": ACCOUNT,
            "state": self.state_string,
            "list": [{"id": id, "emailIds": [e.id for e in ordered[id]]} for id in found],
            "notFound": [id for id in ids if id not in found],
        }

    def _threads(self) -> dict[str, list[FakeEmail]]:
        threads: dict[str, list[FakeEmail]] = {}
        for email in self.emails.values():
            threads.setdefault(email.thread_id, []).append(email)
        return threads

    def _matches(self, email: FakeEmail, condition: dict, threads: dict[str, list[FakeEmail]]) -> bool:
        if "operator" in condition:
            results = [self._matches(email, c, threads) for c in condition.get("conditions") or []]
            return {"AND": all, "OR": any}.get(condition["operator"], lambda r: not any(r))(results)

        for key, value in condition.items():
            in_thread = threads[email.thread_id]
            ok = {
                "inMailbox": lambda v: email.mailbox_ids.get(v, False),
                "inMailboxOtherThan": lambda v: any(
                    m not in v for m, held in email.mailbox_ids.items() if held
                ),
                "hasKeyword": lambda v: email.keywords.get(v, False),
                "notKeyword": lambda v: not email.keywords.get(v, False),
                "someInThreadHaveKeyword": lambda v: any(e.keywords.get(v) for e in in_thread),
                "noneInThreadHaveKeyword": lambda v: not any(e.keywords.get(v) for e in in_thread),
                "allInThreadHaveKeyword": lambda v: all(e.keywords.get(v) for e in in_thread),
                "from": lambda v: v.lower() in " ".join(filter(None, email.sender)).lower(),
                "text": lambda v: v.lower() in f"{email.subject} {email.body('text') or ''}".lower(),
                "subject": lambda v: v.lower() in email.subject.lower(),
                "hasAttachment": lambda v: bool(email.attachments) == bool(v),
            }.get(key)
            if ok is None:
                raise ValueError(f"the fake does not filter by {key}")
            if not ok(value):
                return False
        return True

    def _sort_key(self, sort: list[dict]) -> Callable[[FakeEmail], tuple]:
        def key(email: FakeEmail) -> tuple:
            parts = []
            for comparator in sort:
                if comparator["property"] == "receivedAt":
                    value: Any = email.received_at
                elif comparator["property"] == "hasKeyword":
                    value = bool(email.keywords.get(comparator["keyword"]))
                else:
                    raise ValueError(f"the fake does not sort by {comparator['property']}")
                parts.append(_Descending(value) if not comparator.get("isAscending", True) else value)
            return (*parts, email.id)

        return key

    def query_ids(self, filter: dict | None, sort: list[dict] | None, collapse: bool) -> list[str]:
        threads = self._threads()
        matching = [e for e in self.emails.values() if self._matches(e, filter or {}, threads)]
        ordered = sorted(
            matching, key=self._sort_key(sort or [{"property": "receivedAt", "isAscending": False}])
        )
        if not collapse:
            return [e.id for e in ordered]
        seen, ids = set(), []
        for email in ordered:
            if email.thread_id not in seen:
                seen.add(email.thread_id)
                ids.append(email.id)
        return ids

    def _query(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        ids = self.query_ids(arguments.get("filter"), arguments.get("sort"), arguments.get("collapseThreads"))
        position = arguments.get("position") or 0
        if anchor := arguments.get("anchor"):
            if anchor not in ids:
                return {"_error": "anchorNotFound"}
            position = max(ids.index(anchor) + (arguments.get("anchorOffset") or 0), 0)
        limit = arguments.get("limit")
        window = ids[position : position + limit if limit is not None else None]
        return {
            "accountId": ACCOUNT,
            "queryState": self.state_string,
            "canCalculateChanges": False,
            "position": position,
            "ids": window,
            **({"total": len(ids)} if arguments.get("calculateTotal") else {}),
        }

    def _query_changes(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        return {"_error": "cannotCalculateChanges"}

    def _email_wire(self, email: FakeEmail, arguments: dict) -> dict:
        properties = arguments.get("properties")
        body_properties = arguments.get("bodyProperties")
        limit = arguments.get("maxBodyValueBytes")
        all_values = arguments.get("fetchAllBodyValues")
        parts, values = {"text": [], "html": []}, {}
        for kind, type_ in (("text", "text/plain"), ("html", "text/html")):
            value = email.body(kind)
            if value is None:
                continue
            part_id = "1" if kind == "text" else "2"
            parts[kind].append(
                {
                    "partId": part_id,
                    "blobId": f"{email.id}-{kind}",
                    "size": len(value.encode()),
                    "name": None,
                    "type": type_,
                    "charset": "utf-8",
                    "disposition": email.text_disposition if kind == "text" else None,
                    "cid": None,
                    "language": None,
                    "location": None,
                }
            )
            wanted = all_values or arguments.get(f"fetch{'HTML' if kind == 'html' else 'Text'}BodyValues")
            if wanted:
                encoded = value.encode()
                truncated = limit is not None and len(encoded) > limit
                text = encoded[:limit].decode(errors="ignore") if truncated else value
                values[part_id] = {"value": text, "isTruncated": truncated, "isEncodingProblem": False}
        attachments = [
            {
                "partId": f"a{i}",
                "blobId": f"{email.id}-a{i}",
                "size": attachment.get("size", 10),
                "name": attachment.get("name"),
                "type": attachment.get("type", "application/octet-stream"),
                "charset": None,
                "disposition": attachment.get("disposition", "attachment"),
                "cid": attachment.get("cid"),
                "language": None,
                "location": None,
            }
            for i, attachment in enumerate(email.attachments)
        ]
        html_parts = parts["html"] or parts["text"]
        text_parts = parts["text"] or parts["html"]

        def trimmed(items: list[dict]) -> list[dict]:
            return (
                [{k: v for k, v in p.items() if k in body_properties} for p in items]
                if body_properties
                else items
            )

        wire = {
            "id": email.id,
            "blobId": f"{email.id}-blob",
            "threadId": email.thread_id,
            "mailboxIds": {k: True for k, v in email.mailbox_ids.items() if v},
            "keywords": {k: True for k, v in email.keywords.items() if v},
            "size": sum(len((email.body(k) or "").encode()) for k in ("html", "text")) + 200,
            "receivedAt": email.received_at,
            "sentAt": email.received_at,
            "hasAttachment": bool(email.attachments),
            "subject": email.subject,
            # Stalwart's: the text part's start, or the HTML part's text.
            "preview": email.preview
            if email.preview is not None
            else (email.body("text") or convert_html_to_text(email.body("html") or ""))[:256],
            "from": _addresses([email.sender]),
            "to": _addresses(email.to),
            "cc": None,
            "bcc": None,
            "replyTo": None,
            "sender": None,
            "messageId": [email.message_id.strip("<>")] if email.message_id else None,
            "inReplyTo": [email.in_reply_to.strip("<>")] if email.in_reply_to else None,
            "references": None,
            "htmlBody": trimmed(html_parts),
            "textBody": trimmed(text_parts),
            "attachments": trimmed(attachments),
            "bodyValues": values,
            "headers": [{"name": name, "value": value} for name, value in email.headers.items()],
        }
        for name, value in email.headers.items():
            wire[f"header:{name}:asText"] = value
        if properties is None:
            return wire
        return {name: wire.get(name) for name in ["id", *properties]}

    def _get(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        ids = arguments.get("ids")
        ids = list(self.emails) if ids is None else ids
        if len(ids) > self.max_objects_in_get:
            return {"_error": "requestTooLarge"}
        return {
            "accountId": ACCOUNT,
            "state": self.state_string,
            "list": [self._email_wire(self.emails[id], arguments) for id in ids if id in self.emails],
            "notFound": [id for id in ids if id not in self.emails],
        }

    def _set(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        if (expected := arguments.get("ifInState")) and expected != self.state_string:
            return {"_error": "stateMismatch"}
        old_state = self.state_string
        updated, not_updated, destroyed = {}, {}, []
        for id, patch in (arguments.get("update") or {}).items():
            email = self.emails.get(id)
            if not email:
                not_updated[id] = {"type": "notFound"}
                continue
            for path, value in patch.items():
                if path == "keywords":
                    email.keywords = dict(value)
                elif path == "mailboxIds":
                    email.mailbox_ids = dict(value)
                elif path.startswith("keywords/"):
                    _assign(email.keywords, path.removeprefix("keywords/"), value)
                elif path.startswith("mailboxIds/"):
                    _assign(email.mailbox_ids, path.removeprefix("mailboxIds/"), value)
            updated[id] = None
            self._bump("updated", id)
        for id in arguments.get("destroy") or []:
            if self.emails.pop(id, None):
                destroyed.append(id)
                self._bump("destroyed", id)
        return {
            "accountId": ACCOUNT,
            "oldState": old_state,
            "newState": self.state_string,
            "updated": updated,
            "notUpdated": not_updated,
            "destroyed": destroyed,
        }

    def _changes(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        since = int(arguments["sinceState"].removeprefix("s"))
        limit = arguments.get("maxChanges") or len(self.changes) + 1
        later = [change for change in self.changes if change[0] > since]
        taken = later[:limit]
        kinds: dict[str, list[str]] = {"created": [], "updated": [], "destroyed": []}
        for _state, kind, id in taken:
            if id not in kinds[kind]:
                kinds[kind].append(id)
        return {
            "accountId": ACCOUNT,
            "oldState": arguments["sinceState"],
            "newState": f"s{taken[-1][0]}" if taken else arguments["sinceState"],
            "hasMoreChanges": len(later) > limit,
            **kinds,
        }


def _assign(target: dict, key: str, value: Any) -> None:
    if value:
        target[key] = True
    else:
        target.pop(key, None)


class _Descending:
    """Sorts its value in reverse inside a tuple key."""

    def __init__(self, value: Any) -> None:
        self.value = value

    def __lt__(self, other: _Descending) -> bool:
        return self.value > other.value

    def __eq__(self, other: object) -> bool:
        return isinstance(other, _Descending) and self.value == other.value


def html_body(seed: str, size: int) -> str:
    """An HTML body of about `size` bytes, the same every time for the same seed."""

    word = hashlib.sha1(seed.encode()).hexdigest()[:8]
    paragraph = f"<p>{word} " + "lorem ipsum dolor sit amet " * 4 + "</p>"
    return "<div>" + paragraph * max(1, size // len(paragraph)) + "</div>"


def minutes_after(base: str, minutes: int) -> str:
    from datetime import datetime, timedelta

    start = datetime.fromisoformat(base.replace("Z", "+00:00"))
    return (start + timedelta(minutes=minutes)).strftime("%Y-%m-%dT%H:%M:%SZ")


# The people of the long conversation, in the order they first write in it.
WRITERS = ("ana@example.test", "ben@example.test", "cy@example.test", "dee@example.test")


@dataclass(frozen=True)
class LargeFixture:
    """The fixture of plan stage 0, and the facts about it a test asserts against."""

    huge: str
    huge_size: int
    huge_first: str
    huge_latest: str
    starred: str
    draft: str
    big: str
    reacted_to: str
    reactions: tuple[str, ...]
    flood: str
    small: tuple[str, ...]


def build_large_fixture(server: FakeMailServer, size: int = 3000) -> LargeFixture:
    """One conversation of `size` 25 KB messages - a few reactions in its middle, one draft, one
    starred message and one of 300 KB - one of 200 unread messages, and 24 small ones, newest.

    The long conversation is read up to its newest message, which is unread.
    """

    huge = "H"
    ids = [f"h{i:05d}" for i in range(size)]
    middle = size // 2
    reactions = tuple(f"hr{i}" for i in range(3))
    starred, big = ids[middle + 100], ids[middle + 200]
    for i, id in enumerate(ids):
        writer = WRITERS[0] if i == 0 else WRITERS[1 + i % 3]
        server.add(
            FakeEmail(
                id=id,
                thread_id=huge,
                received_at=minutes_after("2026-01-01T00:00:00Z", i),
                mailbox_ids={"inbox": True},
                keywords={"$seen": True} if i < size - 1 else {},
                subject="Release planning" if i == 0 else "Re: Release planning",
                sender=(writer.split("@")[0].title(), writer),
                in_reply_to=f"<{ids[i - 1]}@example.test>" if i else None,
                html=lambda id=id: html_body(id, 300 * 1024 if id == big else 25 * 1024),
                text=f"Message {i} of the release thread",
            ),
            as_change=False,
        )
    server.emails[starred].keywords["$flagged"] = True
    reacted_to = ids[middle]
    for n, id in enumerate(reactions):
        server.add(
            FakeEmail(
                id=id,
                thread_id=huge,
                received_at=minutes_after("2026-01-01T00:00:00Z", middle)[:-3] + f"{30 + n}Z",
                mailbox_ids={"inbox": True},
                keywords={"$seen": True},
                subject="Re: Release planning",
                sender=("Ben", WRITERS[1]),
                in_reply_to=f"<{reacted_to}@example.test>",
                text="👍",
                text_disposition="reaction",
            ),
            as_change=False,
        )
    draft = "hdraft"
    server.add(
        FakeEmail(
            id=draft,
            thread_id=huge,
            received_at=minutes_after("2026-01-01T00:00:00Z", size - 10)[:-3] + "30Z",
            mailbox_ids={"drafts": True},
            keywords={"$draft": True, "$seen": True},
            subject="Re: Release planning",
            sender=("Reader", USER),
            to=[(None, WRITERS[0])],
            html="<p>Half a reply</p>",
        ),
        as_change=False,
    )

    flood = "F"
    for i in range(200):
        server.add(
            FakeEmail(
                id=f"f{i:03d}",
                thread_id=flood,
                received_at=minutes_after("2026-02-01T00:00:00Z", i),
                mailbox_ids={"inbox": True},
                subject="Alerts" if i == 0 else "Re: Alerts",
                sender=("Monitor", f"monitor{i % 5}@example.test"),
                html=f"<p>Alert {i}</p>",
            ),
            as_change=False,
        )

    small = tuple(f"S{n:02d}" for n in range(24))
    for n, thread_id in enumerate(small):
        for i in range(3):
            server.add(
                FakeEmail(
                    id=f"s{n:02d}{i}",
                    thread_id=thread_id,
                    received_at=minutes_after("2026-03-01T00:00:00Z", n * 10 + i),
                    mailbox_ids={"inbox": True},
                    keywords={"$seen": True},
                    subject=f"Topic {n}" if i == 0 else f"Re: Topic {n}",
                    sender=(f"Person {i}", f"person{i}@example.test"),
                    html=f"<p>Small message {n}.{i}</p>",
                ),
                as_change=False,
            )
    return LargeFixture(
        huge=huge,
        huge_size=size,
        huge_first=ids[0],
        huge_latest=ids[-1],
        starred=starred,
        draft=draft,
        big=big,
        reacted_to=reacted_to,
        reactions=reactions,
        flood=flood,
        small=small,
    )


class FakeMailAccounts:
    """Several accounts' mail behind one session, as Stalwart serves a person's own account and the
    ones shared with them: each call goes to the account its `accountId` names."""

    def __init__(self, accounts: dict[str, FakeMailServer]) -> None:
        self.accounts = accounts
        first = next(iter(accounts))
        self.server = _Server(
            capabilities={
                CORE: {"maxObjectsInGet": 500, "maxObjectsInSet": 500, "maxCallsInRequest": 16},
                MAIL: {},
            },
            accounts={
                id: {
                    "name": f"{id}@example.test",
                    "isPersonal": id == first,
                    "accountCapabilities": {MAIL: {}},
                }
                for id in accounts
            },
            primary_accounts={CORE: first, MAIL: first},
        )
        for method in accounts[first].server.handlers:
            self.server.handle(method, self._route(method, first))

    def _route(self, method: str, first: str) -> Callable[[dict, FakeJMAPServer], dict]:
        def handle(arguments: dict, server: FakeJMAPServer) -> dict:
            account = self.accounts[arguments.get("accountId") or first]
            return {
                **account.server.handlers[method](arguments, server),
                "accountId": arguments.get("accountId"),
            }

        return handle

    def client(self):
        from suite.mail.jmap import SuiteJMAPClient

        http = httpx.Client(
            auth=BasicAuth(USER, "pw"), transport=self.server.transport(), follow_redirects=True
        )
        return SuiteJMAPClient.connect(
            "https://jmap.example.com/.well-known/jmap",
            auth=BasicAuth(USER, "pw"),
            http=http,
            experimental=True,
            retry_policy=RetryPolicy(max_attempts=1),
        )
