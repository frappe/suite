import io
import json
import uuid
from unittest.mock import patch

import frappe
import openpyxl
from frappe.tests import IntegrationTestCase
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client
from frappe.utils.logging import connection_for

from suite import drive
from suite.sheets.sync import converts, downloads
from suite.sheets.sync.tests.support import keep_new_sheets_on_todays_sync, remove_test_users
from suite.tests.utils import ensure_user, session_for

OWNER = "sheets-unmoved-owner@example.com"
READER = "sheets-unmoved-reader@example.com"
OUTSIDER = "sheets-unmoved-outsider@example.com"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
HTML = (
    "<table><caption>Budget</caption><tbody><tr><th></th><th>A</th><th>C</th></tr>"
    "<tr><th>1</th><td>Item</td><td>Cost</td></tr>"
    '<tr><th>3</th><td>Tea</td><td>12.5</td></tr><tr><th>4</th><td colspan="1"></td><td>=C3*2</td></tr>'
    "</tbody></table><table><caption>Notes</caption><tbody><tr><th></th><th>B</th></tr>"
    "<tr><th>2</th><td>a &amp; b</td></tr></tbody></table>"
)


class TestUnmovedSheet(IntegrationTestCase):
    CLIENT = get_test_client(use_cookies=False)

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.addClassCleanup(remove_test_users, OWNER, READER, OUTSIDER)
        for user in (OWNER, READER, OUTSIDER):
            ensure_user(user)

        connection_for("Error Log")
        frappe.db.commit()

    def setUp(self):
        super().setUp()
        keep_new_sheets_on_todays_sync(self)
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        parent = frappe.db.get_value("Drive Root", drive.ensure_personal_root(OWNER), "node")
        self.title = f"Unmoved {uuid.uuid4().hex[:8]}"
        self.node = drive.create_document(parent, self.title, content_doctype="Sheet")
        docname = frappe.db.get_value("Drive Node", self.node, "content_docname")
        frappe.db.set_value("Sheet", docname, "html", HTML)
        frappe.db.commit()
        self.addCleanup(self.clean_up)

    def clean_up(self):
        frappe.set_user("Administrator")
        connection_for("Error Log").delete("Error Log", {"reference_name": self.node})
        frappe.db.commit()

    def fail_convert(self, times: int) -> None:
        for _ in range(times):
            converts.log_outcome({}, {self.node: "the converter failed: exit 1: boom"})
        frappe.db.commit()

    def ask(self, user: str, path: str):
        kwargs = {"method": "GET", "headers": {"Cookie": f"sid={session_for(user)}", "X-Expected-User": user}}
        return make_request(
            target=self.CLIENT.open,
            args=(f"/api/suite/sheets/{path.format(node=self.node)}",),
            kwargs=kwargs,
        )

    def share(self, user: str) -> None:
        kwargs = {
            "method": "PUT",
            "headers": {"Cookie": f"sid={session_for(OWNER)}"},
            "json": {"role": drive.READ},
        }
        shared = make_request(
            target=self.CLIENT.open,
            args=(f"/api/suite/drive/nodes/{self.node}/grants/{user}",),
            kwargs=kwargs,
        )
        self.assertEqual(shared.status_code, 200, shared.get_data(as_text=True))

    def test_a_sheet_the_convert_gave_up_on_opens_as_unmoved_and_others_as_old(self):
        self.assertFalse(converts.is_given_up(self.node))
        self.assertEqual(json.loads(self.ask(OWNER, "{node}/sync").get_data()), {"state": "old"})

        self.fail_convert(converts.MAX_TRIES - 1)
        self.assertFalse(converts.is_given_up(self.node))
        self.assertEqual(json.loads(self.ask(OWNER, "{node}/sync").get_data()), {"state": "old"})

        self.fail_convert(1)
        self.assertTrue(converts.is_given_up(self.node))
        self.assertEqual(json.loads(self.ask(OWNER, "{node}/sync").get_data()), {"state": "unmoved"})

    def test_a_reader_is_told_it_is_unmoved_and_an_outsider_is_not(self):
        self.fail_convert(converts.MAX_TRIES)
        self.share(READER)
        self.assertEqual(json.loads(self.ask(READER, "{node}/sync").get_data()), {"state": "unmoved"})
        self.assertIn(self.ask(OUTSIDER, "{node}/sync").status_code, (403, 404))

    def test_the_file_of_an_unmoved_sheet_holds_what_was_typed_one_tab_each(self):
        self.fail_convert(converts.MAX_TRIES)
        response = self.ask(OWNER, "spreadsheets/{node}/xlsx")

        self.assertEqual(response.status_code, 200, response.get_data()[:300])
        self.assertEqual(response.mimetype, XLSX)
        self.assertEqual(response.headers["Content-Disposition"], f'attachment; filename="{self.title}.xlsx"')
        book = openpyxl.load_workbook(io.BytesIO(response.get_data()))
        self.assertEqual(book.sheetnames, ["Budget", "Notes"])
        budget = book["Budget"]
        self.assertEqual((budget["A1"].value, budget["C1"].value), ("Item", "Cost"))
        self.assertEqual((budget["A3"].value, budget["C3"].value), ("Tea", 12.5))
        self.assertEqual((budget["A4"].value, budget["C4"].value), (None, "=C3*2"))
        self.assertEqual(book["Notes"]["B2"].value, "a & b")

    def test_the_file_needs_read_access_and_a_reader_gets_it(self):
        self.fail_convert(converts.MAX_TRIES)
        self.assertIn(self.ask(OUTSIDER, "spreadsheets/{node}/xlsx").status_code, (403, 404))
        self.share(READER)
        self.assertEqual(self.ask(READER, "spreadsheets/{node}/xlsx").status_code, 200)

    def test_a_sheet_still_trying_to_convert_is_not_built_from_its_copy(self):
        self.fail_convert(converts.MAX_TRIES - 1)
        response = self.ask(OWNER, "spreadsheets/{node}/xlsx")
        self.assertNotEqual(response.status_code, 200)
        self.assertIn("NEW_SYNC_ONLY", response.get_data(as_text=True))

    def test_an_unmoved_sheet_with_no_readable_copy_is_refused_in_words(self):
        self.fail_convert(converts.MAX_TRIES)
        docname = frappe.db.get_value("Drive Node", self.node, "content_docname")
        frappe.db.set_value("Sheet", docname, "html", "")
        frappe.db.commit()
        response = self.ask(OWNER, "spreadsheets/{node}/xlsx")
        self.assertNotEqual(response.status_code, 200)
        self.assertIn("NO_COPY", response.get_data(as_text=True))

    def test_an_unmoved_sheet_with_too_many_cells_is_refused_as_too_large(self):
        self.fail_convert(converts.MAX_TRIES)
        with patch.dict(downloads.LIMITS, cells=1):
            response = self.ask(OWNER, "spreadsheets/{node}/xlsx")
        self.assertNotEqual(response.status_code, 200)
        self.assertIn("TOO_LARGE", response.get_data(as_text=True))

    def test_a_copy_of_it_is_refused_with_why_and_makes_no_sheet(self):
        sheets = frappe.db.count("Sheet")
        parent = frappe.db.get_value("Drive Node", self.node, "parent_node")

        with self.assertRaisesRegex(drive.DriveConflict, "still being moved"):
            drive.copy(self.node, parent)
        frappe.db.rollback()
        self.fail_convert(converts.MAX_TRIES)
        with self.assertRaisesRegex(drive.DriveConflict, "couldn't be moved"):
            drive.copy(self.node, parent)

        frappe.db.rollback()
        self.assertEqual(frappe.db.count("Sheet"), sheets)
