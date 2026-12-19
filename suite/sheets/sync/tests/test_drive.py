import io
import json
import uuid
import zipfile
from datetime import date
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import now_datetime
from openpyxl import Workbook
from openpyxl.worksheet.formula import ArrayFormula, DataTableFormula

from suite import drive
from suite.api.test_people import token_for
from suite.content import Refusal
from suite.sheets import content as sheets_content
from suite.sheets import fill_new_sheet
from suite.sheets.content import agent
from suite.sheets.doctype.sheet.storage import encode_sheets_data
from suite.sheets.drive import SPEC, _text_input, _workbook_from_xlsx, _workbook_json, docname_for_node
from suite.sheets.http.tests.test_sync_routes import Tab
from suite.sheets.http.tests.test_sync_routes import typed as changed
from suite.sheets.sync import copy_jobs, fast_copies, followups, imports, places, rows, starts, versions
from suite.sheets.sync import node as node_child
from suite.sheets.sync.tables import COLUMNS, DOC_TABLE
from suite.sheets.sync.tests.support import OpenSheet, remove_test_users, typed
from suite.sheets.sync.tests.test_copy_jobs import HAS_NODE
from suite.tests.utils import ensure_user, session_for

OWNER = "sheets-drive-owner@example.com"
STRANGER = "sheets-drive-stranger@example.com"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
RUN_NOW = places.run_now


