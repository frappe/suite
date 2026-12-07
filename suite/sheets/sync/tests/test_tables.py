import frappe
from frappe.storage.gc import blob_reference_columns
from frappe.tests import IntegrationTestCase

from suite.sheets.content import turn_on
from suite.sheets.sync.tables import ensure_tables

NAMES = {
    "__sheets_sync_doc",
    "__sheets_sync_change",
    "__sheets_sync_session",
    "__sheets_sync_lines",
    "__sheets_sync_copy",
}


def drop_tables() -> None:
    for name in NAMES:
        frappe.db.sql_ddl(f"DROP TABLE IF EXISTS `{name}`")


def existing() -> set[str]:
    return NAMES & set(frappe.db.get_tables(cached=False))


class TestSyncTables(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        drop_tables()
        self.addCleanup(ensure_tables)
        self.addCleanup(drop_tables)

    def test_turning_sheets_on_makes_the_tables_and_again_keeps_what_they_hold(self):
        self.assertEqual(existing(), set())

        turn_on()
        frappe.db.sql(
            "INSERT INTO `__sheets_sync_session` (`doc_id`, `sid`, `browser`, `user`, `created`) VALUES ('d', 's', 1, 'u', '2026-12-04')"
        )
        turn_on()

        self.assertEqual(existing(), NAMES)
        kept = frappe.db.sql("SELECT `doc_id`, `browser`, `last_seq`, `last_id` FROM `__sheets_sync_session`")
        self.assertEqual([tuple(row) for row in kept], [("d", 1, 0, 0)])

    def test_two_sessions_of_a_sheet_cannot_hold_one_browser_number(self):
        ensure_tables()
        insert = "INSERT INTO `__sheets_sync_session` (`doc_id`, `sid`, `browser`, `user`, `created`) VALUES (%s, %s, 7, 'u', '2026-12-04')"
        frappe.db.sql(insert, ("one", "a"))
        frappe.db.sql(insert, ("two", "a"))

        with self.assertRaises(Exception) as refused:
            frappe.db.sql(insert, ("one", "b"))

        self.assertTrue(frappe.db.is_duplicate_entry(refused.exception))

    def test_the_storage_cleanup_counts_a_fast_copys_file_as_in_use(self):
        self.assertIn(
            ("Sheet Fast Copy", "blob"),
            {(row["doctype"], row["fieldname"]) for row in blob_reference_columns()},
        )
