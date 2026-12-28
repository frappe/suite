# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""The patches that move an existing site from the exchange imports to imports from another
account."""

import frappe
from frappe.tests import IntegrationTestCase

from suite.mail.patches import (
    add_provider_import_rate_limits,
    set_account_export_threads,
    set_provider_import_threads,
)

LIMITED = {
    "suite.mail.http.provider_imports.start_provider_import": 10,
    "suite.mail.http.provider_imports.resume_provider_import": 10,
    "suite.mail.http.provider_imports.open_provider_import_upload": 20,
    "suite.mail.http.provider_imports.upload_provider_import_chunk": 2000,
}


class TestProviderImportPatches(IntegrationTestCase):
    def setUp(self) -> None:
        self.addCleanup(frappe.db.rollback)

    def limits(self) -> dict[str, tuple]:
        fields = ["method_path", "limit", "seconds", "ip_based"]
        rows = frappe.get_all("Rate Limit", {"method_path": ["in", list(LIMITED)]}, fields)
        return {row.method_path: (row.limit, row.seconds, row.ip_based) for row in rows}

    def test_an_existing_site_gets_each_persons_import_limits_once(self) -> None:
        frappe.db.delete("Rate Limit", {"method_path": ["in", list(LIMITED)]})

        add_provider_import_rate_limits.execute()
        add_provider_import_rate_limits.execute()

        self.assertEqual(self.limits(), {path: (limit, 3600, 0) for path, limit in LIMITED.items()})
        self.assertEqual(frappe.db.count("Rate Limit", {"method_path": ["in", list(LIMITED)]}), 4)

    def test_an_existing_site_gets_the_default_threads_and_keeps_its_own(self) -> None:
        fields = list(set_provider_import_threads.FIELDS)
        frappe.db.delete("Singles", {"doctype": "Mail Settings", "field": ["in", fields]})

        set_provider_import_threads.execute()
        self.assertEqual(
            self.threads(), {"provider_import_read_threads": 4, "provider_import_write_threads": 16}
        )

        frappe.db.set_single_value("Mail Settings", "provider_import_write_threads", 7)
        set_provider_import_threads.execute()
        self.assertEqual(
            self.threads(), {"provider_import_read_threads": 4, "provider_import_write_threads": 7}
        )

    def test_an_existing_site_gets_the_default_export_threads_and_keeps_its_own(self) -> None:
        frappe.db.delete("Singles", {"doctype": "Mail Settings", "field": "account_export_read_threads"})

        set_account_export_threads.execute()
        self.assertEqual(frappe.db.get_single_value("Mail Settings", "account_export_read_threads"), 16)

        frappe.db.set_single_value("Mail Settings", "account_export_read_threads", 3)
        set_account_export_threads.execute()
        self.assertEqual(frappe.db.get_single_value("Mail Settings", "account_export_read_threads"), 3)

    def threads(self) -> dict[str, int]:
        return {
            field: frappe.db.get_single_value("Mail Settings", field)
            for field in set_provider_import_threads.FIELDS
        }
