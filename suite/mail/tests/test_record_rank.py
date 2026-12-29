# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.tests import IntegrationTestCase

from suite.mail.doctype.user_settings.test_user_settings import make_user

USER_DOCTYPES = ("Mail Signature", "User Settings", "User Account")
TRANSFER_DOCTYPES = ("Account Import", "Account Export")
ACCOUNT_DOCTYPES = (
    "JMAP Account",
    "Mailbox Settings",
    "Screened Email Address",
    "Mail Sync History",
    "Vacation Response",
)


def insert(doctype: str, **fields) -> str:
    doc = frappe.new_doc(doctype)
    doc.update({"name": frappe.generate_hash(), **fields})
    doc.db_insert()
    return doc.name


def user_record(doctype: str, user: str) -> str:
    if doctype == "User Settings":
        return frappe.db.get_value(doctype, {"user": user}) or insert(doctype, user=user)
    return insert(doctype, user=user, operation="Export")


def account_of(user: str, personal: bool = True) -> str:
    name = frappe.generate_hash()
    frappe.new_doc("JMAP Account").update(
        {"name": name, "account_id": name, "_name": name, "is_personal": int(personal)}
    ).db_insert()
    hold(user, name)
    if personal:
        frappe.db.set_value("User Settings", {"user": user}, "username", name)
    return name


def hold(user: str, account: str) -> None:
    insert("User Account", user=user, account=account, user_settings=user_record("User Settings", user))


def account_record(doctype: str, account: str) -> str:
    if doctype == "JMAP Account":
        return account
    fields = {"account": account, "email": "someone@example.test", "mailbox_id": "inbox"}
    return insert(doctype, **({"name": account} if doctype == "Vacation Response" else {}), **fields)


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
                    suite_admin_members_readable=doctype != "User Settings",
                    suite_admin_members_listed=doctype != "User Settings",
                )

    def test_a_system_manager_reaches_no_import_or_export_of_someone_who_outranks_them(self):
        for doctype in TRANSFER_DOCTYPES:
            with self.subTest(doctype=doctype):
                members = insert(doctype, user=self.member, status="Completed")
                technicals = insert(doctype, user=self.technical, status="Completed")
                administrators = insert(doctype, user="Administrator", status="Completed")

                with self.acting_as(self.technical):
                    self.assertTrue(frappe.has_permission(doctype, "read", doc=members))
                    self.assertTrue(frappe.has_permission(doctype, "read", doc=technicals))
                    self.assertFalse(frappe.has_permission(doctype, "read", doc=administrators))
                    for_administrator = frappe.new_doc(doctype).update({"user": "Administrator"})
                    self.assertFalse(frappe.has_permission(doctype, "create", doc=for_administrator))
                    listed = set(frappe.get_list(doctype, pluck="name"))
                    self.assertLessEqual({members, technicals}, listed)
                    self.assertNotIn(administrators, listed)

                with self.acting_as("Administrator"):
                    self.assertTrue(frappe.has_permission(doctype, "read", doc=administrators))

    def test_a_user_sees_account_records_of_their_rank_and_below_only(self):
        members = account_of(self.member)
        technicals = account_of(self.technical)
        administrators = account_of("Administrator")
        team = account_of(self.technical, personal=False)
        hold(self.technical, members)

        for doctype in ACCOUNT_DOCTYPES:
            with self.subTest(doctype=doctype):
                also_open = [account_record(doctype, team)]
                if doctype == "Screened Email Address":
                    also_open.append(insert(doctype, email="everyone@example.test", action="Spam"))
                self.assert_ranked(
                    doctype,
                    account_record(doctype, members),
                    account_record(doctype, technicals),
                    account_record(doctype, administrators),
                    also_open=also_open,
                    members_readable=doctype != "Vacation Response",
                )

    def test_a_share_opens_an_outranked_account_as_it_does_for_a_member(self):
        shared = account_of(self.technical)
        hold(self.admin, shared)
        hold(self.member, shared)

        for doctype in ACCOUNT_DOCTYPES:
            with self.subTest(doctype=doctype):
                record = account_record(doctype, shared)
                for user, opens in (
                    (self.member, doctype == "JMAP Account"),
                    (self.admin, doctype in {"JMAP Account", "Mail Sync History"}),
                ):
                    with self.acting_as(user):
                        self.assertEqual(frappe.has_permission(doctype, "read", doc=record), opens)
                        if frappe.has_permission(doctype, "read"):
                            self.assertEqual(record in frappe.get_list(doctype, pluck="name"), opens)

    def assert_ranked(
        self,
        doctype: str,
        members: str,
        technicals: str,
        administrators: str,
        also_open: list[str] | None = None,
        members_readable: bool = True,
        suite_admin_members_readable: bool | None = None,
        suite_admin_members_listed: bool = True,
    ) -> None:
        open_to_admin = {members, *(also_open or [])}
        admin_members_readable = (
            members_readable if suite_admin_members_readable is None else suite_admin_members_readable
        )

        with self.acting_as(self.admin):
            for name in open_to_admin:
                self.assertEqual(frappe.has_permission(doctype, "read", doc=name), admin_members_readable)
            self.assertFalse(frappe.has_permission(doctype, "read", doc=technicals))
            self.assertFalse(frappe.has_permission(doctype, "read", doc=administrators))
            listed = set(frappe.get_list(doctype, pluck="name"))
            if suite_admin_members_listed:
                self.assertLessEqual(open_to_admin, listed)
            else:
                self.assertFalse(open_to_admin & listed)
            self.assertNotIn(technicals, listed)
            self.assertNotIn(administrators, listed)

        with self.acting_as(self.technical):
            self.assertTrue(frappe.has_permission(doctype, "read", doc=technicals))
            self.assertEqual(frappe.has_permission(doctype, "read", doc=members), members_readable)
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
