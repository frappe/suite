import json
import secrets
import uuid
from threading import Event, Thread
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils.background_jobs import get_redis_conn

from suite import drive
from suite.sheets import api, fill_new_sheet
from suite.sheets import content as sheets_content
from suite.sheets import drive as sheets_drive
from suite.sheets.doctype.sheet.storage import decode_sheets_data
from suite.sheets.sync import imports, places, rows
from suite.sheets.sync import node as node_child
from suite.sheets.sync.tests.support import remove_test_users
from suite.sheets.sync.tests.test_copy_jobs import HAS_NODE
from suite.sheets.sync.tests.test_places import GAVE_UP, own_keys
from suite.sheets.sync.tests.test_places import clear as forget_every_calculation
from suite.tests.utils import ensure_user

OWNER = "sheets-imports-owner@example.com"
CHECK = "suite.sheets.sync.imports.queue_interrupted"


class TestImportTable(IntegrationTestCase):
    """A sheet that waits for its first cells keeps them in the import table, never in its row's old body."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.addClassCleanup(remove_test_users, OWNER)

    def setUp(self):
        super().setUp()
        ensure_user(OWNER)
        sheets_content.turn_on()
        self.enterContext(patch.object(places, "request_calculation"))
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        self.home = drive.personal_root_for(OWNER) or drive.ensure_personal_root(OWNER)

    def waiting_sheet(self, rows: list[list[str | None]]) -> str:
        node = drive.create_document(self.home, f"Import {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        fill_new_sheet(node, rows, {})
        return node

    def cells(self, workbook: str | None) -> dict:
        return json.loads(workbook or "{}")["sheet"]["sheets"]["Sheet1"]["rows"]

    def test_the_cells_wait_in_the_import_table_and_the_old_body_stays_empty(self):
        node = self.waiting_sheet([["Budget", "12"]])

        self.assertTrue(imports.is_waiting(node))
        self.assertEqual(imports.waiting_nodes().count(node), 1)
        self.assertEqual(self.cells(imports.waited_workbook(node)), {"0": ["Budget", "12"]})
        self.assertIsNone(frappe.db.get_value("Sheet", {"node": node}, "sheets_data"))
        self.assertEqual(imports.preview_of(node)["tabs"][0]["rows"], {"0": ["Budget", "12"]})

    def test_a_tab_that_falls_back_to_the_old_load_reads_the_cells_it_waits_for(self):
        node = self.waiting_sheet([["Budget"]])
        docname = frappe.db.get_value("Sheet", {"node": node}, "name")

        plain = api.get_sheet(docname)["sheets_data"]
        packed = api.get_sheet(docname, compressed=1)["sheets_data"]

        self.assertEqual(self.cells(plain), {"0": ["Budget"]})
        self.assertEqual(decode_sheets_data(packed), plain)

    def test_a_copy_of_a_waiting_sheet_waits_for_the_same_cells(self):
        source = self.waiting_sheet([["Budget"]])

        copy = drive.copy(source, self.home)

        self.assertTrue(imports.is_waiting(copy))
        self.assertEqual(imports.waited_workbook(copy), imports.waited_workbook(source))

    def test_cells_over_the_size_limit_are_refused_before_they_wait(self):
        node = drive.create_document(self.home, f"Import {uuid.uuid4().hex[:8]}", content_doctype="Sheet")

        with (
            patch.object(imports, "MAX_SHEETS_DATA_BYTES", 10),
            self.assertRaisesRegex(frappe.ValidationError, "limit"),
        ):
            fill_new_sheet(node, [["Budget", "12"]], {})

        self.assertFalse(imports.is_waiting(node))

    def test_a_purge_forgets_what_the_table_keeps(self):
        node = self.waiting_sheet([["Budget"]])
        docname = frappe.db.get_value("Sheet", {"node": node}, "name")

        sheets_drive.purge_sheet(docname)

        self.assertFalse(imports.is_waiting(node))
        self.assertIsNone(imports.waited_workbook(node))


class TestInterruptedImports(IntegrationTestCase):
    """An import that nothing in the calculation places remembers any more, as after a restart or a dead job."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.addClassCleanup(remove_test_users, OWNER)

    def setUp(self):
        super().setUp()
        if not HAS_NODE:
            self.skipTest("needs Node and the built Sheets converter")

        ensure_user(OWNER)
        sheets_content.turn_on()
        self.enterContext(own_keys())
        forget_every_calculation()
        self.addCleanup(forget_every_calculation)
        self.made: list[str] = []
        all_waiting = imports.waiting_nodes
        for started in (
            patch.object(places, "queue_worker"),
            patch.object(imports, "waiting_nodes", lambda: [n for n in all_waiting() if n in self.made]),
        ):
            started.start()
            self.addCleanup(started.stop)

        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        self.home = drive.personal_root_for(OWNER) or drive.ensure_personal_root(OWNER)
        self.redis = get_redis_conn()

    def waiting_sheet(self) -> str:
        node = drive.create_document(self.home, f"Import {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        fill_new_sheet(node, [["Budget"]], {})
        frappe.db.commit()
        self.made.append(node)
        for key in (imports.FAILED_KEY, imports.REQUEUES_KEY):
            self.addCleanup(frappe.cache.delete_value, key.format(node))
        return node

    def check(self) -> None:
        """Run the scheduled checks, as one scheduler tick does."""
        places.queue_waiting()
        imports.queue_interrupted()

    def is_live(self, node: str) -> bool:
        frappe.db.rollback()
        return rows.find_doc(node) is not None

    def waits(self, node: str) -> bool:
        calculation = json.dumps([imports.START, node])
        return self.redis.zscore(places.site_key("waiting"), calculation) is not None

    def test_the_scheduled_check_finishes_an_import_a_restart_forgot(self):
        self.assertIn(CHECK, frappe.get_hooks("scheduler_events")["all"])
        node = self.waiting_sheet()
        self.assertTrue(imports.waiting_nodes() == [node] and self.waits(node))
        forget_every_calculation()

        places.queue_waiting()
        places.run_oldest()
        self.assertFalse(self.is_live(node), "nothing in the places remembers it")

        self.check()
        places.run_oldest()
        self.assertTrue(self.is_live(node))
        self.assertEqual(imports.waiting_nodes(), [])

    def test_an_import_that_is_still_running_is_never_started_twice(self):
        node = self.waiting_sheet()
        converting, finish = Event(), Event()
        self.addCleanup(finish.set)
        asked = []
        ask = node_child.ask

        def slow_ask(*args):
            asked.append(node)
            converting.set()
            finish.wait(30)
            return ask(*args)

        site = frappe.local.site

        def work() -> None:
            frappe.init(site)
            frappe.connect()
            places.run_oldest()
            frappe.destroy()

        with patch.object(node_child, "ask", slow_ask):
            worker = Thread(target=work)
            worker.start()
            self.addCleanup(worker.join)
            self.assertTrue(converting.wait(30))
            for _ in range(3):
                self.check()
                places.run_oldest()

            self.assertFalse(self.waits(node))
            finish.set()
            worker.join()

        self.assertEqual(asked, [node])
        self.assertTrue(self.is_live(node))

    def test_an_import_whose_worker_keeps_dying_is_given_up_and_left_alone(self):
        node = self.waiting_sheet()
        calculation = json.dumps([imports.START, node])
        for _ in range(places.MAX_RUNS):
            self.assertEqual(places.start_oldest(self.redis, secrets.token_hex(16)), calculation.encode())
            self.redis.delete(places.sheet_key(calculation))
            self.check()

        gave_up = frappe.get_all("Error Log", {"method": GAVE_UP, "error": ["like", f"%for sheet {node}:%"]})
        self.assertEqual(len(gave_up), 1)
        self.check()
        self.assertFalse(self.waits(node))
        self.assertEqual(imports.waiting_state(node), "preparing", "someone opening it still tries again")
        self.assertTrue(self.waits(node))

    def test_an_import_the_converter_keeps_failing_on_is_retried_a_few_times_then_left(self):
        node = self.waiting_sheet()
        with patch.object(node_child, "ask", side_effect=node_child.NodeFailed("gone")) as ask:
            places.run_oldest()
            for _ in range(imports.MAX_REQUEUES + 1):
                self.check()
                self.assertFalse(self.waits(node), "it waits while it shows failed")
                frappe.cache.delete_value(imports.FAILED_KEY.format(node))
                self.check()
                places.run_oldest()

        self.assertEqual(ask.call_count, 1 + imports.MAX_REQUEUES)
        self.assertFalse(self.is_live(node))
