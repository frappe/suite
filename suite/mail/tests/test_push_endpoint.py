# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""A push names its user and the accounts that changed. The endpoint acts only on a push carrying
the token from the user's subscription URL, for an enabled user, on the accounts that user holds."""

import json
import random
from contextlib import contextmanager
from types import SimpleNamespace
from unittest import mock
from urllib.parse import quote, unquote, urlsplit

import frappe
from frappe.tests import IntegrationTestCase
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite.mail.api import jmap as push_api
from suite.mail.doctype.push_subscription import push_subscription
from suite.mail.jmap import SetResult
from suite.mail.patches import add_push_notification_rate_limit
from suite.tests.utils import ABSENT, restore_local

EXTRA_TEST_RECORD_DEPENDENCIES = ["User"]

USER = "test1@example.com"
HELD = "push-held-account"
NOT_HELD = "push-other-account"


def random_ip() -> str:
    return ".".join(str(random.randint(1, 254)) for _ in range(4))


@contextmanager
def push(query: dict | str, body: dict, ip: str | None = None):
    """A plain-JSON push to the endpoint, as a mail server sends it without encryption."""

    kept = {name: getattr(frappe.local, name, ABSENT) for name in ("request", "request_ip", "form_dict")}
    builder = EnvironBuilder(
        path="/api/method/suite.mail.api.jmap.push_notification",
        method="POST",
        query_string=query,
        data=json.dumps(body),
        content_type="application/json",
    )
    frappe.local.request = Request(builder.get_environ())
    frappe.local.request_ip = ip or random_ip()
    frappe.local.form_dict = frappe._dict(body)
    try:
        yield
    finally:
        for name, value in kept.items():
            restore_local(name, value)


