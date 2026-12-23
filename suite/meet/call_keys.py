"""Redis key exchange for encrypted alternate calls.

Holds public key packages and MLS messages, never a key. Callers of `offer` and `commit` hold the
room lock, so each epoch is written once and participants who change keys together agree on one result.
"""

import json
from collections.abc import Mapping
from typing import NotRequired, TypedDict

import frappe

from suite.meet.chat_history import IDLE_TTL
from suite.meet.media_route import subject

KEPT_EPOCHS = 50


class KeyMember(TypedDict):
    participant: str
    sender_id: int
    key_package: str
    keyed: bool


class KeyEpoch(TypedDict):
    epoch: int
    commit: str | None
    joined: list[int]
    welcome: NotRequired[str]


class KeyChanges(TypedDict):
    revision: int
    epoch: int
    epochs: list[KeyEpoch]
    members: list[KeyMember]


class CallKeys:
    def __init__(self, call_id: str, connections: Mapping[str, Mapping[str, object]]):
        self.key = frappe.cache.make_key(f"meet:keys:{call_id}")
        self.endpoints = {
            subject(user): slot["endpoint"] for user, slot in connections.items() if slot.get("endpoint")
        }

    def revision(self) -> int:
        with frappe.cache.pipeline(transaction=False) as query:
            return int(query.hget(self.key, "revision").expire(self.key, IDLE_TTL).execute()[0] or 0)

    def offer(self, participant: str, sender_id: int, key_package: str) -> bool:
        epochs = self._epochs()
        taken = [(member["participant"], member["sender_id"]) for member in self._members(epochs)]
        taken += self._group(epochs).items()
        if any(holder != participant and held == sender_id for holder, held in taken):
            return False
        member = {
            "endpoint": self.endpoints[participant],
            "sender_id": sender_id,
            "key_package": key_package,
        }
        with frappe.cache.pipeline() as transaction:
            for departed in set(self._names("member:")) - set(self.endpoints):
                transaction.hdel(self.key, f"member:{departed}")
            transaction.hset(self.key, f"member:{participant}", json.dumps(member))
            self._touch(transaction)
        return True

    def commit(
        self, participant: str, epoch: int, commit: str | None, welcome: str | None, joined: list[int]
    ) -> bool:
        """Write the next epoch. A commit needs a member who holds the current key; None starts over."""
        epochs = self._epochs()
        if epoch != max(epochs, default=0) + 1:
            return False
        members = self._members(epochs)
        author = next((item for item in members if item["participant"] == participant), None)
        if not author or (commit is not None and not author["keyed"]):
            return False
        waiting = {item["sender_id"] for item in members if not item["keyed"]}
        if len(joined) != len(set(joined)) or not waiting.issuperset(joined):
            return False
        group = {participant: author["sender_id"]}
        if commit is not None:
            group = {
                item["participant"]: item["sender_id"]
                for item in members
                if item["keyed"] or item["sender_id"] in joined
            }
        entry = {"commit": commit, "welcome": welcome, "joined": joined, "group": group}
        with frappe.cache.pipeline() as transaction:
            transaction.hset(self.key, f"epoch:{epoch}", json.dumps(entry))
            transaction.hdel(self.key, f"epoch:{epoch - KEPT_EPOCHS}")
            self._touch(transaction)
        return True

    def changes(self, participant: str, after: int) -> KeyChanges:
        revision = self.revision()
        epochs = self._epochs()
        members = self._members(epochs)
        own = next((item["sender_id"] for item in members if item["participant"] == participant), None)
        newer = sorted(epoch for epoch in epochs if epoch > after)
        entries: list[KeyEpoch] = []
        following = after > 0
        for epoch, entry in zip(newer, self._read([f"epoch:{epoch}" for epoch in newer]), strict=True):
            following = following or (entry is not None and own in entry["joined"])
            if entry is None or not following:
                continue
            item: KeyEpoch = {"epoch": epoch, "commit": entry["commit"], "joined": entry["joined"]}
            if own in entry["joined"] and entry["welcome"]:
                item["welcome"] = entry["welcome"]
            entries.append(item)
        return {
            "revision": revision,
            "epoch": max(epochs, default=0),
            "epochs": entries,
            "members": members,
        }

    def _touch(self, transaction) -> None:
        transaction.hincrby(self.key, "revision", 1)
        transaction.expire(self.key, IDLE_TTL)
        transaction.execute()

    def _read(self, fields: list[str]) -> list[dict | None]:
        if not fields:
            return []
        with frappe.cache.pipeline(transaction=False) as query:
            values = query.hmget(self.key, fields).execute()[0]
        return [json.loads(value) if value else None for value in values]

    def _names(self, prefix: str) -> list[str]:
        with frappe.cache.pipeline(transaction=False) as query:
            fields = [field.decode() for field in query.hkeys(self.key).execute()[0]]
        return [field.removeprefix(prefix) for field in fields if field.startswith(prefix)]

    def _epochs(self) -> list[int]:
        return [int(name) for name in self._names("epoch:")]

    def _group(self, epochs: list[int]) -> dict[str, int]:
        head = self._read([f"epoch:{max(epochs, default=0)}"])[0]
        return head["group"] if head else {}

    def _members(self, epochs: list[int]) -> list[KeyMember]:
        participants = list(self.endpoints)
        offers = self._read([f"member:{participant}" for participant in participants])
        group = self._group(epochs)
        return [
            {
                "participant": participant,
                "sender_id": offer["sender_id"],
                "key_package": offer["key_package"],
                "keyed": group.get(participant) == offer["sender_id"],
            }
            for participant, offer in zip(participants, offers, strict=True)
            if offer and offer["endpoint"] == self.endpoints[participant]
        ]
