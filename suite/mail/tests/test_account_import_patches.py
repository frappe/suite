# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""The patches that move an existing site from the exchange imports to imports from another
account."""

import os
import shutil

import frappe
from frappe.tests import IntegrationTestCase

from suite.mail.patches import (
    add_account_import_rate_limits,
    add_account_import_sign_in,
    rename_to_account_import,
    set_account_export_threads,
    set_account_import_threads,
)

LIMITED = {
    "suite.mail.http.account_imports.start_account_import": 10,
    "suite.mail.http.account_imports.resume_account_import": 10,
    "suite.mail.http.account_imports.open_account_import_upload": 20,
    "suite.mail.http.account_imports.upload_account_import_chunk": 2000,
}
SIGN_IN = "suite.mail.http.account_imports.begin_account_import_sign_in"


class TestAccountImportPatches(IntegrationTestCase):
    def setUp(self) -> None:
        self.addCleanup(frappe.db.rollback)

    def limits(self) -> dict[str, tuple]:
        fields = ["method_path", "limit", "seconds", "ip_based"]
        rows = frappe.get_all("Rate Limit", {"method_path": ["in", list(LIMITED)]}, fields)
        return {row.method_path: (row.limit, row.seconds, row.ip_based) for row in rows}

    def test_an_existing_site_gets_each_persons_import_limits_once(self) -> None:
        frappe.db.delete("Rate Limit", {"method_path": ["in", list(LIMITED)]})

        add_account_import_rate_limits.execute()
        add_account_import_rate_limits.execute()

        self.assertEqual(self.limits(), {path: (limit, 3600, 0) for path, limit in LIMITED.items()})
        self.assertEqual(frappe.db.count("Rate Limit", {"method_path": ["in", list(LIMITED)]}), 4)

    def test_an_existing_site_gets_the_sign_in_limit_and_its_imports_sign_in_with_a_password(self) -> None:
        frappe.db.delete("Rate Limit", {"method_path": SIGN_IN})
        made = {"doctype": "Account Import", "source": "IMAP", "provider": "Gmail", "status": "Completed"}
        for name, authentication in (("made-before", None), ("made-since", "Access Token")):
            frappe.get_doc({**made, "name": name}).db_insert()
            changed = {"authentication": authentication, "modified": "2026-11-01 09:00:00"}
            frappe.db.set_value("Account Import", name, changed, update_modified=False)

        add_account_import_sign_in.execute()
        add_account_import_sign_in.execute()

        limits = frappe.get_all("Rate Limit", {"method_path": SIGN_IN}, ["limit", "seconds", "ip_based"])
        self.assertEqual([tuple(limit.values()) for limit in limits], [(10, 3600, 0)])
        signs_in_with = [
            frappe.db.get_value("Account Import", name, "authentication")
            for name in ("made-before", "made-since")
        ]
        self.assertEqual(signs_in_with, ["Password", "Access Token"])
        self.assertEqual(
            str(frappe.db.get_value("Account Import", "made-before", "modified")),
            "2026-11-01 09:00:00",
            "retry and expiry go by when an import last changed",
        )

    def test_an_existing_site_gets_the_default_threads_and_keeps_its_own(self) -> None:
        fields = list(set_account_import_threads.FIELDS)
        frappe.db.delete("Singles", {"doctype": "Mail Settings", "field": ["in", fields]})

        set_account_import_threads.execute()
        self.assertEqual(
            self.threads(), {"account_import_read_threads": 4, "account_import_write_threads": 16}
        )

        frappe.db.set_single_value("Mail Settings", "account_import_write_threads", 7)
        set_account_import_threads.execute()
        self.assertEqual(
            self.threads(), {"account_import_read_threads": 4, "account_import_write_threads": 7}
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
            for field in set_account_import_threads.FIELDS
        }

    def test_a_site_from_before_the_rename_keeps_its_imports_passwords_limits_and_files(self) -> None:
        frappe.db.sql(
            "INSERT INTO `__Auth` (doctype, name, fieldname, password, encrypted) "
            "VALUES ('Provider Import', 'renamed-import', 'password', 'secret', 1)"
        )
        frappe.db.delete("Singles", {"doctype": "Mail Settings", "field": "account_import_write_threads"})
        frappe.db.sql(
            "INSERT INTO `tabSingles` (doctype, field, value) "
            "VALUES ('Mail Settings', 'provider_import_write_threads', '9')"
        )
        start = "suite.mail.http.account_imports.start_account_import"
        frappe.db.delete("Rate Limit", {"method_path": start})
        old_limit = frappe.new_doc("Rate Limit")
        old_limit.update({"name": frappe.generate_hash(), "limit": 10, "seconds": 3600})
        old_limit.method_path = "suite.mail.http.provider_imports.start_provider_import"
        old_limit.db_insert()
        held = frappe.get_site_path("private", "provider_imports", "renamed-import")
        os.makedirs(held)
        self.addCleanup(
            shutil.rmtree, frappe.get_site_path("private", "account_imports", "renamed-import"), True
        )
        with open(os.path.join(held, "archive.sqlite"), "w") as archive:
            archive.write("archive")

        for step in (
            rename_to_account_import.move_passwords,
            rename_to_account_import.rename_settings,
            rename_to_account_import.rename_rate_limits,
            rename_to_account_import.move_holdings,
        ):
            step()

        moved_password = frappe.db.sql("SELECT doctype FROM `__Auth` WHERE name = 'renamed-import'")
        self.assertEqual(moved_password, (("Account Import",),))
        self.assertEqual(frappe.db.get_single_value("Mail Settings", "account_import_write_threads"), 9)
        self.assertEqual(frappe.db.get_value("Rate Limit", old_limit.name, "method_path"), start)
        moved = frappe.get_site_path("private", "account_imports", "renamed-import", "archive.sqlite")
        self.assertTrue(os.path.exists(moved))
        self.assertFalse(os.path.exists(frappe.get_site_path("private", "provider_imports")))
