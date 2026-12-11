from unittest.mock import patch

import frappe
from frappe.installer import update_site_config

from suite.sheets.content import agent
from suite.sheets.http import routes
from suite.sheets.http.tests import test_spreadsheet_writes
from suite.sheets.sync import copy_jobs, fast_copies, rows
from suite.sheets.sync import node as node_child
from suite.sheets.sync.tests.support import OpenSheet, typed


class TestSyncedWrites(OpenSheet, test_spreadsheet_writes.TestSpreadsheetWrites):
    """The same calls on spreadsheets on the new sync. Those set to None read or write today's log themselves."""

    test_a_cell_under_a_merge_or_protected_is_named_and_left = None
    test_a_new_spreadsheet_holds_the_sheets_in_order = None
    test_a_tab_edits_what_an_agent_wrote_and_its_edit_stays = None
    test_a_values_read_whose_child_exits_is_refused_and_a_busy_or_unreadable_one_is_not = None
    test_an_unconverted_spreadsheet_reads_busy_refuses_writes_and_asks_for_its_conversion = None
    test_row_heights_size_their_rows_and_sent_again_answer_the_same_rev = None
    test_rows_added_while_other_rows_land_wait_for_them = None
    test_the_readable_copy_follows_an_agent_write = None
    test_writes_inside_a_minute_of_the_copy_leave_it_owed_to_the_sweep = None

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        update_site_config("sheets_new_sync", "new")
        cls.addClassCleanup(update_site_config, "sheets_new_sync", "None")

    def setUp(self):
        super().setUp()
        self.enterContext(patch.dict(frappe.local.conf, sheets_new_sync="new"))

    def cells(self, node: str) -> dict[str, dict[str, str]]:
        return {
            sheet["name"]: {
                f"{chr(65 + col)}{row + 1}": text
                for row, texts in enumerate(sheet["rows"])
                for col, text in enumerate(texts)
                if text
            }
            for sheet in agent.read(node)["sheets"]
        }

    def head(self, node: str) -> int:
        return int(rows.find_doc(node).head_rev)

    def open_in_a_tab(self, node: str) -> None:
        self.doc_id = rows.find_doc(node).id
        self.start_session()

    def put(self, kind: str, value: dict) -> dict:
        step = {"op": "put", "sheet": "0.1", "type": kind, "id": f"{self.session}.{self.seq + 1}"}
        return {**step, "value": value, "before": None}

    def test_a_read_has_what_a_tab_saved_a_moment_ago(self):
        node = self.create([{"name": "Data", "rows": [[2, "=A1*3"]]}])
        self.open_in_a_tab(node)
        self.save(typed(A1="7"))

        self.assertEqual(routes.spreadsheet_read(node)["sheets"][0]["rows"], [["7", "=A1*3"]])
        self.assertEqual(routes.spreadsheet_values(node)["sheets"][0]["rows"], [["7", "21"]])

        self.save(typed(A3="=SEQUENCE(2)"), typed(B3="=SUM(Later!A1:A2)"))
        agent.add_sheet(node, "Later", [[4], [5]])
        shown = routes.spreadsheet_values(node)["sheets"]
        self.assertEqual(shown[0]["rows"], [["7", "21"], [], ["1", "9"], ["2"]])

    def test_a_big_sheet_is_read_from_its_fast_file_with_the_changes_after_it(self):
        self.enterContext(patch.dict(frappe.local.conf, {"storage_v2": 1}))
        node = self.create([{"name": "Data", "rows": [["first"]]}])
        self.open_in_a_tab(node)
        self.save(
            {
                "op": "set",
                "sheet": "0.1",
                "cells": [[f"0.{row}", "0.1", str(row), None, None] for row in range(1, 20_001)],
            }
        )
        copy_jobs.make_copy(self.doc_id)
        self.save(typed(B1="=A2*2"))
        fast = fast_copies.load(self.doc_id, int(self.doc.copy_rev))
        ask = node_child.ask
        sent = []

        def ask_and_keep(header: dict, parts: list[bytes], *args) -> dict:
            sent.append((header["agent"].get("fast"), parts[-1]))
            return ask(header, parts, *args)

        with patch.object(node_child, "ask", ask_and_keep):
            typed_rows = routes.spreadsheet_read(node)["sheets"][0]["rows"]
            shown_rows = routes.spreadsheet_values(node)["sheets"][0]["rows"]
            routes.spreadsheet_cells_write(node, "Data", "C2", [["=B1+1"]])

        self.assertIsNotNone(fast)
        self.assertEqual(sent, [(True, fast), (True, fast), (True, fast)])
        self.assertEqual(self.cells(node)["Data"]["C2"], "=B1+1")
        self.assertEqual(
            (typed_rows[0], typed_rows[19_999], len(typed_rows)), (["1", "=A2*2"], ["20000"], 20_000)
        )
        self.assertEqual((shown_rows[0], shown_rows[19_999]), (["1", "4"], ["20000"]))

    def test_plain_text_written_over_a_link_is_saved_without_the_link(self):
        node = self.create([{"name": "Data", "rows": [["https://example.com"]]}])
        self.open_in_a_tab(node)

        routes.spreadsheet_cells_write(node, "Data", "A1", [["plain text"]])

        formats = [op for op in self.open()["changes"][-1]["change"]["ops"] if op["op"] == "format"]
        self.assertEqual(self.cells(node)["Data"]["A1"], "plain text")
        self.assertEqual([op.get("unset") for op in formats], [["hyperlink"]])

    def test_a_write_follows_the_rows_that_a_tab_adds_meanwhile(self):
        node = self.create([{"name": "Data", "rows": [["a"], ["b"]]}])
        self.open_in_a_tab(node)
        ask = node_child.ask
        added = []

        def ask_while_a_tab_adds_a_row(*args):
            answer = ask(*args)
            if not added:
                insert = {"op": "insert", "sheet": "0.1", "axis": "row", "ids": [self.session, 1, 1]}
                added.append(self.save({**insert, "before": "0.1"}))

            return answer

        with patch.object(node_child, "ask", ask_while_a_tab_adds_a_row):
            routes.spreadsheet_cells_write(node, "Data", "B1", [["=A2"]])

        self.assertEqual(routes.spreadsheet_read(node)["sheets"][0]["rows"], [["", "=A2"], ["a"], ["b"]])

    def test_merged_and_protected_cells_are_named_and_left_and_heights_are_set(self):
        node = self.create([{"name": "Data", "rows": [["a"]]}])
        self.open_in_a_tab(node)
        self.save(self.put("merge", {"range": ["0.2", "0.1", "0.3", "0.2"]}))
        self.save(self.put("protectedRange", {"range": ["0.5", "0.1", "0.5", "0.1"]}))

        for start, refused in (
            ("B2", "B2 on Data is under a merged cell"),
            ("A5", "A5 on Data is protected"),
        ):
            with self.subTest(start), self.assertRaisesRegex(agent.SheetsRefused, refused):
                routes.spreadsheet_cells_write(node, "Data", start, [["x"]])

        rev = agent.set_row_heights(node, "Data", 2, [40, None, 50])
        self.assertEqual(agent.set_row_heights(node, "Data", 2, [40, None, 50]), rev)
