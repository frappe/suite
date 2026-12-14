# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.mail.utils import get_config
from suite.suite_core.utils import (
    get_suite_cloud_config,
    has_suite_cloud_config,
    is_suite_cloud_configured,
    public_links_allowed,
    store_public_links_default,
)

SITE_CONFIG = {
    "suite_cloud_url": "https://cloud.from-site-config.test",
    "suite_cloud_tenant": "config-key",
    "suite_cloud_secret": "config-secret",
}
NO_SITE_CONFIG = dict.fromkeys(SITE_CONFIG)


class TestSuiteCloudConfig(IntegrationTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.enterContext(patch.dict(frappe.local.conf, {"suite_cloud_fake": 0, **NO_SITE_CONFIG}))

    def test_the_site_config_holds_the_configuration(self) -> None:
        with patch.dict(frappe.local.conf, SITE_CONFIG):
            self.assertEqual(get_suite_cloud_config(), SITE_CONFIG)
            self.assertEqual(get_suite_cloud_config("suite_cloud_secret"), "config-secret")
            self.assertEqual(
                get_suite_cloud_config(("suite_cloud_tenant", "suite_cloud_url")),
                ("config-key", "https://cloud.from-site-config.test"),
            )
            self.assertTrue(is_suite_cloud_configured())

    def test_values_left_in_suite_settings_are_not_read(self) -> None:
        frappe.db.set_single_value("Suite Settings", SITE_CONFIG, update_modified=False)
        self.addCleanup(
            frappe.db.delete, "Singles", {"doctype": "Suite Settings", "field": ("in", list(SITE_CONFIG))}
        )

        self.assertEqual(get_suite_cloud_config(), NO_SITE_CONFIG)
        self.assertFalse(has_suite_cloud_config())

    def test_not_configured_until_all_three_are_known(self) -> None:
        with patch.dict(frappe.local.conf, {**SITE_CONFIG, "suite_cloud_secret": None}):
            self.assertTrue(has_suite_cloud_config())
            self.assertFalse(is_suite_cloud_configured())
            self.assertRaisesRegex(
                frappe.ValidationError, "site config", is_suite_cloud_configured, raise_exception=True
            )

    def test_an_unknown_key_is_refused(self) -> None:
        self.assertRaisesRegex(frappe.ValidationError, "not found", get_suite_cloud_config, "server_url")

    def test_the_mail_config_no_longer_carries_suite_cloud(self) -> None:
        self.assertFalse(set(SITE_CONFIG) & set(get_config()))
        self.assertRaisesRegex(frappe.ValidationError, "not found", get_config, "suite_cloud_url")


class TestPublicLinksSetting(IntegrationTestCase):
    def setUp(self) -> None:
        super().setUp()
        previous = frappe.db.get_singles_dict("Suite Settings", cast=False).get("allow_public_links")
        self.addCleanup(self._stored, int(previous) if previous is not None else None)

    def _stored(self, value: int | None) -> None:
        frappe.db.delete("Singles", {"doctype": "Suite Settings", "field": "allow_public_links"})
        frappe.clear_document_cache("Suite Settings", "Suite Settings")
        if value is not None:
            frappe.db.set_single_value("Suite Settings", "allow_public_links", value, update_modified=False)

    def test_the_stored_setting_decides(self) -> None:
        for stored, allowed in ((1, True), (0, False)):
            with self.subTest(stored=stored):
                self._stored(stored)
                self.assertIs(public_links_allowed(), allowed)

    def test_set_single_value_invalidates_a_warm_read(self) -> None:
        self._stored(1)
        self.assertIs(public_links_allowed(), True)
        frappe.db.set_single_value("Suite Settings", "allow_public_links", 0, update_modified=False)
        self.assertIs(public_links_allowed(), False)

    def test_a_site_that_never_stored_the_setting_keeps_public_links_on(self) -> None:
        self._stored(None)
        store_public_links_default()
        self.assertIs(public_links_allowed(), True)

    def test_storing_the_default_keeps_an_admins_choice_to_turn_them_off(self) -> None:
        self._stored(0)
        store_public_links_default()
        self.assertIs(public_links_allowed(), False)

    def test_without_a_database_public_links_stay_allowed(self) -> None:
        with patch.object(frappe.local, "db", None):
            self.assertIs(public_links_allowed(), True)
