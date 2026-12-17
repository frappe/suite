from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils.user import UserPermissions


class TestDeskSearch(IntegrationTestCase):
    def test_desk_offers_a_suite_user_only_read_only_suite_types(self) -> None:
        user = frappe.new_doc("User")
        user.email = f"desk-search-{uuid4().hex[:8]}@example.com"
        user.first_name = "Desk Search Test"
        user.append("roles", {"role": "Suite User"})
        user.insert(ignore_permissions=True)
        modules = frappe.get_all("Module Def", {"app_name": "suite"}, pluck="name")
        suite_types = set(frappe.get_all("DocType", {"module": ["in", modules]}, pluck="name"))

        with self.set_user(user.name):
            permissions = UserPermissions(user.name)
            permissions.build_permissions()

        read_only = ["Event Notification", "Quota", "User Account"]
        self.assertEqual(sorted(suite_types.intersection(permissions.can_search)), read_only)
        self.assertEqual(sorted(set(read_only).intersection(permissions.can_read)), read_only)
        self.assertEqual(sorted(suite_types.intersection(permissions.can_create)), [])
