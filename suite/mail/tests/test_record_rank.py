# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.core.doctype.file.utils import find_file_by_url
from frappe.tests import IntegrationTestCase

from suite.mail.doctype.user_settings.test_user_settings import make_user

EXCHANGE_DOCTYPES = ("Mail Exchange", "Contacts Exchange", "Calendar Exchange")
USER_DOCTYPES = (*EXCHANGE_DOCTYPES, "Mail Signature", "User Settings", "User Account")


def insert(doctype: str, **fields) -> str:
    doc = frappe.new_doc(doctype)
    doc.update({"name": frappe.generate_hash(), **fields})
    doc.db_insert()
    return doc.name


def user_record(doctype: str, user: str) -> str:
    if doctype == "User Settings":
        return frappe.db.get_value(doctype, {"user": user}) or insert(doctype, user=user)
    return insert(doctype, user=user, operation="Export")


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


class RecordRank(IntegrationTestCase):
    def setUp(self):
        self.admin = make_user("admin", "Suite Admin")
        self.member = make_user("member")
        self.technical = make_user("technical", "System Manager")

    def test_a_user_sees_records_of_their_rank_and_below_only(self):
        for doctype in USER_DOCTYPES:
            with self.subTest(doctype=doctype):
                self.assert_ranked(
                    doctype,
                    user_record(doctype, self.member),
                    user_record(doctype, self.technical),
                    user_record(doctype, "Administrator"),
                )

    def test_an_exchange_archive_follows_its_exchange(self):
        for doctype in EXCHANGE_DOCTYPES:
            with self.subTest(doctype=doctype):
                members = attach_archive(doctype, user_record(doctype, self.member))
                technicals = attach_archive(doctype, user_record(doctype, self.technical))
                with self.set_user(self.admin):
                    self.assertIsNotNone(find_file_by_url(members))
                    self.assertIsNone(find_file_by_url(technicals))

    def assert_ranked(self, doctype: str, members: str, technicals: str, administrators: str) -> None:
        with self.acting_as(self.admin):
            self.assertTrue(frappe.has_permission(doctype, "read", doc=members))
            self.assertFalse(frappe.has_permission(doctype, "read", doc=technicals))
            self.assertFalse(frappe.has_permission(doctype, "read", doc=administrators))
            listed = set(frappe.get_list(doctype, pluck="name"))
            self.assertIn(members, listed)
            self.assertNotIn(technicals, listed)
            self.assertNotIn(administrators, listed)

        with self.acting_as(self.technical):
            self.assertTrue(frappe.has_permission(doctype, "read", doc=technicals))
            self.assertTrue(frappe.has_permission(doctype, "read", doc=members))
            self.assertFalse(frappe.has_permission(doctype, "read", doc=administrators))
            listed = set(frappe.get_list(doctype, pluck="name"))
            self.assertLessEqual({members, technicals}, listed)
            self.assertNotIn(administrators, listed)

        with self.acting_as("Administrator"):
            listed = set(frappe.get_list(doctype, pluck="name"))
            self.assertLessEqual({members, technicals, administrators}, listed)

    def acting_as(self, user: str):
        frappe.local.request_cache.clear()
        return self.set_user(user)
