# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.tests import IntegrationTestCase

from suite.mail.api.mail import upload_file
from suite.mail.tests.fixtures import upload_request


class TestGuestUpload(IntegrationTestCase):
    """Mail's upload is open to visitors only when the site lets guests upload, which it does not by default."""

    def test_a_visitor_cannot_upload_while_the_site_does_not_let_guests_upload(self):
        field = frappe.get_meta("System Settings").get_field("allow_guests_to_upload_files")
        self.assertFalse(int(field.default or 0))

        before = frappe.db.count("File", {"file_name": "from-a-visitor.txt"})
        with self.change_settings("System Settings", allow_guests_to_upload_files=0):
            with self.set_user("Guest"), upload_request(b"hello", "from-a-visitor.txt"):
                self.assertRaises(frappe.PermissionError, upload_file)

        self.assertEqual(frappe.db.count("File", {"file_name": "from-a-visitor.txt"}), before)
