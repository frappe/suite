# Copyright (c) 2026, Frappe and contributors
# For license information, please see license.txt

from unittest.mock import patch

import frappe
from frappe.core.doctype.user.user import User
from frappe.tests import IntegrationTestCase

from suite.meet.utils import SUITE_USER_ROLE, assign_suite_role_to_all_users


class IntegrationTestAssignSuiteRole(IntegrationTestCase):
    def setUp(self) -> None:
        self.healthy = user_without_suite_role("suite-role-healthy@example.com")
        self.broken = user_without_suite_role("suite-role-broken@example.com")

    def test_a_user_that_cannot_be_saved_does_not_stop_the_others(self):
        logs_before = error_logs_for(self.broken)

        with patch.object(User, "on_update", on_update_failing_for(self.broken)):
            assign_suite_role_to_all_users()

        self.assertTrue(has_suite_role(self.healthy))
        self.assertFalse(has_suite_role(self.broken))
        self.assertEqual(len(error_logs_for(self.broken)), len(logs_before) + 1)

    def test_an_error_that_is_not_a_validation_error_still_fails(self):
        with patch.object(User, "on_update", side_effect=RuntimeError):
            self.assertRaises(RuntimeError, assign_suite_role_to_all_users)


def user_without_suite_role(email: str) -> str:
    user = frappe.db.get_value("User", {"email": email})
    if not user:
        user = (
            frappe.get_doc(
                {
                    "doctype": "User",
                    "email": email,
                    "first_name": "Suite role test",
                    "send_welcome_email": 0,
                }
            )
            .insert(ignore_permissions=True)
            .name
        )

    frappe.db.delete("Has Role", {"parent": user, "role": SUITE_USER_ROLE})
    frappe.clear_cache(user=user)
    return user


def on_update_failing_for(user: str):
    real_on_update = User.on_update

    def on_update(self):
        if self.name == user:
            frappe.throw("The user's Contact could not be saved")

        real_on_update(self)

    return on_update


def has_suite_role(user: str) -> bool:
    return bool(frappe.db.exists("Has Role", {"parent": user, "role": SUITE_USER_ROLE}))


def error_logs_for(user: str) -> list[str]:
    return frappe.get_all(
        "Error Log", filters={"reference_doctype": "User", "reference_name": user}, pluck="name"
    )
