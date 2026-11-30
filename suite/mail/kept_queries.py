"""A list window's query answer, kept with the Email state it was asked at.

Stalwart sorts a folder's mail again on every Email/query: 0.14 s in an account of 15,800 messages,
1 s in one whose 3,232 messages are a few long conversations, against 5 ms unsorted
(implementation.md §Stage 4). An answer changes only with the account's mail, which moves its Email
state: while the state is the one it was asked at, the answer holds, and a list read again asks
the server for the state alone (8 ms). Kept in the cache for `KEPT_FOR` seconds, for every user of
the account, as the answer is the account's.
"""

import hashlib
import json
from typing import Any, TypedDict

import frappe

KEPT_FOR = 10 * 60


class Answer(TypedDict):
    """An Email/query's answer, and the threads of the mail it matched, at an Email state."""

    state: str
    ids: list[str]
    # Each matched message's thread, by message id.
    threads: dict[str, str]
    total: int
    position: int
    query_state: str | None


def held(window: Any) -> Answer | None:
    return frappe.cache.get_value(_key(window))


def keep(window: Any, answer: Answer) -> None:
    frappe.cache.set_value(_key(window), answer, expires_in_sec=KEPT_FOR)


def forget(account: str) -> None:
    """Let go of every answer kept for the account."""

    frappe.cache.delete_keys(_prefix(account))


def _key(window: Any) -> str:
    asked = json.dumps(
        [window.filter, window.sort, window.position, window.anchor, window.limit], sort_keys=True
    )
    return f"{_prefix(window.account)}{hashlib.sha256(asked.encode()).hexdigest()}"


def _prefix(account: str) -> str:
    return f"mail:query-answer:{account}:"
