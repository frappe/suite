# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""The patches that move an existing site from the exchange imports to imports from another
account."""

import os

import frappe
from frappe.tests import IntegrationTestCase

from suite.mail.patches import (
    add_provider_import_rate_limits,
    end_exchange_imports,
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

    def threads(self) -> dict[str, int]:
        return {
            field: frappe.db.get_single_value("Mail Settings", field)
            for field in set_provider_import_threads.FIELDS
        }

    def test_exchange_imports_left_behind_are_ended_and_their_files_deleted(self) -> None:
        made = []
        for doctype in end_exchange_imports.EXCHANGES:
            for operation, status in (("Import", "Queued"), ("Import", "Completed"), ("Export", "Queued")):
                row = frappe.get_doc(
                    {"doctype": doctype, "operation": operation, "status": status, "user": "Administrator"}
                )
                row.name = f"exchange-patch-{doctype}-{operation}-{status}"
                row.db_insert()
                made.append((doctype, operation, status))
        attached = {}
        for doctype, operation, status in made:
            if status == "Completed":
                continue
            file = frappe.get_doc(
                {
                    "doctype": "File",
                    "file_name": f"exchange-patch-{operation.lower()}.zip",
                    "is_private": 1,
                    "content": f"{doctype} {operation}".encode(),
                    "attached_to_doctype": doctype,
                    "attached_to_name": f"exchange-patch-{doctype}-{operation}-{status}",
                }
            ).insert(ignore_permissions=True)
            attached[(doctype, operation)] = file.name
        self.addCleanup(
            lambda: [
                frappe.delete_doc("File", file, force=True, ignore_missing=True) for file in attached.values()
            ]
        )
        directories = [
            frappe.get_site_path(directory, "import", "left-behind")
            for directory in end_exchange_imports.EXCHANGES.values()
        ]
        exports = [
            frappe.get_site_path(directory, "export") for directory in end_exchange_imports.EXCHANGES.values()
        ]
        for directory in directories + exports:
            os.makedirs(directory, exist_ok=True)

        end_exchange_imports.execute()
        end_exchange_imports.execute()

        for doctype, operation, status in made:
            ended = "Cancelled" if (operation, status) == ("Import", "Queued") else status
            name = f"exchange-patch-{doctype}-{operation}-{status}"
            self.assertEqual(frappe.db.get_value(doctype, name, "status"), ended, name)
        for (doctype, operation), file in attached.items():
            self.assertEqual(bool(frappe.db.exists("File", file)), operation == "Export", doctype)
        self.assertFalse(
            [directory for directory in directories if os.path.exists(os.path.dirname(directory))]
        )
        self.assertTrue(all(os.path.isdir(directory) for directory in exports))
