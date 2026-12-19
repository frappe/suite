import io
import re
import subprocess
import uuid
from unittest.mock import patch

import frappe
import openpyxl
from frappe.installer import update_site_config
from frappe.tests import IntegrationTestCase
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client

from suite import drive
from suite.composition.http import SKILLS
from suite.sheets.content import agent
from suite.sheets.content.agent import SheetsRefused, WriteBusy
from suite.sheets.content.tests.support import require_converter
from suite.sheets.content.tests.test_pushes import call_route
from suite.sheets.http import routes
from suite.sheets.http.tests.test_spreadsheet_writes import delete_log
from suite.sheets.sync import agent as sync_agent
from suite.sheets.sync import downloads
from suite.sheets.sync import node as node_child
from suite.sheets.sync.tests.support import keep_new_sheets_on_todays_sync
from suite.tests.utils import ensure_user, session_for

OWNER = "sheets-xlsx-owner@example.com"
READER = "sheets-xlsx-reader@example.com"
OUTSIDER = "sheets-xlsx-outsider@example.com"
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
PRICES = [
    {"name": "Data", "rows": [["Item", "Price"], ["Tea", 12.5], ["Cake", 30], ["Total", "=SUM(B2:B3)"]]}
]


class TestXlsxRoutes(IntegrationTestCase):
    CLIENT = get_test_client(use_cookies=False)

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        for user in (OWNER, READER, OUTSIDER):
            ensure_user(user)

        update_site_config("sheets_new_sync", "new")
        cls.addClassCleanup(update_site_config, "sheets_new_sync", "None")
        frappe.db.commit()

    def setUp(self):
        super().setUp()
        require_converter(self)
        self.enterContext(patch.dict(frappe.local.conf, sheets_new_sync="new"))
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        self.folder = frappe.db.get_value("Drive Root", drive.ensure_personal_root(OWNER), "node")
        self.title = f"Prices {uuid.uuid4().hex[:8]}"
        self.node = routes.spreadsheet_create(self.folder, self.title, PRICES)["name"]
        self.addCleanup(delete_log, self.node)

    def book(self, data: bytes, *, data_only: bool = False) -> openpyxl.Workbook:
        return openpyxl.load_workbook(io.BytesIO(data), data_only=data_only)

    def test_a_get_answers_the_spreadsheet_as_an_xlsx_file_named_by_its_title(self):
        frappe.db.commit()
        kwargs = {"method": "GET", "headers": {"Cookie": f"sid={session_for(OWNER)}"}}
        response = make_request(
            target=self.CLIENT.open, args=(f"/api/suite/sheets/spreadsheets/{self.node}/xlsx",), kwargs=kwargs
        )

        self.assertEqual(response.status_code, 200, response.get_data()[:300])
        self.assertEqual(response.mimetype, XLSX)
        self.assertEqual(response.headers["Content-Disposition"], f'attachment; filename="{self.title}.xlsx"')
        data = self.book(response.get_data())["Data"]
        self.assertEqual([cell.value for cell in data["A"]], ["Item", "Tea", "Cake", "Total"])
        self.assertEqual(data["B4"].value, "=SUM(B2:B3)")
        self.assertEqual(self.book(response.get_data(), data_only=True)["Data"]["B4"].value, 42.5)

    def test_a_save_puts_the_file_beside_the_spreadsheet_and_answers_its_node(self):
        saved = routes.spreadsheet_xlsx_save(self.node)

        self.assertEqual((saved["parent_node"], saved["title"]), (self.folder, f"{self.title}.xlsx"))
        stored, _mime = drive.read_file(saved["name"])
        self.assertEqual(self.book(stored.read(), data_only=True)["Data"]["B4"].value, 42.5)
        frappe.db.commit()
        self.assertEqual(routes.spreadsheet_xlsx_save(self.node)["title"], f"{self.title} (2).xlsx")

    def test_a_save_goes_to_the_folder_named_and_needs_adding_there(self):
        other = drive.ensure_folder(self.folder, f"Exports {uuid.uuid4().hex[:8]}")
        frappe.db.commit()
        self.assertEqual(routes.spreadsheet_xlsx_save(self.node, other)["parent_node"], other)

        frappe.db.commit()
        kwargs = {
            "method": "PUT",
            "headers": {"Cookie": f"sid={session_for(OWNER)}"},
            "json": {"role": drive.READ},
        }
        shared = make_request(
            target=self.CLIENT.open,
            args=(f"/api/suite/drive/nodes/{self.node}/grants/{READER}",),
            kwargs=kwargs,
        )
        self.assertEqual(shared.status_code, 200, shared.get_data(as_text=True))

        frappe.set_user(READER)
        self.assertEqual(self.book(routes.spreadsheet_xlsx(self.node).get_data())["Data"]["A2"].value, "Tea")
        with self.assertRaises((drive.DriveForbidden, drive.DriveNotFound)):
            routes.spreadsheet_xlsx_save(self.node)
        reader_root = frappe.db.get_value("Drive Root", drive.ensure_personal_root(READER), "node")
        self.assertEqual(routes.spreadsheet_xlsx_save(self.node, reader_root)["parent_node"], reader_root)

    def test_only_a_reader_of_the_spreadsheet_gets_its_file(self):
        frappe.set_user(OUTSIDER)
        with self.assertRaises(drive.DriveNotFound):
            routes.spreadsheet_xlsx(self.node)
        with self.assertRaises(drive.DriveNotFound):
            routes.spreadsheet_xlsx_save(self.node)

    def test_a_refused_download_is_named_and_saves_nothing(self):
        for reason, words in (
            (downloads.TOO_LARGE, "^TOO_LARGE: "),
            (downloads.TOO_SLOW, "^TOO_SLOW: "),
        ):
            frappe.cache.delete_value(agent.XLSX_REFUSED_KEY.format(node=self.node))
            with (
                self.subTest(reason),
                patch.object(downloads, "xlsx", side_effect=downloads.DownloadRefused(reason)),
                self.assertRaisesRegex(SheetsRefused, words),
            ):
                routes.spreadsheet_xlsx_save(self.node)

        self.assertFalse(
            frappe.db.exists("Drive Node", {"parent_node": self.folder, "title": f"{self.title}.xlsx"})
        )

    def test_a_file_past_the_converters_memory_is_refused_as_too_large(self):
        crashed = node_child.NodeOutOfMemory("exit 134: JavaScript heap out of memory")
        crashed.__cause__ = subprocess.CalledProcessError(134, ["node"])
        with (
            patch.object(node_child, "ask", side_effect=crashed),
            self.assertRaisesRegex(SheetsRefused, "^TOO_LARGE: "),
        ):
            routes.spreadsheet_xlsx(self.node)

    def test_a_converter_that_fails_on_the_file_is_named_as_failing_not_as_too_large(self):
        crashed = node_child.NodeFailed("exit 1: TypeError")
        crashed.__cause__ = subprocess.CalledProcessError(1, ["node"])
        with (
            patch.object(node_child, "ask", side_effect=crashed),
            patch.object(frappe, "log_error") as logged,
            self.assertRaisesRegex(SheetsRefused, "^FAILED: "),
        ):
            routes.spreadsheet_xlsx(self.node)

        logged.assert_called_once()

    def test_a_refused_download_is_refused_again_at_that_rev_until_a_write(self):
        with (
            patch.object(downloads, "TIMEOUT_S", 0.001),
            self.assertRaisesRegex(SheetsRefused, "^TOO_SLOW: "),
        ):
            routes.spreadsheet_xlsx(self.node)

        with patch.object(node_child, "ask", wraps=node_child.ask) as asked:
            with self.assertRaisesRegex(SheetsRefused, "^TOO_SLOW: "):
                routes.spreadsheet_xlsx(self.node)

            self.assertEqual(asked.call_count, 0)

        routes.spreadsheet_cells_write(self.node, "Data", "A2", [["Coffee"]])
        self.assertEqual(
            self.book(routes.spreadsheet_xlsx(self.node).get_data())["Data"]["A2"].value, "Coffee"
        )

    def test_the_guide_and_the_refusal_give_the_limits_a_download_is_held_to(self):
        cells, places, seconds = (
            f"{downloads.LIMITS['cells']:,}",
            f"{downloads.LIMITS['box']:,}",
            str(downloads.LIMITS["ms"] // 1000),
        )
        for page in ("agent-guide.md", "download.md"):
            text = (SKILLS / "suite-sheets" / page).read_text(encoding="utf-8")
            with self.subTest(page):
                self.assertIn(f"{cells} cells", text)
                self.assertIn(f"{places} places", text)
                self.assertIn(f"{seconds} seconds", text)

        with (
            patch.object(downloads, "xlsx", side_effect=downloads.DownloadRefused(downloads.TOO_LARGE)),
            self.assertRaisesRegex(SheetsRefused, re.escape(f"{cells} cells")),
        ):
            routes.spreadsheet_xlsx(self.node)

    def test_a_title_becomes_a_file_name_a_header_carries(self):
        for title, name in (
            ("Prices", "Prices.xlsx"),
            ('Q1 "plan"\nfinal', "Q1 planfinal.xlsx"),
            ("a/b\\c", "abc.xlsx"),
            ("Imported.xlsx", "Imported.xlsx"),
            (" .. ", "Spreadsheet.xlsx"),
        ):
            with self.subTest(title):
                self.assertEqual(agent.xlsx_name(title), name)

    def test_a_title_in_any_script_names_the_file_in_a_header_a_server_can_send(self):
        suffix = uuid.uuid4().hex[:8]
        node = routes.spreadsheet_create(self.folder, f"दाम ₹ {suffix}", PRICES)["name"]
        self.addCleanup(delete_log, node)

        disposition = routes.spreadsheet_xlsx(node).headers["Content-Disposition"]

        disposition.encode("latin-1")
        self.assertIn(
            f"filename*=UTF-8''%E0%A4%A6%E0%A4%BE%E0%A4%AE%20%E2%82%B9%20{suffix}.xlsx", disposition
        )

    def test_a_spreadsheet_on_todays_sync_is_refused(self):
        keep_new_sheets_on_todays_sync(self)
        old = routes.spreadsheet_create(self.folder, f"Old {uuid.uuid4().hex[:8]}", PRICES)["name"]
        self.addCleanup(delete_log, old)

        with self.assertRaisesRegex(SheetsRefused, "NEW_SYNC_ONLY"):
            routes.spreadsheet_xlsx(old)

    def test_no_free_calculation_place_answers_busy(self):
        with (
            patch.object(downloads, "xlsx", side_effect=sync_agent.NoPlace),
            self.assertRaises(WriteBusy),
        ):
            routes.spreadsheet_xlsx(self.node)

    def test_downloads_and_saves_each_have_the_values_reads_limit(self):
        frappe.cache.delete_keys("rl:suite.sheets")
        self.addCleanup(frappe.cache.delete_keys, "rl:suite.sheets")

        for _read in range(routes.VALUES_A_MINUTE):
            with self.assertRaises(drive.DriveError):
                call_route(routes.spreadsheet_xlsx, "no node")

        with self.assertRaises(frappe.RateLimitExceededError):
            call_route(routes.spreadsheet_xlsx, "no node")

        for _save in range(routes.VALUES_A_MINUTE):
            with self.assertRaises(drive.DriveError):
                call_route(routes.spreadsheet_xlsx_save, "no node")

        with self.assertRaises(frappe.RateLimitExceededError):
            call_route(routes.spreadsheet_xlsx_save, "no node")
