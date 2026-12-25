# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""An export's JSON Filter is checked when it is saved: a typo or a wrong shape must be refused
then, not surface later inside the export job."""

import json

import frappe
from frappe.tests import IntegrationTestCase


class TestContactsExchangeJSON(IntegrationTestCase):
    def test_export_filter_must_be_a_json_object(self):
        doc = frappe.new_doc("Contacts Exchange", operation="Export", export_archive_type=".zip")

        doc.export_filter = '{"text": "ann"}'
        doc.validate_export()
        self.assertEqual(json.loads(doc.export_filter), {"text": "ann"})

        for export_filter in ('["ann"]', "text=ann"):
            doc.export_filter = export_filter
            with self.subTest(export_filter=export_filter), self.assertRaises(frappe.ValidationError):
                doc.validate_export()
