# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""A Calendar Exchange's JSON Filter is checked when it is saved: a typo or a wrong shape must be
refused then, not surface later inside the export job."""

import json

import frappe
from frappe.tests import IntegrationTestCase


class TestCalendarExchangeJSON(IntegrationTestCase):
    def test_export_filter_must_be_a_json_object(self):
        doc = frappe.new_doc("Calendar Exchange", operation="Export", export_archive_type=".zip")

        doc.export_filter = '{"after": "2026-01-01T00:00:00Z"}'
        doc.validate_export()
        self.assertEqual(json.loads(doc.export_filter), {"after": "2026-01-01T00:00:00Z"})

        for export_filter in ("[]", "after=2026"):
            doc.export_filter = export_filter
            with self.subTest(export_filter=export_filter), self.assertRaises(frappe.ValidationError):
                doc.validate_export()
