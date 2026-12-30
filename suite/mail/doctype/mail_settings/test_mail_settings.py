# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase, UnitTestCase

from suite.mail.doctype.sieve_script import sieve_script

EXTRA_TEST_RECORD_DEPENDENCIES = []
IGNORE_TEST_RECORD_DEPENDENCIES = []


class UnitTestMailSettings(UnitTestCase):
    """
    Unit tests for MailSettings.
    Use this class for testing individual functions and methods.
    """

    pass


class IntegrationTestMailSettings(IntegrationTestCase):
    """
    Integration tests for MailSettings.
    Use this class for testing interactions between multiple components.
    """

    def test_imports_and_exports_must_use_at_least_one_worker(self):
        for field, label in (
            ("account_import_read_threads", "Account Import Read Threads"),
            ("account_import_write_threads", "Account Import Write Threads"),
            ("account_export_read_threads", "Account Export Read Threads"),
        ):
            with self.subTest(field=field):
                settings = frappe.get_doc("Mail Settings")
                settings.set(field, 0)
                with self.assertRaisesRegex(frappe.ValidationError, f"{label} must be at least 1"):
                    settings.save()

    def test_an_oauth_client_saved_on_a_site_with_no_https_address_says_so(self):
        """Providers send people back to the site's address from its config, and take only https."""

        callback = "/api/method/suite.mail.http.account_imports.finish_account_import_sign_in"
        self.addCleanup(frappe.clear_document_cache, "Mail Settings")
        for address, is_warned in (
            ("http://suite.example.test", True),
            ("https://suite.example.test", False),
        ):
            with self.subTest(address=address), patch.dict(frappe.local.conf, {"host_name": address}):
                settings = frappe.get_doc("Mail Settings")
                settings.set("account_import_oauth_clients", [{"provider": "Gmail", "client_id": "a-client"}])
                frappe.clear_messages()
                settings.save()
                said = " ".join(message["message"] for message in frappe.get_message_log())
                self.assertEqual(f"{address}{callback}" in said, is_warned, said)
                frappe.db.rollback()

    def test_turning_classification_on_or_off_rebuilds_every_automation_script(self):
        """The automation Sieve script marks mail with its category only while mail is classified,
        and each account keeps its stored script until something rebuilds it."""

        frappe.get_doc({"doctype": "JMAP Account", "name": "category-rebuild"}).db_insert()

        settings = frappe.get_doc("Mail Settings")
        settings.enable_email_classification = 0 if settings.enable_email_classification else 1
        with patch.object(sieve_script, "enqueue_job") as enqueue_job:
            settings.save()
        self.assertIn(
            "category-rebuild", [a for call in enqueue_job.call_args_list for a in call.kwargs["accounts"]]
        )

        with patch.object(sieve_script, "enqueue_job") as enqueue_job:
            frappe.get_doc("Mail Settings").save()
        enqueue_job.assert_not_called()
