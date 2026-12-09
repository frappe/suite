from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.sheets.sync import rows
from suite.sheets.sync.systems import new_sync_setting, system_of
from suite.sheets.sync.tables import ensure_tables


class TestSystems(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        ensure_tables()

    def setting(self, value: str | None) -> str:
        with patch.dict(frappe.local.conf):
            frappe.local.conf.pop("sheets_new_sync", None)
            if value is not None:
                frappe.local.conf["sheets_new_sync"] = value
            return new_sync_setting()

    def add_sheet(self, node: str, state: str) -> None:
        frappe.db.sql(
            """INSERT INTO `__sheets_sync_doc`
            (`id`, `node`, `lineage`, `head_chain`, `apply_version`, `state`, `created`)
            VALUES (%s, %s, 'x', 'x', 1, %s, '2026-12-04')""",
            (node, node, state),
        )
        self.addCleanup(frappe.db.sql, "DELETE FROM `__sheets_sync_doc` WHERE `id` = %s", node)

    def test_a_site_puts_new_sheets_on_the_new_sync_unless_it_says_otherwise(self):
        self.assertEqual(
            [self.setting(value) for value in (None, "", "off", "test", "new", "yes")],
            ["new", "new", "off", "test", "new", "off"],
        )

    def test_a_sheet_is_on_the_new_sync_only_while_its_row_there_is_live(self):
        self.add_sheet("live-sheet", "live")
        self.add_sheet("half-moved-sheet", "moving")

        self.assertEqual(
            [system_of(node) for node in ("live-sheet", "half-moved-sheet", "other-sheet")],
            ["new", "old", "old"],
        )

    def test_every_sheet_is_on_todays_system_where_the_tables_are_missing(self):
        self.add_sheet("any-sheet", "live")
        missing = "__sheets_sync_doc_missing"
        self.assertNotIn(missing, frappe.db.get_tables(cached=False))

        with patch.object(rows, "DOC_TABLE", missing):
            self.assertEqual(system_of("any-sheet"), "old")
