"""Users an Admin creates on a site without a mail directory: they have no Mail account."""

from types import SimpleNamespace
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime
from frappe.utils.password import check_password

from suite.api.admin_lifecycle import temporary_password_post, users_post
from suite.composition.access import PasswordChangeRequired, on_login, require_access
from suite.composition.http import BadRequest
from suite.mail.events import update_password
from suite.suite_core.account_state import read, write

PERMANENT = "Unique-permanent-passphrase-43!"


class TestLocalUsers(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        self.has_directory = self.enterContext(patch("suite.mail.mailroom.is_configured", return_value=False))
        self.email = f"local-{frappe.generate_hash(length=8)}@example.test"

    def create(self) -> dict:
        return users_post(self.email, "Local", "User")

    def change_password(self, user: str, new: str, old: str) -> None:
        login_manager = SimpleNamespace(check_password=check_password)
        with self.set_user(user), patch.object(frappe.local, "login_manager", login_manager, create=True):
            update_password(new, old_password=old)

    def test_a_created_user_signs_in_with_the_temporary_password_and_reaches_nothing_else(self):
        created = self.create()

        self.assertEqual(created["user"], self.email)
        self.assertEqual(check_password(self.email, created["temporary_password"]), self.email)
        self.assertEqual(frappe.db.get_value("User", self.email, "full_name"), "Local User")
        self.assertIn("Suite User", frappe.get_roles(self.email))
        self.assertEqual(frappe.db.get_value("User Settings", {"user": self.email}, "username"), None)
        on_login(SimpleNamespace(user=self.email))
        with self.assertRaises(PasswordChangeRequired):
            require_access(self.email, method="suite.drive.http.routes.node_children")
        require_access(self.email, method="frappe.core.doctype.user.user.update_password")

    def test_their_own_password_opens_the_site_and_cannot_be_the_temporary_one(self):
        created = self.create()

        with self.assertRaisesRegex(frappe.ValidationError, "different from your temporary password"):
            self.change_password(self.email, created["temporary_password"], created["temporary_password"])
        self.change_password(self.email, PERMANENT, created["temporary_password"])

        self.assertEqual(check_password(self.email, PERMANENT), self.email)
        self.assertEqual(read(self.email)["status"], "Active")
        require_access(self.email, method="suite.drive.http.routes.node_children")

    def test_an_expired_temporary_password_neither_signs_in_nor_sets_a_password(self):
        created = self.create()
        write(self.email, temporary_expires_at=add_to_date(now_datetime(), days=-1))

        with self.assertRaisesRegex(frappe.AuthenticationError, "expired"):
            on_login(SimpleNamespace(user=self.email))
        with self.assertRaisesRegex(frappe.AuthenticationError, "expired"):
            self.change_password(self.email, PERMANENT, created["temporary_password"])
        self.assertTrue(read(self.email)["must_change_password"])

    def test_a_replacement_ends_the_first_password_and_asks_for_a_change_again(self):
        first = self.create()
        self.change_password(self.email, PERMANENT, first["temporary_password"])

        second = temporary_password_post(self.email)

        with self.assertRaises(frappe.AuthenticationError):
            check_password(self.email, PERMANENT)
        self.assertEqual(check_password(self.email, second["temporary_password"]), self.email)
        with self.assertRaises(PasswordChangeRequired):
            require_access(self.email, method="suite.drive.http.routes.node_children")

    def test_an_email_that_is_taken_or_malformed_creates_nobody(self):
        self.create()

        with self.assertRaisesRegex(BadRequest, "already exists"):
            self.create()
        for email in ("not-an-email", ""):
            with self.subTest(email=email), self.assertRaises(BadRequest):
                users_post(email, "Local")

    def test_a_site_with_a_mail_directory_creates_nobody_without_a_mail_account(self):
        self.has_directory.return_value = True

        with self.assertRaisesRegex(BadRequest, "Mail account"):
            self.create()
        self.assertFalse(frappe.db.exists("User", self.email))

    def test_someone_who_is_no_admin_creates_nobody_and_replaces_no_password(self):
        created = self.create()
        other = f"other-{frappe.generate_hash(length=8)}@example.test"

        with self.set_user(self.email):
            self.assertRaises(frappe.PermissionError, users_post, other, "Other")
            self.assertRaises(frappe.PermissionError, temporary_password_post, self.email)
        self.assertFalse(frappe.db.exists("User", other))
        self.assertEqual(check_password(self.email, created["temporary_password"]), self.email)
