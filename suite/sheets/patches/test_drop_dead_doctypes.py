from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite import hooks
from suite.sheets.patches import drop_dead_doctypes

DEAD = ("Sheet Op Log", "Sheet Collab State", "Sheet Seq", "Sheet Cell")


def make_old_tables() -> None:
    """The four tables as a site that ran the old Sheets code still has them, with one row each."""
    for doctype in DEAD:
        frappe.db.sql_ddl(
            f"CREATE TABLE IF NOT EXISTS `tab{doctype}` (`name` varchar(140) PRIMARY KEY, `sheet` varchar(140))"
        )
        frappe.db.sql(f"INSERT INTO `tab{doctype}` (`name`, `sheet`) VALUES ('old-row', 'old-sheet')")


def drop_old_tables() -> None:
    for doctype in DEAD:
        frappe.db.sql_ddl(f"DROP TABLE IF EXISTS `tab{doctype}`")


class TestDropDeadDoctypes(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        self.addCleanup(drop_old_tables)
        drop_old_tables()
        make_old_tables()

    def test_the_app_declares_none_of_the_four_doctypes(self):
        for doctype in DEAD:
            with self.subTest(doctype=doctype):
                self.assertFalse(frappe.db.exists("DocType", doctype))
                self.assertNotIn(doctype, hooks.doc_events)
                self.assertNotIn(doctype, hooks.has_permission)
                self.assertNotIn(doctype, hooks.permission_query_conditions)

    def test_the_tables_go_once_the_drive_migration_has_run(self):
        drop_dead_doctypes.execute()

        for doctype in DEAD:
            with self.subTest(doctype=doctype):
                self.assertFalse(frappe.db.table_exists(doctype, cached=False))

    def test_the_tables_stay_while_the_drive_migration_still_has_to_read_them(self):
        with patch.object(drop_dead_doctypes, "drive_migration_done", return_value=False):
            with self.assertRaises(drop_dead_doctypes.DriveMigrationPending):
                drop_dead_doctypes.execute()

        for doctype in DEAD:
            with self.subTest(doctype=doctype):
                self.assertTrue(frappe.db.table_exists(doctype, cached=False))
                self.assertEqual(frappe.db.sql(f"SELECT `name` FROM `tab{doctype}`", pluck=True), ["old-row"])

    def test_the_drive_migration_counts_as_done_on_a_site_whose_patch_log_has_its_cleanup(self):
        self.assertTrue(frappe.db.exists("Patch Log", {"patch": "suite.drive.patches.cleanup"}))
        self.assertTrue(drop_dead_doctypes.drive_migration_done())
