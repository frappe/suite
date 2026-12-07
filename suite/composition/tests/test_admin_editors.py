"""A Suite Admin with only Comment access cannot save through any product's editor (ADR 0001)."""

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite import drive
from suite.drive.http.routes import node_put_grant
from suite.sheets.content.tests.test_pushes import opened
from suite.sheets.http import routes as sheets_routes
from suite.sheets.sync.tests.support import keep_new_sheets_on_todays_sync
from suite.slides.http import routes as slides_routes
from suite.tests.utils import ensure_user
from suite.writer import create_document
from suite.writer.content.tests.drive_callback_case import exported
from suite.writer.http import routes as writer_routes


class TestAdminEditorRefusals(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        self.addCleanup(frappe.set_user, "Administrator")
        self.enterContext(patch("frappe.publish_realtime"))
        suffix = frappe.generate_hash(length=8)
        self.owner = f"editors-owner-{suffix}@example.test"
        self.admin = f"editors-admin-{suffix}@example.test"
        for user in (self.owner, self.admin):
            ensure_user(user)
        frappe.get_doc("User", self.admin).add_roles("Suite Admin")
        root = drive.personal_root_for(self.owner)
        self.owner_root = frappe.db.get_value("Drive Root", root, "node")
        frappe.set_user(self.owner)

    def _open_as_commenter(self, node: str) -> None:
        node_put_grant(node, self.admin, drive.COMMENT)
        frappe.set_user(self.admin)

    def test_a_sheet_save_is_refused(self):
        keep_new_sheets_on_todays_sync(self)
        original = [{"name": "Budget", "rows": [["Travel"]]}]
        node = sheets_routes.spreadsheet_create(self.owner_root, "Budget", original)["name"]
        self._open_as_commenter(node)

        with self.assertRaises(drive.DriveForbidden):
            sheets_routes.spreadsheet_cells_write(node, "Budget", "A1", [["Equipment"]])

        header, _ = opened(node)
        self.assertFalse(header["can_write"])

        frappe.set_user(self.owner)
        self.assertEqual(sheets_routes.spreadsheet_read(node)["sheets"], original)

    def test_a_writer_save_is_refused(self):
        node = create_document(self.owner_root, "Plan", "<p>Original plan</p>")
        self._open_as_commenter(node)

        with self.assertRaises(drive.DriveForbidden):
            writer_routes.document_write(node, "Unapproved paragraph", "append")

        frappe.set_user(self.owner)
        self.assertEqual(exported(node, "markdown"), "Original plan")

    def test_a_slides_save_is_refused(self):
        original = [{"elements": [{"type": "text", "content": "<p>Original pitch</p>"}]}]
        node = slides_routes.presentation_create(self.owner_root, "Pitch", original)["name"]
        self._open_as_commenter(node)

        change = [{"elements": [{"type": "text", "content": "<p>Unapproved slide</p>"}]}]
        with self.assertRaises(drive.DriveForbidden):
            slides_routes.presentation_write(node, change, "append")

        frappe.set_user(self.owner)
        (slide,) = slides_routes.presentation_read(node)["slides"]
        (element,) = slide["elements"]
        self.assertIn("Original pitch", element["content"])
