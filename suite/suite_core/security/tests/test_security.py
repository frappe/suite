"""Tests for Suite Account Security invariants, challenges, TOTP, recovery, and gates."""

from __future__ import annotations

import json
import time
import unittest
from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch

import frappe
import pyotp
from frappe.tests import IntegrationTestCase

from suite.suite_core.security import challenges, policy, recovery_codes, totp
from suite.suite_core.security.errors import (
    ChallengeExpired,
    ChallengeInvalid,
    EnrollmentRequired,
    SecurityError,
)


class FakeCache:
    def __init__(self) -> None:
        self.store: dict[str, object] = {}

    def set_value(self, key: str, value: object, expires_in_sec: int | None = None) -> None:
        self.store[key] = value

    def get_value(self, key: str, use_local_cache: bool = True) -> object:
        return self.store.get(key)

    def delete_value(self, key: str) -> None:
        self.store.pop(key, None)

    def hget(self, key: str, field: str, generator=None):
        return {}


class TestSecurityInvariants(unittest.TestCase):
    def setUp(self) -> None:
        self.cache = FakeCache()
        missing = object()
        for attr, value in (
            ("site", "suite.example.com"),
            ("flags", frappe._dict()),
            ("message_log", []),
            ("session", frappe._dict(user="alice@example.com", sid="sid-alice-1")),
            ("conf", frappe._dict(encryption_key="test-secret-key")),
        ):
            previous = getattr(frappe.local, attr, missing)
            setattr(frappe.local, attr, value)
            if previous is missing:
                self.addCleanup(delattr, frappe.local, attr)
            else:
                self.addCleanup(setattr, frappe.local, attr, previous)
        self._cache_patch = patch.object(frappe, "cache", self.cache)
        self._cache_patch.start()
        self._tz_patch = patch("frappe.utils.data.get_system_timezone", return_value="UTC")
        self._tz_patch.start()

    def tearDown(self) -> None:
        self._tz_patch.stop()
        self._cache_patch.stop()

    def test_safe_redirect_rejects_external_and_protocol_relative_urls(self) -> None:
        self.assertEqual(policy.safe_redirect_path("/drive/recent?tab=1"), "/drive/recent?tab=1")
        self.assertEqual(policy.safe_redirect_path("https://evil.example/phish"), "/home")
        self.assertEqual(policy.safe_redirect_path("//evil.example/phish"), "/home")
        self.assertEqual(policy.safe_redirect_path("javascript:alert(1)"), "/home")
        self.assertEqual(policy.safe_redirect_path("/drive\r\nSet-Cookie: a=1"), "/home")
        self.assertEqual(policy.safe_redirect_path(None), "/home")

    def test_origin_isolation_rejects_sibling_domains_and_untrusted_origins(self) -> None:
        cfg: policy.SiteSecurityPolicy = {
            "policy": "Optional",
            "grace_days": 0,
            "rp_id": "alpha.suite.example",
            "rp_name": "Alpha",
            "allowed_origins": ["https://alpha.suite.example"],
            "trusted_sign_in_url": "https://alpha.suite.example/login",
        }
        self.assertTrue(policy.origin_is_trusted("https://alpha.suite.example", cfg))
        self.assertFalse(policy.origin_is_trusted("https://beta.suite.example", cfg))
        self.assertFalse(policy.origin_is_trusted("https://alpha.suite.example.evil.com", cfg))
        self.assertFalse(policy.origin_is_trusted("http://alpha.suite.example", cfg))

    def test_challenges_are_single_use_and_bound_to_site_user_and_origin(self) -> None:
        cid = challenges.create_challenge(
            purpose="mfa_login",
            user="alice@example.com",
            origin="https://suite.example.com",
            payload={"redirect_to": "/drive"},
        )
        with self.assertRaises(ChallengeInvalid):
            challenges.peek_challenge(cid, purpose="mfa_login", user="bob@example.com")
        with self.assertRaises(ChallengeInvalid):
            challenges.peek_challenge(
                cid, purpose="mfa_login", user="alice@example.com", origin="https://other.example"
            )

        frappe.local.site = "other.example.com"
        with self.assertRaises(ChallengeInvalid):
            challenges.peek_challenge(cid, purpose="mfa_login", user="alice@example.com")
        frappe.local.site = "suite.example.com"

        consumed = challenges.consume_challenge(
            cid,
            purpose="mfa_login",
            user="alice@example.com",
            origin="https://suite.example.com",
        )
        self.assertEqual(consumed["payload"]["redirect_to"], "/drive")

        with self.assertRaises(ChallengeExpired):
            challenges.consume_challenge(
                cid,
                purpose="mfa_login",
                user="alice@example.com",
                origin="https://suite.example.com",
            )

    def test_fresh_proof_is_bound_to_user_and_session(self) -> None:
        self.assertFalse(challenges.has_fresh_proof("alice@example.com", sid="sid-alice-1"))
        challenges.grant_fresh_proof("alice@example.com", method="passkey", sid="sid-alice-1")
        self.assertTrue(challenges.has_fresh_proof("alice@example.com", sid="sid-alice-1"))
        self.assertFalse(challenges.has_fresh_proof("alice@example.com", sid="sid-alice-2"))
        self.assertFalse(challenges.has_fresh_proof("bob@example.com", sid="sid-alice-1"))

    def test_totp_step_verification_rejects_replay_within_validity_window(self) -> None:
        secret = pyotp.random_base32()
        now_ts = 1_750_000_000
        code = pyotp.TOTP(secret).at(now_ts)
        step = totp._match_totp_step(secret, code, now_ts=now_ts)
        self.assertEqual(step, now_ts // 30)

        row = frappe._dict(name="alice@example.com", totp_confirmed=1, totp_last_used_step=0)
        set_value_mock = MagicMock()

        def fake_get_value(doctype, name, fields, as_dict=False, for_update=False):
            return row

        with (
            patch.object(frappe, "db", MagicMock(get_value=fake_get_value, set_value=set_value_mock)),
            patch(
                "suite.suite_core.security.totp.get_decrypted_password",
                return_value=secret,
            ),
            patch("suite.suite_core.security.totp.time.time", return_value=now_ts),
        ):
            self.assertTrue(totp.verify_code("alice@example.com", code))
            row.totp_last_used_step = step
            self.assertFalse(totp.verify_code("alice@example.com", code))

    def test_recovery_code_is_stored_hashed_and_consumed_once(self) -> None:
        stored_doc = MagicMock()
        stored_doc.recovery_codes_json = ""

        def fake_set_value(doctype, name, field, value, update_modified=True):
            stored_doc.recovery_codes_json = value

        fake_db = MagicMock()
        fake_db.exists.return_value = True
        fake_db.set_value.side_effect = fake_set_value
        fake_db.get_value.side_effect = lambda dt, name, fields=None, **kw: (
            frappe._dict(name=name, recovery_codes_json=stored_doc.recovery_codes_json)
            if kw.get("as_dict")
            else stored_doc.recovery_codes_json
        )

        with (
            patch.object(frappe, "db", fake_db),
            patch.object(frappe, "get_doc", return_value=stored_doc),
        ):
            codes = recovery_codes.generate_and_store("alice@example.com")
            self.assertEqual(len(codes), 10)
            for code in codes:
                self.assertNotIn(code, stored_doc.recovery_codes_json)
                self.assertNotIn(code.replace("-", ""), stored_doc.recovery_codes_json)

            remaining = recovery_codes.consume("alice@example.com", codes[0])
            self.assertEqual(remaining, 9)

            with self.assertRaises(frappe.AuthenticationError):
                recovery_codes.consume("alice@example.com", codes[0])

    def test_policy_update_refuses_admin_lockout_without_enrolled_method_and_codes(self) -> None:
        with (
            patch("suite.suite_core.security.policy.is_admin_user", return_value=True),
            patch("suite.suite_core.security.policy.is_enrolled", return_value=False),
            patch("suite.suite_core.security.recovery_codes.remaining_count", return_value=0),
        ):
            with self.assertRaises(SecurityError):
                policy.validate_policy_update(
                    actor="alice@example.com",
                    policy="Admins only",
                    grace_days=0,
                )

    def test_webdav_blocks_password_when_enrolled_or_overdue(self) -> None:
        with (
            patch("suite.suite_core.security.policy.is_enrolled", return_value=True),
            patch("suite.suite_core.security.policy.is_enrollment_overdue", return_value=False),
        ):
            self.assertTrue(policy.webdav_password_blocked("alice@example.com"))

        with (
            patch("suite.suite_core.security.policy.is_enrolled", return_value=False),
            patch("suite.suite_core.security.policy.is_enrollment_overdue", return_value=True),
        ):
            self.assertTrue(policy.webdav_password_blocked("alice@example.com"))

        with (
            patch("suite.suite_core.security.policy.is_enrolled", return_value=False),
            patch("suite.suite_core.security.policy.is_enrollment_overdue", return_value=False),
        ):
            self.assertFalse(policy.webdav_password_blocked("alice@example.com"))

    def test_access_gate_blocks_ordinary_api_when_enrollment_overdue(self) -> None:
        from suite.composition import access

        with (
            patch("suite.composition.access.mail.is_directory_configured", return_value=False),
            patch("suite.composition.access.read", return_value={}),
            patch("suite.composition.access.security.is_enrollment_overdue", return_value=True),
        ):
            with self.assertRaises(EnrollmentRequired):
                access.require_access("alice@example.com", method="suite.api.routes.preferences_get")
            access.require_access("alice@example.com", method="suite.api.routes.security_totp_begin")
            access.require_access("alice@example.com", method="suite.api.routes.logout")

    def test_direct_login_hook_refuses_bypass_for_enrolled_user(self) -> None:
        from suite.composition import access

        lm = frappe._dict(user="alice@example.com")
        frappe.local.form_dict = frappe._dict()
        with (
            patch("suite.composition.access.require_temporary_valid"),
            patch("suite.composition.access.mail.is_directory_configured", return_value=False),
            patch("suite.composition.access.security.is_enrolled", return_value=True),
            patch("suite.composition.access.security.has_frappe_legacy_2fa", return_value=False),
        ):
            with self.assertRaises(frappe.AuthenticationError):
                access.on_login(lm)

            frappe.local.flags.suite_mfa_verified = True
            with patch("suite.composition.access.security.ensure_grace_started"):
                access.on_login(lm)

    def test_reauth_refuses_touch_only_security_key_without_user_verification(self) -> None:
        from suite.suite_core.security import webauthn

        cid = challenges.create_challenge(
            purpose="webauthn_reauth",
            user="alice@example.com",
            origin="https://suite.example.com",
            payload={"challenge": "AAAA", "rp_id": "suite.example.com"},
        )
        touch_only_row = frappe._dict(
            name="cred-1",
            user="alice@example.com",
            public_key="AAAA",
            sign_count=0,
            is_discoverable=0,
            user_verified=0,
        )
        fake_db = MagicMock()
        fake_db.get_value.return_value = touch_only_row
        with patch.object(frappe, "db", fake_db):
            with self.assertRaises(ChallengeInvalid):
                webauthn.verify_authentication(
                    challenge_id=cid,
                    credential={"id": "cred-id-1"},
                    purpose="reauth",
                    expected_user="alice@example.com",
                    origin="https://suite.example.com",
                )

    def test_unconfirmed_frappe_2fa_policy_forces_enrollment_overdue(self) -> None:
        with (
            patch("suite.suite_core.security.policy.is_admin_recovery_required", return_value=False),
            patch(
                "suite.suite_core.security.policy.get_site_policy",
                return_value={"policy": "Optional", "grace_days": 0},
            ),
            patch("suite.suite_core.security.policy.is_subject_to_policy", return_value=False),
            patch("suite.suite_core.security.policy.is_enrolled", return_value=False),
            patch("suite.suite_core.security.policy.requires_frappe_2fa", return_value=True),
        ):
            self.assertTrue(policy.is_enrollment_overdue("alice@example.com"))


@patch("suite.suite_core.security.credential_names._", lambda text: text)
class TestCredentialDefaultNames(unittest.TestCase):
    def test_known_provider_is_named_by_aaguid(self) -> None:
        from suite.suite_core.security.credential_names import default_label

        name = default_label(
            aaguid="FBFC3007-154E-4ECC-8C0B-6E020557D7BD",
            user_agent="Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Chrome/131.0 Safari/537.36",
            mode="passkey",
        )
        self.assertEqual(name, "iCloud Keychain")

    def test_unknown_passkey_falls_back_to_browser_and_system(self) -> None:
        from suite.suite_core.security.credential_names import default_label

        name = default_label(
            aaguid="00000000-0000-0000-0000-000000000000",
            user_agent=(
                "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 "
                "(KHTML, like Gecko) Chrome/131.0 Mobile Safari/537.36"
            ),
            mode="passkey",
        )
        self.assertEqual(name, "Chrome on Android")

    def test_unknown_security_key_is_generic(self) -> None:
        from suite.suite_core.security.credential_names import default_label

        name = default_label(
            aaguid="", user_agent="Mozilla/5.0 (Windows NT 10.0) Edg/131.0", mode="security_key"
        )
        self.assertEqual(name, "Security key")


class TestChallengesOnSiteCache(IntegrationTestCase):
    def test_a_challenge_is_consumed_once_from_the_real_cache(self) -> None:
        challenge_id = challenges.create_challenge(
            purpose="webauthn_register", user="Administrator", origin="https://suite.test"
        )

        record = challenges.consume_challenge(
            challenge_id, purpose="webauthn_register", user="Administrator", origin="https://suite.test"
        )

        self.assertEqual(record["purpose"], "webauthn_register")
        with self.assertRaises(ChallengeExpired):
            challenges.consume_challenge(challenge_id, purpose="webauthn_register", user="Administrator")


class TestSessionsOnSite(IntegrationTestCase):
    USER = "Administrator"
    UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131.0 Safari/537.36"

    def _store_session(self, raw_sid: str) -> None:
        from frappe.sessions import hash_sid

        frappe.db.sql(
            "insert into `tabSessions` (user, sid, sessiondata, lastupdate, status) values (%s, %s, %s, %s, 'Active')",
            (self.USER, hash_sid(raw_sid), json.dumps({"user_agent": self.UA}), frappe.utils.now_datetime()),
        )

    def test_people_see_their_sessions_and_can_sign_one_out(self) -> None:
        from suite.suite_core.security import sessions

        frappe.db.delete("Sessions", {"user": self.USER})
        self._store_session("current-raw-sid")
        self._store_session("other-raw-sid")
        previous = frappe.local.session
        frappe.local.session = frappe._dict(user=self.USER, sid="current-raw-sid", data=frappe._dict())
        self.addCleanup(setattr, frappe.local, "session", previous)
        listed = sessions.list_sessions(self.USER)
        self.assertEqual(len(listed), 2)
        self.assertEqual({row["device"] for row in listed}, {"Chrome on macOS"})
        current = [row for row in listed if row["is_current"]]
        self.assertEqual(len(current), 1)

        other = next(row for row in listed if not row["is_current"])
        sessions.revoke_session(self.USER, other["sid"])
        self.assertEqual([row["sid"] for row in sessions.list_sessions(self.USER)], [current[0]["sid"]])
