"""Sign-in and enrollment on a real site: what each way of signing in may skip."""

from unittest.mock import patch

import frappe
import pyotp
from frappe.tests import IntegrationTestCase
from werkzeug.exceptions import HTTPException

from suite.composition import access
from suite.suite_core import security
from suite.suite_core.security import challenges, recovery_codes, totp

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
        self.addCleanup(challenges.clear_rate_limit, "login", USER)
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
