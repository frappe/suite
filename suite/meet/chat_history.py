"""Redis history and realtime channels for alternate media calls."""

from __future__ import annotations

import json
import re
from collections.abc import Iterable
from secrets import token_urlsafe
from time import time
from typing import NotRequired, TypedDict

import frappe

MAX_MESSAGES = 200
MAX_TEXT_BYTES = 32 * 1024
CIPHERTEXT = re.compile(r"e2ee:[0-9]{1,10}:[A-Za-z0-9+/]+={0,2}")
MAX_REACTIONS = 32
IDLE_TTL = 60 * 60
REALTIME_EVENT = "meet_chat"


class Quote(TypedDict):
    messageId: str
    fromName: str
    message: str


class PinnedMessage(Quote):
    fromUser: str
    timestamp: str
    edited: NotRequired[bool]
    replyTo: NotRequired[Quote]


class Message(PinnedMessage):
    roomId: NotRequired[str]
    clientId: NotRequired[str]


class Reaction(TypedDict):
    emoji: str
    userIds: list[str]


class ReactionUpdate(TypedDict):
    messageId: str
    reactions: list[Reaction]


class Subscription(TypedDict):
    channel: str
    revision: int


class PollOption(TypedDict):
    id: str
    text: str
    votes: int


class Poll(TypedDict):
    pollId: str
    createdBy: str
    createdByName: str
    question: str
    options: list[PollOption]
    isActive: bool
    createdAt: str


class StoredPoll(TypedDict):
    poll: Poll
    voters: list[str]


class PollSnapshot(Poll):
    hasVoted: bool


class Snapshot(TypedDict):
    messages: list[Message]
    reactions: list[ReactionUpdate]
    pinnedId: str | None
    pinnedRetained: bool
    hostOnlyChat: bool
    pinned: PinnedMessage | None
    channel: str
    revision: int
    hands: dict[str, str]
    polls: list[PollSnapshot]


