# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils.password import get_decrypted_password, set_encrypted_password

from suite.mail.patches.move_mailroom_connection_to_mail_settings import (
    FIELDS,
    SECRET,
    contract,
    execute,
    expand,
)

CONNECTION = {
    "mailroom_url": "https://mailroom.example.test",
    "mail_tenant": "mt-acme",
    "mail_tenant_secret": "*" * 11,
    "mail_connection_source": "acme at https://cloud.example.test",
}


class TestMoveMailroomConnectionToMailSettings(IntegrationTestCase):
    def setUp(self) -> None:
        super().setUp()
        for doctype in ("Suite Settings", "Mail Settings"):
            frappe.db.delete("Singles", {"doctype": doctype, "field": ("in", FIELDS)})
            frappe.db.delete("__Auth", {"doctype": doctype, "fieldname": SECRET})

    def test_the_connection_keeps_working_from_mail_settings(self) -> None:
        frappe.db.set_single_value("Suite Settings", CONNECTION, update_modified=False)
        set_encrypted_password("Suite Settings", "Suite Settings", "mail-secret", SECRET)

        execute()

        settings = frappe.get_doc("Mail Settings")
        self.assertEqual(
            {field: settings.get(field) for field in FIELDS if field != SECRET},
            {field: value for field, value in CONNECTION.items() if field != SECRET},
        )
        self.assertEqual(settings.get_password(SECRET), "mail-secret")
        self.assertFalse(frappe.db.exists("Singles", {"doctype": "Suite Settings", "field": ("in", FIELDS)}))
        self.assertFalse(frappe.db.exists("__Auth", {"doctype": "Suite Settings", "fieldname": SECRET}))

    def test_a_site_without_a_connection_gets_none(self) -> None:
        execute()

        self.assertFalse(frappe.db.get_single_value("Mail Settings", "mail_tenant"))

    def test_an_online_update_leaves_both_releases_a_working_connection(self) -> None:
        frappe.db.set_single_value("Suite Settings", CONNECTION, update_modified=False)
        set_encrypted_password("Suite Settings", "Suite Settings", "mail-secret", SECRET)

        expand()
        expand()

        for doctype in ("Suite Settings", "Mail Settings"):
            self.assertEqual(get_decrypted_password(doctype, doctype, SECRET), "mail-secret")
            self.assertEqual(frappe.db.count("Singles", {"doctype": doctype, "field": ("in", FIELDS)}), 4)

        contract()

        self.assertEqual(frappe.get_doc("Mail Settings").get_password(SECRET), "mail-secret")
        self.assertFalse(frappe.db.exists("Singles", {"doctype": "Suite Settings", "field": ("in", FIELDS)}))
        self.assertFalse(frappe.db.exists("__Auth", {"doctype": "Suite Settings", "fieldname": SECRET}))
