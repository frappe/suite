"""Redis history and realtime channels for alternate media calls."""

from __future__ import annotations

import json
from secrets import token_urlsafe
from time import time
from typing import NotRequired, TypedDict

import frappe

MAX_MESSAGES = 200
MAX_TEXT_BYTES = 32 * 1024
MAX_REACTIONS = 32
IDLE_TTL = 60 * 60
RATE_WINDOW = 10
RATE_BURST = 20
REALTIME_EVENT = "meet_chat"


class Quote(TypedDict):
    messageId: str
    fromName: str
    message: str


class Message(Quote):
    fromUser: str
    timestamp: str
    replyTo: NotRequired[Quote]


class Reaction(TypedDict):
    emoji: str
    userIds: list[str]


class ReactionUpdate(TypedDict):
    messageId: str
    reactions: list[Reaction]


class Subscription(TypedDict):
    channel: str
    revision: int


class Snapshot(TypedDict):
    messages: list[Message]
    reactions: list[ReactionUpdate]
    pinnedId: str | None
    pinnedRetained: bool
    hostOnlyChat: bool
    pinned: Message | None
    channel: str
    revision: int


class History:
    """Read and write while holding the Meet Room row lock."""

    def __init__(self, call_id: str, *, allow_guests: bool = True, guest_expiry: int | None = None):
        self.allow_guests = allow_guests
        self.guest_expiry = guest_expiry
        self.state = frappe.cache.make_key(f"meet:chat:{call_id}:state")
        self.timeline = frappe.cache.make_key(f"meet:chat:{call_id}:messages")
        self.rate_prefix = f"meet:chat:{call_id}:rate:"

    def subscription(self) -> Subscription:
        channel, revision, deadline = frappe.cache.hmget(self.state, "channel", "revision", "guest_deadline")
        expires_at = int(deadline) if deadline is not None else None
        revoked = expires_at is not None and (expires_at <= time() or not self.allow_guests)
        with frappe.cache.pipeline() as transaction:
            if channel is None or revoked:
                channel = token_urlsafe(32).encode()
                expires_at = None
                transaction.hset(self.state, "channel", channel)
                transaction.hdel(self.state, "guest_deadline")
            if self.guest_expiry is not None and (expires_at is None or self.guest_expiry < expires_at):
                transaction.hset(self.state, "guest_deadline", self.guest_expiry)
            transaction.expire(self.state, IDLE_TTL)
            transaction.expire(self.timeline, IDLE_TTL)
            transaction.execute()
        return {"channel": channel.decode(), "revision": int(revision or 0)}

    def rotate(self) -> None:
        with frappe.cache.pipeline() as transaction:
            transaction.hdel(self.state, "channel", "guest_deadline").execute()

    def clear(self) -> None:
        frappe.cache.delete(self.state, self.timeline)

    def consume_rate(self, participant: str) -> bool:
        key = frappe.cache.make_key(self.rate_prefix + participant)
        count = frappe.cache.eval(
            """
            local count = redis.call('INCR', KEYS[1])
            if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
            return count
            """,
            1,
            key,
            RATE_WINDOW,
        )
        return count <= RATE_BURST

    def messages(self) -> list[Message]:
        with frappe.cache.pipeline(transaction=False) as query:
            rows = query.lrange(self.timeline, 0, -1).execute()[0]
        return [json.loads(row) for row in rows]

    def pinned(self) -> Message | None:
        return json.loads(frappe.cache.hmget(self.state, "pinned")[0] or "null")

    def snapshot(self, host_only_chat: bool) -> Snapshot:
        subscription = self.subscription()
        messages = self.messages()
        pinned = self.pinned()
        pinned_id = pinned["messageId"] if pinned else None
        message_ids = [message["messageId"] for message in messages]
        reactions = (
            frappe.cache.hmget(self.state, [self.reaction_key(mid) for mid in message_ids])
            if message_ids
            else []
        )
        return {
            **subscription,
            "messages": messages,
            "reactions": [
                {"messageId": message_id, "reactions": json.loads(reaction)}
                for message_id, reaction in zip(message_ids, reactions, strict=True)
                if reaction is not None
            ],
            "pinned": pinned,
            "pinnedId": pinned_id,
            "pinnedRetained": any(message["messageId"] == pinned_id for message in messages),
            "hostOnlyChat": host_only_chat,
        }

    def append(self, message: Message) -> None:
        subscription = self.subscription()
        eviction = frappe.cache.lindex(self.timeline, -MAX_MESSAGES)
        events = []
        with frappe.cache.pipeline() as transaction:
            if eviction:
                message_id = json.loads(eviction)["messageId"]
                transaction.lpop(self.timeline)
                transaction.hdel(self.state, self.reaction_key(message_id))
                events.append(["chat:message_evicted", {"messageId": message_id}])
            transaction.rpush(self.timeline, json.dumps(message))
            transaction.expire(self.timeline, IDLE_TTL)
            transaction.hincrby(self.state, "revision", 1)
            revision = transaction.execute()[-1]
        self.publish(subscription["channel"], revision, [*events, ["chat:message", message]])

    @staticmethod
    def reaction_key(message_id: str) -> str:
        return f"reaction:{message_id}"

    def reactions(self, message_id: str) -> list[Reaction]:
        return json.loads(frappe.cache.hmget(self.state, self.reaction_key(message_id))[0] or "[]")

    def set_reactions(self, update: ReactionUpdate) -> None:
        self.update(
            self.reaction_key(update["messageId"]), update["reactions"], "chat:reactions_updated", update
        )

    def set_pin(self, pinned: Message | None) -> None:
        self.update("pinned", pinned, "chat:pin_updated", {"pinned": pinned})

    def update(self, key: str, value: object, event: str, data: object) -> None:
        subscription = self.subscription()
        with frappe.cache.pipeline() as transaction:
            if value:
                transaction.hset(self.state, key, json.dumps(value))
            else:
                transaction.hdel(self.state, key)
            transaction.hincrby(self.state, "revision", 1)
            revision = transaction.execute()[-1]
        self.publish(subscription["channel"], revision, [[event, data]])

    @staticmethod
    def publish(channel: str, revision: int, events: list) -> None:
        frappe.publish_realtime(
            REALTIME_EVENT,
            {"channel": channel, "revision": revision, "events": events},
            room=f"task_progress:{channel}",
        )
