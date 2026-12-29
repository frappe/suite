# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from unittest.mock import patch

import frappe
from frappe.auth import CookieManager, LoginManager
from frappe.utils import add_to_date, now_datetime, set_request
from frappe.utils.logging import connection_for
from frappe.utils.password import check_password, update_password

from suite import mail
from suite.mail import events
from suite.mail.api import admin
from suite.mail.api.account import (
    get_user_for_reset_password_key,
    send_reset_password_link,
    set_reset_password_key,
)
from suite.mail.tests.test_suite_cloud_directory import DOMAIN, SuiteCloudTestCase
from suite.suite_core.account_state import write as write_account_state
from suite.suite_core.administration import update_user
from suite.suite_core.security import challenges
from suite.suite_core.suite_email import EmailNotSentError

OLD_PASSWORD = "a-strong-password-9"
NEW_PASSWORD = "Another-strong-pw-9"


class TestResetPassword(SuiteCloudTestCase):
    def setUp(self) -> None:
        self.enterContext(patch.object(frappe.db, "commit"))
        super().setUp()
        throttle = patch("frappe.core.doctype.user.user.throttle_user_creation")
        throttle.start()
        self.addCleanup(throttle.stop)
        self.email = f"reset-member@{DOMAIN}"
        frappe.delete_doc("User", self.email, force=True, ignore_permissions=True, ignore_missing=True)
        frappe.db.delete("Mail Account Request", {"account": self.email})
        frappe.local.request_ip = "127.0.0.1"
        self.add_member("reset-member@backup.test")
        update_password(self.email, OLD_PASSWORD)
        self.mail_password = self.fake.passwords.get(self.email)
        set_request(path="/random")
        frappe.local.response = frappe._dict()
        frappe.local.cookie_manager = CookieManager()
        frappe.local.login_manager = LoginManager()
        frappe.set_user("Guest")

    def add_member(self, backup_email: str) -> None:
        admin.add_member(
            "reset-member",
            DOMAIN,
            is_admin=False,
            send_invite=False,
            backup_email=backup_email,
            first_name="Reset",
            last_name="Member",
        )

    def test_a_reset_link_sets_the_new_password_on_the_site_but_not_the_mail_account(self) -> None:
        key = set_reset_password_key(self.email)

        self.assertNotEqual(
            events.update_password(NEW_PASSWORD, key=key),
            "The reset password link has either been used before or is invalid",
        )
        self.assertEqual(check_password(self.email, NEW_PASSWORD), self.email)
        self.assertEqual(self.fake.passwords.get(self.email), self.mail_password)

    def test_a_used_reset_link_changes_neither_password(self) -> None:
        key = set_reset_password_key(self.email)
        frappe.db.set_value("User", self.email, "reset_password_key", "")

        self.assertEqual(
            events.update_password(NEW_PASSWORD, key=key),
            "The reset password link has either been used before or is invalid",
        )
        self.assertEqual(check_password(self.email, OLD_PASSWORD), self.email)
        self.assertEqual(self.fake.passwords.get(self.email), self.mail_password)

    def test_an_expired_reset_link_leaves_the_mail_password_alone(self) -> None:
        expiry = frappe.db.get_single_value("System Settings", "reset_password_link_expiry_duration")
        self.addCleanup(
            frappe.db.set_single_value, "System Settings", "reset_password_link_expiry_duration", expiry
        )
        frappe.db.set_single_value("System Settings", "reset_password_link_expiry_duration", 60)
        key = set_reset_password_key(self.email)
        frappe.db.set_value("User", self.email, "last_reset_password_key_generated_on", "2000-01-01 00:00:00")

        self.assertEqual(
            events.update_password(NEW_PASSWORD, key=key), "The reset password link has been expired"
        )
        self.assertEqual(self.fake.passwords.get(self.email), self.mail_password)

    def test_a_reset_request_answers_the_same_for_an_unknown_address(self) -> None:
        self.enterContext(patch("suite.utils.rate_limiter.get_rate_limits", return_value=[]))
        self.enterContext(patch.dict(frappe.local.conf, {"host_name": None, "hostname": None}))
        set_request(path="/random", headers={"Host": "elsewhere.example"})

        sent_before = len(self.fake.emails)

        known = send_reset_password_link(self.email)
        unknown = send_reset_password_link(f"nobody-here@{DOMAIN}")

        self.assertEqual(known, unknown)
        self.assertNotIn("backup.test", str(known))
        self.assertEqual(
            [email["recipient"] for email in self.fake.emails[sent_before:]], ["reset-member@backup.test"]
        )
        self.assertNotIn("elsewhere.example", self.fake.emails[-1]["params"]["link"])

    def test_a_reset_request_for_a_reused_address_reaches_its_current_holder(self) -> None:
        self.enterContext(patch("suite.utils.rate_limiter.get_rate_limits", return_value=[]))
        with self.set_user("Administrator"):
            update_user(self.email, enabled=False)
            mail.administer_account("delete", user=self.email, confirmation=self.email)
            self.add_member("")
        holder = mail.resolve_business_user(self.email)
        sent_before = len(self.fake.emails)

        send_reset_password_link(f" {self.email.upper()} ")

        [email] = self.fake.emails[sent_before:]
        self.assertEqual(email["recipient"], self.email, "the holder has no backup email")
        key = email["params"]["link"].rsplit("/", 1)[-1]
        self.assertEqual(get_user_for_reset_password_key(key), self.email)
        events.update_password(NEW_PASSWORD, key=key)
        self.assertEqual(check_password(holder, NEW_PASSWORD), holder)
        self.assertEqual(
            check_password(self.email, OLD_PASSWORD), self.email, "the earlier user's is as it was"
        )

    def test_administrator_gets_no_reset_link(self) -> None:
        self.enterContext(patch("suite.utils.rate_limiter.get_rate_limits", return_value=[]))
        frappe.db.delete("User Settings", {"user": "Administrator"})
        frappe.get_doc(
            doctype="User Settings", user="Administrator", backup_email="attacker@backup.test"
        ).insert(ignore_permissions=True)
        key_before = frappe.db.get_value("User", "Administrator", "reset_password_key")
        sent_before = len(self.fake.emails)

        for target in ("Administrator", "administrator"):
            send_reset_password_link(target)

        self.assertEqual(self.fake.emails[sent_before:], [])
        self.assertEqual(frappe.db.get_value("User", "Administrator", "reset_password_key"), key_before)

    def test_a_disabled_user_gets_no_reset_link(self) -> None:
        self.enterContext(patch("suite.utils.rate_limiter.get_rate_limits", return_value=[]))
        with self.set_user("Administrator"):
            update_user(self.email, enabled=False)
        sent_before = len(self.fake.emails)

        send_reset_password_link(self.email)

        self.assertEqual(self.fake.emails[sent_before:], [])

    def test_ending_a_temporary_password_lets_onboarding_save_the_backup_email(self) -> None:
        write_account_state(
            self.email, must_change_password=1, temporary_expires_at=add_to_date(now_datetime(), hours=1)
        )
        previous_user = frappe.session.user
        previous_sid = getattr(frappe.session, "sid", None)
        self.addCleanup(frappe.set_user, previous_user)
        self.addCleanup(setattr, frappe.session, "sid", previous_sid)
        self.addCleanup(challenges.clear_fresh_proof, self.email)
        frappe.set_user(self.email)
        frappe.session.sid = "a-browser"
        challenges.clear_fresh_proof(self.email)
        manager = frappe._dict(check_password=check_password)
        with (
            patch.object(frappe.local, "login_manager", manager, create=True),
            patch("suite.suite_core.security.notifications.notify_password_changed"),
        ):
            events.update_password(new_password="harbor-Sunrise-77", old_password=OLD_PASSWORD)

        self.assertTrue(challenges.has_fresh_proof(self.email))

    def test_only_an_admin_sees_why_a_reset_email_was_not_sent(self) -> None:
        self.enterContext(patch("suite.utils.rate_limiter.get_rate_limits", return_value=[]))
        refused = {"status": "Failed", "error": "550 No such user"}
        self.enterContext(patch.object(self.fake, "send_email", return_value=refused))
        logged = {"method": "[Mail] Password reset email was not sent"}
        logged_before = connection_for("Error Log").count("Error Log", logged)
        frappe.clear_messages()

        for user in ("Guest", self.email):
            with self.subTest(user=user), self.set_user(user):
                send_reset_password_link(self.email)
                self.assertEqual(frappe.get_message_log(), [])

        self.assertEqual(connection_for("Error Log").count("Error Log", logged), logged_before + 2)
        with self.set_user("Administrator"):
            self.assertRaisesRegex(
                EmailNotSentError, "550 No such user", send_reset_password_link, self.email
            )
