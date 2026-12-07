# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.mail.api import get_signup_domains, get_signup_settings
from suite.mail.api.account import signup


class TestSignupSettings(IntegrationTestCase):
    """Suite Settings holds the signup choice; mail checks its domains and serves it to visitors."""

    def setUp(self) -> None:
        self.enterContext(patch("suite.mail.signup.get_active_domain_names", return_value=["example.test"]))
        self.enterContext(patch("suite.mail.mailroom.is_configured", return_value=True))

    def test_visitors_are_offered_the_domains_saved_in_suite_settings(self) -> None:
        with self.change_settings("Suite Settings", allow_signup=1, signup_domains=" Example.test \n"):
            with self.set_user("Guest"):
                self.assertEqual(get_signup_settings(), {"allow_signup": 1, "has_mail_directory": True})
                self.assertEqual(get_signup_domains(), ["example.test"])
                self.assertRaisesRegex(
                    frappe.ValidationError,
                    "elsewhere.test is not allowed for signup",
                    signup,
                    "someone",
                    "elsewhere.test",
                    "someone@backup.test",
                )

        with self.set_user("Guest"):
            self.assertEqual(get_signup_settings(), {"allow_signup": 0, "has_mail_directory": True})
            self.assertEqual(get_signup_domains(), [])
            self.assertRaisesRegex(
                frappe.ValidationError,
                "Signup is disabled",
                signup,
                "someone",
                "example.test",
                "someone@backup.test",
            )

    def test_a_domain_that_is_not_the_sites_cannot_be_opened_for_signup(self) -> None:
        settings = frappe.get_doc("Suite Settings")
        settings.allow_signup = 1
        settings.signup_domains = "example.test\nelsewhere.test"
        self.assertRaisesRegex(frappe.ValidationError, "elsewhere.test", settings.save)
