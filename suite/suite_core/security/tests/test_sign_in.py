"""Sign-in and enrollment on a real site: what each way of signing in may skip."""

from unittest.mock import patch

import frappe
import pyotp
from frappe.tests import IntegrationTestCase
from frappe.utils import set_request
from frappe.utils.password import check_password
from werkzeug.exceptions import HTTPException

from suite.composition import access
from suite.suite_core import security
from suite.suite_core.security import challenges, frappe_codes, recovery_codes, totp
from suite.suite_core.security.errors import RateLimited

USER = "second-factor@example.com"
PASSWORD = "correct-horse-battery-9"


class TestSignIn(IntegrationTestCase):
    def setUp(self) -> None:
        from frappe.utils.password import update_password

        user = frappe.get_doc(
            {
                "doctype": "User",
                "email": USER,
                "first_name": "Second",
                "send_welcome_email": 0,
            }
        ).insert(ignore_permissions=True)
        self.user = user.name
        update_password(self.user, PASSWORD)
        self.addCleanup(frappe.flags.pop, "suite_mfa_verified", None)
        self.addCleanup(frappe.flags.pop, "suite_social_login", None)
        for bucket, identifier in (("login", USER), ("reauth", self.user), ("mfa_verify", self.user)):
            self.addCleanup(challenges.clear_rate_limit, bucket, identifier)
        challenges.clear_fresh_proof(self.user)
        self.addCleanup(challenges.clear_fresh_proof, self.user)

    def _enroll_authenticator(self) -> tuple[str, list[str]]:
        with patch.object(challenges, "require_fresh_proof"):
            setup = totp.begin_setup(self.user)
            code = pyotp.TOTP(setup["secret"]).now()
            result = totp.confirm_setup(self.user, setup["challenge_id"], code)
        return setup["secret"], result["recovery_codes"]

    def _next_code(self, secret: str) -> str:
        """A code from the next step: the one used to enroll cannot be used again."""
        import time

        return pyotp.TOTP(secret).at(time.time() + totp.TOTP_PERIOD_SECONDS)

    def test_authenticator_works_after_recovery_codes_are_generated(self) -> None:
        secret, first_codes = self._enroll_authenticator()
        self.assertEqual(len(first_codes), 10)
        self.assertEqual(recovery_codes.consume(self.user, first_codes[1]), 9)
        with self.assertRaises(frappe.AuthenticationError):
            recovery_codes.consume(self.user, first_codes[1])
        stored = frappe.db.get_value("Suite Security Factor", self.user, "recovery_codes_json")
        self.assertNotIn(first_codes[0].replace("-", ""), stored)

        recovery_codes.generate_and_store(self.user)

        self.assertTrue(totp.verify_code(self.user, self._next_code(secret)))
        with self.assertRaises(frappe.AuthenticationError):
            recovery_codes.consume(self.user, first_codes[0])

    def test_password_alone_does_not_sign_in_after_an_admin_reset(self) -> None:
        self._enroll_authenticator()
        with (
            patch.object(challenges, "require_fresh_proof"),
            patch("suite.suite_core.security.recovery.require_admin"),
        ):
            security.admin_reset_user("Administrator", self.user, "Lost their phone")

        with patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in:
            with self.assertRaises(frappe.AuthenticationError):
                security.password_login(USER, PASSWORD)
        sign_in.assert_not_called()
        with self.assertRaises(frappe.AuthenticationError):
            access.on_login(frappe._dict(user=self.user))

    def test_password_sign_in_waits_for_the_second_factor(self) -> None:
        secret, _codes = self._enroll_authenticator()
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in:
            pending = security.password_login(USER, PASSWORD, redirect_to="/drive")
            self.assertEqual(pending["status"], "mfa_required")
            sign_in.assert_not_called()
            done = security.verify_mfa_code(pending["challenge_id"], self._next_code(secret), "totp")
        self.assertEqual(done["redirect_to"], "/drive")
        with self.assertRaises(frappe.AuthenticationError):
            access.on_login(frappe._dict(user=self.user))

    def test_social_sign_in_still_asks_an_enrolled_user_for_their_second_factor(self) -> None:
        secret, _codes = self._enroll_authenticator()

        with self.assertRaises(HTTPException) as refused:
            access.on_social_login(user=self.user, provider="google")

        location = refused.exception.get_response().headers["Location"]
        self.assertTrue(location.startswith("/login#verify="))
        challenge_id = location.removeprefix("/login#verify=").split("&")[0]
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in:
            result = security.verify_mfa_code(challenge_id, self._next_code(secret), "totp")
        self.assertEqual(result["status"], "authenticated")
        sign_in.assert_called_once_with(self.user)

    def test_social_sign_in_lets_a_user_without_a_second_factor_enroll(self) -> None:
        access.on_social_login(user=self.user, provider="google")
        manager = frappe._dict(user=self.user)
        access.on_login(manager)
        self.assertFalse(challenges.has_fresh_proof(self.user))

        access.on_session_creation(manager)

        self.assertTrue(challenges.has_fresh_proof(self.user))

    def test_frappe_sign_in_refuses_an_enrolled_administrator(self) -> None:
        with patch("suite.composition.access.security.is_enrolled", return_value=True):
            with self.assertRaises(frappe.AuthenticationError):
                access.on_login(frappe._dict(user="Administrator"))

    def test_an_otp_parameter_does_not_stand_in_for_frappe_verification(self) -> None:
        """Only Frappe's own login checks the code; a login link that carries one does not."""
        frappe.form_dict.otp = "123456"
        self.addCleanup(frappe.form_dict.pop, "otp", None)
        with (
            patch("suite.composition.access.security.is_enrolled", return_value=True),
            patch("suite.composition.access.security.has_frappe_legacy_2fa", return_value=True),
        ):
            with self.assertRaises(frappe.AuthenticationError):
                access.on_login(frappe._dict(user=self.user))

    def test_password_waits_for_the_code_frappe_sends_when_the_site_requires_one(self) -> None:
        sent: list[int] = []

        def deliver(user: str, token: int, secret: str) -> dict:
            sent.append(token)
            return {"token_delivery": True}

        with (
            patch("suite.suite_core.security.policy.requires_frappe_2fa", return_value=True),
            patch.object(frappe_codes, "get_otpsecret_for_", return_value="JBSWY3DPEHPK3PXP"),
            patch.object(frappe_codes, "get_verification_obj", side_effect=deliver),
            patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in,
        ):
            pending = security.password_login(USER, PASSWORD)
            self.assertEqual(
                (pending["status"], pending["methods"], len(sent)), ("mfa_required", ["sent_code"], 1)
            )
            code = pyotp.HOTP("JBSWY3DPEHPK3PXP").at(sent[0])
            wrong = f"{(int(code) + 1) % 1_000_000:06d}"
            with self.assertRaises(frappe.AuthenticationError):
                security.verify_mfa_code(pending["challenge_id"], wrong, "sent_code")
            sign_in.assert_not_called()
            security.verify_mfa_code(pending["challenge_id"], code, "sent_code")
        sign_in.assert_called_once_with(self.user)

    def test_a_password_only_proof_stops_counting_once_the_user_enrolls(self) -> None:
        challenges.grant_fresh_proof(self.user, method="password", sid="another-browser")
        self.addCleanup(challenges.clear_fresh_proof, self.user, sid="another-browser")
        self.assertTrue(challenges.has_fresh_proof(self.user, sid="another-browser"))

        self._enroll_authenticator()

        self.assertFalse(challenges.has_fresh_proof(self.user, sid="another-browser"))
        self.assertTrue(challenges.has_fresh_proof(self.user))

    def test_guessing_recovery_codes_at_reauthentication_is_limited(self) -> None:
        _secret, codes = self._enroll_authenticator()
        for _guess in range(challenges.RATE_LIMIT_MAX_ATTEMPTS):
            with self.assertRaises(frappe.AuthenticationError):
                security.reauth_verify(
                    self.user, method="password", password=PASSWORD, recovery_code="AAAA-AAAA"
                )
        with self.assertRaises(RateLimited):
            security.reauth_verify(self.user, method="password", password=PASSWORD, recovery_code=codes[0])

    def test_right_passwords_do_not_use_up_the_attempts(self) -> None:
        self._enroll_authenticator()
        for _sign_in in range(challenges.RATE_LIMIT_MAX_ATTEMPTS + 2):
            self.assertEqual(security.password_login(USER, PASSWORD)["status"], "mfa_required")

    def test_an_admin_reset_ends_api_access(self) -> None:
        frappe.db.set_value("User", self.user, "api_key", "left-behind")
        with (
            patch.object(challenges, "require_fresh_proof"),
            patch("suite.suite_core.security.recovery.require_admin"),
        ):
            security.admin_reset_user("Administrator", self.user, "Lost their phone")
        self.assertFalse(frappe.db.get_value("User", self.user, "api_key"))

    def test_an_overdue_user_gets_the_setup_page_and_no_other(self) -> None:
        self.addCleanup(frappe.set_user, frappe.session.user)
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        frappe.set_user(self.user)
        with patch("suite.composition.access.security.is_enrollment_overdue", return_value=True):
            for path in ("/printview", "/desk", "/d/some-document", "/"):
                with self.subTest(path=path):
                    set_request(method="GET", path=path)
                    with self.assertRaises(HTTPException) as moved:
                        access.authenticated_request()
                    location = moved.exception.get_response().headers["Location"]
                    self.assertEqual(location, "/suite/security-setup")
            for path in ("/suite/security-setup", "/login", "/join/request-key"):
                set_request(method="GET", path=path)
                access.authenticated_request()

    def test_an_enrolled_user_changes_their_password_after_proving_who_they_are(self) -> None:
        method = "frappe.core.doctype.user.user.update_password"
        update_password = frappe.get_attr(frappe.get_hooks("override_whitelisted_methods")[method][-1])
        self._enroll_authenticator()
        self.addCleanup(frappe.set_user, frappe.session.user)
        frappe.set_user(self.user)

        def sign_in_again(user: str) -> None:
            access.on_login(frappe._dict(user=user))

        manager = frappe._dict(login_as=sign_in_again, check_password=check_password)
        change = {"new_password": "harbor-Sunrise-77", "old_password": PASSWORD}
        with patch.object(frappe.local, "login_manager", manager, create=True):
            challenges.clear_fresh_proof(self.user)
            with self.assertRaises(security.FreshProofRequired):
                update_password(**change)
            challenges.grant_fresh_proof(self.user, method="totp")
            update_password(**change)

        self.assertEqual(check_password(self.user, "harbor-Sunrise-77"), self.user)
        with self.assertRaises(frappe.AuthenticationError):
            access.on_login(frappe._dict(user=self.user))

    def test_guessing_from_one_address_cannot_lock_everyone_out(self) -> None:
        self.addCleanup(setattr, frappe.local, "request_ip", getattr(frappe.local, "request_ip", None))
        frappe.local.request_ip = "203.0.113.9"
        self.addCleanup(challenges.clear_rate_limit, "login_ip", "203.0.113.9")
        self.addCleanup(challenges.clear_rate_limit, "login_ip", "203.0.113.10")
        for guess in range(30):
            with self.assertRaises(frappe.AuthenticationError):
                security.password_login(f"nobody-{guess}@example.com", "")
        for _guess in range(challenges.RATE_LIMIT_MAX_ATTEMPTS):
            with self.assertRaises(RateLimited):
                security.password_login(USER, "a guess")

        frappe.local.request_ip = "203.0.113.10"
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login"):
            self.assertEqual(security.password_login(USER, PASSWORD)["status"], "authenticated")

    def test_a_business_admin_cannot_reset_a_technical_manager(self) -> None:
        roles = {self.user: ["System Manager"], "business@example.com": ["Suite Admin"]}
        with (
            patch.object(challenges, "require_fresh_proof"),
            patch("suite.suite_core.security.recovery.require_admin"),
            patch("suite.suite_core.administration.frappe.get_roles", side_effect=roles.get),
            self.assertRaises(frappe.PermissionError),
        ):
            security.admin_reset_user("business@example.com", self.user, "Lost their phone")
