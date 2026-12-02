# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from unittest.mock import patch

import frappe
import requests
from frappe.tests import IntegrationTestCase

from suite.mail.utils import get_config
from suite.suite_core.utils import get_suite_cloud_config, is_suite_cloud_configured

SITE_CONFIG = {
    "suite_cloud_url": "https://cloud.from-site-config.test",
    "suite_cloud_tenant": "config-key",
    "suite_cloud_secret": "config-secret",
}


class TestSuiteCloudConfig(IntegrationTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.enterContext(patch("requests.Session.request", side_effect=requests.ConnectionError))
        frappe.local.request_cache.clear()
        self.addCleanup(frappe.local.request_cache.clear)

    def settings(self, **values):
        """Suite Settings with these Suite Cloud values; the request cache must not remember older ones."""

        context = self.change_settings(
            "Suite Settings",
            **{"suite_cloud_url": "", "suite_cloud_tenant": "", "suite_cloud_secret": "", **values},
        )
        self.enterContext(context)
        frappe.local.request_cache.clear()

    def test_suite_settings_holds_the_configuration(self) -> None:
        self.settings(
            suite_cloud_url="https://cloud.test", suite_cloud_tenant="key", suite_cloud_secret="secret"
        )
        self.assertEqual(
            get_suite_cloud_config(),
            {
                "suite_cloud_url": "https://cloud.test",
                "suite_cloud_tenant": "key",
                "suite_cloud_secret": "secret",
            },
        )
        self.assertEqual(get_suite_cloud_config("suite_cloud_secret"), "secret")
        self.assertEqual(
            get_suite_cloud_config(("suite_cloud_tenant", "suite_cloud_url")), ("key", "https://cloud.test")
        )

    def test_a_blank_value_falls_back_to_the_site_config_key_of_the_same_name(self) -> None:
        self.settings(suite_cloud_tenant="settings-key")
        with patch.dict(frappe.local.conf, SITE_CONFIG):
            self.assertEqual(
                get_suite_cloud_config(),
                {
                    "suite_cloud_url": "https://cloud.from-site-config.test",
                    "suite_cloud_tenant": "settings-key",
                    "suite_cloud_secret": "config-secret",
                },
            )
            self.assertTrue(is_suite_cloud_configured())

    def test_not_configured_until_all_three_are_known(self) -> None:
        self.settings(suite_cloud_url="https://cloud.test", suite_cloud_tenant="key")
        with patch.dict(frappe.local.conf, {key: None for key in SITE_CONFIG}):
            self.assertFalse(is_suite_cloud_configured())
            self.assertRaisesRegex(
                frappe.ValidationError, "Suite Settings", is_suite_cloud_configured, raise_exception=True
            )

    def test_a_secret_missing_from_the_password_store_still_counts_as_configured(self) -> None:
        self.settings(
            suite_cloud_url="https://cloud.test", suite_cloud_tenant="key", suite_cloud_secret="secret"
        )
        frappe.db.delete("__Auth", {"doctype": "Suite Settings", "fieldname": "suite_cloud_secret"})
        frappe.clear_document_cache("Suite Settings", "Suite Settings")

        with patch.dict(frappe.local.conf, {key: None for key in SITE_CONFIG}):
            self.assertTrue(is_suite_cloud_configured())

        frappe.local.request_cache.clear()
        with patch.dict(frappe.local.conf, SITE_CONFIG):
            self.assertEqual(get_suite_cloud_config("suite_cloud_secret"), "config-secret")

    def test_asking_for_the_url_does_not_read_the_secret(self) -> None:
        self.settings(
            suite_cloud_url="https://cloud.test", suite_cloud_tenant="key", suite_cloud_secret="secret"
        )
        frappe.clear_document_cache("Suite Settings", "Suite Settings")

        with patch.dict(frappe.local.conf, {"encryption_key": "not-a-key"}):
            self.assertEqual(get_suite_cloud_config("suite_cloud_url"), "https://cloud.test")

    def test_an_unknown_key_is_refused(self) -> None:
        self.assertRaisesRegex(frappe.ValidationError, "not found", get_suite_cloud_config, "server_url")

    def test_the_mail_config_no_longer_carries_suite_cloud(self) -> None:
        self.assertFalse(set(SITE_CONFIG) & set(get_config()))
        self.assertRaisesRegex(frappe.ValidationError, "not found", get_config, "suite_cloud_url")
