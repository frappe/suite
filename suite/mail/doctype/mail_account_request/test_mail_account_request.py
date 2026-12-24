# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.mail.doctype.user_settings.test_user_settings import make_user

EXTRA_TEST_RECORD_DEPENDENCIES = []
IGNORE_TEST_RECORD_DEPENDENCIES = []


class IntegrationTestMailAccountRequest(IntegrationTestCase):
    def test_a_suite_admin_cannot_point_a_request_at_an_existing_user(self):
        """Completing the request would replace that user's backup email and password."""
        admin = make_user("admin", "Suite Admin")
        technical = make_user("technical", "System Manager")
        self.enterContext(
            patch("suite.mail.doctype.mail_account_request.mail_account_request.mailroom.is_configured")
        )

        def request(**fields):
            return frappe.get_doc(
                doctype="Mail Account Request",
                account=f"new-{frappe.generate_hash(length=6)}@example.test",
                backup_email="attacker@backup.test",
                send_invite=0,
                **fields,
            )

        with self.set_user(admin):
            self.assertRaises(frappe.PermissionError, request(suite_user=technical).insert)
            created = request().insert()
            created.suite_user = technical
            self.assertRaises(frappe.PermissionError, created.save)
