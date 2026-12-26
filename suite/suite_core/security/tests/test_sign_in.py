"""Sign-in and enrollment on a real site: what each way of signing in may skip."""

from unittest.mock import patch

import frappe
import pyotp
from frappe.handler import execute_cmd
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, add_to_date, get_url, now_datetime, set_request, today
from frappe.utils.password import check_password, update_password
from frappe.www.login import _generate_temporary_login_link
from werkzeug.exceptions import HTTPException

from suite.composition import access
from suite.mail import events
from suite.suite_core import security
from suite.suite_core.account_state import write as write_account_state
from suite.suite_core.security import challenges, policy, recovery_codes, totp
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

    def _enroll_key(self, key: SoftwareKey, *, user: str | None = None) -> None:
        user = user or self.user
        with (
            patch.object(challenges, "has_fresh_proof", return_value=True),
            patch("frappe.get_request_header", return_value=""),
        ):
            setup = security.begin_webauthn_registration(user, origin=key.origin)
            security.finish_webauthn_registration(
                user,
                challenge_id=setup["challenge_id"],
                credential=key.register(setup["options"]),
                origin=key.origin,
            )

    def _admin_reset(self) -> None:
        with (
            patch.object(challenges, "has_fresh_proof", return_value=True),
            patch("suite.suite_core.security.recovery.require_admin"),
        ):
            security.admin_reset_user("Administrator", self.user)

    def test_authenticator_works_after_recovery_codes_are_generated(self) -> None:
        secret, first_codes = self._enroll_authenticator()
        self.assertEqual(len(first_codes), 10)
        self.assertEqual(recovery_codes.consume(self.user, first_codes[1]), 9)
        with self.assertRaises(SecurityError):
            recovery_codes.consume(self.user, first_codes[1])
        stored = frappe.db.get_value("Suite Security Factor", self.user, "recovery_codes_json")
        self.assertNotIn(first_codes[0].replace("-", ""), stored)

        recovery_codes.generate_and_store(self.user)

        self.assertTrue(totp.verify_code(self.user, self._next_code(secret)))
        with self.assertRaises(SecurityError):
            recovery_codes.consume(self.user, first_codes[0])

    def test_authenticator_setup_names_the_address_people_sign_in_at(self) -> None:
        """A sibling site can share the workspace name and passkey domain, but not its codes."""
        frappe.db.set_single_value(
            "Suite Settings",
            {
                "workspace_name": "Example",
                "webauthn_rp_id": "example.com",
                "webauthn_allowed_origins": "https://suite.example.com:8443",
            },
        )
        with (
            patch.object(challenges, "has_fresh_proof", return_value=True),
            patch("suite.suite_core.security.totp._render_qr_svg_data_uri", return_value="") as qr,
        ):
            earlier = totp.begin_setup(self.user)
            latest = totp.begin_setup(self.user)
            entry = pyotp.parse_uri(qr.call_args.args[0])
            self.assertEqual((entry.issuer, entry.name), ("suite.example.com", USER))
            with self.assertRaisesRegex(SecurityError, r"suite\.example\.com"):
                totp.confirm_setup(self.user, latest["challenge_id"], pyotp.TOTP(earlier["secret"]).now())
            totp.confirm_setup(self.user, latest["challenge_id"], entry.now())

    def test_security_emails_carry_the_workspace_and_what_changed(self) -> None:
        frappe.db.set_single_value("Suite Settings", "workspace_name", "<b>Acme</b>")
        frappe.db.set_value("User", self.user, "time_zone", "Asia/Tokyo")
        with (
            patch.object(challenges, "has_fresh_proof", return_value=True),
            patch("suite.suite_core.security.sessions.revoke_other_sessions"),
            patch("frappe.sendmail") as sent,
        ):
            self._enroll_authenticator()
            security.disable_mfa(self.user)

        added, turned_off = [
            frappe.get_template(f"templates/emails/{call.kwargs['template']}.html").render(
                call.kwargs["args"]
            )
            for call in sent.call_args_list
        ]
        for expected in ("&lt;b&gt;Acme", "Authenticator app", USER, "Asia/Tokyo"):
            self.assertIn(expected, added)
        self.assertNotIn("<b>Acme", added)
        self.assertIn("Two-factor authentication turned off", turned_off)

    def test_an_admin_reset_closes_everything_before_it_ends_sessions(self) -> None:
        """Deleting a session commits, so whatever is still open then stays open if the rest fails."""
        self._enroll_authenticator()
        self._enroll_key(self._software_key())
        frappe.db.set_value("User", self.user, "api_key", "left-behind")
        seen: list[tuple[bool, str | None]] = []

        def look(user: str) -> None:
            seen.append((policy.is_enrolled(user), frappe.db.get_value("User", user, "api_key")))

        with patch("suite.suite_core.security.recovery.sessions.revoke_all_sessions", side_effect=look):
            self._admin_reset()
        self.assertEqual(seen, [(False, None)])
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in:
            self.assertEqual(security.password_login(USER, PASSWORD)["status"], "authenticated")
        sign_in.assert_called_once_with(self.user, verified=False)

    def test_a_password_does_not_skip_frappes_own_2fa(self) -> None:
        with (
            patch("frappe.twofactor.two_factor_is_enabled", return_value=True),
            patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in,
        ):
            with self.assertRaisesRegex(frappe.AuthenticationError, "System Settings"):
                security.password_login(USER, PASSWORD)
            sign_in.assert_not_called()
            self._enroll_authenticator()
            self.assertEqual(security.password_login(USER, PASSWORD)["status"], "mfa_required")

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

    def test_a_password_only_proof_stops_counting_once_the_user_enrolls(self) -> None:
        challenges.grant_fresh_proof(self.user, method="password", sid="another-browser")
        self.addCleanup(challenges.clear_fresh_proof, self.user, sid="another-browser")
        self.assertTrue(challenges.has_fresh_proof(self.user, sid="another-browser"))

        self._enroll_authenticator()

        self.assertFalse(challenges.has_fresh_proof(self.user, sid="another-browser"))
        self.assertTrue(challenges.has_fresh_proof(self.user))

    def test_a_wrong_password_at_reauthentication_keeps_the_session(self) -> None:
        """Frappe clears the session cookies of a request that fails with its AuthenticationError."""
        with self.assertRaises(SecurityError) as refused:
            security.reauth_verify(self.user, method="password", password="not-it")
        self.assertNotIsInstance(refused.exception, frappe.AuthenticationError)
        self.assertFalse(challenges.has_fresh_proof(self.user))

    def test_status_says_how_a_person_without_a_password_can_confirm(self) -> None:
        self.assertTrue(security.account_security_status(self.user)["has_password"])
        frappe.db.delete("__Auth", {"doctype": "User", "name": self.user, "fieldname": "password"})
        providers = [frappe._dict(name="google", provider_name="Google")]

        with patch("suite.suite_core.security.auth_flow._usable_providers", return_value=providers):
            status = security.account_security_status(self.user)

        self.assertFalse(status["has_password"])
        self.assertEqual(status["sign_in_providers"], [{"name": "google", "provider_name": "Google"}])

    def test_a_wrong_code_after_a_provider_sign_in_keeps_the_session(self) -> None:
        self._enroll_authenticator()
        challenge_id = security.password_login(USER, PASSWORD)["challenge_id"]
        for method, code in (("totp", "000000"), ("recovery", "AAAA-AAAA")):
            with self.subTest(method=method), self.assertRaises(SecurityError):
                security.verify_mfa_code(challenge_id, code, method)

    def test_a_password_confirms_nobody_where_passwords_are_off(self) -> None:
        with _system_settings(disable_user_pass_login=1):
            self.assertFalse(security.account_security_status(self.user)["has_password"])
            with self.assertRaises(SecurityError):
                security.reauth_verify(self.user, method="password", password=PASSWORD)
        self.assertFalse(challenges.has_fresh_proof(self.user))

    def test_guessing_recovery_codes_at_reauthentication_is_limited(self) -> None:
        _secret, codes = self._enroll_authenticator()
        for _guess in range(challenges.RATE_LIMIT_MAX_ATTEMPTS):
            with self.assertRaises(SecurityError):
                security.reauth_verify(
                    self.user, method="password", password=PASSWORD, recovery_code="AAAA-AAAA"
                )
        with self.assertRaises(RateLimited):
            security.reauth_verify(self.user, method="password", password=PASSWORD, recovery_code=codes[0])

    def test_right_passwords_do_not_use_up_the_attempts(self) -> None:
        self._enroll_authenticator()
        for _sign_in in range(challenges.RATE_LIMIT_MAX_ATTEMPTS + 2):
            self.assertEqual(security.password_login(USER, PASSWORD)["status"], "mfa_required")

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
            with self.assertRaises(SecurityError):
                update_password(**change | {"old_password": "not-it"})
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
            security.admin_reset_user("business@example.com", self.user)

    def test_everyone_frappe_would_sign_in_can_sign_in_here(self) -> None:
        update_password("Administrator", PASSWORD)
        self.addCleanup(challenges.clear_rate_limit, "login", "Administrator")
        frappe.db.set_value("User", self.user, "username", "second.factor")
        cases = (("Administrator", "Administrator"), ("administrator", "Administrator"))
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login") as sign_in:
            for typed, user in (*cases, (USER.upper(), self.user)):
                with self.subTest(typed=typed):
                    self.assertEqual(security.password_login(typed, PASSWORD)["status"], "authenticated")
                    sign_in.assert_called_with(user, verified=False)

            for allowed in (0, 1):
                sign_in.reset_mock()
                with (
                    self.subTest(username_allowed=allowed),
                    _system_settings(allow_login_using_user_name=allowed),
                ):
                    if allowed:
                        security.password_login("second.factor", PASSWORD)
                        sign_in.assert_called_once_with(self.user, verified=False)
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

    def test_a_key_that_only_takes_a_touch_cannot_be_added(self) -> None:
        with self.assertRaises(ChallengeInvalid):
            self._enroll_key(self._software_key(verifies_user=False))
        self.assertFalse(policy.is_enrolled(self.user))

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

    def test_changing_the_policy_needs_fresh_proof_and_counts_every_covered_user(self) -> None:
        frappe.db.set_value("User", self.user, "user_type", "Website User")
        with patch("suite.suite_core.security.members.require_admin"):
            challenges.clear_fresh_proof("Administrator")
            with self.assertRaises(FreshProofRequired):
                security.admin_update_policy("Administrator", mfa_policy="Everyone", grace_days=7)
            overview = security.admin_policy_overview()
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

    def test_someone_held_back_can_still_confirm_with_a_provider(self) -> None:
        steps = (
            "suite.api.routes.security_login_config_get",
            "frappe.integrations.oauth2_logins.login_via_frappe",
            "suite.api.routes.security_login_verify_code",
        )
        for overdue in (True, False):
            if not overdue:
                write_account_state(
                    self.user,
                    must_change_password=1,
                    temporary_expires_at=add_to_date(now_datetime(), hours=1),
                )
            with patch("suite.composition.access.security.is_enrollment_overdue", return_value=overdue):
                for method in steps:
                    with self.subTest(overdue=overdue, method=method):
                        access.require_access(self.user, method=method)

    def test_renaming_a_user_keeps_their_second_factor(self) -> None:
        secret, codes = self._enroll_authenticator()
        waiting = security.password_login(USER, PASSWORD)["challenge_id"]
        manager = frappe.get_doc(
            doctype="User", email="renames@example.com", first_name="Renames", send_welcome_email=0
        ).insert(ignore_permissions=True)
        manager.add_roles("System Manager")
        with self.set_user(manager.name):
            for doctype in ("Suite Security Factor", "Suite Security Credential"):
                self.assertFalse(frappe.has_permission(doctype, "write"))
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
        frappe.get_doc(
            doctype="Suite Security Credential",
            user=other,
            label="Old laptop",
            credential_id="b2xk",
            credential_id_hash=frappe.generate_hash(),
            public_key="b2xk",
        ).insert(ignore_permissions=True)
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
        self.assertEqual(policy.enrolled_methods(self.user)["passkey"], False)

    def test_revoking_challenges_reaches_every_one_of_them(self) -> None:
        pending = [challenges.create_challenge(purpose="mfa_login", user=self.user) for _each in range(30)]
        challenges.revoke_user_challenges(self.user)
        for challenge_id in pending:
            with self.assertRaises(ChallengeExpired):
                challenges.peek_challenge(challenge_id, purpose="mfa_login")
        fresh = challenges.create_challenge(purpose="mfa_login", user=self.user)
        self.assertEqual(challenges.peek_challenge(fresh, purpose="mfa_login")["user"], self.user)

    def test_a_password_reset_does_not_accept_the_current_password(self) -> None:
        self._enroll_authenticator()
        method = "frappe.core.doctype.user.user.update_password"
        update_password = frappe.get_attr(frappe.get_hooks("override_whitelisted_methods")[method][-1])
        key = frappe.get_doc("User", self.user)._reset_password().split("key=")[1]
        with self.assertRaisesRegex(frappe.ValidationError, "same as your current password"):
            update_password(new_password=PASSWORD, key=key)
        key = frappe.get_doc("User", self.user)._reset_password().split("key=")[1]
        self.assertEqual(update_password(new_password="harbor-Sunrise-77", key=key), "/login")

    def test_ending_a_temporary_password_lets_onboarding_save_the_backup_email(self) -> None:
        write_account_state(
            self.user, must_change_password=1, temporary_expires_at=add_to_date(now_datetime(), hours=1)
        )
        self.addCleanup(frappe.set_user, frappe.session.user)
        frappe.set_user(self.user)
        frappe.session.sid = "a-browser"
        challenges.clear_fresh_proof(self.user)
        manager = frappe._dict(check_password=check_password)
        with (
            patch.object(frappe.local, "login_manager", manager, create=True),
            patch("suite.suite_core.security.notifications.notify_password_changed"),
        ):
            events.update_password(new_password="harbor-Sunrise-77", old_password=PASSWORD)

        self.assertTrue(challenges.has_fresh_proof(self.user))

    def test_an_expired_reset_link_does_not_report_a_changed_password(self) -> None:
        method = "frappe.core.doctype.user.user.update_password"
        update_password = frappe.get_attr(frappe.get_hooks("override_whitelisted_methods")[method][-1])
        key = frappe.get_doc("User", self.user)._reset_password().split("key=")[1]
        frappe.db.set_value(
            "User", self.user, "last_reset_password_key_generated_on", add_days(now_datetime(), -30)
        )
        frappe.local.response = frappe._dict()
        with (
            _system_settings(reset_password_link_expiry_duration=60),
            patch("suite.suite_core.security.notifications.notify_password_changed") as told,
        ):
            update_password(new_password="harbor-Sunrise-77", key=key)
        told.assert_not_called()
        self.assertEqual(check_password(self.user, PASSWORD), self.user)

    def test_a_password_that_looks_like_html_signs_in(self) -> None:
        password = "correct<b>horse</i>battery-9"
        update_password(self.user, password)
        self.addCleanup(frappe.set_user, frappe.session.user)
        frappe.set_user("Guest")
        set_request(method="POST", path="/api/suite/security/login/password")
        self.addCleanup(delattr, frappe.local, "request")
        frappe.local.form_dict = frappe._dict(usr=USER, pwd=password)
        with patch("suite.suite_core.security.auth_flow._complete_frappe_login"):
            result = execute_cmd("suite.api.security.security_login_password")
        self.assertEqual(result["status"], "authenticated")

    def test_a_sign_in_link_is_not_offered_where_it_lands_in_a_suite_inbox(self) -> None:
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        set_request(method="GET", path="/api/suite/security/login/config")
        frappe.local.form_dict = frappe._dict()
        for has_directory, passwords_off, offered in ((0, 0, True), (1, 0, False), (1, 1, True)):
            with (
                self.subTest(has_directory=has_directory, passwords_off=passwords_off),
                patch.object(access.mail, "is_directory_configured", return_value=bool(has_directory)),
                _system_settings(login_with_email_link=1, disable_user_pass_login=passwords_off),
            ):
                config = execute_cmd("suite.api.security.security_login_config_get")
                self.assertIs(config["email_link_enabled"], offered)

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

    def test_an_emailed_link_signs_in_a_user_without_a_second_factor(self) -> None:
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        with patch.object(frappe.local, "login_manager", create=True) as manager:
            self._open_email_link()
        manager.login_as.assert_called_once_with(self.user)

    def test_an_emailed_link_proves_nothing_where_the_session_can_read_it(self) -> None:
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        self.addCleanup(frappe.flags.pop, "suite_first_factor", None)
        for has_directory, reads_mail, proves in (
            (False, False, True),
            (True, False, False),
            (False, True, False),
        ):
            frappe.flags.pop("suite_first_factor", None)
            with (
                self.subTest(has_directory=has_directory, reads_mail=reads_mail),
                patch.object(access.mail, "is_directory_configured", return_value=has_directory),
                patch.object(access.mail, "can_read_mail", return_value=reads_mail),
                patch.object(frappe.local, "login_manager", create=True),
            ):
                self._open_email_link()
                self.assertIs(bool(frappe.flags.get("suite_first_factor")), proves)

    def test_an_emailed_link_is_refused_where_frappe_would_ask_for_its_own_code(self) -> None:
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        link = _generate_temporary_login_link(USER, 10)
        set_request(method="GET", path="/api/method/frappe.www.login.login_via_key")
        frappe.local.response = frappe._dict()
        with (
            patch("frappe.twofactor.two_factor_is_enabled", return_value=True),
            patch("frappe.twofactor.get_verification_method", return_value="OTP App"),
            patch.object(frappe.local, "request_ip", frappe.generate_hash(), create=True),
            patch.object(frappe.local, "login_manager", create=True) as manager,
        ):
            access.login_via_key(key=link.split("key=")[1])
        manager.login_as.assert_not_called()
        self.assertEqual(frappe.local.response.http_status_code, 403)
        self.assertIn("System Settings", frappe.local.message)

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
            with patch("suite.suite_core.security.notifications.notify_password_changed") as told:
                update_password(**change)
        told.assert_called_once_with(self.user)
        self.assertEqual(check_password(self.user, "harbor-Sunrise-77"), self.user)

    def test_requests_signed_with_an_api_key_share_no_proof(self) -> None:
        self.addCleanup(frappe.set_user, frappe.session.user)
        frappe.set_user(self.user)
        with self.assertRaises(FreshProofRequired):
            security.reauth_verify(self.user, method="password", password=PASSWORD)
        self.assertFalse(challenges.has_fresh_proof(self.user))
        frappe.session.sid = "a-browser"
        security.reauth_verify(self.user, method="password", password=PASSWORD)
        self.assertTrue(challenges.has_fresh_proof(self.user))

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

    def _overview(self) -> dict[str, dict]:
        with patch("suite.suite_core.security.members.require_admin"):
            return {row["name"]: row for row in security.admin_policy_overview()["users"]}

    def test_the_admin_overview_agrees_with_what_each_member_meets(self) -> None:
        frappe.db.set_single_value("Suite Settings", {"mfa_policy": "Everyone", "mfa_grace_days": 7})
        policy.ensure_grace_started(self.user)
        for state in ("in_grace", "overdue", "enrolled"):
            if state == "overdue":
                started = add_days(now_datetime(), -8)
                frappe.db.set_value("Suite Security Factor", self.user, "grace_started_at", started)
            if state == "enrolled":
                self._enroll_authenticator()
            row = self._overview()[self.user]
            self.assertEqual((row["state"], policy.user_security_state(self.user)), (state, state))
            self.assertEqual(row["enrolled_methods_count"], policy.enrolled_methods(self.user)["total"])

    def test_the_account_carries_the_deadline_until_the_person_enrolls(self) -> None:
        from suite.api.routes import account_get

        def deadline() -> str | None:
            with self.set_user(self.user):
                return account_get()["security_enrollment_deadline"]

        self.assertIsNone(deadline())
        frappe.db.set_single_value("Suite Settings", {"mfa_policy": "Everyone", "mfa_grace_days": 7})
        started = policy.ensure_grace_started(self.user)
        self.assertEqual(deadline(), add_days(started, 7).isoformat())
        self._enroll_authenticator()
        self.assertIsNone(deadline())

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
