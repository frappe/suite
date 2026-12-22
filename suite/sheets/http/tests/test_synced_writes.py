import subprocess
from unittest.mock import patch

import frappe
from frappe.installer import update_site_config
from frappe.utils.synchronization import filelock

from suite.sheets.content import agent
from suite.sheets.http import routes
from suite.sheets.http.tests import test_spreadsheet_writes
from suite.sheets.sync import agent as sync_agent
from suite.sheets.sync import copies, copy_jobs, fast_copies, places, rows
from suite.sheets.sync import node as node_child
from suite.sheets.sync.tables import CHANGE_TABLE, SESSION_TABLE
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
    test_new_fields_are_refused_by_their_code_on_a_spreadsheet_on_todays_log = None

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

    def read_rev(self, node: str) -> dict:
        return {"rev": self.head(node)}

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

    def insert_row_at_top(self) -> None:
        insert = {"op": "insert", "sheet": "0.1", "axis": "row", "ids": [self.session, 1, 1], "before": "0.1"}
        self.assertIn("rev", self.save(insert))

    def test_a_write_from_its_read_lands_on_the_row_it_read_after_a_row_is_inserted_above(self):
        node = self.create([{"name": "Data", "rows": [["a"], ["b"]]}])
        self.open_in_a_tab(node)
        read = routes.spreadsheet_read(node)
        self.insert_row_at_top()

        routes.spreadsheet_cells_write(node, "Data", "B2", [["next to b"]], base_rev=read["rev"])

        self.assertEqual(self.cells(node)["Data"], {"A2": "a", "A3": "b", "B3": "next to b"})
        self.assertEqual(routes.spreadsheet_values(node)["rev"], self.head(node))

    def test_a_write_whose_row_was_deleted_since_its_read_is_refused_and_writes_nothing(self):
        node = self.create([{"name": "Data", "rows": [["a"], ["b"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_read(node)["rev"]
        self.assertIn("rev", self.save({"op": "delete", "sheet": "0.1", "axis": "row", "ids": [[0, 2, 1]]}))
        head = self.head(node)

        with self.assertRaisesRegex(agent.WriteRefused, "^GONE: A2 on Data was deleted"):
            routes.spreadsheet_cells_write(node, "Data", "A1", [["x"], ["y"]], base_rev=rev)

        self.assertEqual((self.head(node), self.cells(node)["Data"]), (head, {"A1": "a"}))

    def test_a_write_over_a_persons_edit_since_its_read_is_refused_naming_the_cell(self):
        node = self.create([{"name": "Data", "rows": [["a"], ["b"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_read(node)["rev"]
        self.save(typed(A2="typed by a person"))

        with self.assertRaisesRegex(agent.WriteRefused, "^CHANGED: A2 on Data changed after base_rev"):
            routes.spreadsheet_cells_write(node, "Data", "A1", [["x"], ["y"]], base_rev=rev)

        self.assertEqual(self.cells(node)["Data"], {"A1": "a", "A2": "typed by a person"})
        routes.spreadsheet_cells_write(node, "Data", "A1", [["x"], ["y"]])
        self.assertEqual(self.cells(node)["Data"], {"A1": "x", "A2": "y"})

    def test_a_persons_edit_landing_while_the_write_is_worked_out_refuses_the_write(self):
        node = self.create([{"name": "Data", "rows": [["a"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_read(node)["rev"]
        ask = node_child.ask
        typed_in = []

        def ask_while_a_person_types(*args):
            answer = ask(*args)
            if not typed_in:
                typed_in.append(self.save(typed(A1="person")))

            return answer

        with (
            patch.object(node_child, "ask", ask_while_a_person_types),
            self.assertRaisesRegex(agent.WriteRefused, "^CHANGED: A1 on Data"),
        ):
            routes.spreadsheet_cells_write(node, "Data", "A1", [["agent"]], base_rev=rev)

        self.assertIn("rev", typed_in[0])
        self.assertEqual(self.cells(node)["Data"], {"A1": "person"})

    def test_a_write_from_before_the_saved_copy_starts_from_an_older_kept_copy(self):
        node = self.create([{"name": "Data", "rows": [["a"], ["b"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_read(node)["rev"]
        self.insert_row_at_top()
        copy_jobs.make_copy(self.doc_id)
        self.assertGreater(int(self.doc.copy_rev), rev)

        with patch.object(copies, "copy_revs", return_value=[]):
            with self.assertRaisesRegex(agent.WriteRefused, "^OLD_REV: "):
                routes.spreadsheet_cells_write(node, "Data", "B2", [["x"]], base_rev=rev)

        with self.assertRaisesRegex(agent.WriteRefused, "^BAD_REV: "):
            routes.spreadsheet_cells_write(node, "Data", "B2", [["x"]], base_rev=self.head(node) + 1)

        routes.spreadsheet_cells_write(node, "Data", "B2", [["next to b"]], base_rev=rev)
        self.assertEqual(self.cells(node)["Data"], {"A2": "a", "A3": "b", "B3": "next to b"})

    def test_a_write_sent_again_with_its_key_answers_the_first_rev_and_lands_once(self):
        node = self.create([{"name": "Data", "rows": [["a"]]}])

        first = routes.spreadsheet_rows_append(node, "Data", [["b"]], key="add b")["rev"]
        again = routes.spreadsheet_rows_append(node, "Data", [["b"]], key="add b")["rev"]
        other = routes.spreadsheet_rows_append(node, "Data", [["c"]], key="add c")["rev"]

        self.assertEqual(again, first)
        self.assertGreater(other, first)
        self.assertEqual(self.cells(node)["Data"], {"A1": "a", "A2": "b", "A3": "c"})
        sid = sync_agent.keyed_sid(frappe.session.user, "add b")
        doc_id = rows.find_doc(node).id
        self.assertEqual(frappe.db.count(SESSION_TABLE, {"doc_id": doc_id, "sid": sid}), 1)

        sheets, title = [{"name": "Data"}], f"Keyed {frappe.generate_hash(length=8)}"
        made = routes.spreadsheet_create(self.folder, title, sheets, key=title)
        self.addCleanup(test_spreadsheet_writes.delete_log, made["name"])
        made_again = routes.spreadsheet_create(self.folder, title, sheets, key=title)
        self.assertEqual((made_again["name"], made_again["rev"]), (made["name"], made["rev"]))

    def test_a_keyed_create_sent_while_the_same_create_runs_waits_for_it(self):
        sheets, title = [{"name": "Data"}], f"Keyed {frappe.generate_hash(length=8)}"
        running = agent.create_lock(sync_agent.keyed_sid(frappe.session.user, title))

        with filelock(running), patch.object(agent, "TURN_WAIT_S", 0.1), self.assertRaises(agent.WriteBusy):
            routes.spreadsheet_create(self.folder, title, sheets, key=title)

        self.assertFalse(frappe.db.exists("Drive Node", {"parent_node": self.folder, "title": title}))

    def test_a_values_read_whose_child_fails_is_named_as_failing_logged_and_refused_at_that_rev(self):
        node = self.create([{"name": "Data", "rows": [[2, "=A1*3"]]}])
        crashed = node_child.NodeFailed("exit 1: TypeError")
        crashed.__cause__ = subprocess.CalledProcessError(1, ["node"])

        with (
            patch.object(node_child, "ask", side_effect=crashed) as asked,
            patch.object(frappe, "log_error") as logged,
        ):
            for _try in range(2):
                with self.assertRaisesRegex(agent.SheetsRefused, "^FAILED: "):
                    routes.spreadsheet_values(node)

        self.assertEqual((asked.call_count, logged.call_count), (1, 1))
        routes.spreadsheet_cells_write(node, "Data", "A1", [[4]])
        self.assertEqual(routes.spreadsheet_values(node)["sheets"], [{"name": "Data", "rows": [["4", "12"]]}])

    def test_agents_take_the_calculation_places_that_background_copies_take(self):
        node = self.create([{"name": "Data", "rows": [["a"]]}])
        self.enterContext(patch.object(sync_agent, "WAIT_S", 0.3))
        self.enterContext(patch.object(places, "KEY_PREFIX", f"{places.KEY_PREFIX}{frappe.generate_hash()}:"))

        with patch.dict(frappe.local.conf, sheets_calculation_places=2), places.place_now() as held:
            self.assertTrue(held)
            self.assertEqual(routes.spreadsheet_read(node)["sheets"][0]["rows"], [["a"]])

        with patch.dict(frappe.local.conf, sheets_calculation_places=1), places.place_now() as held:
            self.assertTrue(held)
            with self.assertRaises(agent.WriteBusy):
                routes.spreadsheet_read(node)

    def test_a_read_of_a_range_answers_its_cells_how_they_look_and_the_sheet_outline(self):
        node = self.create([{"name": "Data", "rows": [["a", "b"], ["c", "=A1"]]}, {"name": "Notes"}])
        self.open_in_a_tab(node)
        self.save(self.put("merge", {"range": ["0.1", "0.1", "0.1", "0.2"]}))
        head = self.head(node)

        read = routes.spreadsheet_read(node, "Data!A1:B2", "merges,sizes")
        shown = routes.spreadsheet_values(node, "Data!B2")
        outline = routes.spreadsheet_describe(node)

        self.assertEqual(
            read["sheets"],
            [
                {
                    "name": "Data",
                    "start": "A1",
                    "rows": [["a", "b"], ["c", "=A1"]],
                    "merges": ["A1:B1"],
                    "sizes": {"rows": {}, "cols": {}},
                }
            ],
        )
        self.assertEqual(shown, {"sheets": [{"name": "Data", "start": "B2", "rows": [["a"]]}], "rev": head})
        self.assertEqual(
            [(sheet["name"], sheet["used"], sheet["merges"]) for sheet in outline["sheets"]],
            [("Data", "A1:B2", ["A1:B1"]), ("Notes", None, [])],
        )
        self.assertEqual((read["rev"], outline["rev"]), (head, head))
        for range_, include, refused in (("Data!B", None, "^RANGE: "), (None, "colours", "^INCLUDE: ")):
            with self.subTest(refused), self.assertRaisesRegex(agent.SheetsRefused, refused):
                routes.spreadsheet_read(node, range_, include)

    def test_steps_land_as_one_change_that_formats_sorts_renames_and_freezes(self):
        node = self.create([{"name": "Data", "rows": [["Item", "Cost"], ["pear", 2], ["apple", 3]]}])
        head = self.head(node)

        written = routes.spreadsheet_steps_apply(
            node,
            [
                {"op": "format", "range": "Data!A1:B1", "set": {"bold": True}},
                {"op": "sort", "range": "Data!A1:B3", "header": True, "by": [{"col": "A"}]},
                {"op": "rename_tab", "sheet": "Data", "name": "Costs"},
                {"op": "freeze", "sheet": "Costs", "rows": 1},
            ],
        )

        self.assertEqual(written["rev"], head + 1)
        self.assertEqual(
            self.cells(node),
            {"Costs": {"A1": "Item", "B1": "Cost", "A2": "apple", "B2": "3", "A3": "pear", "B3": "2"}},
        )
        read = routes.spreadsheet_read(node, "Costs!A1:B1", "formats")
        self.assertEqual(read["sheets"][0]["formats"], {"A1": {"bold": True}, "B1": {"bold": True}})
        self.assertEqual(routes.spreadsheet_describe(node)["sheets"][0]["frozen"], {"rows": 1, "cols": 0})

    def test_a_refused_step_is_named_by_its_number_and_nothing_is_written(self):
        node = self.create([{"name": "Data", "rows": [["a"]]}])
        head = self.head(node)
        bold = {"op": "format", "range": "Data!A1", "set": {"bold": True}}

        for steps, refused in (
            (
                [bold, {"op": "delete_tab", "sheet": "Data"}],
                r"^LAST_SHEET: Data is the only sheet.* \(step 2\)$",
            ),
            ([{"op": "height", "range": "Data!1:1", "size": 2}], r"^STEP: the field size .* \(step 1\)$"),
            ([], "^STEPS: "),
        ):
            with self.subTest(refused), self.assertRaisesRegex(agent.SheetsRefused, refused):
                routes.spreadsheet_steps_apply(node, steps)

        self.assertEqual(self.head(node), head)

    def test_an_agent_undoes_its_own_steps_and_an_undo_of_the_undo_redoes_them(self):
        node = self.create([{"name": "Data", "rows": [["Item", "Cost"], ["pear", 2]]}])
        self.open_in_a_tab(node)
        steps = [
            {"op": "set", "range": "Data!B2", "rows": [[5]]},
            {"op": "format", "range": "Data!A1:B1", "set": {"bold": True}},
            {"op": "add_tab", "name": "Notes"},
        ]
        rev = routes.spreadsheet_steps_apply(node, steps)["rev"]
        self.save(typed(A3="a person's row"))

        undo = routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": rev}])["rev"]

        self.assertEqual(undo, self.head(node))
        self.assertEqual(
            self.cells(node),
            {"Data": {"A1": "Item", "B1": "Cost", "A2": "pear", "B2": "2", "A3": "a person's row"}},
        )
        self.assertEqual(routes.spreadsheet_read(node, "Data!A1", "formats")["sheets"][0]["formats"], {})

        routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": undo}])
        self.assertEqual(self.cells(node)["Data"]["B2"], "5")
        self.assertEqual(
            [sheet["name"] for sheet in routes.spreadsheet_describe(node)["sheets"]], ["Data", "Notes"]
        )

    def test_an_agent_adds_reads_and_undoes_a_colour_rule_a_dropdown_and_a_chart(self):
        node = self.create([{"name": "Data", "rows": [["Month", "Sales"], ["Jan", 10], ["Feb", 20]]}])
        self.open_in_a_tab(node)
        steps = [
            {
                "op": "add_rule",
                "range": "Data!B2:B3",
                "condition": {"type": "gt", "value": 15},
                "format": {"backgroundColor": "#ffcccc"},
            },
            {"op": "set_validation", "range": "Data!C2", "type": "list", "options": ["Open", "Done"]},
            {"op": "add_chart", "type": "bar", "source": "Data!A1:B3", "anchor": "Data!E2", "title": "Sales"},
        ]
        rev = routes.spreadsheet_steps_apply(node, steps)["rev"]

        objects = routes.spreadsheet_read(node, "Data", "objects")["sheets"][0]["objects"]
        by_type = {one["type"]: one for one in objects}
        self.assertEqual(sorted(by_type), ["chart", "condFormat", "validation"])
        self.assertEqual(by_type["condFormat"]["range"], "B2:B3")
        self.assertEqual(by_type["condFormat"]["value"]["condition"], {"type": "gt", "value": "15"})
        self.assertEqual(by_type["validation"]["range"], "C2")
        self.assertEqual(by_type["validation"]["value"]["options"], ["Open", "Done"])
        chart = by_type["chart"]["value"]
        self.assertEqual(
            {key: chart[key] for key in ("type", "title", "source", "x", "y", "anchor")},
            {
                "type": "bar",
                "title": "Sales",
                "source": "Data!A1:B3",
                "x": "A",
                "y": ["B"],
                "anchor": "Data!E2",
            },
        )

        routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": rev}])
        self.assertEqual(routes.spreadsheet_read(node, "Data", "objects")["sheets"][0]["objects"], [])

    def test_an_undo_is_refused_for_a_change_that_is_not_the_users_own_agent_write(self):
        node = self.create([{"name": "Data", "rows": [["a"]]}])
        self.open_in_a_tab(node)
        typed_in_a_tab = self.save(typed(B1="tab"))["rev"]
        others = routes.spreadsheet_steps_apply(
            node, [{"op": "set", "range": "Data!C1", "rows": [["other"]]}]
        )["rev"]
        change = frappe.qb.Table(CHANGE_TABLE)
        frappe.qb.update(change).set(change.user, "Guest").where(change.rev == others).where(
            change.doc_id == self.doc_id
        ).run()
        own = routes.spreadsheet_steps_apply(node, [{"op": "set", "range": "Data!A1", "rows": [["mine"]]}])[
            "rev"
        ]
        head = self.head(node)

        for steps, refused in (
            ([{"op": "undo", "rev": typed_in_a_tab}], "^UNDO_REV: "),
            ([{"op": "undo", "rev": others}], "^UNDO_REV: "),
            ([{"op": "undo", "rev": head + 1}], "^UNDO_REV: "),
            (
                [{"op": "undo", "rev": own}, {"op": "format", "range": "Data!A1", "set": {"bold": True}}],
                "^UNDO: ",
            ),
            ([{"op": "undo", "rev": "last"}], r"^STEP: the field rev .* \(step 1\)$"),
            ([{"op": "undo", "rev": own, "range": "Data!A1"}], r"^STEP: the field range .* \(step 1\)$"),
        ):
            with self.subTest(refused), self.assertRaisesRegex(agent.SheetsRefused, refused):
                routes.spreadsheet_steps_apply(node, steps)

        with self.assertRaisesRegex(agent.SheetsRefused, "^UNDO: "):
            routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": own}], base_rev=head)

        self.assertEqual(self.head(node), head)

    def test_an_undo_over_a_persons_edit_since_is_refused_naming_the_cell(self):
        node = self.create([{"name": "Data", "rows": [["a"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_steps_apply(node, [{"op": "set", "range": "Data!A1", "rows": [["b", "c"]]}])[
            "rev"
        ]
        self.save(typed(B1="person"))
        head = self.head(node)

        with self.assertRaisesRegex(
            agent.WriteRefused, r"^CHANGED: B1 on Data changed after the change you undo"
        ):
            routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": rev}])

        self.assertEqual((self.head(node), self.cells(node)["Data"]), (head, {"A1": "b", "B1": "person"}))

    def undo_while_a_person_saves(self, node: str, rev: int, *ops: dict) -> int:
        """Undo the agent's change at `rev`, with a tab saving `ops` after the undo is first worked out and before it is
        saved; answer how often it was worked out, raising what the undo raises."""
        ask = node_child.ask
        saved: list[dict] = []

        def ask_while_a_person_saves(*args):
            answer = ask(*args)
            if not saved:
                saved.append(self.save(*ops))

            return answer

        try:
            with patch.object(node_child, "ask", side_effect=ask_while_a_person_saves) as asked:
                routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": rev}])
        finally:
            if saved:
                self.assertIn("rev", saved[0])

        self.assertTrue(saved)
        return asked.call_count

    def test_an_undo_of_formats_a_person_changes_while_it_is_saved_is_refused_not_half_done(self):
        node = self.create([{"name": "Data", "rows": [["a", "b"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_steps_apply(
            node, [{"op": "format", "range": "Data!A1:B1", "set": {"bold": True}}]
        )["rev"]
        unbold_a1 = {
            "op": "format",
            "sheet": "0.1",
            "ranges": [[[[0, 1, 1]], [[0, 1, 1]]]],
            "unset": ["bold"],
        }

        with self.assertRaisesRegex(agent.WriteRefused, r"^CHANGED: someone changed how cells on Data look"):
            self.undo_while_a_person_saves(node, rev, {**unbold_a1, "set": {}})

        formats = routes.spreadsheet_read(node, "Data!A1:B1", "formats")["sheets"][0]["formats"]
        self.assertEqual(formats, {"B1": {"bold": True}})

    def test_an_undo_of_number_formats_over_a_cell_a_person_clears_while_it_is_saved_is_worked_out_again(
        self,
    ):
        node = self.create([{"name": "Data", "rows": [[1], [2]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_steps_apply(
            node, [{"op": "format", "range": "Data!A1:A2", "set": {"numberFormat": "0.00"}}]
        )["rev"]

        tries = self.undo_while_a_person_saves(node, rev, typed(A1=""))

        formats = routes.spreadsheet_read(node, "Data!A1:A2", "formats")["sheets"][0]["formats"]
        self.assertEqual((tries, formats, self.cells(node)["Data"]), (2, {}, {"A2": "2"}))

    def test_an_undo_of_sizes_a_person_changes_while_it_is_saved_is_worked_out_again_and_refused_whole(self):
        node = self.create([{"name": "Data", "rows": [["a"], ["b"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_steps_apply(node, [{"op": "height", "range": "Data!1:2", "size": 40}])["rev"]
        row_1 = {"op": "size", "sheet": "0.1", "axis": "row", "ids": [[0, 1, 1]]}

        with self.assertRaisesRegex(agent.WriteRefused, r"^CHANGED: row 1 on Data was resized"):
            self.undo_while_a_person_saves(node, rev, {**row_1, "set": {"size": 60, "manual": True}})

        sizes = routes.spreadsheet_read(node, "Data!A1:A2", "sizes")["sheets"][0]["sizes"]
        self.assertEqual(
            sizes["rows"], {"1": {"size": 60, "manual": True}, "2": {"size": 40, "manual": True}}
        )

    def test_an_undo_of_a_width_a_person_set_since_is_refused_naming_the_column(self):
        node = self.create([{"name": "Data", "rows": [["a", "b"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_steps_apply(node, [{"op": "width", "range": "Data!B:B", "size": 200}])["rev"]
        self.save({"op": "size", "sheet": "0.1", "axis": "col", "ids": [[0, 2, 1]], "set": {"size": 150}})
        head = self.head(node)

        with self.assertRaisesRegex(
            agent.WriteRefused,
            r"^CHANGED: column B on Data was resized after the change you undo",
        ):
            routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": rev}])

        sizes = routes.spreadsheet_read(node, "Data", "sizes")["sheets"][0]["sizes"]
        self.assertEqual((self.head(node), sizes["cols"]), (head, {"B": {"size": 150}}))

    def test_an_undo_of_a_height_a_person_set_since_is_refused_naming_the_row(self):
        node = self.create([{"name": "Data", "rows": [["a"], ["b"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_steps_apply(node, [{"op": "height", "range": "Data!2:2", "size": 40}])["rev"]
        row_2 = {"op": "size", "sheet": "0.1", "axis": "row", "ids": [[0, 2, 1]]}
        self.save({**row_2, "set": {"size": 60, "manual": True}})

        with self.assertRaisesRegex(agent.WriteRefused, r"^CHANGED: row 2 on Data was resized"):
            routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": rev}])

        sizes = routes.spreadsheet_read(node, "Data", "sizes")["sheets"][0]["sizes"]
        self.assertEqual(sizes["rows"], {"2": {"size": 60, "manual": True}})

    def test_an_undo_of_a_width_and_a_height_no_person_changed_since_puts_them_back(self):
        node = self.create([{"name": "Data", "rows": [["a", "b"], ["c", "d"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_steps_apply(
            node,
            [
                {"op": "width", "range": "Data!B:B", "size": 200},
                {"op": "height", "range": "Data!2:2", "size": 40},
            ],
        )["rev"]
        self.save(typed(A1="a person's text"))

        routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": rev}])

        sizes = routes.spreadsheet_read(node, "Data", "sizes")["sheets"][0]["sizes"]
        self.assertEqual((sizes["rows"], sizes["cols"]), ({}, {}))

    def test_an_undo_of_a_dropdown_a_person_changes_while_it_is_saved_is_refused_not_half_done(self):
        node = self.create([{"name": "Data", "rows": [["a"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_steps_apply(
            node,
            [
                {"op": "format", "range": "Data!A1", "set": {"bold": True}},
                {"op": "set_validation", "range": "Data!C2", "type": "list", "options": ["Open", "Done"]},
            ],
        )["rev"]
        [put] = [op for op in rows.load_change(self.doc_id, rev)[1]["ops"] if op["op"] == "put"]
        changed = {**put["value"], "options": ["Open", "Done", "Late"]}

        with self.assertRaisesRegex(agent.WriteRefused, r"^CHANGED: someone changed how cells on Data look"):
            self.undo_while_a_person_saves(node, rev, {**put, "value": changed, "before": put["value"]})

        [dropdown] = routes.spreadsheet_read(node, "Data", "objects")["sheets"][0]["objects"]
        self.assertEqual(dropdown["value"]["options"], ["Open", "Done", "Late"])
        formats = routes.spreadsheet_read(node, "Data!A1", "formats")["sheets"][0]["formats"]
        self.assertEqual(formats, {"A1": {"bold": True}})

    def test_an_undo_of_looks_that_no_person_changes_lands_whole(self):
        node = self.create([{"name": "Data", "rows": [["a"], ["b"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_steps_apply(
            node,
            [
                {"op": "format", "range": "Data!A1:B1", "set": {"bold": True}},
                {"op": "height", "range": "Data!1:1", "size": 40},
                {"op": "set_validation", "range": "Data!C2", "type": "list", "options": ["Open", "Done"]},
            ],
        )["rev"]

        tries = self.undo_while_a_person_saves(node, rev, typed(A2="a person's text"))

        self.assertEqual(tries, 1)
        read = routes.spreadsheet_read(node, "Data", "formats,sizes,objects")["sheets"][0]
        self.assertEqual((read["formats"], read["sizes"]["rows"], read["objects"]), ({}, {}, []))
        self.assertEqual(self.cells(node)["Data"], {"A1": "a", "A2": "a person's text"})

    def test_an_undo_of_a_change_older_than_the_kept_copies_or_undone_already_is_refused(self):
        node = self.create([{"name": "Data", "rows": [["a"], ["b"]]}])
        self.open_in_a_tab(node)
        rev = routes.spreadsheet_steps_apply(node, [{"op": "insert_rows", "range": "Data!2:2"}])["rev"]
        [inserted] = rows.load_change(self.doc_id, rev)[1]["ops"]
        self.assertIn(
            "rev", self.save({"op": "delete", "sheet": "0.1", "axis": "row", "ids": [inserted["ids"]]})
        )
        head = self.head(node)

        with self.assertRaisesRegex(agent.WriteRefused, r"^NOTHING: .* \(step 1\)$"):
            routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": rev}])

        copy_jobs.make_copy(self.doc_id)
        with (
            patch.object(copies, "copy_revs", return_value=[]),
            self.assertRaisesRegex(agent.WriteRefused, "^OLD_REV: the change is older"),
        ):
            routes.spreadsheet_steps_apply(node, [{"op": "undo", "rev": rev}])

        self.assertEqual(self.head(node), head)

    def test_a_sort_past_the_values_reads_time_is_refused_at_that_rev_and_a_crash_is_not_kept(self):
        node = self.create([{"name": "Data", "rows": [[2], [1]]}])
        sort = [{"op": "sort", "range": "Data!A:A", "by": [{"col": "A"}]}]
        crashed = node_child.NodeFailed("exit 1: TypeError")
        crashed.__cause__ = subprocess.CalledProcessError(1, ["node"])

        with patch.object(node_child, "ask", side_effect=crashed) as asked:
            for _try in range(2):
                with self.assertRaises(agent.WriteBusy):
                    routes.spreadsheet_steps_apply(node, sort)
        self.assertEqual(asked.call_count, 2)

        with patch.object(node_child, "ask", side_effect=node_child.NodeTimedOut("TimeoutExpired")) as asked:
            for _try in range(2):
                with self.assertRaisesRegex(agent.SheetsRefused, "^TOO_HEAVY: .*sort"):
                    routes.spreadsheet_steps_apply(node, sort)
        self.assertEqual((asked.call_count, asked.call_args.args[2]), (1, agent.VALUES_TIMEOUT_S))

        routes.spreadsheet_cells_write(node, "Data", "A3", [[0]])
        routes.spreadsheet_steps_apply(node, sort)
        self.assertEqual(self.cells(node)["Data"], {"A1": "0", "A2": "1", "A3": "2"})