def encrypted_size(size: int) -> int:
    """Longest ciphertext text for a plaintext of this many bytes: epoch prefix, nonce and tag, base64."""
    return len("e2ee:4294967295:") + 4 * ((size + 12 + 16 + 2) // 3)


class History:
    """Read and write while holding the Meet Room row lock."""

    def __init__(self, call_id: str, *, allow_guests: bool = True, guest_expiry: int | None = None):
        self.allow_guests = allow_guests
        self.guest_expiry = guest_expiry
        self.state = frappe.cache.make_key(f"meet:chat:{call_id}:state")
        self.timeline = frappe.cache.make_key(f"meet:chat:{call_id}:messages")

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

    def rotate(self, *, remove_hand: str | None = None) -> None:
        hands = self.hands() if remove_hand is not None else {}
        with frappe.cache.pipeline() as transaction:
            transaction.hdel(self.state, "channel", "guest_deadline")
            if remove_hand is not None and hands.pop(remove_hand, None) is not None:
                if hands:
                    transaction.hset(self.state, "hands", json.dumps(hands))
                else:
                    transaction.hdel(self.state, "hands")
            transaction.execute()

    def clear(self) -> None:
        frappe.cache.delete(self.state, self.timeline)

    def messages(self) -> list[Message]:
        with frappe.cache.pipeline(transaction=False) as query:
            rows = query.lrange(self.timeline, 0, -1).execute()[0]
        return [json.loads(row) for row in rows]

    def initialize_visibility(self, participants: Iterable[str]) -> None:
        with frappe.cache.pipeline(transaction=False) as query:
            index, length = query.hget(self.state, "next_index").llen(self.timeline).execute()
        if index is not None or not length:
            return

        with frappe.cache.pipeline() as transaction:
            transaction.hset(self.state, "next_index", length)
            for participant in participants:
                transaction.hsetnx(self.state, f"first_visible:{participant}", 0)
            transaction.execute()

    def mark_participant(self, participant: str) -> None:
        key = f"first_visible:{participant}"
        with frappe.cache.pipeline(transaction=False) as query:
            first, index, length = (
                query.hget(self.state, key).hget(self.state, "next_index").llen(self.timeline).execute()
            )
        if first is None:
            frappe.cache.hsetnx(self.state, key, index if index is not None else length)

    def sent(self, participant: str, client_id: str) -> Message | None:
        """The message `participant` already sent under `client_id`, when this is that send again."""
        for message in reversed(self.messages()):
            if message["fromUser"] == participant and message.get("clientId") == client_id:
                return message

        return None

    def visible_messages(self, participant: str) -> list[Message]:
        return self._visible_messages(participant, self.messages())

    def _visible_messages(self, participant: str, messages: list[Message]) -> list[Message]:
        index, first = frappe.cache.hmget(self.state, "next_index", f"first_visible:{participant}")
        end = int(index) if index is not None else len(messages)
        start = int(first) if first is not None else end
        return messages[max(0, start - (end - len(messages))) :]

    def pinned(self) -> PinnedMessage | None:
        return json.loads(frappe.cache.hmget(self.state, "pinned")[0] or "null")

    def snapshot(self, host_only_chat: bool, *, participant: str = "") -> Snapshot:
        subscription = self.subscription()
        retained_messages = self.messages()
        messages = self._visible_messages(participant, retained_messages)
        pinned = self.pinned()
        pinned_id = pinned["messageId"] if pinned else None
        message_ids = [message["messageId"] for message in messages]
        retained = pinned_id is not None and any(
            message["messageId"] == pinned_id for message in retained_messages
        )
        if retained and pinned_id not in message_ids:
            message_ids.append(pinned_id)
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
                if reaction is not None and reaction != b"[]"
            ],
            "pinned": pinned,
            "pinnedId": pinned_id,
            "pinnedRetained": retained,
            "hostOnlyChat": host_only_chat,
            "hands": self.hands(),
            "polls": [
                {**item["poll"], "hasVoted": participant in item["voters"]} for item in self.polls().values()
            ],
        }

    def hands(self) -> dict[str, str]:
        return json.loads(frappe.cache.hmget(self.state, "hands")[0] or "{}")

    def set_hand(self, participant: str, *, raised: bool, timestamp: str) -> None:
        hands = self.hands()
        if raised:
            hands[participant] = timestamp
        else:
            hands.pop(participant, None)
        self.update(
            "hands",
            hands,
            "hand_raised",
            {"participantId": participant, "raised": raised, "timestamp": timestamp},
        )

    def polls(self) -> dict[str, StoredPoll]:
        return json.loads(frappe.cache.hmget(self.state, "polls")[0] or "{}")

    def set_polls(self, polls: dict[str, StoredPoll], event: str, poll: Poll) -> None:
        self.update("polls", polls, event, poll)

    def broadcast(self, event: str, data: dict[str, str], *, after_commit: bool = False) -> None:
        self.publish(self.subscription()["channel"], None, [[event, data]], after_commit=after_commit)

    def append(self, message: Message) -> None:
        subscription = self.subscription()
        eviction = frappe.cache.lindex(self.timeline, -MAX_MESSAGES)
        with frappe.cache.pipeline(transaction=False) as query:
            index, length = query.hget(self.state, "next_index").llen(self.timeline).execute()
        events = []
        with frappe.cache.pipeline() as transaction:
            if index is None:
                transaction.hsetnx(self.state, "next_index", length)
            if eviction:
                message_id = json.loads(eviction)["messageId"]
                transaction.lpop(self.timeline)
                transaction.hdel(self.state, self.reaction_key(message_id))
                events.append(["chat:message_evicted", {"messageId": message_id}])
            transaction.rpush(self.timeline, json.dumps(message))
            transaction.hincrby(self.state, "next_index", 1)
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

    def edit(self, participant: str, message_id: str, text: str) -> bool:
        messages = self.messages()
        for index, message in enumerate(messages):
            if message["messageId"] != message_id or message["fromUser"] != participant:
                continue
            message["message"] = text
            message["edited"] = True
            pinned = self.pinned()
            subscription = self.subscription()
            with frappe.cache.pipeline() as transaction:
                transaction.lset(self.timeline, index, json.dumps(message))
                if pinned and pinned["messageId"] == message_id:
                    pinned["message"] = text
                    pinned["edited"] = True
                    transaction.hset(self.state, "pinned", json.dumps(pinned))
                transaction.hincrby(self.state, "revision", 1)
                revision = transaction.execute()[-1]
            self.publish(subscription["channel"], revision, [["chat:edited", {"messageId": message_id}]])
            return True
        return False

    def set_pin(self, pinned: PinnedMessage | None) -> None:
        self.update("pinned", pinned, "chat:pin_updated", {"pinned": pinned})

    def publish_restriction(self, enabled: bool) -> None:
        subscription = self.subscription()
        revision = frappe.cache.hincrby(self.state, "revision", 1)
        self.publish(
            subscription["channel"],
            revision,
            [["chat:restriction_updated", {"enabled": enabled}]],
            after_commit=True,
        )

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
    def publish(channel: str, revision: int | None, events: list, *, after_commit: bool = False) -> None:
        frappe.publish_realtime(
            REALTIME_EVENT,
            {"channel": channel, "revision": revision, "events": events},
            room=f"task_progress:{channel}",
            after_commit=after_commit,
        )
