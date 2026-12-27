import json
import uuid
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils.logging import connection_for

from suite import drive
from suite.sheets import content as sheets_content
from suite.sheets.doctype.sheet.storage import encode_sheets_data
from suite.sheets.patches import move_waiting_imports
from suite.sheets.sync import imports, rows, starts
from suite.sheets.sync.tests.support import remove_test_users
from suite.tests.utils import ensure_user

OWNER = "sheets-move-imports-owner@example.com"
WORKBOOK = '{"sheet": {"sheets": {"Data": {"rows": {"0": ["Name", "Amount"]}}}}}'


class TestMoveWaitingImports(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.addClassCleanup(remove_test_users, OWNER)

    def setUp(self):
        super().setUp()
        ensure_user(OWNER)
        sheets_content.turn_on()
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        self.home = drive.personal_root_for(OWNER) or drive.ensure_personal_root(OWNER)

    def sheet(self, body: str, *, started: bool = False) -> str:
        """A sheet as an import left it before the import table: a moved log, its workbook in `sheets_data`, and no
        row on the new sync unless it `started`."""
        node = drive.create_document(self.home, f"Waits {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        if not started:
            starts.delete_rows(rows.find_doc(node).id)
        frappe.db.set_value("Sheet", {"node": node}, "sheets_data", body)
        return node

    def test_an_import_that_waited_in_the_old_body_waits_in_the_table_and_keeps_its_old_body(self):
        stored = encode_sheets_data(WORKBOOK)
        waiting, started = self.sheet(stored), self.sheet(stored, started=True)
        self.assertFalse(imports.is_waiting(waiting))

        move_waiting_imports.execute()
        move_waiting_imports.execute()

        self.assertTrue(imports.is_waiting(waiting))
        self.assertEqual(imports.waited_workbook(waiting), WORKBOOK)
        self.assertEqual(frappe.db.get_value("Sheet", {"node": waiting}, "sheets_data"), stored)
        self.assertIsNone(imports.waited_workbook(started))

    def test_an_old_body_that_cant_be_read_is_logged_and_left(self):
        broken = self.sheet(encode_sheets_data("not a workbook"))

        move_waiting_imports.execute()

        self.assertIsNone(imports.waited_workbook(broken))
        logged = {"method": move_waiting_imports.FAILED, "error": ["like", f"%{broken}%"]}
        self.assertEqual(connection_for("Error Log").count("Error Log", logged), 1)

    def test_the_notes_of_an_import_that_started_are_copied_for_its_first_open(self):
        started = self.sheet("{}", started=True)
        doc = rows.find_doc(started)
        notes = {"dropped": ["charts"], "lineage": doc.lineage, "rev": int(doc.head_rev)}
        frappe.db.set_value(
            "Sheet", {"node": started}, "sheets_data", encode_sheets_data(json.dumps({"import_notes": notes}))
        )

        move_waiting_imports.execute()

        self.assertEqual(imports.notes_of(doc), {"dropped": ["charts"]})
        self.assertIsNone(imports.waited_workbook(started))
        self.assertFalse(imports.is_waiting(started))

    def test_a_row_that_fails_is_logged_and_the_others_are_still_copied(self):
        odd = self.sheet(encode_sheets_data("[]"), started=True)
        waiting = self.sheet(encode_sheets_data(WORKBOOK))

        move_waiting_imports.execute()

        self.assertEqual(imports.waited_workbook(waiting), WORKBOOK)
        logged = {"method": move_waiting_imports.FAILED, "error": ["like", f"%{odd}%"]}
        self.assertEqual(connection_for("Error Log").count("Error Log", logged), 1)

    def test_a_deadlock_fails_the_patch_so_the_next_migrate_runs_it_again(self):
        waiting = self.sheet(encode_sheets_data(WORKBOOK))

        with patch.object(move_waiting_imports, "keep", side_effect=frappe.QueryDeadlockError("deadlock")):
            with self.assertRaises(frappe.QueryDeadlockError):
                move_waiting_imports.execute()

        logged = {"method": move_waiting_imports.FAILED, "error": ["like", f"%{waiting}%"]}
        self.assertEqual(connection_for("Error Log").count("Error Log", logged), 0)
