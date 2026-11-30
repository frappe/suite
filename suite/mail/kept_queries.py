"""A list window's query answer, kept with the Email state it was asked at.

Stalwart sorts a folder's mail again on every Email/query: 0.14 s in an account of 15,800 messages,
1 s in one whose 3,232 messages are a few long conversations, against 5 ms unsorted
(implementation.md §Stage 4). An answer changes only with the account's mail, which moves its Email
state: while the state is the one it was asked at, the answer holds, and a list read again asks
the server for the state alone (8 ms). Kept in the cache for `KEPT_FOR` seconds, for every user of
the account, as the answer is the account's; never for a search of the mail's words (`FULL_TEXT`).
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


# Conditions Stalwart answers from its full-text index, which it brings up to date after the mail
# arrives, leaving the Email state where it was: an answer asked before the index caught up would
# be kept without the mail it missed.
FULL_TEXT = frozenset({"text", "from", "to", "cc", "bcc", "subject", "body", "header"})


def held(window: Any) -> Answer | None:
    return frappe.cache.get_value(_key(window)) if is_keepable(window.filter) else None


def keep(window: Any, answer: Answer) -> None:
    if is_keepable(window.filter):
        frappe.cache.set_value(_key(window), answer, expires_in_sec=KEPT_FOR)


def is_keepable(filter: dict | None) -> bool:
    """Whether a query's answer holds as long as the Email state: none of its conditions is read off
    the full-text index."""

    if not filter:
        return True
    if "conditions" in filter:
        return all(is_keepable(condition) for condition in filter["conditions"])
    return not FULL_TEXT & filter.keys()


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
