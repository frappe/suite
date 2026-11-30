"""A migrate syncs the modules on disk, not the module map cached before a pull."""

import unittest

import frappe

from suite.composition.lifecycle import before_migrate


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


class TestMCPInstallDefaults(unittest.TestCase):
    def test_suite_install_adds_mcp_roles_without_replacing_existing_roles(self):
        if not frappe.get_meta("System Settings").has_field("additional_mcp_roles"):
            self.skipTest("Framework does not support additional MCP roles")

        from frappe.core.doctype.system_settings.system_settings import clear_system_settings_cache

        filters = {
            "parent": "System Settings",
            "parenttype": "System Settings",
            "parentfield": "additional_mcp_roles",
        }
        frappe.db.savepoint("mcp_install_defaults")
        try:
            frappe.db.delete("MCP Access Role", filters)
            settings = frappe.get_single("System Settings")
            settings.set("additional_mcp_roles", [])
            settings.append("additional_mcp_roles", {"role": "System Manager"}).db_insert()
            clear_system_settings_cache()

            for _ in range(2):
                for hook in frappe.get_hooks("after_sync", app_name="suite"):
                    frappe.get_attr(hook)()

            roles = frappe.get_all("MCP Access Role", filters=filters, pluck="role")
            self.assertCountEqual(roles, ["System Manager", "Suite User", "Suite Admin"])
        finally:
            frappe.db.rollback(save_point="mcp_install_defaults")
            clear_system_settings_cache()
