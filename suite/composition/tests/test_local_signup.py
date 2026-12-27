"""Self-signup on a site without a mail directory: a visitor asks for an invitation to their own email."""

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.api.routes import signup_post
from suite.composition.http import BadRequest
from suite.mail.api import get_signup_settings


class TestLocalSignup(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        self.has_directory = self.enterContext(patch("suite.mail.mailroom.is_configured", return_value=False))
        self.sendmail = self.enterContext(patch("frappe.sendmail"))
        self.email = f"visitor-{frappe.generate_hash(length=8)}@example.test"

    def open_signup(self, domains: str = "example.test"):
        return self.change_settings("Suite Settings", allow_signup=1, signup_domains=domains)

    def invitations(self) -> list[dict]:
        return frappe.get_all("User Invitation", {"email": self.email}, ["name", "status", "app_name"])

    def test_a_site_without_a_mail_directory_opens_signup_to_the_domains_it_names(self):
        with self.open_signup(" Example.test \nteam.example.org"):
            self.assertEqual(
                frappe.db.get_single_value("Suite Settings", "signup_domains"),
                "example.test\nteam.example.org",
            )
            with self.set_user("Guest"):
                self.assertEqual(get_signup_settings(), {"allow_signup": 1, "has_mail_directory": False})

        settings = frappe.get_doc("Suite Settings")
        settings.allow_signup = 1
        settings.signup_domains = "not a domain"
        self.assertRaisesRegex(frappe.ValidationError, "not a domain name", settings.save)

    def test_a_visitor_at_an_open_domain_is_sent_one_invitation_as_a_suite_user(self):
        with self.open_signup(), self.set_user("Guest"):
            signup_post(f" {self.email.upper()} ")
            signup_post(self.email)

        self.assertEqual(
            self.invitations(),
            [{"name": self.invitations()[0]["name"], "status": "Pending", "app_name": "suite"}],
        )
        roles = frappe.get_all("User Role", {"parent": self.invitations()[0]["name"]}, pluck="role")
        self.assertEqual(roles, ["Suite User"])
        self.assertEqual([call.kwargs["recipients"] for call in self.sendmail.call_args_list], [self.email])

    def test_someone_with_an_account_gets_the_same_answer_and_no_email(self):
        frappe.get_doc(doctype="User", email=self.email, first_name="Known", send_welcome_email=0).insert(
            ignore_permissions=True
        )

        with self.open_signup(), self.set_user("Guest"):
            self.assertIsNone(signup_post(self.email))

        self.assertEqual(self.invitations(), [])
        self.sendmail.assert_not_called()

    def test_an_address_elsewhere_or_a_site_that_is_closed_invites_nobody(self):
        with self.open_signup("elsewhere.test"), self.set_user("Guest"):
            self.assertRaisesRegex(BadRequest, "not open to this email", signup_post, self.email)
        with self.open_signup(), self.set_user("Guest"):
            for bad in (
                f"attacker@evil.test,{self.email}",
                f"attacker@evil.test\n{self.email}",
                f"Attacker <{self.email}>",
            ):
                with self.subTest(email=bad):
                    self.assertRaises(BadRequest, signup_post, bad)
        with self.set_user("Guest"):
            self.assertRaisesRegex(BadRequest, "Signup is disabled", signup_post, self.email)
        with self.open_signup(), self.set_user("Guest"):
            self.has_directory.return_value = True
            self.assertRaisesRegex(BadRequest, "Signup is disabled", signup_post, self.email)

        self.assertEqual(self.invitations(), [])
        self.sendmail.assert_not_called()
