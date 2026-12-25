"""Mail pictures and attachments stay in the browser for a while, and a refusal does not."""

from unittest.mock import patch

import frappe
from frappe.tests import UnitTestCase
from werkzeug.datastructures import Headers

from suite.mail.api import mail
from suite.tests.utils import ABSENT, restore_local


class TestBrowserCache(UnitTestCase):
    def setUp(self):
        for name, value in (("response_headers", Headers()), ("response", frappe._dict())):
            self.addCleanup(restore_local, name, getattr(frappe.local, name, ABSENT))
            setattr(frappe.local, name, value)

    def test_an_attachment_is_kept_as_long_as_a_private_file(self):
        with patch.object(mail, "fetch_blob", return_value=b"bytes"):
            mail.get_attachment("account", "blob", "photo.png")
            fetched = mail.fetch_attachment("account", "blob")

        for headers in (frappe.local.response_headers, fetched.headers):
            self.assertEqual(headers["Cache-Control"], "private, max-age=3600, immutable")

    def test_an_avatar_is_kept_for_a_day(self):
        with patch.object(mail, "render_avatar", return_value=b"png"):
            mail.get_avatar("maya@example.com")

        self.assertEqual(frappe.local.response_headers["Cache-Control"], "private, max-age=86400")

    def test_a_failed_read_is_not_kept(self):
        with patch.object(mail, "fetch_blob", side_effect=frappe.DoesNotExistError):
            self.assertRaises(frappe.DoesNotExistError, mail.get_attachment, "account", "blob")
        with patch.object(mail, "render_avatar", side_effect=frappe.DoesNotExistError):
            self.assertRaises(frappe.DoesNotExistError, mail.get_avatar, "maya@example.com", strict=True)

        self.assertNotIn("Cache-Control", frappe.local.response_headers)
