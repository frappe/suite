# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Which new mail sends a person a push notification.

Inbox mail notifies by the tab it lands in: Primary always, and the other categories a person turned
on (User Settings' `notify_categories`). Mail lands in Primary when it carries no category, when its
category has no tab, and whenever the Inbox is not split, so a person who sees one Inbox list is
told of all of it. Mail filed into another folder notifies as before: categories
split the Inbox only.

Mail from an unknown sender (the `unscreened` keyword) notifies only when the person asked for it
(`notify_unknown_senders`), and then whatever its category.
"""

import json
from dataclasses import dataclass
from typing import NamedTuple

import frappe
from frappe import _

from suite.mail import classification
from suite.mail.classification import Category, get_category
from suite.mail.doctype.sieve_script.sieve_script import UNSCREENED_KEYWORD


@dataclass(frozen=True)
class NotificationChoice:
    categories: frozenset[Category]
    unknown_senders: bool
    tabs: tuple[Category, ...]

    def lands(self, message: dict) -> Category:
        """The tab of the Inbox `message` is listed in."""

        category = get_category(_keywords(message))
        return category if category in self.tabs else Category.PRIMARY

    def wants(self, message: dict) -> bool:
        """Whether new Inbox mail like `message` notifies, by the tab it lands in."""

        tab = self.lands(message)
        return tab == Category.PRIMARY or tab in self.categories


class Notice(NamedTuple):
    mailbox_id: str
    message: dict
    unknown_sender: bool


def notification_choice(user: str) -> NotificationChoice:
    """What new Inbox mail notifies `user`, as they chose it in Mail's settings."""

    settings = frappe.db.get_value(
        "User Settings",
        {"user": user},
        ["notify_categories", "notify_unknown_senders"],
        as_dict=True,
    )
    split, chosen = classification.chosen_tabs(user)
    tabs = chosen if split and classification.is_enabled() else ()
    if not settings:
        return NotificationChoice(frozenset(), False, tabs)
    return NotificationChoice(
        categories=frozenset(stored_categories(settings.notify_categories)),
        unknown_senders=bool(settings.notify_unknown_senders),
        tabs=tabs,
    )


def normalize_categories(categories: list[str]) -> list[Category]:
    """The categories besides Primary a choice of `categories` notifies for, in the tabs' order."""

    unknown = set(categories) - {category.value for category in Category}
    if unknown:
        frappe.throw(_("{0} is not a category.").format(", ".join(sorted(unknown))), frappe.ValidationError)
    return [tab for tab in classification.INBOX_TABS if tab != Category.PRIMARY and tab.value in categories]


def stored_categories(value: str | list | None) -> list[Category]:
    """The categories a stored `notify_categories` value names, or none where it can't be read."""

    try:
        categories = json.loads(value) if isinstance(value, str) else value
    except ValueError:
        return []
    if not isinstance(categories, list):
        return []
    return [tab for tab in classification.INBOX_TABS if tab != Category.PRIMARY and tab.value in categories]


def notices(user: str, candidates: list[tuple[str, dict]], inbox_ids: set[str]) -> list[Notice]:
    """Which of `candidates`, new unread mail each with the folder it would open in, notify `user`.

    In the order given. A message from an unknown sender is marked so, to be told as such.
    """

    if not candidates:
        return []
    choice = notification_choice(user)
    kept: list[Notice] = []
    for mailbox_id, message in candidates:
        unknown = bool(_keywords(message).get(UNSCREENED_KEYWORD))
        if unknown:
            if not choice.unknown_senders:
                continue
        elif mailbox_id in inbox_ids and not choice.wants(message):
            continue
        kept.append(Notice(mailbox_id, message, unknown))
    return kept


def _keywords(message: dict) -> dict:
    keywords = message.get("keywords") or {}
    return json.loads(keywords) if isinstance(keywords, str) else keywords
