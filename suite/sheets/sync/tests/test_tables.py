from unittest.mock import patch

import frappe
from frappe.storage.gc import blob_reference_columns
from frappe.tests import IntegrationTestCase

from suite.sheets.content import turn_on
from suite.sheets.sync import tables
from suite.sheets.sync.tables import ensure_tables

NAMES = {
    "__sheets_sync_doc",
    "__sheets_sync_change",
    "__sheets_sync_session",
    "__sheets_sync_lines",
    "__sheets_sync_copy",
}
SCRATCH = {name: f"{name}_test" for name in NAMES}


def drop_tables() -> None:
    for name in SCRATCH.values():
        frappe.db.sql_ddl(f"DROP TABLE IF EXISTS `{name}`")


def existing() -> set[str]:
    return set(SCRATCH.values()) & set(frappe.db.get_tables(cached=False))


class TestSyncTables(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        drop_tables()
        self.addCleanup(drop_tables)
        scratch = {SCRATCH[name]: columns for name, columns in tables.COLUMNS.items()}
        self.enterContext(patch.dict(tables.COLUMNS, scratch, clear=True))
        self.enterContext(patch.object(tables, "CHANGE_TABLE", SCRATCH[tables.CHANGE_TABLE]))

    def test_turning_sheets_on_makes_the_tables_and_again_keeps_what_they_hold(self):
        self.assertEqual(existing(), set())

        turn_on()
        frappe.db.sql(
            f"INSERT INTO `{SCRATCH['__sheets_sync_session']}` (`doc_id`, `sid`, `browser`, `user`, `created`) VALUES ('d', 's', 1, 'u', '2026-12-04')"
        )
        turn_on()

        self.assertEqual(existing(), set(SCRATCH.values()))
        kept = frappe.db.sql(
            f"SELECT `doc_id`, `browser`, `last_seq`, `last_id` FROM `{SCRATCH['__sheets_sync_session']}`"
        )
        self.assertEqual([tuple(row) for row in kept], [("d", 1, 0, 0)])

    def test_a_change_table_made_before_the_agent_columns_gets_them_and_keeps_its_rows(self):
        frappe.db.sql_ddl(
            f"""CREATE TABLE `{SCRATCH["__sheets_sync_change"]}` (
                `doc_id` varchar(20) NOT NULL, `rev` bigint unsigned NOT NULL, `sid` char(32) NULL,
                `seq` bigint unsigned NULL, `user` varchar(140) NOT NULL, `created` datetime(6) NOT NULL,
                `chain` binary(32) NOT NULL, `labels` json NOT NULL, `gz` longblob NOT NULL,
                PRIMARY KEY (`doc_id`, `rev`), CONSTRAINT `session_seq` UNIQUE (`doc_id`, `sid`, `seq`)
            )"""
        )
        frappe.db.sql(
            f"""INSERT INTO `{SCRATCH["__sheets_sync_change"]}` (`doc_id`, `rev`, `user`, `created`, `chain`, `labels`, `gz`)
            VALUES ('d', 1, 'u', '2026-12-04', '', '{{}}', '')"""
        )

        ensure_tables()
        ensure_tables()

        kept = frappe.db.sql(
            f"SELECT `doc_id`, `rev`, `user`, `agent_via`, `agent_name` FROM `{SCRATCH['__sheets_sync_change']}`"
        )
        self.assertEqual([tuple(row) for row in kept], [("d", 1, "u", None, None)])

    def test_two_sessions_of_a_sheet_cannot_hold_one_browser_number(self):
        ensure_tables()
        insert = f"INSERT INTO `{SCRATCH['__sheets_sync_session']}` (`doc_id`, `sid`, `browser`, `user`, `created`) VALUES (%s, %s, 7, 'u', '2026-12-04')"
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
