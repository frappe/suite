# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt
"""The old body endpoint on a linked sheet answers through Drive.

`/d/<node>` opens a sheet with the access the Drive session has, and that
includes a Guest who holds a share link, whom the live room does not take.
So `get_sheet` must read the request's `X-Drive-Links` header the way Drive
does. A trashed sheet opens read-only for its owner, and not at all through a
share link until it is restored (Drive spec §6.10).
"""

from __future__ import annotations

from contextlib import contextmanager

import frappe
from frappe.tests import IntegrationTestCase
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite import drive
from suite.sheets import api
from suite.sheets.sync.tests.support import keep_new_sheets_on_todays_sync
from suite.tests.utils import ensure_user

OWNER = "sheets-link-owner@example.com"
STRANGER = "sheets-link-stranger@example.com"
EDITOR = "sheets-link-editor@example.com"
DRIVE = "/api/suite/drive"
REFUSED = (frappe.PermissionError, drive.DriveError)


@contextmanager
def link_header(*codes: str):
    """Carry the given link codes in `X-Drive-Links`, as the Drive client does."""
    environ = EnvironBuilder(
        path="/api/method/suite.sheets.api.get_sheet", headers={"X-Drive-Links": ",".join(codes)}
    )
    previous = getattr(frappe.local, "request", None)
    frappe.local.request = Request(environ.get_environ())
    try:
        yield
    finally:
        frappe.local.request = previous


class TestSheetBodyThroughDrive(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        for user in (OWNER, STRANGER, EDITOR):
            ensure_user(user)
        frappe.db.commit()

    CLIENT = get_test_client(use_cookies=False)

    def setUp(self):
        super().setUp()
        frappe.set_user(OWNER)
        keep_new_sheets_on_todays_sync(self)
        self.addCleanup(frappe.set_user, "Administrator")
        self.name = api.create_sheet(title=f"Linked {frappe.generate_hash(6)}")
        self.node = frappe.db.get_value("Sheet", self.name, "node")
        frappe.db.commit()
        self.owner_sid = self._session_for(OWNER)
        self.addCleanup(self._drop)

    @staticmethod
    def _session_for(user: str) -> str:
        from frappe.auth import CookieManager, LoginManager
        from frappe.utils import set_request

        kept = {
            name: getattr(frappe.local, name, None)
            for name in ("request", "session", "login_manager", "cookie_manager")
        }
        set_request(path="/")
        try:
            frappe.local.cookie_manager = CookieManager()
            frappe.local.login_manager = LoginManager()
            frappe.local.login_manager.login_as(user)
            sid = frappe.session.sid
        finally:
            for name, value in kept.items():
                if value is None:
                    try:
                        delattr(frappe.local, name)
                    except AttributeError:
                        pass
                else:
                    setattr(frappe.local, name, value)
        frappe.db.commit()
        return sid

    def _drive(self, method: str, path: str, body: dict | None = None) -> dict:
        """Send one Drive request as the owner, then read what it committed."""
        frappe.db.commit()
        kwargs = {"method": method, "headers": {"Cookie": f"sid={self.owner_sid}"}}
        if body is not None:
            kwargs["json"] = body
        response = make_request(target=self.CLIENT.open, args=(f"{DRIVE}/{path}",), kwargs=kwargs)
        frappe.db.rollback()
        self.assertLess(response.status_code, 300, response.get_data(as_text=True))
        return response.get_json() or {}

    def _drop(self):
        frappe.set_user("Administrator")
        frappe.db.rollback()
        if not frappe.db.exists("Drive Node", self.node):
            return
        if frappe.db.get_value("Drive Node", self.node, "state") != "Trashed":
            self._trash()
        self._drive("DELETE", f"nodes/{self.node}")

    def _link(self, role: int) -> str:
        answer = self._drive("PUT", f"nodes/{self.node}/grants/$LINK", {"role": role})
        return answer["data"]["principal"].removeprefix("$LINK:")

    def _trash(self):
        self._drive("PATCH", f"nodes/{self.node}", {"state": "Trashed"})

    def test_a_guest_with_a_read_link_opens_it_read_only(self):
        code = self._link(drive.READ)
        frappe.set_user("Guest")
        with link_header(code):
            sheet = api.get_sheet(self.name)
        self.assertEqual(sheet["name"], self.name)
        self.assertFalse(sheet["can_write"])

    def test_a_guest_with_a_read_link_reads_the_sheet_by_get_and_not_by_post(self):
        code = self._link(drive.READ)
        frappe.db.commit()
        headers = {"X-Drive-Links": code}

        def ask(method: str, endpoint: str) -> int:
            path = f"/api/method/suite.sheets.api.{endpoint}?name={self.name}"
            kwargs = {"method": method, "headers": headers}
            return make_request(target=self.CLIENT.open, args=(path,), kwargs=kwargs).status_code

        for endpoint in ("get_sheet", "get_conversion"):
            with self.subTest(endpoint):
                self.assertEqual((ask("GET", endpoint), ask("POST", endpoint)), (200, 403))

    def test_a_guest_without_a_link_is_refused(self):
        self._link(drive.READ)
        frappe.set_user("Guest")
        with self.assertRaises(REFUSED):
            api.get_sheet(self.name)

    def test_a_guest_with_an_edit_link_is_told_it_may_write(self):
        code = self._link(drive.EDIT)
        frappe.set_user("Guest")
        with link_header(code):
            self.assertTrue(api.get_sheet(self.name)["can_write"])

    def test_a_named_reader_may_not_write_and_a_named_editor_may(self):
        self._drive("PUT", f"nodes/{self.node}/grants/{STRANGER}", {"role": drive.READ})
        self._drive("PUT", f"nodes/{self.node}/grants/{EDITOR}", {"role": drive.EDIT})

        frappe.set_user(STRANGER)
        self.assertFalse(api.get_sheet(self.name)["can_write"])
        frappe.set_user(EDITOR)
        self.assertTrue(api.get_sheet(self.name)["can_write"])

    def test_a_trashed_sheet_opens_read_only(self):
        self._trash()
        frappe.set_user(OWNER)
        sheet = api.get_sheet(self.name)
        self.assertFalse(sheet["can_write"])

    def test_a_guest_link_stops_while_the_sheet_is_in_trash_and_works_again_after_restore(self):
        code = self._link(drive.READ)
        self._trash()
        frappe.set_user("Guest")
        with link_header(code), self.assertRaises(REFUSED):
            api.get_sheet(self.name)

        frappe.set_user(OWNER)
        self._drive("PATCH", f"nodes/{self.node}", {"state": "Active"})
        frappe.set_user("Guest")
        with link_header(code):
            self.assertEqual(api.get_sheet(self.name)["name"], self.name)

    def test_only_a_caller_with_drive_access_joins_the_sheet_room(self):
        """The socket server asks `frappe.realtime.has_permission` before a
        `doc_subscribe` joins `doc:Sheet/<name>`, so a stranger never
        receives the updates published there."""
        from frappe.realtime import has_permission as may_join

        self.assertTrue(may_join("Sheet", self.name))
        frappe.set_user(STRANGER)
        with self.assertRaises(REFUSED):
            may_join("Sheet", self.name)
