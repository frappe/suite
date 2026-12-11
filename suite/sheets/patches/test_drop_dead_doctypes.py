import frappe
from frappe.tests import IntegrationTestCase

from suite import hooks
from suite.sheets.patches import drop_dead_doctypes
from suite.sheets.patches.drop_dead_doctypes import DEAD_DOCTYPES, DRIVE_MIGRATION_LAST_PATCH
from suite.sheets.tests.old_tables import drop_old_tables, make_old_tables


class TestDropDeadDoctypes(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        self.addCleanup(drop_old_tables)
        drop_old_tables()
        make_old_tables()

    def set_cleanup_log(self, rows: list[dict]) -> None:
        """Make the Patch Log hold exactly `rows` for Drive's Cleanup, and put the real ones back after."""
        kept = frappe.get_all(
            "Patch Log",
            filters={"patch": DRIVE_MIGRATION_LAST_PATCH},
            fields=["skipped"],
            order_by="creation",
        )
        self.addCleanup(self.put_back_cleanup_log, kept)
        frappe.db.delete("Patch Log", {"patch": DRIVE_MIGRATION_LAST_PATCH})
        for row in rows:
            frappe.get_doc({"doctype": "Patch Log", "patch": DRIVE_MIGRATION_LAST_PATCH, **row}).insert(
                ignore_permissions=True
            )

    def put_back_cleanup_log(self, kept: list[dict]) -> None:
        frappe.db.rollback()
        frappe.db.delete("Patch Log", {"patch": DRIVE_MIGRATION_LAST_PATCH})
        for row in kept:
            frappe.get_doc(
                {"doctype": "Patch Log", "patch": DRIVE_MIGRATION_LAST_PATCH, "skipped": row.skipped}
            ).insert(ignore_permissions=True)
        frappe.db.commit()

    def assert_old_tables_kept(self) -> None:
        for doctype in DEAD_DOCTYPES:
            with self.subTest(doctype=doctype):
                self.assertTrue(frappe.db.table_exists(doctype, cached=False))
                self.assertEqual(frappe.db.sql(f"SELECT `name` FROM `tab{doctype}`", pluck=True), ["old-row"])

    def test_the_app_declares_none_of_the_four_doctypes(self):
        for doctype in DEAD_DOCTYPES:
            with self.subTest(doctype=doctype):
                self.assertFalse(frappe.db.exists("DocType", doctype))
                self.assertNotIn(doctype, hooks.doc_events)
                self.assertNotIn(doctype, hooks.has_permission)
                self.assertNotIn(doctype, hooks.permission_query_conditions)

    def test_the_tables_go_once_the_drive_migration_has_run(self):
        self.set_cleanup_log([{"skipped": 0}])

        drop_dead_doctypes.execute()

        for doctype in DEAD_DOCTYPES:
            with self.subTest(doctype=doctype):
                self.assertFalse(frappe.db.table_exists(doctype, cached=False))

    def test_the_tables_stay_while_the_drive_migration_has_not_run(self):
        self.set_cleanup_log([])

        with self.assertRaises(drop_dead_doctypes.DriveMigrationPending):
            drop_dead_doctypes.execute()

        self.assert_old_tables_kept()

    def test_the_tables_stay_when_the_drive_migration_failed_and_was_skipped(self):
        self.set_cleanup_log([{"skipped": 1}])

        with self.assertRaises(drop_dead_doctypes.DriveMigrationPending):
            drop_dead_doctypes.execute()

        self.assert_old_tables_kept()