class TestDriveActions(OpenSheet, IntegrationTestCase):
    """What Drive does with a sheet on the new sync, each time with an edit that no saved copy holds yet."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.addClassCleanup(remove_test_users, OWNER, STRANGER)

    def setUp(self):
        super().setUp()
        if not HAS_NODE:
            self.skipTest("needs Node and the built Sheets converter")

        ensure_user(OWNER)
        sheets_content.turn_on()
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        for started in (
            patch.dict(frappe.local.conf, sheets_new_sync="new"),
            patch.object(places, "request_calculation"),
            patch.object(places, "run_now", return_value=False),
        ):
            started.start()
            self.addCleanup(started.stop)

        self.home = drive.personal_root_for(OWNER) or drive.ensure_personal_root(OWNER)
        self.node = drive.create_document(self.home, f"Drive {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        frappe.db.commit()
        self.doc_id = rows.find_doc(self.node).id
        self.start_session()
        self.save(typed(A1="copied"))
        copy_jobs.make_copy(self.doc_id)
        self.save(typed(A2="later"))

    def run_asked(self) -> None:
        """Run the calculation that was asked for last."""
        [method, sheet] = places.request_calculation.call_args.args
        frappe.get_attr(method)(sheet)
        frappe.db.commit()

    def use(self, node: str) -> None:
        """Go on with another sheet."""
        self.node, self.doc_id = node, rows.find_doc(node).id
        copy_jobs.make_copy(self.doc_id)

    def test_a_copy_has_the_newest_edits_and_goes_its_own_way(self):
        original = self.node
        copied = drive.copy(self.node, self.home, title=f"Copy {uuid.uuid4().hex[:8]}")
        frappe.db.commit()
        self.save(typed(A1="only in the original"))

        self.use(copied)

        self.assertEqual(self.texts(), {"0.1": ["copied"], "0.2": ["later"]})
        session = self.session
        self.start_session()
        self.assertGreater(self.session, session, "a browser number isn't used again in a copy")
        self.save(typed(A1="only in the copy"))
        self.use(original)
        self.assertEqual(self.texts(), {"0.1": ["only in the original"], "0.2": ["later"]})

    def test_a_version_is_restored_by_loading_it(self):
        seq = drive.take_version(self.node, kind="milestone", label="Before")
        frappe.db.commit()
        self.save(typed(A1="", A2="", A3="after"))
        self.assertIsNone(versions.loadable_rev(self.node, seq))
        self.run_asked()

        self.assertEqual(self.save({"op": "load", "rev": versions.loadable_rev(self.node, seq)})["rev"], 4)

        copy_jobs.make_copy(self.doc_id)
        self.assertEqual(self.texts(), {"0.1": ["copied"], "0.2": ["later"]})

    def test_a_version_is_made_ready_on_the_first_ask_while_a_place_is_free(self):
        seq = drive.take_version(self.node, kind="milestone", label="Journey version")
        frappe.db.commit()
        self.save(typed(A1="", A2="", A3="after"))
        places.run_now.side_effect = RUN_NOW

        ready = versions.prepared(self.node, seq)

        places.request_calculation.assert_not_called()
        self.assertEqual(ready["label"], "Before restoring “Journey version”")
        self.assertEqual(self.save({"op": "load", "rev": ready["rev"]})["rev"], 4)
        copy_jobs.make_copy(self.doc_id)
        self.assertEqual(self.texts(), {"0.1": ["copied"], "0.2": ["later"]})

    def test_a_version_whose_calculation_runs_long_in_the_request_is_left_to_the_background(self):
        seq = drive.take_version(self.node, kind="milestone", label="Before")
        frappe.db.commit()
        self.save(typed(A1="", A2="", A3="after"))
        places.run_now.side_effect = RUN_NOW
        timed_out = node_child.NodeTimedOut("TimeoutExpired")

        with patch.object(versions, "next_copy", side_effect=timed_out) as calculated:
            self.assertEqual(versions.prepared(self.node, seq), {"rev": None})

        self.assertEqual(calculated.call_args.kwargs["timeout_s"], versions.PREPARE_NOW_S)
        places.request_calculation.assert_called_once()
        self.run_asked()
        self.save({"op": "load", "rev": versions.loadable_rev(self.node, seq)})
        copy_jobs.make_copy(self.doc_id)
        self.assertEqual(self.texts(), {"0.1": ["copied"], "0.2": ["later"]})

    def test_a_version_made_ready_names_the_version_a_restore_keeps_first(self):
        copy_jobs.make_copy(self.doc_id)
        held = self.doc.head_rev
        named = drive.take_version(self.node, kind="milestone", label="Journey version")
        frappe.db.commit()
        self.save(typed(A3="after"))
        unnamed = drive.take_version(self.node, kind="auto")
        frappe.db.commit()
        self.assertEqual(versions.prepared(self.node, unnamed), {"rev": None})

        self.run_asked()

        self.assertEqual(
            versions.prepared(self.node, named),
            {"rev": held, "label": "Before restoring “Journey version”"},
        )
        self.assertRegex(
            versions.prepared(self.node, unnamed)["label"],
            r"^Before restoring the version from \d{1,2}:\d{2}\s?[AP]M$",
        )

    def test_a_version_restored_from_the_newest_saved_copy_can_be_made_ready_and_copied(self):
        second = f"{self.session}.1"
        bold = {"op": "format", "sheet": "0.1", "ranges": [[[[0, 1, 1]], [[0, 1, 1]]]]}
        self.save(typed(A1="one", A2="2", A3="=A2*2"), {**bold, "set": {"bold": True}})
        self.save({"op": "tab", "do": "add", "sheet": second, "name": "Sheet2", "before": None})
        self.save(typed(sheet=second, A1="second tab", B1="=10+5"))
        copy_jobs.make_copy(self.doc_id)
        before = drive.take_version(self.node, kind="milestone", label="Before changes")
        frappe.db.commit()
        self.save(typed(A1="changed", A2="50", B1="new"), {**bold, "unset": ["bold"]})
        self.save(typed(sheet=second, A1="tab two changed"))

        self.save({"op": "load", "rev": versions.loadable_rev(self.node, before)})
        restored = drive.take_version(self.node, kind="milestone", label="Restored")
        frappe.db.commit()
        self.save(typed(C1="after restore"))
        self.assertIsNone(versions.loadable_rev(self.node, restored))
        self.run_asked()
        copy_jobs.make_copy(self.doc_id)

        self.assertIsNotNone(versions.loadable_rev(self.node, restored))
        self.assertEqual(self.doc.copy_rev, self.doc.head_rev)
        self.assertEqual(
            self.tab_texts(),
            {
                "Sheet1": {"0.1": ["one", 1, "after restore"], "0.2": ["2"], "0.3": ["=A2*2"]},
                "Sheet2": {"0.1": ["second tab", "=10+5"]},
            },
        )

    def test_a_change_that_cant_be_applied_is_left_out_of_a_version_made_ready(self):
        bad = {"op": "name", "name": "not a name", "formula": "=Sheet1!$A$1", "before": None}
        self.save(bad, typed(A1="lost"))
        self.save(typed(A3="kept"))
        seq = drive.take_version(self.node, kind="milestone", label="With a bad change")
        frappe.db.commit()
        places.run_now.side_effect = RUN_NOW
        self.assertIsNone(versions.loadable_rev(self.node, seq))

        self.run_asked()

        self.save({"op": "load", "rev": versions.loadable_rev(self.node, seq)})
        copy_jobs.make_copy(self.doc_id)
        copy_jobs.make_copy(self.doc_id)
        self.assertEqual(self.doc.copy_rev, self.doc.head_rev)
        self.assertEqual(self.texts(), {"0.1": ["copied"], "0.2": ["later"], "0.3": ["kept"]})

    def test_a_version_made_ready_and_not_restored_leaves_the_next_saved_copy_alone(self):
        seq = drive.take_version(self.node, kind="milestone", label="Before")
        frappe.db.commit()
        versions.loadable_rev(self.node, seq)
        self.run_asked()

        copy_jobs.make_copy(self.doc_id)

        self.assertEqual((self.doc.copy_rev, self.doc.head_rev), (2, 2))

    def test_a_version_can_start_a_new_copy(self):
        seq = drive.take_version(self.node, kind="milestone", label="Before")
        frappe.db.commit()
        self.save(typed(A1="", A2="", A3="after"))
        source = self.node
        copied = drive.copy(source, self.home, title=f"Copy {uuid.uuid4().hex[:8]}")
        frappe.db.commit()

        versions.start_from_version(copied, source, seq)

        self.use(copied)
        self.assertEqual(self.texts(), {"0.1": ["copied"], "0.2": ["later"]})
        self.start_session()
        with self.assertRaises(Refusal):
            versions.start_from_version(copied, source, seq)

    def test_an_imported_file_opens_with_its_cells_formats_sizes_and_merges(self):
        frappe.db.set_value("User", OWNER, "time_zone", "Asia/Kolkata")
        book = Workbook()
        first = book.active
        first.append(["Date", "Cost", "007"])
        first.append([date(2026, 12, 25), 5, None, "=B2*2"])
        first["A2"].number_format = "dd/mm/yyyy"
        first["A6"] = "25/12/2026"
        first.merge_cells("A4:B5")
        first.row_dimensions[2].height = 30
        first.column_dimensions["D"].hidden = True
        first.freeze_panes = "A2"
        book.create_sheet("Second")["A7"] = "x"
        stream = io.BytesIO()
        book.save(stream)
        imported = drive.create_document(self.home, uuid.uuid4().hex[:8], content_doctype="Sheet")
        imports.wait(imported, _workbook_from_xlsx(stream.getvalue()))
        frappe.db.commit()
        tab = Tab(imported, OWNER, session_for(OWNER))
        self.assertEqual(tab.ask("GET")[1], {"state": "preparing"})
        with self.assertRaises(drive.DriveConflict):
            drive.take_version(imported, kind="milestone", label="Too soon")

        self.run_asked()
        self.assertEqual(tab.ask("GET")[1]["state"], "live")
        self.assertEqual(tab.ask("GET", "/import-notes"), (200, {"notes": None}), "nothing to tell")
        self.use(imported)
        self.start_session()
        self.save(typed(A9="=D2+1"))
        copy_jobs.make_copy(self.doc_id)
        self.assertEqual(self.doc.copy_rev, 1, "the formula engine opens what the import wrote")
        head, texts = self.open()["sheet"]["head"], self.texts()
        self.assertEqual(texts["0.1"], ["Date", "Cost", "'007"])
        self.assertEqual(texts["0.2"], ["2026-12-25", "5", 1, "=B2*2"])
        first_tab, second_tab = head["tabs"]
        self.assertEqual((first_tab["name"], second_tab["name"]), ("Sheet", "Second"))
        self.assertIn("date:dmy", [(style or {}).get("numberFormat") for style in head["styles"]])
        self.assertEqual((texts["0.6"], head["dateOrder"]), (["25/12/2026"], "dmy"), "text stays text")
        self.assertEqual(first_tab["rowLines"], [["0.2", None, {"manual": True, "size": 40}]])
        bottom = {"valign": "bottom"}
        self.assertEqual(
            first_tab["colLines"],
            [
                ["0.1", bottom, None],
                ["0.2", bottom, None],
                ["0.3", bottom, None],
                ["0.4", bottom, {"hidden": True, "size": 96}],
            ],
        )
        objects = {kind: value for _, kind, value in first_tab["objects"]}
        self.assertEqual(objects["merge"], {"range": ["0.4", "0.1", "0.5", "0.2"]})
        self.assertEqual(objects["freeze"], {"rows": 1, "cols": 0})

    def test_text_from_an_imported_file_stays_text_and_dates_and_numbers_stay_what_they_are(self):
        every_order = [
            "12/25/2026",
            "Dec/25/2026",
            "2026-12-25",
            "00123",
            "1e5",
            "12.50",
            "=1+1",
            "'quoted",
            "- buy milk",
            "+ note",
            "Room 101",
        ]
        for zone, order in (("America/New_York", "mdy"), ("Asia/Kolkata", "dmy")):
            with self.subTest(order=order):
                texts = every_order + (["25/12/2026", "25 Dec 2026"] if order == "dmy" else [])
                frappe.db.set_value("User", OWNER, "time_zone", zone)
                book = Workbook()
                sheet = book.active
                for row, text in enumerate(texts, start=1):
                    sheet.cell(row, 1).value = text
                    sheet.cell(row, 1).data_type = "s"
                dated = len(texts) + 1
                sheet.cell(dated, 1).value = date(2026, 12, 25)
                sheet.cell(dated + 1, 1).value = 5
                stream = io.BytesIO()
                book.save(stream)
                imported = drive.create_document(self.home, uuid.uuid4().hex[:8], content_doctype="Sheet")
                imports.wait(imported, _workbook_from_xlsx(stream.getvalue()))
                frappe.db.commit()
                self.run_asked()
                self.use(imported)
                self.start_session()
                formulas = {}
                for row in range(1, dated + 2):
                    formulas |= {
                        f"B{row}": f"=ISTEXT(A{row})",
                        f"C{row}": f"=LEN(A{row})",
                        f"D{row}": f'=A{row}&"x"',
                        f"E{row}": f"=A{row}+1",
                    }
                self.save(typed(**formulas))

                [shown] = agent.values(imported)["sheets"]
                rows = shown["rows"]
                self.assertEqual(
                    [row[:4] for row in rows[: len(texts)]],
                    [[text, "TRUE", str(len(text)), f"{text}x"] for text in texts],
                )
                self.assertEqual(rows[2][4], "46382", "+1 reads the text as a date")
                if order == "mdy":
                    self.assertEqual([row[4] for row in rows[:3]], ["46382"] * 3)
                self.assertEqual([row[1] for row in rows[len(texts) :]], ["FALSE", "FALSE"])
                self.assertEqual([row[4] for row in rows[len(texts) :]], ["2026-12-26", "6"])
                self.assertEqual(_text_input("Room 101", order), "Room 101", "plain text keeps no quote")

    def test_an_imported_file_tells_what_did_not_come_across_until_it_is_first_edited(self):
        packed = {"Q1:Q2": {"rows": {"0": ["=NOSUCHFN(1)", 5], "1048576": ["far"]}}}
        imported = drive.create_document(self.home, uuid.uuid4().hex[:8], content_doctype="Sheet")
        imports.wait(imported, _workbook_json(packed, {}, {}, "Forecast.xlsx"))
        frappe.db.commit()
        self.run_asked()
        copied = drive.copy(imported, self.home, title=f"Copy {uuid.uuid4().hex[:8]}")
        frappe.db.commit()

        tab, copy_tab = Tab(imported, OWNER, session_for(OWNER)), Tab(copied, OWNER, session_for(OWNER))
        notes = {
            "source": "Forecast.xlsx",
            "renamed": [["Q1:Q2", "Q1_Q2"]],
            "unknown": ["Q1_Q2!A1"],
            "unknownCount": 1,
            "skipped": 1,
        }
        self.assertEqual(tab.ask("GET", "/import-notes"), (200, {"notes": notes}))
        self.assertEqual(
            copy_tab.ask("GET", "/import-notes"), (200, {"notes": None}), "a copy wasn't imported"
        )
        self.use(imported)
        self.start_session()
        self.save(typed(C1="edited"))
        self.assertEqual(tab.ask("GET", "/import-notes"), (200, {"notes": None}))

        frappe.db.set_value("Sheet", {"node": imported}, "sheets_data", encode_sheets_data("{" * 10))
        frappe.db.commit()
        self.assertEqual(tab.ask("GET", "/import-notes"), (200, {"notes": None}), "a body that isn't notes")

    def test_an_imported_array_formula_keeps_its_formula_or_the_value_excel_saved(self):
        book = Workbook()
        sheet = book.active
        sheet.title = "Plan"
        for row, (units, price) in enumerate([(1, 4), (2, 5), (3, 6)], start=1):
            sheet.cell(row, 1, units)
            sheet.cell(row, 2, price)
        sheet["D1"] = ArrayFormula("D1", "=SUM(A1:A3*B1:B3)")
        sheet["E1"] = ArrayFormula("E1:E3", "=A1:A3*2")
        sheet["E2"], sheet["E3"] = 4, 6
        sheet["G1"] = DataTableFormula(ref="G1:G2", r1="A1")
        sheet["G2"] = 7
        sheet["H1"] = ArrayFormula("H1", "=A1:A3*2")
        stream = io.BytesIO()
        book.save(stream)
        saved = _with_saved_values(
            stream.getvalue(),
            {
                '<f t="array" ref="E1:E3">A1:A3*2</f>': "2",
                '<f t="dataTable" ref="G1:G2" r1="A1"></f>': "9",
                '<f t="array" ref="H1">A1:A3*2</f>': "2",
            },
        )

        workbook = _workbook_from_xlsx(saved, "Array.xlsx")
        self.assertNotIn("<openpyxl", workbook)
        self.assertNotIn("object at 0x", workbook)
        self.assertEqual(json.loads(workbook)["arrayFallbacks"], {"Plan": {"H1": "2"}})
        imported = drive.create_document(self.home, uuid.uuid4().hex[:8], content_doctype="Sheet")
        imports.wait(imported, workbook)
        frappe.db.commit()
        self.run_asked()

        tab = Tab(imported, OWNER, session_for(OWNER))
        notes = tab.ask("GET", "/import-notes")[1]["notes"]
        self.assertEqual((notes["arrays"], notes["arrayCount"]), (["Plan!E1", "Plan!G1", "Plan!H1"], 3))
        self.use(imported)
        self.start_session()
        texts = self.texts()["0.1"]
        self.assertEqual(texts[3], "=SUM(A1:A3*B1:B3)", "a formula the engine works out stays a formula")
        self.assertEqual((texts[4], texts[6]), ("2", "9"), "the rest keep the value Excel saved")
        self.assertEqual(
            texts[7], "2", "a one-cell array formula whose result would spill keeps its saved value"
        )
        [shown] = agent.values(imported)["sheets"]
        self.assertEqual(
            [row[3:8] for row in shown["rows"][:3]],
            [["32", "2", "", "9", "2"], ["", "4", "", "7"], ["", "6"]],
        )

    def test_a_sheet_being_prepared_shows_the_first_rows_of_each_tab_to_readers_only(self):
        ensure_user(STRANGER)
        book = Workbook()
        first = book.active
        first.append(["Name", "Cost", "=B2*2"])
        first.append(["Rent", 5, "=B2+1"])
        first.cell(row=imports.PREVIEW_ROWS + 1, column=1, value="below the first screen")
        first.cell(row=2, column=imports.PREVIEW_COLS + 1, value="right of the first screen")
        book.create_sheet("Second")["B3"] = "x"
        stream = io.BytesIO()
        book.save(stream)
        imported = drive.create_document(self.home, uuid.uuid4().hex[:8], content_doctype="Sheet")
        imports.wait(imported, _workbook_from_xlsx(stream.getvalue()))
        frappe.db.commit()
        self.addCleanup(frappe.cache.delete_value, imports.PREVIEW_KEY.format(imported))
        tab = Tab(imported, OWNER, session_for(OWNER))

        status, answer = tab.ask("GET", "/preview")

        self.assertEqual(status, 200)
        self.assertEqual(
            answer["preview"],
            {
                "tabs": [
                    {"name": "Sheet", "rows": {"0": ["Name", "Cost"], "1": ["Rent", "5"]}},
                    {"name": "Second", "rows": {"2": [None, "x"]}},
                ]
            },
        )
        stranger = Tab(imported, STRANGER, session_for(STRANGER))
        status, answer = stranger.ask("GET", "/preview")
        self.assertEqual(
            (status, "preview" in answer), (404, False), "no cells for someone who can't read it"
        )

        self.run_asked()
        self.assertEqual(tab.ask("GET", "/preview"), (200, {"preview": None}), "nothing once it is live")

    def test_an_import_that_fails_says_so_and_can_be_tried_again(self):
        node = drive.create_document(self.home, f"Failed {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        fill_new_sheet(node, [["Budget"]], {})
        frappe.db.commit()
        self.addCleanup(frappe.cache.delete_value, imports.FAILED_KEY.format(node))
        with patch.object(node_child, "ask", side_effect=node_child.NodeFailed("gone")):
            self.run_asked()

        self.assertEqual(imports.waiting_state(node), "failed")
        frappe.cache.delete_value(imports.FAILED_KEY.format(node))
        self.assertEqual(imports.waiting_state(node), "preparing")
        self.run_asked()
        self.use(node)
        self.assertEqual(self.texts(), {"0.1": ["Budget"]})

    def test_a_sheet_that_waits_for_its_cells_can_be_copied_or_purged(self):
        node = drive.create_document(self.home, f"Waiting {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        fill_new_sheet(node, [["Budget"]], {})
        frappe.db.commit()
        copied = drive.copy(node, self.home, title=f"Copy {uuid.uuid4().hex[:8]}")
        frappe.db.commit()
        self.run_asked()
        self.use(copied)
        self.assertEqual(self.texts(), {"0.1": ["Budget"]})

        ask = node_child.ask

        def ask_while_it_is_purged(*args):
            answer = ask(*args)
            SPEC.on_purge(docname_for_node(node))
            frappe.db.commit()
            return answer

        with patch.object(node_child, "ask", ask_while_it_is_purged):
            imports.start_imported(node)

        frappe.db.commit()
        self.assertFalse(frappe.db.sql("SELECT 1 FROM `__sheets_sync_doc` WHERE `node` = %s", node))

    def test_a_sheet_made_with_cells_in_it_gets_them(self):
        node = drive.create_document(self.home, f"Filled {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        fill_new_sheet(node, [["Budget", None], ["5", "=A2*2"]], {"A2": "number"})
        frappe.db.commit()
        self.run_asked()

        self.use(node)

        self.assertEqual(self.texts(), {"0.1": ["Budget"], "0.2": ["5", "=A2*2"]})

    def test_a_big_import_gets_its_fast_file(self):
        self.enterContext(patch.dict(frappe.local.conf, {"storage_v2": 1}))
        node = drive.create_document(self.home, f"Big {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        fill_new_sheet(node, [[str(row * 10 + col) for col in range(10)] for row in range(2_100)], {})
        frappe.db.commit()
        self.run_asked()

        self.assertTrue(fast_copies.exists(rows.find_doc(node).id, 0))

    def test_drive_hears_of_edits_and_gets_a_version_and_the_text(self):
        self.addCleanup(frappe.cache.delete_value, followups.OWED_KEY)
        tab = Tab(self.node, OWNER, session_for(OWNER)).start()
        before = now_datetime()
        tab.push(tab.body(changed("<b>typed</b>", row=4, frame=2)))
        copy_jobs.make_copy(self.doc_id)
        followups.take_owed_versions()

        frappe.db.rollback()
        self.assertGreater(frappe.db.get_value("Drive Node", self.node, "content_modified"), before)
        self.assertIn("&lt;b&gt;typed&lt;/b&gt;", frappe.db.get_value("Sheet", {"node": self.node}, "html"))
        [version] = drive.list_versions(self.node)["rows"]
        self.assertEqual((version["kind"], version["owner"]), ("auto", OWNER))

        tab.push(tab.body(changed("again", row=5, frame=3)))
        copy_jobs.make_copy(self.doc_id)
        followups.take_owed_versions()
        self.assertEqual(len(drive.list_versions(self.node)["rows"]), 1, "ten minutes apart")

    def test_an_automatic_version_names_the_agent_that_saved_the_most(self):
        self.addCleanup(frappe.cache.delete_value, followups.OWED_KEY)
        frappe.set_user("Administrator")
        key = token_for(OWNER)
        frappe.db.commit()
        frappe.set_user(OWNER)
        tab = Tab(self.node, OWNER, None)
        tab.cookie = {"Authorization": key, "X-Frappe-Agent": "Claude"}
        edits = [changed("by an agent", row=row, frame=row - 2) for row in (4, 5, 6)]
        status, _ = tab.start().push(tab.body(*edits))
        self.assertEqual(status, 200)
        copy_jobs.make_copy(self.doc_id)
        followups.take_owed_versions()

        frappe.db.rollback()
        [version] = drive.list_versions(self.node)["rows"]
        self.assertEqual(
            (version["owner"], version["agent_via"], version["agent_name"]), (OWNER, "API", "Claude")
        )

    def test_purging_a_sheet_deletes_everything_it_had(self):
        with patch.object(frappe, "enqueue") as queued:
            SPEC.on_purge(docname_for_node(self.node))

        frappe.db.commit()
        [call] = [call for call in queued.call_args_list if call.args == (starts.DELETE_PURGED,)]
        starts.delete_purged(call.kwargs["doc_id"])

        for name in COLUMNS:
            key = "id" if name == DOC_TABLE else "doc_id"
            self.assertFalse(frappe.db.sql(f"SELECT 1 FROM `{name}` WHERE `{key}` = %s", self.doc_id), name)


def _with_saved_values(raw: bytes, values: dict[str, str]) -> bytes:
    """The xlsx `raw` with a last value saved after each of these formulas in its first worksheet, as Excel saves it."""
    out = io.BytesIO()
    with zipfile.ZipFile(io.BytesIO(raw)) as source, zipfile.ZipFile(out, "w") as target:
        for item in source.infolist():
            data = source.read(item)
            if item.filename == "xl/worksheets/sheet1.xml":
                text = data.decode()
                for formula, value in values.items():
                    assert f"{formula}<v></v>" in text, formula
                    text = text.replace(f"{formula}<v></v>", f"{formula}<v>{value}</v>")
                data = text.encode()
            target.writestr(item, data)
    return out.getvalue()
