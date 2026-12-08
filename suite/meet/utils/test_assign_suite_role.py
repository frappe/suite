# Copyright (c) 2026, Frappe and contributors
# For license information, please see license.txt

from unittest.mock import patch

import frappe
from frappe.core.doctype.user.user import User
from frappe.tests import IntegrationTestCase

from suite.meet.utils import SUITE_USER_ROLE, assign_suite_role_to_all_users

HEALTHY = "suite-role-healthy@example.com"
BROKEN = "suite-role-broken@example.com"


class IntegrationTestAssignSuiteRole(IntegrationTestCase):
    def setUp(self) -> None:
        reset_users()
        give_broken_a_contact_with_two_primary_emails()

    def test_a_user_that_cannot_be_saved_does_not_stop_the_others(self):
        logs_before = error_logs_naming(BROKEN)

        assign_suite_role_to_all_users()

        self.assertIn(SUITE_USER_ROLE, frappe.get_roles(HEALTHY))
        self.assertNotIn(SUITE_USER_ROLE, frappe.get_roles(BROKEN))
        self.assertEqual(len(error_logs_naming(BROKEN)), len(logs_before) + 1)

    def test_an_error_that_is_not_a_validation_error_still_fails(self):
        with patch.object(User, "on_update", side_effect=RuntimeError):
            self.assertRaises(RuntimeError, assign_suite_role_to_all_users)


def reset_users() -> None:
    for email in (HEALTHY, BROKEN):
        if not frappe.db.exists("User", email):
            frappe.get_doc(
                {
                    "doctype": "User",
                    "email": email,
                    "first_name": "Suite role test",
                    "send_welcome_email": 0,
                }
            ).insert(ignore_permissions=True)

        frappe.db.delete("Has Role", {"parent": email, "role": SUITE_USER_ROLE})
        frappe.clear_cache(user=email)


def give_broken_a_contact_with_two_primary_emails() -> None:
    contact = frappe.db.get_value("Contact", {"user": BROKEN})
    if not contact:
        contact = (
            frappe.get_doc({"doctype": "Contact", "first_name": "suite-role-broken", "user": BROKEN})
            .insert(ignore_permissions=True)
            .name
        )

    frappe.db.delete("Contact Email", {"parent": contact})
    for idx in (1, 2):
        frappe.get_doc(
            {
                "doctype": "Contact Email",
                "parent": contact,
                "parenttype": "Contact",
                "parentfield": "email_ids",
                "idx": idx,
                "email_id": BROKEN,
                "is_primary": 1,
            }
        ).db_insert()


def error_logs_naming(user: str) -> list[str]:
    return frappe.get_all("Error Log", filters={"method": ["like", f"%{user}%"]}, pluck="name")
