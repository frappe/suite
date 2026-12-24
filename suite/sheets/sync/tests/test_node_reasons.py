import subprocess
from pathlib import Path
from unittest.mock import patch

from frappe.tests import UnitTestCase

from suite.sheets.sync import node


class TestReasonIn(UnitTestCase):
    def test_the_line_that_names_an_error_is_the_reason(self):
        stderr = b"file:///bundle.js:10\n  throw x\n  ^\n\nTypeError: x is not a function\n    at run (bundle.js:1:1)\n"
        self.assertEqual(node.reason_in(stderr), "TypeError: x is not a function")

    def test_a_tab_indented_source_line_that_throws_an_error_is_not_the_reason(self):
        stderr = b'bundle.cjs:2\n\tif (true) throw new Error("boom");\n^\n\nError: boom\n    at run (bundle.cjs:2:1)\n'
        self.assertEqual(node.reason_in(stderr), "Error: boom")

    def test_a_child_that_printed_nothing_is_named_so(self):
        self.assertEqual(node.reason_in(b""), node.NO_OUTPUT)
        self.assertEqual(node.reason_in(b" \n\n"), node.NO_OUTPUT)

    def test_output_with_no_error_line_is_named_so_and_not_left_empty(self):
        self.assertEqual(node.reason_in(b"Killed\n"), node.NO_ERROR_LINE)

    def test_what_could_quote_a_sheet_is_cut_from_the_reason(self):
        self.assertEqual(node.reason_in(b"Error: bad cell 'secret value'\n"), "Error: bad cell")

    def test_a_child_that_exits_1_with_no_message_fails_with_a_named_reason(self):
        crashed = subprocess.CalledProcessError(1, ["node"], stderr=b"")
        with (
            patch.object(node.checker, "usable_node", return_value="node"),
            patch.object(node, "CONVERTER_BUILD", Path(__file__)),
            patch.object(node.checker.subprocess, "run", side_effect=crashed),
            self.assertRaisesRegex(node.NodeFailed, f"^exit 1: {node.NO_OUTPUT}$"),
        ):
            node.ask({"yjs": True}, [])


class TestImportMemory(UnitTestCase):
    def command_for(self, header):
        done = subprocess.CompletedProcess(
            [], 0, stdout=f'{{"apply": {node.upgrades.APPLY_VERSION}}}'.encode()
        )
        with (
            patch.object(node.checker, "usable_node", return_value="node"),
            patch.object(node, "CONVERTER_BUILD", Path(__file__)),
            patch.object(node.checker.subprocess, "run", return_value=done) as run,
        ):
            node.ask(header, [])
        return run.call_args.args[0]

    def test_an_import_runs_the_converter_with_the_flags_that_keep_its_peak_low(self):
        command = self.command_for({"workbook": True})
        for flag in ("--liftoff-only", "--max-semi-space-size=8", "--single-threaded-gc"):
            self.assertIn(flag, command)
        self.assertLess(
            command.index("--max-semi-space-size=8"), command.index(str(Path(__file__).resolve()))
        )

    def test_other_converter_jobs_keep_the_default_compiler(self):
        self.assertNotIn("--liftoff-only", self.command_for({"copy": {}}))
