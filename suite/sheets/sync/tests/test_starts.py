import gzip
import json
import uuid
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.tests.test_api import make_request

from suite import drive
from suite.content import conversions, log
from suite.sheets import api
from suite.sheets import content as sheets_content
from suite.sheets.drive import docname_for_node
from suite.sheets.http.tests.test_sync_routes import Tab, typed
from suite.sheets.sync import rows, starts
from suite.sheets.sync.systems import system_of
from suite.sheets.sync.tests.support import delete_sheet, remove_test_users
from suite.tests.utils import ensure_user, session_for

OWNER = "sheets-starts-owner@example.com"
STRANGER = "sheets-starts-stranger@example.com"


def download(tab: Tab, path: str) -> tuple[int, dict]:
    """Answer one file of a saved copy, as a browser reads it."""
    response = make_request(
        target=tab.client.open,
        args=(f"/api/suite/sheets/{tab.node}/sync{path}",),
        kwargs={"method": "GET", "headers": {**tab.cookie, "X-Expected-User": tab.user}},
    )
    return response.status_code, json.loads(gzip.decompress(response.get_data()))


class TestStarts(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.addClassCleanup(remove_test_users, OWNER, STRANGER)

    def setUp(self):
        super().setUp()
        for user in (OWNER, STRANGER):
            ensure_user(user)

        sheets_content.turn_on()
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")

    def set_new_sync(self, setting: str | None) -> None:
        changed = patch.dict(frappe.local.conf)
        changed.start()
        self.addCleanup(changed.stop)
        frappe.local.conf.pop("sheets_new_sync", None)
        if setting is not None:
            frappe.local.conf["sheets_new_sync"] = setting

    def create(self) -> str:
        home = drive.personal_root_for(OWNER) or drive.ensure_personal_root(OWNER)
        node = drive.create_document(home, f"Start {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        frappe.db.commit()
        doc = rows.find_doc(node)
        if doc:
            self.addCleanup(delete_sheet, doc.id)

        return node

    def test_the_setting_decides_where_a_new_sheet_starts(self):
        systems = {}
        for setting in (None, "off", "test", "new"):
            self.set_new_sync(setting)
            systems[setting] = system_of(self.create())

        self.assertEqual(systems, {None: "new", "off": "old", "test": "old", "new": "new"})

    def test_a_chosen_sheet_starts_on_the_new_sync_only_when_the_site_allows_it(self):
        self.set_new_sync("off")
        with self.assertRaises(drive.DriveConflict):
            starts.create_test_sheet(OWNER)

        self.set_new_sync("test")
        node = starts.create_test_sheet(OWNER)
        self.addCleanup(delete_sheet, rows.find_doc(node).id)
        self.assertEqual(system_of(node), "new")

    def test_a_tab_opens_a_new_sheet_from_its_saved_copy_and_types_in_it(self):
        self.set_new_sync("new")
        node = self.create()
        tab = Tab(node, OWNER, session_for(OWNER)).start()

        opened = tab.ask("GET")[1]
        self.assertEqual((opened["copy"], opened["head"], opened["changes"]), (0, 0, []))

        status, first = download(tab, "/copy/0/0")
        [sheet] = first["head"]["tabs"]
        self.assertEqual((status, first["files"], first["chunks"]), (200, 1, {}))
        self.assertEqual((sheet["id"], sheet["name"], sheet["alive"]), ("0.1", "Sheet1", 1))

        self.assertEqual(tab.ask("GET", "/copy/0/1"), (404, {"collab": "not_found"}))
        self.assertEqual(tab.ask("GET", "/copy/9/0"), (404, {"collab": "not_found"}))
        self.assertEqual((opened["fast"], tab.ask("GET", "/copy/0/fast")[0]), (False, 404))
        self.assertEqual(tab.ask("GET", "/copy/0/head"), (400, {"collab": "malformed"}))
        self.assertEqual(tab.push(tab.body(typed("one")))[1]["answers"], [{"seq": 1, "rev": 1}])

        stranger = Tab(node, STRANGER, session_for(STRANGER))
        self.assertEqual(stranger.ask("GET", "/copy/0/0"), (404, {"collab": "not_found"}))

    def test_todays_system_never_opens_or_converts_it(self):
        self.set_new_sync("new")
        node = self.create()

        conversions.convert_document(sheets_content.APP, node)

        self.assertEqual(log.find(sheets_content.APP, node).mode, "moved")
        with self.assertRaises(drive.DriveConflict):
            api.get_sheet(docname_for_node(node))
