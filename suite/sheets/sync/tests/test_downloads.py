import io
from unittest.mock import patch

import frappe
import openpyxl
from frappe.tests import IntegrationTestCase

from suite import drive
from suite.content import checker, convert
from suite.sheets import content as sheets_content
from suite.sheets.sync import downloads
from suite.sheets.sync.tables import ensure_tables
from suite.sheets.sync.tests.support import (
    OpenSheet,
    add_sheet,
    delete_sheet,
    keep_new_sheets_on_todays_sync,
    typed,
)
from suite.tests.utils import ensure_user

OWNER = "sheets-downloads-owner@example.com"
HAS_NODE = checker.usable_node(convert.NODE_MIN) and sheets_content.CONVERTER_BUILD.is_file()


def put(kind: str, value: dict, object_id: str = "", sheet: str = "0.1") -> dict:
    """A step that puts an object of `kind` on tab `sheet`."""
    return {
        "op": "put",
        "sheet": sheet,
        "type": kind,
        "id": object_id or f"{sheet}/{kind}",
        "value": value,
        "before": None,
    }


EVERYTHING = [
    typed(A1="Item", B1="Price", A2="Tea", B2="12.5", A3="Cake", B3="30", B4="=SUM(B2:B3)"),
    {"op": "format", "sheet": "0.1", "ranges": [[[[0, 1, 1]], None]], "set": {"bold": True}},
    {
        "op": "format",
        "sheet": "0.1",
        "ranges": [[[[0, 2, 3]], [[0, 2, 1]]]],
        "set": {"numberFormat": "currency:USD:2", "backgroundColor": "#fff2cc"},
    },
    {"op": "size", "sheet": "0.1", "axis": "col", "ids": [[0, 1, 1]], "set": {"size": 180}},
    {"op": "size", "sheet": "0.1", "axis": "row", "ids": [[0, 1, 1]], "set": {"size": 40, "manual": True}},
    {"op": "size", "sheet": "0.1", "axis": "col", "ids": [[0, 4, 1]], "set": {"hidden": True}},
    put("freeze", {"rows": 1, "cols": 1}),
    put("tabColor", {"color": "#0e7490"}),
    put("gridlines", {"hidden": True}),
    put("merge", {"range": ["0.6", "0.1", "0.6", "0.2"]}, "1.merge"),
    put(
        "condFormat",
        {
            "range": ["0.2", "0.2", "0.4", "0.2"],
            "order": 1,
            "condition": {"type": "gt", "value": "20"},
            "format": {"backgroundColor": "#ff0000"},
        },
        "1.condFormat",
    ),
    put(
        "chart",
        {
            "formula": "=Sheet1!A1:B3",
            "chartType": "bar",
            "hasHeader": True,
            "encoding": {"x": "0.1", "y": ["0.2"]},
            "position": {"x": 300, "y": 200, "width": 480, "height": 320},
        },
        "c1",
    ),
]


class TestDownloads(OpenSheet, IntegrationTestCase):
    def setUp(self):
        super().setUp()
        if not HAS_NODE:
            self.skipTest("needs Node and the built Sheets converter")

        ensure_tables()
        self.node = frappe.generate_hash(length=20)
        self.doc_id = add_sheet(self.node)
        self.addCleanup(delete_sheet, self.doc_id)
        self.start_session()

    def test_the_file_holds_what_the_sheet_shows_and_how_it_looks(self):
        answer = self.save(*EVERYTHING)
        self.assertIn("rev", answer)
        self.save(typed(B3="31"))

        book = openpyxl.load_workbook(io.BytesIO(downloads.xlsx(self.node)))
        self.assertEqual(book.sheetnames, ["Sheet1"])
        main = book["Sheet1"]
        self.assertEqual((main["A2"].value, main["B2"].value, main["B3"].value), ("Tea", 12.5, 31))
        self.assertEqual(main["B4"].value, "=SUM(B2:B3)")
        self.assertTrue(main["A1"].font.b)
        self.assertIn("$", main["B2"].number_format)
        self.assertEqual(main["B3"].fill.fgColor.rgb, "FFFFF2CC")
        self.assertIn("A6:B6", [str(merged) for merged in main.merged_cells.ranges])
        self.assertGreater(main.column_dimensions["A"].width, main.column_dimensions["B"].width)
        self.assertEqual(main.row_dimensions[1].height, 30)
        self.assertTrue(main.column_dimensions["D"].hidden)
        self.assertEqual(main.freeze_panes, "B2")
        self.assertFalse(main.sheet_view.showGridLines)
        self.assertEqual(main.sheet_properties.tabColor.rgb, "FF0E7490")
        self.assertIn("B2:B4", [str(rule.sqref) for rule in main.conditional_formatting])
        self.assertEqual(len(main._charts), 1)

        values = openpyxl.load_workbook(io.BytesIO(downloads.xlsx(self.node)), data_only=True)
        self.assertEqual(values["Sheet1"]["B4"].value, 43.5)

    def test_a_sheet_on_todays_sync_is_refused(self):
        keep_new_sheets_on_todays_sync(self)
        ensure_user(OWNER)
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        parent = frappe.db.get_value("Drive Root", drive.ensure_personal_root(OWNER), "node")
        old = drive.create_document(parent, "On today's sync", content_doctype="Sheet")
        self.addCleanup(frappe.db.rollback)

        with self.assertRaises(downloads.DownloadRefused) as refused:
            downloads.xlsx(old)

        self.assertEqual(refused.exception.reason, downloads.OLD_FORMAT)

    def test_a_file_that_takes_too_long_is_refused_with_no_file(self):
        self.save(typed(A1="1"))
        with (
            patch.object(downloads, "TIMEOUT_S", 0.001),
            self.assertRaises(downloads.DownloadRefused) as refused,
        ):
            downloads.xlsx(self.node)

        self.assertEqual(refused.exception.reason, downloads.TOO_SLOW)
