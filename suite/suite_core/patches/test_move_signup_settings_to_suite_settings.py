# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.tests import IntegrationTestCase

from suite.suite_core.patches.move_signup_settings_to_suite_settings import (
    FIELDS,
    contract,
    execute,
    expand,
)


def set_legacy_values(**values: str) -> None:
    """Writes Mail Settings' old signup rows directly: the fields are gone from its form."""

    frappe.db.delete("Singles", {"doctype": "Mail Settings", "field": ("in", FIELDS)})
    for field, value in values.items():
        frappe.db.set_single_value("Mail Settings", field, value, update_modified=False)


class TestMoveSignupSettingsToSuiteSettings(IntegrationTestCase):
    def test_a_site_that_allowed_signup_still_does_on_the_same_domains(self) -> None:
        set_legacy_values(allow_signup="1", signup_domains="example.test\nexample.org")

        execute()

        self.assertEqual(frappe.db.get_single_value("Suite Settings", "allow_signup"), 1)
        self.assertEqual(
            frappe.db.get_single_value("Suite Settings", "signup_domains"), "example.test\nexample.org"
        )
        self.assertFalse(frappe.db.exists("Singles", {"doctype": "Mail Settings", "field": ("in", FIELDS)}))

    def test_a_site_with_nothing_to_carry_keeps_what_suite_settings_holds(self) -> None:
        set_legacy_values()
        frappe.db.set_single_value("Suite Settings", "allow_signup", 1)

        execute()

        self.assertEqual(frappe.db.get_single_value("Suite Settings", "allow_signup"), 1)

    def test_an_online_update_leaves_the_old_values_until_the_old_release_is_gone(self) -> None:
        set_legacy_values(allow_signup="1", signup_domains="example.test")

        expand()

        self.assertEqual(frappe.db.get_single_value("Suite Settings", "signup_domains"), "example.test")
        self.assertEqual(frappe.db.count("Singles", {"doctype": "Mail Settings", "field": ("in", FIELDS)}), 2)

        frappe.db.set_single_value("Suite Settings", "signup_domains", "changed.test")
        contract()

        self.assertEqual(frappe.db.get_single_value("Suite Settings", "signup_domains"), "changed.test")
        self.assertFalse(frappe.db.exists("Singles", {"doctype": "Mail Settings", "field": ("in", FIELDS)}))