class TestPushEndpoint(IntegrationTestCase):
    def setUp(self):
        for account in (HELD, NOT_HELD):
            if not frappe.db.exists("JMAP Account", account):
                frappe.get_doc({"doctype": "JMAP Account", "name": account}).db_insert()
        if not frappe.db.exists("User Account", HELD):
            frappe.get_doc(
                {"doctype": "User Account", "name": HELD, "account": HELD, "user": USER}
            ).db_insert()

        frappe.set_user("Guest")
        self.addCleanup(frappe.set_user, "Administrator")

        self.synced = self._watch("enqueue_fetch_changes")
        self.alerted = self._watch("enqueue_send_event_alert_notification")
        heard = mock.patch.object(push_api.calendar, "hear_of_push")
        self.addCleanup(heard.stop)
        self.heard = heard.start()
        self.announced = self._watch("announce_calendar_change")

    def _watch(self, name: str) -> mock.Mock:
        patch = mock.patch.object(push_api, name)
        self.addCleanup(patch.stop)
        return patch.start()

    def _push(self, user: str, body: dict, ip: str | None = None, **query) -> dict:
        query.setdefault("token", push_subscription.get_push_url_token(unquote(user)))
        query = {"user": user} | {name: value for name, value in query.items() if value is not None}
        with push(query, body, ip):
            return push_api.push_notification()

    def _synced_accounts(self) -> list[str]:
        return [call.args[1] for call in self.synced.call_args_list]

    def test_a_push_for_someone_who_is_not_a_user_starts_nothing_and_is_answered_like_any_other(self):
        payload = {"@type": "StateChange", "changed": {HELD: {"Email": "s2"}}}

        stranger = self._push("nobody@example.test", payload)
        self.synced.assert_not_called()

        self.assertEqual(stranger, self._push(USER, payload))
        alert = {"@type": "CalendarAlert", "calendarEventId": "e7", "uid": "u", "alertId": "a1"}
        for body in ({}, {**alert, "accountId": NOT_HELD}):
            with self.subTest(body=body):
                self.assertEqual(self._push("nobody@example.test", body), self._push(USER, body))

    def test_a_push_syncs_only_the_accounts_the_user_holds(self):
        payload = {
            "@type": "StateChange",
            "changed": {
                HELD: {"Email": "s2", "Calendar": "c2", "CalendarEvent": "e2"},
                NOT_HELD: {"Email": "s9", "CalendarEvent": "e9"},
            },
        }
        for username in (USER, quote(USER)):
            with self.subTest(username=username):
                self.synced.reset_mock()
                self.heard.reset_mock()
                self.announced.reset_mock()

                self._push(username, payload)

                self.assertEqual(self._synced_accounts(), [HELD])
                self.assertEqual([call.args[1] for call in self.heard.call_args_list], [HELD])
                self.announced.assert_called_once_with(USER, HELD)

    def test_a_calendar_alert_for_an_account_the_user_does_not_hold_alerts_nothing(self):
        alert = {
            "@type": "CalendarAlert",
            "calendarEventId": "e7",
            "uid": "5e0a9d3c-standup",
            "alertId": "a1",
        }

        self._push(USER, {**alert, "accountId": NOT_HELD})
        self.alerted.assert_not_called()

        self._push(USER, {**alert, "accountId": HELD})
        self.alerted.assert_called_once()

    def test_a_push_without_the_users_token_starts_nothing_and_is_answered_like_any_other(self):
        state_change = {"@type": "StateChange", "changed": {HELD: {"Email": "s2"}}}
        alert = {
            "@type": "CalendarAlert",
            "calendarEventId": "e7",
            "uid": "u",
            "alertId": "a1",
            "accountId": HELD,
        }
        answer = self._push(USER, state_change)
        self.synced.reset_mock()

        another_users = push_subscription.get_push_url_token("someone-else@example.com")
        for token in (None, "", "0" * 64, another_users, "é"):
            for body in (state_change, alert):
                with self.subTest(token=token, push=body["@type"]):
                    self.assertEqual(self._push(USER, body, token=token), answer)

        self.synced.assert_not_called()
        self.alerted.assert_not_called()

    def test_the_url_the_site_subscribes_with_is_acted_on(self):
        with (
            mock.patch.object(
                push_subscription.frappe.utils, "get_url", return_value="https://site.example.test"
            ),
            mock.patch.object(push_subscription, "get_push_subscription_keys", return_value=None),
            mock.patch.object(push_subscription, "_set_subscriptions") as set_subscriptions,
        ):
            set_subscriptions.side_effect = lambda user, create, **kwargs: SetResult(
                created={next(iter(create)): SimpleNamespace(id="new-id")}
            )
            push_subscription._create_push_subscription(USER, ignore_permissions=True)
        url = urlsplit(next(iter(set_subscriptions.call_args.kwargs["create"].values()))["url"])

        self.assertEqual(url.path, "/api/method/suite.mail.api.jmap.push_notification")
        with push(url.query, {"@type": "StateChange", "changed": {HELD: {"Email": "s2"}}}):
            push_api.push_notification()
        self.assertEqual(self._synced_accounts(), [HELD])

    def test_pushes_are_limited_per_user_and_address(self):
        add_push_notification_rate_limit.execute()
        self.addCleanup(frappe.cache.delete_value, "rate_limits")
        self.addCleanup(
            frappe.db.delete, "Rate Limit", {"method_path": "suite.mail.api.jmap.push_notification"}
        )
        self.enterContext(mock.patch.dict(frappe.conf, {"developer_mode": 0}))

        def admitted(user: str, ip: str) -> bool:
            try:
                self._push(user, {"@type": "StateChange", "changed": {}}, ip=ip, token=None)
            except frappe.RateLimitExceededError:
                return False
            return True

        mail_server = random_ip()
        busy, quiet = (f"{frappe.generate_hash(length=12)}@example.test" for _ in range(2))

        flood = [admitted(busy, mail_server) for _ in range(301)]

        self.assertEqual(flood, [True] * 300 + [False])
        self.assertTrue(admitted(quiet, mail_server))
        self.assertTrue(admitted(busy, random_ip()))
