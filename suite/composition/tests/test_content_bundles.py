import re
import subprocess
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import now_datetime
from frappe.utils.logging import connection_for

from suite.composition import content_bundles, lifecycle
from suite.content import checker, convert
from suite.sheets.sync import upgrades

HAS_NODE = checker.usable_node(convert.NODE_MIN) is not None


class TestContentBundles(IntegrationTestCase):
    def test_it_builds_the_same_bundles_as_bench_build(self):
        build_all = (content_bundles.APP_ROOT / "scripts/build-all.mjs").read_text()
        built = set(re.findall(r"'(vite\.[a-z-]*checker\.config\.ts)'(, '--mode', 'converter')?", build_all))

        self.assertEqual(
            built,
            {
                (config, mode)
                for config in content_bundles.CONFIGS
                for mode in ("", ", '--mode', 'converter'")
            },
        )

    def test_migrate_checks_the_bundles_before_its_patches(self):
        with (
            patch.object(content_bundles, "heal") as heal,
            patch.object(convert, "check_before_migrate"),
        ):
            lifecycle.before_migrate()

        heal.assert_called_once_with()

    def test_bundles_of_this_code_s_versions_are_left_as_they_are(self):
        if not HAS_NODE:
            self.skipTest("needs Node")

        self.assertEqual(content_bundles.out_of_date(), [])
        with patch.object(content_bundles, "rebuild") as rebuild:
            content_bundles.heal()

        rebuild.assert_not_called()

    def test_a_sheets_converter_of_another_apply_version_is_out_of_date(self):
        if not HAS_NODE:
            self.skipTest("needs Node")

        with patch.object(upgrades, "APPLY_VERSION", upgrades.APPLY_VERSION + 1):
            self.assertEqual(content_bundles.out_of_date(), ["sheets converter"])

    def test_an_out_of_date_bundle_is_rebuilt_with_every_checker_and_converter(self):
        with (
            patch.object(content_bundles.checker, "usable_node", return_value="/usr/bin/node"),
            patch.object(content_bundles, "out_of_date", side_effect=[["sheets converter"], []]),
            patch.object(content_bundles, "pnpm_path", return_value="pnpm"),
            patch.object(content_bundles.subprocess, "run") as run,
        ):
            content_bundles.heal()

        commands = [call.args[0] for call in run.call_args_list]
        self.assertEqual(
            commands[0], ["pnpm", "install", "--frozen-lockfile", "--config.confirmModulesPurge=false"]
        )
        self.assertEqual(
            commands[1:],
            [
                ["pnpm", "exec", "vite", "build", "--config", config, *mode]
                for config in content_bundles.CONFIGS
                for mode in ((), ("--mode", "converter"))
            ],
        )
        self.assertEqual({call.kwargs["cwd"] for call in run.call_args_list}, {content_bundles.APP_ROOT})
        self.assertTrue(
            all(call.kwargs["env"]["PATH"].startswith("/usr/bin:") for call in run.call_args_list)
        )

    def test_a_rebuild_that_fails_is_logged_and_does_not_stop_the_migrate(self):
        started = now_datetime()
        failed = subprocess.CalledProcessError(1, ["pnpm"], stderr=b"ERR_PNPM_OUTDATED_LOCKFILE")
        with (
            patch.object(content_bundles.checker, "usable_node", return_value="/usr/bin/node"),
            patch.object(content_bundles, "out_of_date", return_value=["sheets converter"]),
            patch.object(content_bundles, "pnpm_path", return_value="pnpm"),
            patch.object(content_bundles.subprocess, "run", side_effect=failed),
        ):
            content_bundles.heal()

        (logged,) = connection_for("Error Log").get_all(
            "Error Log",
            filters={"method": content_bundles.NOT_REBUILT, "creation": [">", started]},
            pluck="error",
        )
        self.assertIn("ERR_PNPM_OUTDATED_LOCKFILE", logged)

    def test_without_node_it_checks_and_builds_nothing(self):
        with (
            patch.object(content_bundles.checker, "usable_node", return_value=None),
            patch.object(content_bundles, "out_of_date") as out_of_date,
        ):
            content_bundles.heal()

        out_of_date.assert_not_called()

    def tearDown(self):
        frappe.db.rollback()
        super().tearDown()
