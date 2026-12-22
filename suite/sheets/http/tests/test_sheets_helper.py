import uuid
from unittest.mock import patch

import frappe
from frappe.installer import update_site_config
from frappe.tests import IntegrationTestCase

from suite import drive
from suite.content import log, logged
from suite.sheets import content as sheets_content
from suite.sheets.content import agent
from suite.sheets.content.tests.support import require_converter
from suite.sheets.http import routes
from suite.sheets.http.tests.test_spreadsheet_writes import OWNER, delete_log
from suite.sheets.sync import rows
from suite.sheets.sync.tests.support import OpenSheet, typed
from suite.tests.test_skills import load_sheets_helper
from suite.tests.utils import ensure_user

sheets = load_sheets_helper()


class TestSheetsHelper(OpenSheet, IntegrationTestCase):
    """The skill's sheets.py edits a spreadsheet on the new sync through the real steps call, as an agent does."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(OWNER)
        logged.ensure_tables()
        frappe.db.commit()
        update_site_config("sheets_new_sync", "new")
        cls.addClassCleanup(update_site_config, "sheets_new_sync", "None")

    def setUp(self):
        super().setUp()
        require_converter(self)
        self.enterContext(patch.dict(frappe.local.conf, sheets_new_sync="new"))
        if log.mode(sheets_content.APP) != "on":
            sheets_content.turn_on()
            frappe.db.commit()

        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        root = drive.ensure_personal_root(OWNER)
        self.folder = frappe.db.get_value("Drive Root", root, "node")
        self.calls: list[tuple[str, dict]] = []

    def site(self, method: str, verb: str, fields: dict) -> object:
        self.calls.append((method.rpartition(".")[2], dict(fields)))
        return getattr(routes, method.rpartition(".")[2])(**fields)

    def create(self, sheets_: list[dict]) -> str:
        node = routes.spreadsheet_create(self.folder, f"Helper {uuid.uuid4().hex[:8]}", sheets_)["name"]
        self.addCleanup(delete_log, node)
        self.doc_id = rows.find_doc(node).id
        self.start_session()
        return node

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

    def insert_row_at_top(self) -> None:
        insert = {"op": "insert", "sheet": "0.1", "axis": "row", "ids": [self.session, 1, 1], "before": "0.1"}
        self.assertIn("rev", self.save(insert))

    def test_edits_from_its_read_land_where_the_cells_moved_in_one_steps_call(self):
        node = self.create(
            [
                {
                    "name": "Sales",
                    "rows": [["Region", "Amount"], ["North", 10], ["South", 20], ["Total", "=SUM(B2:B3)"]],
                }
            ]
        )
        wb = sheets.load_workbook(node, client=self.site)
        ws = wb["Sales"]
        read_rev = wb.rev
        self.insert_row_at_top()

        ws["A1"].font = sheets.Font(bold=True)
        ws["A1"].fill = sheets.PatternFill("solid", fgColor="F3F4F6")
        ws.insert_rows(4)
        ws["A4"], ws["B4"] = "West", 30
        ws["B5"] = "=SUM(B2:B4)"
        ws.column_dimensions["A"].width = 20
        ws.freeze_panes = "A2"
        rev = wb.save()

        [steps_call] = [fields for method, fields in self.calls if method == "spreadsheet_steps_apply"]
        self.assertEqual(steps_call["base_rev"], read_rev)
        self.assertEqual(rev, self.head(node))
        self.assertEqual(
            self.cells(node)["Sales"],
            {
                "A2": "Region",
                "B2": "Amount",
                "A3": "North",
                "B3": "10",
                "A4": "South",
                "B4": "20",
                "A5": "West",
                "B5": "30",
                "A6": "Total",
                "B6": "=SUM(B3:B5)",
            },
        )
        looks = routes.spreadsheet_read(node, "Sales!A1:B6", "formats,sizes")["sheets"][0]
        self.assertEqual(looks["formats"]["A2"], {"bold": True, "backgroundColor": "#f3f4f6"})
        self.assertEqual(list(looks["formats"]), ["A2"])
        self.assertEqual(looks["sizes"]["cols"]["A"]["size"], 145)
        self.assertEqual(routes.spreadsheet_describe(node)["sheets"][0]["frozen"], {"rows": 1, "cols": 0})

    def test_a_person_typing_in_a_cell_it_writes_refuses_the_save_whole(self):
        node = self.create([{"name": "Sales", "rows": [["Region"], ["North"]]}])
        wb = sheets.load_workbook(node, client=self.site)
        wb["Sales"]["A2"] = "East"
        wb["Sales"]["A1"].font = sheets.Font(bold=True)
        self.save(typed(A2="typed by a person"))
        head = self.head(node)

        with self.assertRaisesRegex(agent.WriteRefused, "^CHANGED: A2 on Sales"):
            wb.save()

        self.assertEqual(self.head(node), head)
        self.assertEqual(self.cells(node)["Sales"], {"A1": "Region", "A2": "typed by a person"})

    def test_rules_dropdowns_charts_sheets_and_sort_land_and_its_undo_takes_them_back(self):
        node = self.create(
            [{"name": "Data", "rows": [["Month", "Sales"], ["Jan", 20], ["Feb", 10], ["Mar", 30]]}]
        )
        wb = sheets.load_workbook(node, client=self.site)
        ws = wb["Data"]

        ws.conditional_formatting.add(
            "B2:B4",
            sheets.CellIsRule(operator=">", formula=["15"], fill=sheets.PatternFill(bgColor="FFC7CE")),
        )
        validation = sheets.DataValidation(type="list", formula1='"Open,Done"')
        ws.add_data_validation(validation)
        validation.add("C2:C4")
        chart = sheets.LineChart()
        chart.add_data(sheets.Reference(ws, min_col=2, min_row=1, max_row=4), titles_from_data=True)
        chart.set_categories(sheets.Reference(ws, min_col=1, min_row=2, max_row=4))
        ws.add_chart(chart, "E2")
        ws.sort("A1:B4", [("B", "desc")], header=True)
        ws.merge_cells("A6:B6")
        wb.create_sheet("Summary")
        ws.title = "Sales"
        read_rev = wb.rev
        rev = wb.save()

        self.assertEqual(self.cells(node)["Sales"]["A2"], "Mar")
        self.assertEqual(wb.sheetnames, ["Sales", "Summary"])
        objects = routes.spreadsheet_read(node, "Sales", "objects,merges")["sheets"][0]
        self.assertEqual(
            sorted({one["type"] for one in objects["objects"]}), ["chart", "condFormat", "validation"]
        )
        self.assertEqual(objects["merges"], ["A6:B6"])

        undo = wb.undo(rev)

        self.assertEqual(undo, self.head(node))
        self.assertEqual(wb.sheetnames, ["Data"])
        self.assertEqual(wb["Data"]["A2"].value, "Jan")
        self.assertEqual([method for method, _ in self.calls].count("spreadsheet_steps_apply"), 2)
        self.assertEqual(
            [fields.get("base_rev") for method, fields in self.calls if method == "spreadsheet_steps_apply"],
            [read_rev, None],
        )

    def head(self, node: str) -> int:
        return int(rows.find_doc(node).head_rev)
