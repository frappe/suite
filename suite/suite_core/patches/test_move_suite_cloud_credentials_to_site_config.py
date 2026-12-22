# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils.password import set_encrypted_password

from suite.suite_core.patches import move_suite_cloud_credentials_to_site_config as moving

SETTINGS = "Suite Settings"


class TestMoveSuiteCloudCredentialsToSiteConfig(IntegrationTestCase):
    """Credentials an operator saved in Suite Settings, whose fields are gone from its form."""

    def setUp(self) -> None:
        super().setUp()
        self.written: dict[str, str] = {}
        self.enterContext(patch.object(moving, "update_site_config", self.written.__setitem__))
        frappe.db.delete("Singles", {"doctype": SETTINGS, "field": ("in", moving.KEYS)})
        frappe.db.delete("__Auth", {"doctype": SETTINGS, "fieldname": moving.SECRET})

    def test_saved_credentials_reach_the_site_config_with_the_secret_readable(self) -> None:
        saved = {"suite_cloud_url": "https://cloud.example.test", "suite_cloud_tenant": "acme"}
        frappe.db.set_single_value(SETTINGS, {**saved, moving.SECRET: "*" * 12}, update_modified=False)
        set_encrypted_password(SETTINGS, SETTINGS, "cloud-secret", moving.SECRET)

        moving.execute()

        self.assertEqual(self.written, {**saved, moving.SECRET: "cloud-secret"})
        self.assertFalse(frappe.db.exists("Singles", {"doctype": SETTINGS, "field": ("in", moving.KEYS)}))
        self.assertFalse(frappe.db.exists("__Auth", {"doctype": SETTINGS, "fieldname": moving.SECRET}))

    def test_a_site_configured_in_its_site_config_is_left_as_it_is(self) -> None:
        moving.execute()

        self.assertEqual(self.written, {})

    def test_an_online_update_keeps_the_saved_credentials_until_the_old_release_is_gone(self) -> None:
        frappe.db.set_single_value(
            SETTINGS, {"suite_cloud_tenant": "acme", moving.SECRET: "*" * 12}, update_modified=False
        )
        set_encrypted_password(SETTINGS, SETTINGS, "cloud-secret", moving.SECRET)

        moving.expand()

        self.assertEqual(self.written, {"suite_cloud_tenant": "acme", moving.SECRET: "cloud-secret"})
        self.assertEqual(moving.read_secret(), "cloud-secret")

        moving.contract()

        self.assertFalse(frappe.db.exists("Singles", {"doctype": SETTINGS, "field": ("in", moving.KEYS)}))
        self.assertFalse(frappe.db.exists("__Auth", {"doctype": SETTINGS, "fieldname": moving.SECRET}))
