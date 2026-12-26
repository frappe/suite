from unittest.mock import PropertyMock, patch

import frappe

from suite.mail import directory
from suite.mail.api import admin
from suite.mail.api import credentials as api
from suite.mail.doctype.user_settings.user_settings import UserSettings
from suite.mail.http.preferences import update_credentials, update_preferences
from suite.mail.tests.test_suite_cloud_directory import DOMAIN, SuiteCloudTestCase
from suite.suite_core.security import challenges
from suite.suite_core.security.errors import FreshProofRequired
from suite.tests.utils import ensure_user


class TestCredentials(SuiteCloudTestCase):
    def setUp(self) -> None:
        self.enterContext(patch.object(frappe.db, "commit"))
        super().setUp()
        self.enterContext(patch("frappe.core.doctype.user.user.throttle_user_creation"))
        frappe.local.request_ip = "127.0.0.1"
        self.member = self.add_member("cred-member")
        self.other = self.add_member("cred-other")
        self.addCleanup(frappe.set_user, "Administrator")

    def add_member(self, username: str) -> str:
        email = f"{username}@{DOMAIN}"
        frappe.delete_doc("User", email, force=True, ignore_permissions=True, ignore_missing=True)
        frappe.db.delete("Mail Account Request", {"account": email})
        admin.add_member(
            username,
            DOMAIN,
            is_admin=False,
            send_invite=False,
            backup_email=f"{username}@backup.test",
            first_name="Cred",
        )
        return email

    def test_a_person_creates_lists_and_revokes_their_own_app_passwords(self) -> None:
        frappe.set_user(self.member)
        created = api.create_own_credential("app_password", "  Thunderbird  ")

        self.assertTrue(created["secret"])
        self.assertEqual(created["description"], "Thunderbird")
        listed = api.get_own_credentials("app_password")
        self.assertEqual([row["description"] for row in listed], ["Thunderbird", "Suite"])
        self.assertNotIn("secret", listed[0])
        self.assertEqual(api.get_own_credentials("api_key"), [])

        api.revoke_own_credential("app_password", created["id"])
        self.assertEqual([row["description"] for row in api.get_own_credentials("app_password")], ["Suite"])

    def test_suites_own_sign_in_is_listed_as_suites_and_cannot_be_revoked(self) -> None:
        own = list(self.fake.credentials[(self.member, "app_password")])
        self.assertEqual([row["description"] for row in own], ["Suite"])
        older = self.fake._add_credential(self.member, "app_password", "Suite Cloud")

        frappe.set_user(self.member)
        listed = api.get_own_credentials("app_password")
        self.assertEqual(
            {row["description"]: row["is_suite_login"] for row in listed},
            {"Suite": True, "Suite Cloud": True},
        )
        for name in ("Suite", "Suite Cloud"):
            with self.assertRaises(frappe.ValidationError):
                api.create_own_credential("app_password", name)
        for row in (own[0], older):
            with self.assertRaises(frappe.PermissionError):
                api.revoke_own_credential("app_password", row["id"])
            with (
                self.subTest(by="admin"),
                self.set_user("Administrator"),
                self.assertRaises(frappe.PermissionError),
            ):
                api.revoke_member_credential(self.member, "app_password", row["id"])
        self.assertEqual(len(self.fake.credentials[(self.member, "app_password")]), 2)

    def test_a_new_suite_sign_in_replaces_only_suites_earlier_ones(self) -> None:
        self.fake._add_credential(self.member, "app_password", "Suite Cloud")
        self.fake._add_credential(self.member, "app_password", "Thunderbird")
        held = len(self.fake.credentials[(self.member, "app_password")])

        issued = directory.issue_suite_login(directory.get_client(), self.member)
        self.assertEqual(len(self.fake.credentials[(self.member, "app_password")]), held + 1)
        frappe.db.after_commit.run()

        rows = self.fake.credentials[(self.member, "app_password")]
        self.assertEqual(sorted(row["description"] for row in rows), ["Suite", "Thunderbird"])
        suite = next(row for row in rows if row["description"] == "Suite")
        self.assertEqual(issued["app_password"], f"secret-{suite['id']}")

    def test_an_admin_resets_suites_app_password_and_suite_keeps_the_new_one(self) -> None:
        (before,) = self.fake.credentials[(self.member, "app_password")]

        settings = frappe.get_doc("User Settings", {"user": self.member})
        with (
            patch.object(type(settings), "save", side_effect=frappe.ValidationError),
            self.assertRaises(frappe.ValidationError),
        ):
            api.renew_member_suite_login(self.member)
        frappe.db.after_commit.reset()
        self.assertIn(before, self.fake.credentials[(self.member, "app_password")])
        self.assertEqual(settings.get_password("app_password"), f"secret-{before['id']}")

        api.renew_member_suite_login(self.member)
        frappe.db.after_commit.run()

        (after,) = self.fake.credentials[(self.member, "app_password")]
        self.assertEqual(after["description"], "Suite")
        self.assertNotEqual(after["id"], before["id"])
        settings = frappe.get_doc("User Settings", {"user": self.member})
        self.assertEqual(settings.get_password("app_password"), f"secret-{after['id']}")

        frappe.db.set_value("User", self.member, "enabled", 0)
        with self.assertRaisesRegex(frappe.ValidationError, "Enable this account"):
            api.renew_member_suite_login(self.member)
        frappe.db.set_value("User", self.member, "enabled", 1)

        frappe.set_user(self.member)
        with self.assertRaises(frappe.PermissionError):
            api.renew_member_suite_login(self.member)

    def test_an_admin_manages_a_members_api_keys_that_the_member_then_sees(self) -> None:
        created = api.create_member_credential(self.member, "api_key", "Backup script")
        self.assertTrue(created["secret"])
        self.assertEqual(
            [row["id"] for row in api.get_member_credentials(self.member, "api_key")], [created["id"]]
        )

        frappe.set_user(self.member)
        self.assertEqual([row["id"] for row in api.get_own_credentials("api_key")], [created["id"]])
        frappe.set_user("Administrator")
        api.revoke_member_credential(self.member, "api_key", created["id"])
        self.assertEqual(api.get_member_credentials(self.member, "api_key"), [])

    def test_a_member_cannot_reach_someone_elses_credentials(self) -> None:
        frappe.set_user("Administrator")
        theirs = api.create_member_credential(self.other, "app_password", "Phone")

        frappe.set_user(self.member)
        for attempt in (
            lambda: api.get_member_credentials(self.other, "app_password"),
            lambda: api.create_member_credential(self.other, "app_password", "Mine now"),
            lambda: api.revoke_member_credential(self.other, "app_password", theirs["id"]),
        ):
            with self.subTest(attempt=attempt), self.assertRaises(frappe.PermissionError):
                attempt()
        with self.assertRaises(frappe.DoesNotExistError):
            api.revoke_own_credential("app_password", theirs["id"])
        self.assertEqual(len(self.fake.credentials[(self.other, "app_password")]), 2)

    def test_someone_without_a_mail_account_has_no_credentials(self) -> None:
        user = f"no-mail-{frappe.generate_hash(length=6)}@example.test"
        ensure_user(user)
        frappe.set_user(user)
        with self.assertRaises(frappe.PermissionError):
            api.get_own_credentials("app_password")
        frappe.set_user("Administrator")
        with self.assertRaises(frappe.PermissionError):
            api.get_member_credentials(user, "app_password")

    def test_a_credential_needs_a_name(self) -> None:
        frappe.set_user(self.member)
        with self.assertRaises(frappe.ValidationError):
            api.create_own_credential("api_key", "   ")
        self.assertEqual(api.get_own_credentials("api_key"), [])

    def _browser_session(self, user: str) -> None:
        previous_sid = getattr(frappe.session, "sid", None)
        self.addCleanup(setattr, frappe.session, "sid", previous_sid)
        self.addCleanup(challenges.clear_fresh_proof, user)
        frappe.session.sid = "a-browser"
        challenges.clear_fresh_proof(user)

    def test_backup_email_change_confirms_and_notifies_previous_address(self) -> None:
        old_backup = "cred-member@backup.test"
        frappe.set_user(self.member)
        self._browser_session(self.member)
        self.assertEqual(
            frappe.db.get_value("User Settings", {"user": self.member}, "backup_email"), old_backup
        )

        with self.assertRaises(FreshProofRequired):
            update_credentials(username=self.member, backup_email="new@backup.test")
        self.assertEqual(
            frappe.db.get_value("User Settings", {"user": self.member}, "backup_email"), old_backup
        )

        challenges.grant_fresh_proof(self.member, method="password")
        with (
            patch.object(UserSettings, "client", new_callable=PropertyMock, return_value=None),
            patch("frappe.sendmail") as sent,
        ):
            update_credentials(username=self.member, backup_email="new@backup.test")

        self.assertEqual(
            frappe.db.get_value("User Settings", {"user": self.member}, "backup_email"),
            "new@backup.test",
        )
        sent.assert_called_once()
        self.assertEqual(sent.call_args.kwargs["recipients"], [old_backup])

    def test_backup_email_change_notifies_reset_recipient_when_previous_is_empty(self) -> None:
        settings_name = frappe.db.get_value("User Settings", {"user": self.member}, "name")
        frappe.db.set_value("User Settings", settings_name, "backup_email", None)
        frappe.clear_document_cache("User Settings", settings_name)
        frappe.set_user(self.member)
        self._browser_session(self.member)
        challenges.grant_fresh_proof(self.member, method="password")

        with (
            patch.object(UserSettings, "client", new_callable=PropertyMock, return_value=None),
            patch("frappe.sendmail") as sent,
        ):
            update_credentials(username=self.member, backup_email="new@backup.test")

        sent.assert_called_once()
        self.assertEqual(sent.call_args.kwargs["recipients"], [self.member])

    def test_api_key_requests_cannot_change_backup_email(self) -> None:
        challenges.grant_fresh_proof(self.member, method="password", sid="a-browser")
        self.addCleanup(challenges.clear_fresh_proof, self.member, sid="a-browser")
        frappe.set_user(self.member)
        previous_sid = getattr(frappe.session, "sid", None)
        self.addCleanup(setattr, frappe.session, "sid", previous_sid)
        frappe.session.sid = self.member

        with self.assertRaises(FreshProofRequired):
            update_credentials(username=self.member, backup_email="new@backup.test")

    def test_credentials_update_preserves_managed_mail_address(self) -> None:
        frappe.set_user(self.member)
        self._browser_session(self.member)
        challenges.grant_fresh_proof(self.member, method="password")
        with patch.object(UserSettings, "client", new_callable=PropertyMock, return_value=None):
            for username in (None, "", "someone-else@acme.test"):
                with self.subTest(username=username), self.assertRaises(frappe.PermissionError):
                    update_credentials(username=username, backup_email="cred-member@backup.test")

        self.assertEqual(frappe.db.get_value("User Settings", {"user": self.member}, "username"), self.member)

    def test_invalid_backup_email_is_refused(self) -> None:
        frappe.set_user(self.member)
        self._browser_session(self.member)
        challenges.grant_fresh_proof(self.member, method="password")
        for backup_email in ("not-an-email", "first@example.test, second@example.test"):
            with self.subTest(backup_email=backup_email), self.assertRaises(frappe.ValidationError):
                update_credentials(username=self.member, backup_email=backup_email)

    def test_unchanged_mixed_case_backup_email_does_not_block_preferences(self) -> None:
        settings_name = frappe.db.get_value("User Settings", {"user": self.member}, "name")
        frappe.db.set_value("User Settings", settings_name, "backup_email", "Member@Backup.Test")
        frappe.clear_document_cache("User Settings", settings_name)
        frappe.set_user(self.member)

        update_preferences(group_by_date=True)

        self.assertEqual(frappe.db.get_value("User Settings", settings_name, "group_by_date"), 1)
        self.assertEqual(
            frappe.db.get_value("User Settings", settings_name, "backup_email"), "Member@Backup.Test"
        )
