# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

EXTRA_TEST_RECORD_DEPENDENCIES = []
IGNORE_TEST_RECORD_DEPENDENCIES = []


class IntegrationTestScreenedEmailAddress(IntegrationTestCase):
    """
    Integration tests for ScreenedEmailAddress.
    Use this class for testing interactions between multiple components.
    """

    def test_normalize_screened_value(self):
        from suite.mail.utils.validation import normalize_screened_value

        self.assertEqual(normalize_screened_value("  john@example.com  "), "john@example.com")
        self.assertEqual(normalize_screened_value("@Mail.Example.com"), "@mail.example.com")
        self.assertEqual(normalize_screened_value(" @Example.COM "), "@example.com")

    def test_validate_screened_value(self):
        from suite.mail.utils.validation import validate_screened_value

        self.assertTrue(validate_screened_value("john@example.com"))
        self.assertTrue(validate_screened_value("@example.com"))
        self.assertTrue(validate_screened_value("@sub.example.co.uk"))

        self.assertFalse(validate_screened_value("example.com"))
        self.assertFalse(validate_screened_value("@"))
        self.assertFalse(validate_screened_value("@example"))
        self.assertFalse(validate_screened_value("john"))
        self.assertFalse(validate_screened_value(""))

    def tearDown(self):
        frappe.set_user("Administrator")
        frappe.db.delete("Screened Email Address", {"account": ("is", "not set")})
        super().tearDown()

    @staticmethod
    def _insert_global_rule(email: str, action: str) -> None:
        frappe.get_doc({"doctype": "Screened Email Address", "email": email, "action": action}).insert()

    def test_effective_screened_email_addresses_merge(self):
        from suite.mail.doctype.screened_email_address import screened_email_address as module

        self._insert_global_rule("@trusted.com", "Accepted")
        self._insert_global_rule("spammer@junk.com", "Spam")

        account_rows = [frappe._dict(email="@Trusted.com", action="Spam", creation=None, modified=None)]
        with patch.object(module, "get_screened_email_addresses", return_value=account_rows):
            effective = module.get_effective_screened_email_addresses("dummy-account")

        actions = {row.email.lower(): row.action for row in effective}
        self.assertEqual(len(effective), 2)
        self.assertEqual(actions["@trusted.com"], "Spam")
        self.assertEqual(actions["spammer@junk.com"], "Spam")

    def test_is_globally_accepted(self):
        from suite.mail.doctype.screened_email_address.screened_email_address import (
            get_global_accepted_values,
            is_globally_accepted,
        )

        self._insert_global_rule("@Trusted.com", "Accepted")
        self._insert_global_rule("@blocked.com", "Spam")
        self._insert_global_rule("someone@accepted.com", "Accepted")

        self.assertEqual(get_global_accepted_values(), {"@trusted.com", "someone@accepted.com"})

        self.assertTrue(is_globally_accepted("anyone@trusted.com"))
        self.assertTrue(is_globally_accepted("Anyone@Trusted.COM"))
        self.assertTrue(is_globally_accepted("Someone@accepted.com"))

        self.assertFalse(is_globally_accepted("other@accepted.com"))
        self.assertFalse(is_globally_accepted("anyone@blocked.com"))
        self.assertFalse(is_globally_accepted("anyone@mail.trusted.com"))
        self.assertFalse(is_globally_accepted("anyone@untrusted.com"))
        self.assertFalse(is_globally_accepted("anyone@trusted.com.example"))

    def test_duplicate_global_screened_email(self):
        self._insert_global_rule("dup@example.com", "Spam")

        with self.assertRaises(frappe.ValidationError):
            self._insert_global_rule("dup@example.com", "Spam")

    def test_global_rule_requires_system_manager(self):
        frappe.set_user("Guest")

        doc = frappe.get_doc(
            {"doctype": "Screened Email Address", "email": "global@example.com", "action": "Spam"}
        )
        with self.assertRaises(frappe.PermissionError):
            doc.insert(ignore_permissions=True)
