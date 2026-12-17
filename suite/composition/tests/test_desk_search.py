from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils.user import UserPermissions


class TestDeskSearch(IntegrationTestCase):
    def test_desk_offers_a_suite_user_no_suite_record_type_to_search_or_create(self) -> None:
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

        self.assertEqual(sorted(suite_types.intersection(permissions.can_search)), [])
        self.assertEqual(sorted(suite_types.intersection(permissions.can_create)), [])
