"""Sign-in and enrollment on a real site: what each way of signing in may skip."""

from unittest.mock import patch

import frappe
import pyotp
from frappe.tests import IntegrationTestCase
from frappe.twofactor import claim_totp_code, set_default
from frappe.utils import add_days, add_to_date, get_url, now_datetime, set_request, today
from frappe.utils.password import check_password, encrypt, update_password
from frappe.www.login import _generate_temporary_login_link
from werkzeug.exceptions import HTTPException

from suite.api.security import security_recovery_start
from suite.composition import access
from suite.composition.http import BadRequest
from suite.suite_core import security
from suite.suite_core.account_state import write as write_account_state
from suite.suite_core.security import challenges, frappe_codes, policy, recovery_codes, totp
from suite.suite_core.security.errors import (
    ChallengeExpired,
    ChallengeInvalid,
    EnrollmentRequired,
    FreshProofRequired,
    RateLimited,
    SecurityError,
)
from suite.suite_core.security.tests.software_key import SoftwareKey

USER = "second-factor@example.com"
PASSWORD = "correct-horse-battery-9"


def _system_settings(**changed: int):
    real = frappe.get_system_settings
    return patch.object(frappe, "get_system_settings", lambda key: changed.get(key, real(key)))


class TestSignIn(IntegrationTestCase):
    def setUp(self) -> None:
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
        frappe.db.set_single_value("Suite Settings", {"mfa_policy": "Optional", "mfa_grace_days": 0})
        self.addCleanup(frappe.flags.pop, "suite_mfa_verified", None)
        self.addCleanup(frappe.flags.pop, "suite_first_factor", None)
        for bucket, identifier in (("login", USER), ("reauth", self.user), ("mfa_verify", self.user)):
            self.addCleanup(challenges.clear_rate_limit, bucket, identifier)
        challenges.clear_fresh_proof(self.user)
        self.addCleanup(challenges.clear_fresh_proof, self.user)

    def _enroll_authenticator(self) -> tuple[str, list[str]]:
        with patch.object(challenges, "has_fresh_proof", return_value=True):
            setup = totp.begin_setup(self.user)
            code = pyotp.TOTP(setup["secret"]).now()
            result = totp.confirm_setup(self.user, setup["challenge_id"], code)
        return setup["secret"], result["recovery_codes"]

    def _next_code(self, secret: str) -> str:
        """A code from the next step: the one used to enroll cannot be used again."""
        import time

        return pyotp.TOTP(secret).at(time.time() + totp.TOTP_PERIOD_SECONDS)

    def _software_key(self, **options) -> SoftwareKey:
        cfg = policy.get_site_policy()
        return SoftwareKey(origin=cfg["allowed_origins"][0], rp_id=cfg["rp_id"], **options)

    def _enroll_key(self, key: SoftwareKey, *, user: str | None = None, mode: str = "passkey") -> None:
        user = user or self.user
        with patch.object(challenges, "has_fresh_proof", return_value=True):
            setup = security.begin_webauthn_registration(user, mode=mode, origin=key.origin)
            security.finish_webauthn_registration(
                user,
                challenge_id=setup["challenge_id"],
                credential=key.register(setup["options"]),
                label="Test key",
                origin=key.origin,
            )

    def _admin_reset(self) -> str:
        with (
            patch.object(challenges, "has_fresh_proof", return_value=True),
            patch("suite.suite_core.security.recovery.require_admin"),
        ):
            return security.admin_reset_user("Administrator", self.user, "Lost their phone")["recovery_token"]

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
            patch.object(challenges, "has_fresh_proof", return_value=True),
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

        with patch.object(frappe.db, "commit") as commit, self.assertRaises(HTTPException) as refused:
            access.on_social_login(user=self.user, provider="google")

        location = refused.exception.get_response().headers["Location"]
        self.assertTrue(location.startswith("/login#verify="))
        commit.assert_called_once_with()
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
            patch.object(challenges, "has_fresh_proof", return_value=True),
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
        frappe.session.sid = "a-browser"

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
            patch.object(challenges, "has_fresh_proof", return_value=True),
            patch("suite.suite_core.security.recovery.require_admin"),
            patch("suite.suite_core.administration.frappe.get_roles", side_effect=roles.get),
            self.assertRaises(frappe.PermissionError),
        ):
            security.admin_reset_user("business@example.com", self.user, "Lost their phone")

    def test_everyone_frappe_would_sign_in_can_sign_in_here(self) -> None:
        update_password("Administrator", PASSWORD)
        self.addCleanup(challenges.clear_rate_limit, "login", "Administrator")
        frappe.db.set_value("User", self.user, "username", "second.factor")
        cases = (("Administrator", "Administrator"), ("administrator", "Administrator"))
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in:
            for typed, user in (*cases, (USER.upper(), self.user)):
                with self.subTest(typed=typed):
                    self.assertEqual(security.password_login(typed, PASSWORD)["status"], "authenticated")
                    sign_in.assert_called_with(user)

            for allowed in (0, 1):
                sign_in.reset_mock()
                with (
                    self.subTest(username_allowed=allowed),
                    _system_settings(allow_login_using_user_name=allowed),
                ):
                    if allowed:
                        security.password_login("second.factor", PASSWORD)
                        sign_in.assert_called_once_with(self.user)
                    else:
                        with self.assertRaises(frappe.AuthenticationError):
                            security.password_login("second.factor", PASSWORD)

    def test_other_names_for_one_account_share_its_attempts(self) -> None:
        frappe.db.set_value("User", self.user, "username", "second.factor")
        with _system_settings(allow_login_using_user_name=1):
            for _guess in range(challenges.RATE_LIMIT_MAX_ATTEMPTS):
                with self.assertRaises(frappe.AuthenticationError):
                    security.password_login(USER, "a guess")
            with self.assertRaises(RateLimited):
                security.password_login("second.factor", "a guess")

    def test_an_expired_password_sends_a_reset_link_instead_of_signing_in(self) -> None:
        frappe.db.set_value("User", self.user, "last_password_reset_date", add_days(today(), -31))
        self._enroll_authenticator()
        with (
            _system_settings(force_user_to_reset_password=30),
            patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in,
            patch("frappe.sendmail") as sent,
        ):
            self.assertEqual(security.password_login(USER, PASSWORD)["status"], "password_expired")
            sign_in.assert_not_called()
            self.assertEqual(sent.call_args.kwargs["recipients"], USER)
            self.assertIn("password_expired=true", sent.call_args.kwargs["args"]["link"])

            frappe.db.set_value("User", self.user, "last_password_reset_date", add_days(today(), -29))
            self.assertEqual(security.password_login(USER, PASSWORD)["status"], "mfa_required")

    def test_a_passkey_with_a_long_id_signs_in_alone(self) -> None:
        key = self._software_key(id_length=180)
        self._enroll_key(key)
        start = security.begin_passkey_login(origin=key.origin)
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in:
            result = security.finish_passkey_login(
                start["challenge_id"], key.sign(start["options"]), origin=key.origin
            )
        self.assertEqual(result["status"], "authenticated")
        sign_in.assert_called_once_with(self.user)
        with self.assertRaises(security.CredentialConflict):
            self._enroll_key(key)

    def test_a_touch_only_key_confirms_identity_only_beside_the_password(self) -> None:
        key = self._software_key(verifies_user=False)
        self._enroll_key(key, mode="security_key")
        challenges.clear_fresh_proof(self.user)
        with self.assertRaises(SecurityError):
            security.begin_reauth_webauthn(self.user, origin=key.origin)

        for password in ("a guess", PASSWORD):
            start = security.begin_reauth_webauthn(self.user, after_password=True, origin=key.origin)
            answer = {
                "challenge_id": start["challenge_id"],
                "credential": key.sign(start["options"]),
                "origin": key.origin,
            }
            with self.assertRaises(ChallengeInvalid):
                security.reauth_verify(self.user, method="webauthn", **answer)
            self.assertFalse(challenges.has_fresh_proof(self.user))

            start = security.begin_reauth_webauthn(self.user, after_password=True, origin=key.origin)
            answer |= {"challenge_id": start["challenge_id"], "credential": key.sign(start["options"])}
            if password == PASSWORD:
                security.reauth_verify(self.user, method="password", password=password, **answer)
            else:
                with self.assertRaises(frappe.AuthenticationError):
                    security.reauth_verify(self.user, method="password", password=password, **answer)
            self.assertEqual(challenges.has_fresh_proof(self.user), password == PASSWORD)

    def test_someone_elses_key_is_not_a_second_factor(self) -> None:
        mine, theirs = self._software_key(), self._software_key()
        self._enroll_key(mine)
        self._enroll_key(theirs, user="Administrator")
        pending = security.password_login(USER, PASSWORD)
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in:
            start = security.begin_mfa_webauthn(pending["challenge_id"], origin=mine.origin)
            with self.assertRaises(ChallengeInvalid):
                security.finish_mfa_webauthn(
                    start["challenge_id"], theirs.sign(start["options"]), origin=mine.origin
                )
            sign_in.assert_not_called()
            start = security.begin_mfa_webauthn(pending["challenge_id"], origin=mine.origin)
            security.finish_mfa_webauthn(
                start["challenge_id"], mine.sign(start["options"]), origin=mine.origin
            )
        sign_in.assert_called_once_with(self.user)

    def test_a_recovery_link_works_once_and_only_with_the_password(self) -> None:
        self.addCleanup(challenges.clear_rate_limit, "admin_recovery", self.user)
        self._enroll_authenticator()
        token = self._admin_reset()
        with patch.object(frappe.local, "login_manager", create=True) as manager:
            with self.assertRaises(frappe.AuthenticationError):
                security.start_admin_recovery(USER, "a guess", token)
            manager.login_as.assert_not_called()

            started = security.start_admin_recovery(USER, PASSWORD, token)
            self.assertEqual(started["redirect_to"], "/suite/security-setup")
            manager.login_as.assert_called_once_with(self.user)
            self.assertTrue(security.is_enrollment_overdue(self.user))

            with self.assertRaises(frappe.AuthenticationError):
                security.start_admin_recovery(USER, PASSWORD, token)
            manager.login_as.assert_called_once()

    def test_an_expired_recovery_link_does_not_sign_in(self) -> None:
        self.addCleanup(challenges.clear_rate_limit, "admin_recovery", self.user)
        token = self._admin_reset()
        yesterday = add_to_date(now_datetime(), hours=-1)
        frappe.db.set_value("Suite Security Factor", self.user, "admin_recovery_expires_at", yesterday)
        with patch.object(frappe.local, "login_manager", create=True) as manager:
            with self.assertRaisesRegex(frappe.AuthenticationError, "expired"):
                security.start_admin_recovery(USER, PASSWORD, token)
        manager.login_as.assert_not_called()

    def test_recovery_does_not_tell_a_right_password_from_a_wrong_one(self) -> None:
        self.addCleanup(challenges.clear_rate_limit, "admin_recovery", self.user)

        def refusal(password: str) -> str:
            with self.assertRaises(frappe.AuthenticationError) as refused:
                security.start_admin_recovery(USER, password, "not-the-token")
            return str(refused.exception)

        self.assertEqual(refusal(PASSWORD), refusal("a guess"))
        self._admin_reset()
        self.assertEqual(refusal(PASSWORD), refusal("a guess"))

    def test_an_admin_reset_restricts_the_account_before_it_ends_sessions(self) -> None:
        """Deleting a session commits, so whatever is still open then stays open if the rest fails."""
        self._enroll_authenticator()
        frappe.db.set_value("User", self.user, "api_key", "left-behind")
        seen: list[tuple[bool, bool, str | None]] = []

        def look(user: str) -> None:
            seen.append(
                (
                    policy.is_admin_recovery_required(user),
                    policy.is_enrolled(user),
                    frappe.db.get_value("User", user, "api_key"),
                )
            )

        with patch("suite.suite_core.security.recovery.sessions.revoke_all_sessions", side_effect=look):
            self._admin_reset()
        self.assertEqual(seen, [(True, False, None)])

    def test_changing_the_policy_needs_fresh_proof_and_counts_every_covered_user(self) -> None:
        frappe.db.set_value("User", self.user, "user_type", "Website User")
        with patch("suite.suite_core.security.members.require_admin"):
            challenges.clear_fresh_proof("Administrator")
            with self.assertRaises(FreshProofRequired):
                security.admin_update_policy("Administrator", mfa_policy="Everyone", grace_days=7)
            overview = security.admin_policy_overview("Administrator")
        self.assertIn(self.user, [row["name"] for row in overview["users"]])

    def test_a_broken_frappe_2fa_check_does_not_let_a_password_through(self) -> None:
        with (
            patch("frappe.twofactor.two_factor_is_enabled", side_effect=RuntimeError("down")),
            patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in,
            self.assertRaises(RuntimeError),
        ):
            security.password_login(USER, PASSWORD)
        sign_in.assert_not_called()

    def test_an_overdue_user_can_finish_the_welcome_of_a_join_link(self) -> None:
        with patch("suite.composition.access.security.is_enrollment_overdue", return_value=True):
            access.require_access(self.user, method="suite.api.routes.account_patch")
            with self.assertRaises(security.EnrollmentRequired):
                access.require_access(self.user, method="suite.api.routes.site_get")

    def test_renaming_a_user_keeps_their_second_factor(self) -> None:
        secret, codes = self._enroll_authenticator()
        waiting = security.password_login(USER, PASSWORD)["challenge_id"]
        renamed = frappe.rename_doc("User", self.user, "renamed-factor@example.com", force=True)
        self.addCleanup(challenges.clear_rate_limit, "login", renamed)

        with self.assertRaises(ChallengeExpired):
            security.verify_mfa_code(waiting, self._next_code(secret), "totp")
        self.assertEqual(security.password_login(USER, PASSWORD)["status"], "mfa_required")
        self.assertTrue(totp.verify_code(renamed, self._next_code(secret)))
        self.assertEqual(recovery_codes.consume(renamed, codes[0]), 9)
        self.assertFalse(frappe.db.exists("Suite Security Factor", self.user))

    def test_merging_two_enrolled_users_keeps_the_second_factor_of_the_one_who_stays(self) -> None:
        self._enroll_authenticator()
        other, name = self.user, "merge-into@example.com"
        self.user = (
            frappe.get_doc(doctype="User", email=name, first_name="Stays", send_welcome_email=0)
            .insert(ignore_permissions=True)
            .name
        )
        secret, _codes = self._enroll_authenticator()

        frappe.db.delete("User Settings", {"user": other})
        frappe.rename_doc("User", other, self.user, merge=True, force=True)

        self.assertTrue(totp.verify_code(self.user, self._next_code(secret)))
        self.assertFalse(frappe.db.exists("Suite Security Factor", other))

    def test_revoking_challenges_reaches_every_one_of_them(self) -> None:
        pending = [challenges.create_challenge(purpose="mfa_login", user=self.user) for _each in range(30)]
        challenges.revoke_user_challenges(self.user)
        for challenge_id in pending:
            with self.assertRaises(ChallengeExpired):
                challenges.peek_challenge(challenge_id, purpose="mfa_login")
        fresh = challenges.create_challenge(purpose="mfa_login", user=self.user)
        self.assertEqual(challenges.peek_challenge(fresh, purpose="mfa_login")["user"], self.user)

    def test_a_code_from_frappes_authenticator_works_on_one_login_page_only(self) -> None:
        secret = pyotp.random_base32()
        set_default(f"{self.user}_otpsecret", encrypt(secret))
        set_default(f"{self.user}_otplogin", 1)
        code, next_code = pyotp.TOTP(secret).now(), self._next_code(secret)
        for used in (code, next_code):
            self.addCleanup(frappe.cache.delete_value, f"2fa_used_totp:{self.user}:{used}")
        with patch("frappe.twofactor.two_factor_is_enabled", return_value=True):
            self.assertTrue(totp.verify_code(self.user, code))
            self.assertFalse(claim_totp_code(self.user, code))
            self.assertTrue(claim_totp_code(self.user, next_code))
            self.assertFalse(totp.verify_code(self.user, next_code))

    def test_a_password_reset_does_not_accept_the_current_password(self) -> None:
        self._enroll_authenticator()
        method = "frappe.core.doctype.user.user.update_password"
        update_password = frappe.get_attr(frappe.get_hooks("override_whitelisted_methods")[method][-1])
        key = frappe.get_doc("User", self.user)._reset_password().split("key=")[1]
        with self.assertRaisesRegex(frappe.ValidationError, "same as your current password"):
            update_password(new_password=PASSWORD, key=key)
        key = frappe.get_doc("User", self.user)._reset_password().split("key=")[1]
        self.assertEqual(update_password(new_password="harbor-Sunrise-77", key=key), "/login")

    def test_a_recovery_token_in_the_address_is_refused(self) -> None:
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        self.addCleanup(challenges.clear_rate_limit, "admin_recovery", self.user)
        token = self._admin_reset()
        with patch.object(frappe.local, "login_manager", create=True) as manager:
            set_request(method="POST", path="/", query_string={"recovery_token": token})
            with self.assertRaises(BadRequest):
                security_recovery_start(USER, PASSWORD, token)
            manager.login_as.assert_not_called()
            set_request(method="POST", path="/")
            security_recovery_start(USER, PASSWORD, token)
            manager.login_as.assert_called_once_with(self.user)

    def _with_ldap(self, *, local_login: bool = True):
        """An LDAP directory that knows this user as `ldap.name`, with its own password."""
        from frappe.integrations.doctype.ldap_settings.ldap_settings import LDAPSettings

        def authenticate(_settings, name: str, password: str):
            if (name, password) != ("ldap.name", "ldap-password"):
                frappe.throw("Invalid username or password")
            return frappe.get_doc("User", self.user)

        frappe.db.set_value("User", self.user, "username", "ldap.name")
        self.enterContext(patch("suite.suite_core.security.passwords.ldap_is_enabled", return_value=True))
        self.enterContext(patch.object(LDAPSettings, "authenticate", authenticate))
        self.enterContext(_system_settings(disable_user_pass_login=0 if local_login else 1))

    def test_an_ldap_password_signs_in_and_still_owes_the_second_factor(self) -> None:
        self._with_ldap(local_login=False)
        self.addCleanup(challenges.clear_rate_limit, "login", "ldap.name")
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in:
            with self.assertRaises(frappe.AuthenticationError):
                security.password_login("ldap.name", "a guess")
            with self.assertRaises(frappe.AuthenticationError):
                security.password_login(USER, PASSWORD)
            sign_in.assert_not_called()
            self.assertEqual(security.password_login("ldap.name", "ldap-password")["status"], "authenticated")
            sign_in.assert_called_once_with(self.user)
            self._enroll_authenticator()
            self.assertEqual(security.password_login("ldap.name", "ldap-password")["status"], "mfa_required")
            sign_in.assert_called_once()

    def test_an_ldap_user_confirms_who_they_are_with_their_ldap_password(self) -> None:
        self._with_ldap()
        with self.assertRaises(frappe.AuthenticationError):
            security.reauth_verify(self.user, method="password", password="a guess")
        self.assertFalse(challenges.has_fresh_proof(self.user))
        security.reauth_verify(self.user, method="password", password="ldap-password")
        self.assertTrue(challenges.has_fresh_proof(self.user))

    def _open_email_link(self) -> str:
        """Follow a link Frappe emailed, and return where it leads."""
        link = _generate_temporary_login_link(USER, 10, get_url("/drive?tab=1"))
        key = link.split("key=")[1]
        set_request(method="GET", path="/api/method/frappe.www.login.login_via_key")
        handler = frappe.get_hooks("override_whitelisted_methods")["frappe.www.login.login_via_key"][-1]
        frappe.local.response = frappe._dict()
        with patch.object(frappe.local, "request_ip", frappe.generate_hash(), create=True):
            frappe.get_attr(handler)(key=key)
        self.assertIsNone(frappe.cache.get_value(f"one_time_login_key:{key}"))
        return frappe.local.response["location"]

    def test_an_emailed_link_still_asks_an_enrolled_user_for_their_second_factor(self) -> None:
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        secret, _codes = self._enroll_authenticator()
        with patch.object(frappe.local, "login_manager", create=True) as manager:
            location = self._open_email_link()
            manager.login_as.assert_not_called()
        self.assertTrue(location.startswith("/login#verify="))
        self.assertIn("totp", location)
        challenge_id = location.removeprefix("/login#verify=").split("&")[0]
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in:
            result = security.verify_mfa_code(challenge_id, self._next_code(secret), "totp")
        sign_in.assert_called_once_with(self.user)
        self.assertEqual(result["redirect_to"], "/drive?tab=1")

    def test_an_emailed_link_asks_for_the_code_frappes_2fa_sends(self) -> None:
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        self.addCleanup(frappe.local.flags.pop, "commit", None)
        with (
            patch("suite.composition.access.security.requires_frappe_2fa", return_value=True),
            patch.object(frappe_codes, "send", return_value=7) as send,
            patch.object(frappe.local, "login_manager", create=True) as manager,
        ):
            location = self._open_email_link()
            manager.login_as.assert_not_called()
        send.assert_called_once_with(self.user)
        self.assertTrue(location.endswith("&methods=sent_code"))
        self.assertTrue(frappe.local.flags.commit)

    def test_an_emailed_link_signs_in_a_user_without_a_second_factor(self) -> None:
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        with patch.object(frappe.local, "login_manager", create=True) as manager:
            self._open_email_link()
        manager.login_as.assert_called_once_with(self.user)

    def test_replacing_a_temporary_password_needs_fresh_proof_once_enrolled(self) -> None:
        self._enroll_authenticator()
        write_account_state(
            self.user, must_change_password=1, temporary_expires_at=add_to_date(now_datetime(), hours=1)
        )
        method = "frappe.core.doctype.user.user.update_password"
        update_password = frappe.get_attr(frappe.get_hooks("override_whitelisted_methods")[method][-1])
        self.addCleanup(frappe.set_user, frappe.session.user)
        frappe.set_user(self.user)
        frappe.session.sid = "a-browser"
        manager = frappe._dict(check_password=check_password)
        change = {"new_password": "harbor-Sunrise-77", "old_password": PASSWORD}
        with patch.object(frappe.local, "login_manager", manager, create=True):
            challenges.clear_fresh_proof(self.user)
            with self.assertRaises(FreshProofRequired):
                update_password(**change)
            challenges.grant_fresh_proof(self.user, method="totp")
            update_password(**change)
        self.assertEqual(check_password(self.user, "harbor-Sunrise-77"), self.user)

    def _enroll_frappes_authenticator(self) -> None:
        set_default(f"{self.user}_otpsecret", encrypt(pyotp.random_base32()))
        set_default(f"{self.user}_otplogin", 1)

    def test_frappes_authenticator_does_not_come_back_once_replaced_or_removed(self) -> None:
        key = self._software_key()
        with (
            patch("frappe.twofactor.two_factor_is_enabled", return_value=True),
            patch.object(challenges, "has_fresh_proof", return_value=True),
        ):
            self._enroll_key(key)
            for replace_first in (True, False):
                with self.subTest(replace_first=replace_first):
                    self._enroll_frappes_authenticator()
                    self.assertTrue(policy.enrolled_methods(self.user)["frappe_totp"])
                    if replace_first:
                        self._enroll_authenticator()
                    totp.remove_totp(self.user)
                    self.assertFalse(policy.enrolled_methods(self.user)["totp"])

    def test_a_rename_keeps_frappes_authenticator(self) -> None:
        self._enroll_frappes_authenticator()
        secret = frappe_codes.get_otpsecret_for_(self.user)
        renamed = frappe.rename_doc("User", self.user, "renamed-authenticator@example.com", force=True)
        with patch("frappe.twofactor.two_factor_is_enabled", return_value=True):
            self.assertTrue(policy.enrolled_methods(renamed)["frappe_totp"])
            with patch("frappe.twofactor.claim_totp_code", return_value=True):
                self.assertTrue(totp.verify_code(renamed, pyotp.TOTP(secret).now()))

    def test_requests_signed_with_an_api_key_share_no_proof(self) -> None:
        self.addCleanup(frappe.set_user, frappe.session.user)
        frappe.set_user(self.user)
        with self.assertRaises(FreshProofRequired):
            security.reauth_verify(self.user, method="password", password=PASSWORD)
        self.assertFalse(challenges.has_fresh_proof(self.user))
        frappe.session.sid = "a-browser"
        security.reauth_verify(self.user, method="password", password=PASSWORD)
        self.assertTrue(challenges.has_fresh_proof(self.user))

    def test_turning_off_two_factor_forgets_frappes_authenticator(self) -> None:
        self._enroll_frappes_authenticator()
        with patch.object(challenges, "has_fresh_proof", return_value=True):
            security.disable_mfa(self.user)
        with patch("frappe.twofactor.two_factor_is_enabled", return_value=True):
            self.assertFalse(policy.is_enrolled(self.user))

    def test_frappes_login_lets_an_overdue_user_in_to_enroll(self) -> None:
        with patch("suite.composition.access.security.is_enrollment_overdue", return_value=True):
            access.require_access(self.user, method="login")
            with self.assertRaises(EnrollmentRequired):
                access.require_access(self.user, method="frappe.client.get_list")

    def test_forgiving_an_attempt_never_goes_below_none(self) -> None:
        self.addCleanup(challenges.clear_rate_limit, "login", USER)
        challenges.count_attempt("login", USER, limit=1)
        for _again in range(3):
            challenges.forgive_attempt("login", USER)
        challenges.count_attempt("login", USER, limit=1)
        with self.assertRaises(RateLimited):
            challenges.count_attempt("login", USER, limit=1)

    def test_frappes_2fa_covers_administrator_here_too(self) -> None:
        update_password("Administrator", PASSWORD)
        self.addCleanup(challenges.clear_rate_limit, "login", "Administrator")
        with (
            patch("frappe.twofactor.two_factor_is_enabled", return_value=True),
            patch.object(frappe_codes, "send", return_value=7) as send,
            patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in,
        ):
            waiting = security.password_login("Administrator", PASSWORD)
            self.assertEqual((waiting["status"], waiting["methods"]), ("mfa_required", ["sent_code"]))
            send.assert_called_once_with("Administrator")
            sign_in.assert_not_called()
            self.assertFalse(policy.is_enrollment_overdue("Administrator"))

    def test_a_left_over_local_password_confirms_nothing_where_only_ldap_signs_in(self) -> None:
        self._with_ldap(local_login=False)
        with self.assertRaises(frappe.AuthenticationError):
            security.reauth_verify(self.user, method="password", password=PASSWORD)

    def test_a_passkey_origin_must_belong_to_the_site(self) -> None:
        with self.assertRaisesRegex(SecurityError, "does not match"):
            policy.validate_policy_update(
                actor="Administrator",
                policy="Optional",
                grace_days=0,
                allowed_origins=["https://elsewhere.example.org"],
            )

    def _overview(self) -> dict[str, dict]:
        with patch("suite.suite_core.security.members.require_admin"):
            return {row["name"]: row for row in security.admin_policy_overview("Administrator")["users"]}

    def test_the_admin_overview_agrees_with_what_each_member_meets(self) -> None:
        frappe.db.set_single_value("Suite Settings", {"mfa_policy": "Everyone", "mfa_grace_days": 7})
        policy.ensure_grace_started(self.user)
        for frappe_2fa in (0, 1):
            frappe.db.set_value("Role", "All", "two_factor_auth", frappe_2fa)
            with self.subTest(frappe_2fa=frappe_2fa), _system_settings(enable_two_factor_auth=frappe_2fa):
                for step in ("in grace", "out of time", "frappe authenticator", "enrolled", "reset"):
                    if step == "out of time":
                        started = add_days(now_datetime(), -8)
                        frappe.db.set_value("Suite Security Factor", self.user, "grace_started_at", started)
                    if step == "frappe authenticator":
                        self._enroll_frappes_authenticator()
                    if step == "enrolled":
                        self._enroll_authenticator()
                    if step == "reset":
                        self._admin_reset()
                    row = self._overview()[self.user]
                    self.assertEqual(row["state"], policy.user_security_state(self.user), step)
                    self.assertEqual(
                        row["enrolled_methods_count"], policy.enrolled_methods(self.user)["total"], step
                    )
                frappe.delete_doc("Suite Security Factor", self.user, force=True)
                policy.ensure_grace_started(self.user)

    def test_frappes_2fa_requires_a_method_where_suite_does_not(self) -> None:
        frappe.db.set_single_value("Suite Settings", {"mfa_policy": "Optional", "mfa_grace_days": 7})
        for frappe_2fa, state in ((0, "optional"), (1, "overdue")):
            frappe.db.set_value("Role", "All", "two_factor_auth", frappe_2fa)
            with self.subTest(state=state), _system_settings(enable_two_factor_auth=frappe_2fa):
                row = self._overview()[self.user]
                self.assertEqual((row["state"], row["covered_by_frappe_2fa"]), (state, bool(frappe_2fa)))
                status = security.account_security_status(self.user)
                self.assertEqual((status["state"], status["subject_to_policy"]), (state, bool(frappe_2fa)))

    def test_the_admin_overview_counts_the_grace_days_already_used(self) -> None:
        frappe.db.set_single_value("Suite Settings", {"mfa_policy": "Everyone", "mfa_grace_days": 14})
        policy.ensure_grace_started(self.user)
        self.assertEqual(self._overview()[self.user]["grace_days_used"], 0)
        frappe.db.set_value(
            "Suite Security Factor", self.user, "grace_started_at", add_days(now_datetime(), -5)
        )
        self.assertEqual(self._overview()[self.user]["grace_days_used"], 5)

    def test_the_admin_overview_reads_every_member_at_once(self) -> None:
        self._overview()
        for number in range(3):
            frappe.get_doc(
                doctype="User",
                email=f"overview-{number}@example.com",
                first_name="More",
                send_welcome_email=0,
            ).insert(ignore_permissions=True)
        with patch.object(frappe.db, "sql", wraps=frappe.db.sql) as few:
            self._overview()
        for number in range(3, 12):
            frappe.get_doc(
                doctype="User",
                email=f"overview-{number}@example.com",
                first_name="More",
                send_welcome_email=0,
            ).insert(ignore_permissions=True)
        with patch.object(frappe.db, "sql", wraps=frappe.db.sql) as many:
            self._overview()
        self.assertEqual(many.call_count, few.call_count)
