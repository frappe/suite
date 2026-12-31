import frappe
from frappe.tests import IntegrationTestCase

from suite.drive.patches.require_v0_1_0 import LAST_MIGRATION_PATCH, UpgradeThroughV010, execute


class TestRequireV010(IntegrationTestCase):
    def log_cleanup(self, *skipped: int) -> None:
        """Make the Patch Log hold exactly these rows for the last Drive migration patch."""
        frappe.db.delete("Patch Log", {"patch": LAST_MIGRATION_PATCH})
        for value in skipped:
            row = {"doctype": "Patch Log", "patch": LAST_MIGRATION_PATCH, "skipped": value}
            frappe.get_doc(row).insert(ignore_permissions=True)

    def test_only_a_site_that_finished_the_drive_migration_may_upgrade(self) -> None:
        for name, rows in (("never ran", ()), ("failed and was skipped", (1,))):
            with self.subTest(name):
                self.log_cleanup(*rows)

                with self.assertRaises(UpgradeThroughV010):
                    execute()

        self.log_cleanup(1, 0)

        execute()

    def test_the_check_runs_before_every_other_patch_and_cannot_be_skipped(self) -> None:
        patch = "suite.drive.patches.require_v0_1_0"
        lines = frappe.get_file_items(frappe.get_app_path("suite", "patches.txt"))

        self.assertEqual(lines[:2], ["[pre_model_sync]", patch])
        self.assertIn(patch, frappe.get_hooks("never_skip_patches"))
