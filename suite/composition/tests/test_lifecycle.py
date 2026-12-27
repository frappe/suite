"""A migrate syncs the modules on disk, not the module map cached before a pull."""

import unittest
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.composition.lifecycle import before_migrate, online_expand
from suite.drive import DriveConflict


class TestBeforeMigrate(unittest.TestCase):
    def tearDown(self):
        frappe.cache.delete_value("app_modules")
        frappe.setup_module_map()

    def test_a_module_missing_from_the_cached_map_is_mapped_from_disk(self):
        stale = {**frappe.local.app_modules, "suite": ["drive", "writer"]}
        frappe.cache.set_value("app_modules", stale)
        frappe.setup_module_map()

        before_migrate()

        self.assertIn("content", frappe.local.app_modules["suite"])
        self.assertEqual(frappe.local.module_app["content"], "suite")


class TestOnlineExpand(IntegrationTestCase):
    def test_a_document_without_a_node_stops_it_before_any_table_is_made(self):
        frappe.get_doc({"doctype": "Sheet", "name": frappe.generate_hash()}).db_insert()

        with patch("suite.content.ensure_tables") as ensure_tables, self.assertRaises(DriveConflict):
            online_expand()

        ensure_tables.assert_not_called()
