"""Tests for active browser session listing and revocation."""

from __future__ import annotations

import json
from datetime import datetime
from unittest.mock import patch

import frappe
from frappe.sessions import hash_sid
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime

from suite.api import sessions
from suite.composition.http import BadRequest
from suite.tests.utils import ensure_user


class TestAccountSessions(IntegrationTestCase):
    USER_A = "sessions-alice@example.test"
    USER_B = "sessions-bob@example.test"
    UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"

    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        ensure_user(cls.USER_A)
        ensure_user(cls.USER_B)

    def setUp(self) -> None:
        super().setUp()
        self._cleanup_sessions()
        self.addCleanup(self._cleanup_sessions)

    def _cleanup_sessions(self) -> None:
        frappe.db.delete("Sessions", {"user": ["in", [self.USER_A, self.USER_B]]})
        frappe.db.commit()

    def _store_session(self, user: str, raw_sid: str, *, lastupdate=None, ip: str = "203.0.113.10") -> str:
        sid_hash = hash_sid(raw_sid)
        frappe.db.sql(
            "insert into `tabSessions` (user, sid, sessiondata, ipaddress, lastupdate, status) values (%s, %s, %s, %s, %s, 'Active')",
            (
                user,
                sid_hash,
                json.dumps({"user_agent": self.UA, "session_ip": ip}),
                ip,
                lastupdate or now_datetime(),
            ),
        )
        return sid_hash

    def _as_session(self, user: str, raw_sid: str | None) -> None:
        previous = frappe.local.session
        frappe.local.session = frappe._dict(user=user, sid=raw_sid, data=frappe._dict())
        self.addCleanup(setattr, frappe.local, "session", previous)

    def test_lists_active_sessions_and_enforces_revoke_guards(self) -> None:
        current_hash = self._store_session(self.USER_A, "alice-current-sid")
        other_hash = self._store_session(self.USER_A, "alice-other-sid")
        self._store_session(
            self.USER_A, "alice-expired-sid", lastupdate=add_to_date(now_datetime(), days=-30)
        )
        bob_hash = self._store_session(self.USER_B, "bob-sid")
        self._as_session(self.USER_A, "alice-current-sid")

        listed = sessions.account_sessions_list()
        self.assertEqual({row["sid"] for row in listed}, {current_hash, other_hash})
        self.assertEqual({row["device"] for row in listed}, {"Chrome 131 on macOS"})
        self.assertEqual({row["device_type"] for row in listed}, {"desktop"})
        self.assertEqual({row["ip_address"] for row in listed}, {"203.0.113.10"})
        self.assertTrue(all(datetime.fromisoformat(row["last_active"]).tzinfo is not None for row in listed))
        self.assertEqual([row["sid"] for row in listed if row["is_current"]], [current_hash])

        with self.assertRaises(frappe.DoesNotExistError):
            sessions.account_sessions_revoke(bob_hash)
        self.assertEqual(frappe.db.count("Sessions", {"sid": bob_hash}), 1)

        with self.assertRaises(BadRequest):
            sessions.account_sessions_revoke("")

        with self.assertRaises(BadRequest):
            sessions.account_sessions_revoke(current_hash)

        with patch.dict(frappe.flags, {"read_only": True}):
            with self.assertRaises(frappe.PermissionError):
                sessions.account_sessions_revoke(other_hash)

        self._as_session(self.USER_A, self.USER_A)
        with self.assertRaises(BadRequest):
            sessions.account_sessions_revoke()

        self._as_session(self.USER_A, None)
        with self.assertRaises(BadRequest):
            sessions.account_sessions_revoke()

    def test_revokes_single_and_other_sessions(self) -> None:
        current_hash = self._store_session(self.USER_A, "alice-current-sid")
        other_hash = self._store_session(self.USER_A, "alice-other-sid")
        third_hash = self._store_session(self.USER_A, "alice-third-sid")
        bob_hash = self._store_session(self.USER_B, "bob-sid")
        self._as_session(self.USER_A, "alice-current-sid")

        with patch("suite.api.sessions.frappe.publish_realtime") as publish:
            result = sessions.account_sessions_revoke(other_hash)
            self.assertEqual(result, {"count": 1})
            publish.assert_any_call("suite_session_revoked", {}, user=self.USER_A)
        self.assertEqual({row["sid"] for row in sessions.account_sessions_list()}, {current_hash, third_hash})

        with patch("suite.api.sessions.frappe.publish_realtime") as publish:
            result = sessions.account_sessions_revoke()
            self.assertEqual(result, {"count": 1})
            publish.assert_any_call("suite_session_revoked", {}, user=self.USER_A)
        self.assertEqual([row["sid"] for row in sessions.account_sessions_list()], [current_hash])
        self.assertEqual(frappe.db.count("Sessions", {"sid": bob_hash}), 1)
