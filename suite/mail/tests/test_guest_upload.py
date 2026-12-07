# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.core.doctype.system_settings.system_settings import clear_system_settings_cache
from frappe.tests import IntegrationTestCase

from suite.mail.api.mail import upload_file
from suite.mail.tests.fixtures import upload_request

SETTING = "allow_guests_to_upload_files"


class TestGuestUpload(IntegrationTestCase):
    """Mail's upload is open to visitors only when the site lets guests upload, which it does not by default."""

    def setUp(self):
        kept = frappe.db.get_single_value("System Settings", SETTING, cache=False)
        self.addCleanup(self._set_guest_uploads, kept)
        self._set_guest_uploads(0)

    def _set_guest_uploads(self, value):
        frappe.db.set_single_value("System Settings", SETTING, value)
        clear_system_settings_cache()
        frappe.local.system_settings = None

    def test_a_visitor_cannot_upload_while_the_site_does_not_let_guests_upload(self):
        field = frappe.get_meta("System Settings").get_field(SETTING)
        self.assertFalse(int(field.default or 0))

        before = frappe.db.count("File", {"file_name": "from-a-visitor.txt"})
        with self.set_user("Guest"), upload_request(b"hello", "from-a-visitor.txt"):
            self.assertRaises(frappe.PermissionError, upload_file)

        self.assertEqual(frappe.db.count("File", {"file_name": "from-a-visitor.txt"}), before)
