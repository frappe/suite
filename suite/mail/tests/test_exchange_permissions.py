# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.core.doctype.file.utils import find_file_by_url
from frappe.tests import IntegrationTestCase

from suite.mail.doctype.user_settings.test_user_settings import make_user

EXCHANGE_DOCTYPES = ("Mail Exchange", "Contacts Exchange", "Calendar Exchange")


def insert_exchange(doctype: str, user: str) -> str:
    doc = frappe.new_doc(doctype)
    doc.update({"name": frappe.generate_hash(), "user": user, "operation": "Export"})
    doc.db_insert()
    return doc.name


def attach_archive(doctype: str, name: str) -> str:
    file = frappe.new_doc("File")
    file.update(
        {
            "name": frappe.generate_hash(),
            "is_private": 1,
            "file_name": f"{name}.zip",
            "file_url": f"/private/files/{name}.zip",
            "attached_to_doctype": doctype,
            "attached_to_name": name,
        }
    )
    file.db_insert()
    return file.file_url


class ExchangeRank(IntegrationTestCase):
    def test_a_user_sees_exchanges_of_their_rank_and_below_only(self):
        admin = make_user("admin", "Suite Admin")
        member = make_user("member")
        technical = make_user("technical", "System Manager")

        for doctype in EXCHANGE_DOCTYPES:
            with self.subTest(doctype=doctype):
                self.assert_ranked(doctype, admin, member, technical)

    def assert_ranked(self, doctype: str, admin: str, member: str, technical: str) -> None:
        members = insert_exchange(doctype, member)
        technicals = insert_exchange(doctype, technical)
        administrators = insert_exchange(doctype, "Administrator")
        members_archive = attach_archive(doctype, members)
        technicals_archive = attach_archive(doctype, technicals)

        with self.set_user(admin):
            self.assertTrue(frappe.has_permission(doctype, "read", doc=members))
            self.assertFalse(frappe.has_permission(doctype, "read", doc=technicals))
            self.assertFalse(frappe.has_permission(doctype, "read", doc=administrators))
            self.assertIsNotNone(find_file_by_url(members_archive))
            self.assertIsNone(find_file_by_url(technicals_archive))
            listed = frappe.get_list(doctype, pluck="name")
            self.assertIn(members, listed)
            self.assertNotIn(technicals, listed)
            self.assertNotIn(administrators, listed)

        with self.set_user(technical):
            self.assertTrue(frappe.has_permission(doctype, "read", doc=technicals))
            self.assertFalse(frappe.has_permission(doctype, "read", doc=administrators))
            listed = frappe.get_list(doctype, pluck="name")
            self.assertIn(technicals, listed)
            self.assertNotIn(administrators, listed)

        with self.set_user("Administrator"):
            listed = frappe.get_list(doctype, pluck="name")
            self.assertLessEqual({members, technicals, administrators}, set(listed))
