# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.mail.patches.keep_jmap_url_from_site_config import execute
from suite.mail.utils import get_config

CONFIGURED = "https://mail.config.example.test"
SAVED = "https://mail.saved.example.test"


def get_jmap_url() -> str | None:
    frappe.local.request_cache.clear()
    return get_config("server_url")


class TestKeepJMAPURLFromSiteConfig(IntegrationTestCase):
    def setUp(self) -> None:
        self.enterContext(patch.dict(frappe.local.conf, {"mail": {"server_url": CONFIGURED}}))

    def test_a_site_that_named_its_mail_server_in_the_site_config_keeps_it(self) -> None:
        frappe.db.set_single_value("Mail Settings", "server_url", "")
        self.assertFalse(get_jmap_url())

        execute()

        self.assertEqual(get_jmap_url(), CONFIGURED)

    def test_the_url_in_mail_settings_stays(self) -> None:
        frappe.db.set_single_value("Mail Settings", "server_url", SAVED)

        execute()

        self.assertEqual(get_jmap_url(), SAVED)
