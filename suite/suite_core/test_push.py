"""Device notifications reach the app they are about, through that app's relay project."""

from __future__ import annotations

import unittest
from unittest import mock

import frappe

from suite.suite_core import push


class FakeRelay:
    """The relay as the site sees it: tokens by address, and what was sent to whom."""

    def __init__(self, project_name: str, enabled: bool = True):
        self.project_name = project_name
        self.enabled = enabled
        self.tokens: dict[str, set[str]] = {}
        self.sent: list[tuple[str, str, str | None]] = []

    def is_enabled(self) -> bool:
        return self.enabled

    def add_token(self, user_id, token):
        self.tokens.setdefault(user_id, set()).add(token)
        return True, "Token added"

    def remove_token(self, user_id, token):
        self.tokens.get(user_id, set()).discard(token)
        return True, "Token removed"

    def send_notification_to_user(self, user_id, title, body, link=None, icon=None, data=None):
        self.sent.append((user_id, title, link))
        return True


class PushPerApp(unittest.TestCase):
    def setUp(self):
        self.relays = {project: FakeRelay(project) for project in ("mail", "calendar")}
        patcher = mock.patch(
            "suite.suite_core.push.PushNotification",
            side_effect=lambda project: self.relays.setdefault(project, FakeRelay(project)),
        )
        patcher.start()
        self.addCleanup(patcher.stop)
        frappe.set_user("Administrator")
        self.addCleanup(frappe.set_user, "Administrator")

    def delivered(self):
        return {
            project: sorted(token for user_id, *_ in relay.sent for token in relay.tokens[user_id])
            for project, relay in self.relays.items()
        }

    def test_an_installed_app_is_notified_only_of_its_own(self):
        push.subscribe("calendar-device", ["calendar"])
        push.subscribe("mail-device", ["mail"])

        push.notify("Administrator", "calendar", "Standup", "In 10 minutes", "/calendar/e/1")
        push.notify("Administrator", "mail", "Ada", "Lunch?", "/mail/m/1")

        self.assertEqual(self.delivered(), {"mail": ["mail-device"], "calendar": ["calendar-device"]})

    def test_mail_keeps_the_project_and_address_subscriptions_had_before_the_split(self):
        self.relays["mail"].add_token("Administrator", "old-device")

        push.notify("Administrator", "mail", "Ada", "Lunch?")

        self.assertEqual(self.delivered()["mail"], ["old-device"])

    def test_a_browser_tab_is_subscribed_for_every_app(self):
        push.subscribe("tab", ["mail", "calendar"])
        self.assertEqual(
            {project for project, relay in self.relays.items() if "tab" in relay.tokens["Administrator"]},
            {"mail", "calendar"},
        )
        push.unsubscribe("tab", ["mail", "calendar"])
        self.assertFalse(any("tab" in relay.tokens["Administrator"] for relay in self.relays.values()))

    def test_an_unknown_app_is_refused(self):
        with self.assertRaises(frappe.ValidationError):
            push.subscribe("tab", ["drive"])

    def test_nothing_is_sent_while_the_relay_is_off(self):
        self.relays["mail"].enabled = False
        self.assertFalse(push.notify("Administrator", "mail", "Ada", "Lunch?"))
        self.assertEqual(self.relays["mail"].sent, [])
