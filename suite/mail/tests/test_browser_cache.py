"""Mail pictures and attachments stay in the browser, and an attachment is never shown unasked."""

from unittest.mock import patch

import frappe
from frappe.tests import UnitTestCase
from werkzeug.datastructures import Headers
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite.mail.api import mail
from suite.tests.utils import ABSENT, restore_local


class TestBrowserCache(UnitTestCase):
    def setUp(self):
        for name in ("response_headers", "response", "request"):
            self.addCleanup(restore_local, name, getattr(frappe.local, name, ABSENT))
        self.ask()

    def ask(self, held: str | None = None):
        headers = {"If-None-Match": held} if held else {}
        frappe.local.request = Request(EnvironBuilder(headers=headers).get_environ())
        frappe.local.response_headers = Headers()
        frappe.local.response = frappe._dict()

    def test_a_held_attachment_is_checked_with_the_server_and_not_sent_again(self):
        for read in (
            lambda: mail.get_attachment("account", "blob", "photo.png"),
            lambda: mail.fetch_attachment("account", "blob"),
        ):
            self.ask()
            with patch.object(mail, "fetch_blob", return_value=b"bytes"):
                first = read()
                self.ask(held=first.headers["ETag"])
                again = read()

            self.assertEqual(first.get_data(), b"bytes")
            self.assertEqual(first.headers["Cache-Control"], "private, no-cache")
            self.assertEqual(again.status_code, 304)

            with patch.object(mail, "fetch_blob", side_effect=frappe.PermissionError):
                self.assertRaises(frappe.PermissionError, read)

    def test_an_attachment_downloads_under_its_name(self):
        with patch.object(mail, "fetch_blob", return_value=b"bytes"):
            response = mail.get_attachment("account", "blob", "photo.png")

        self.assertEqual(response.mimetype, "image/png")
        self.assertEqual(response.headers["Content-Disposition"], "attachment; filename=photo.png")

    def test_an_avatar_is_kept_for_a_day(self):
        with patch.object(mail, "render_avatar", return_value=b"png"):
            mail.get_avatar("maya@example.com")

        self.assertEqual(frappe.local.response_headers["Cache-Control"], "private, max-age=86400")

    def test_a_missing_avatar_is_not_kept(self):
        with patch.object(mail, "render_avatar", side_effect=frappe.DoesNotExistError):
            self.assertRaises(frappe.DoesNotExistError, mail.get_avatar, "maya@example.com", strict=True)

        self.assertNotIn("Cache-Control", frappe.local.response_headers)
