"""Ordinary-user reads of a drawing's old scene, and the row refusing writes once the drawing is live."""

import json
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite import content, draw, drive
from suite.draw.content import APP
from suite.drive._core.access import grant
from suite.drive._core.roots import personal_root_for
from suite.drive.framework import principals_for
from suite.tests.utils import ensure_user

OWNER = "draw-save-owner@example.com"
READER = "draw-save-reader@example.com"
STRANGER = "draw-save-stranger@example.com"
BOX = {"id": "box", "x": 1, "y": 2, "width": 30, "height": 40, "rotation": 0, "cornerRadius": 0}
EDITED_SCENE = json.dumps({"rectangles": [BOX], "lines": []})


class TestDrawingDocuments(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        for user in (OWNER, READER, STRANGER):
            ensure_user(user)
        savepoint = "draw_test_" + frappe.generate_hash(length=10)
        frappe.db.savepoint(savepoint)
        self.addCleanup(frappe.db.rollback, save_point=savepoint)
        frappe.set_user(OWNER)
        self.node = drive.create_document(
            personal_root_for(OWNER), "Save protection", content_doctype="Drawing"
        )
        self.body = draw.get_drawing(self.node)
        grant(self.node, READER, drive.READ, principals_for())
        self.addCleanup(frappe.set_user, "Administrator")

    def test_stranger_and_guest_without_a_link_cannot_read(self):
        for user in (STRANGER, "Guest"):
            with self.subTest(user=user):
                frappe.set_user(user)
                with self.assertRaises(drive.DriveNotFound):
                    draw.get_drawing(self.node)
        frappe.set_user(READER)
        self.assertEqual(draw.get_drawing(self.node)["content"], self.body["content"])

    def test_a_guest_holding_a_share_link_reads_the_old_scene(self):
        principal = grant(self.node, "$LINK", drive.READ, principals_for())["principal"]
        token = principal.removeprefix("$LINK:")
        frappe.set_user("Guest")
        frappe.local.request = Request(EnvironBuilder(headers={"X-Drive-Links": token}).get_environ())
        self.addCleanup(setattr, frappe.local, "request", None)

        with patch("suite.drive.framework.public_links_allowed", return_value=True):
            self.assertEqual(draw.get_drawing(self.node)["content"], self.body["content"])

    def test_a_new_drawing_is_live_and_its_row_refuses_a_scene(self):
        self.assertIsNotNone(content.find(APP, self.node))
        self.assertNotIn("conversion", self.body)
        document = frappe.get_doc("Drawing", self.body["name"])
        document.content = EDITED_SCENE

        with self.assertRaises(drive.DriveConflict):
            document.save()

        self.assertEqual(draw.get_drawing(self.node)["content"], self.body["content"])

    def test_a_non_drawing_node_is_a_missing_drawing(self):
        with self.assertRaises(draw.DrawingNotFound):
            draw.get_drawing(personal_root_for(OWNER))
