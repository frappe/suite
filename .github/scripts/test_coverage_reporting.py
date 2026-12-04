import importlib.util
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path


def load(name: str):
    path = Path(__file__).with_name(f"{name}.py")
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    assert spec and spec.loader
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


coverage_report = load("coverage_report")
update_pr_coverage = load("update_pr_coverage")


class CoverageReportTest(unittest.TestCase):
    def test_parses_cobertura_totals(self):
        with tempfile.NamedTemporaryFile() as report:
            report.write(
                b'<coverage lines-covered="8" lines-valid="10" branches-covered="3" branches-valid="4"/>'
            )
            report.flush()
            coverage = coverage_report.parse_coverage(report.name)

        self.assertEqual((coverage.covered, coverage.total), (8, 10))
        self.assertEqual((coverage.branches_covered, coverage.branches_total), (3, 4))

    def test_rejects_entity_declarations(self):
        with tempfile.NamedTemporaryFile() as report:
            report.write(b'<!DOCTYPE coverage [<!ENTITY x "x">]><coverage/>')
            report.flush()
            self.assertIsNone(coverage_report.parse_coverage(report.name))

    def test_backend_delta_excludes_tests_from_both_reports(self):
        with tempfile.TemporaryDirectory() as directory:
            current = Path(directory) / "current.xml"
            baseline = Path(directory) / "baseline.xml"
            output = Path(directory) / "report.md"
            production = """
                <class filename="suite/feature.py"><lines>
                    <line hits="1" branch="true" condition-coverage="50% (1/2)"/>
                </lines></class>
            """
            test_line = '<lines><line hits="1" branch="true" condition-coverage="100% (2/2)"/></lines>'
            current.write_text(
                '<coverage lines-covered="2" lines-valid="2" branches-covered="3" branches-valid="4">'
                f"<packages><package><classes>{production}"
                f'<class filename="/bench/apps/suite/suite/tests/helpers.py">{test_line}</class>'
                "</classes></package></packages></coverage>"
            )
            baseline.write_text(
                '<coverage lines-covered="2" lines-valid="3" branches-covered="3" branches-valid="4">'
                f"<packages><package><classes>{production}"
                '<class filename="suite/other.py"><lines><line hits="0"/></lines></class>'
                f'<class filename="suite/doctype/feature/test_feature.py">{test_line}</class>'
                "</classes></package></packages></coverage>"
            )
            subprocess.run(
                [
                    sys.executable,
                    coverage_report.__file__,
                    "--backend",
                    str(current),
                    "--backend-baseline",
                    str(baseline),
                    "--frontend",
                    str(current),
                    "--frontend-baseline",
                    str(baseline),
                    "--backend-status",
                    "success",
                    "--frontend-status",
                    "success",
                    "--baseline-ref",
                    "develop",
                    "--run-url",
                    "https://example.test/run",
                    "--commit",
                    "abcdef",
                    "--output",
                    str(output),
                ],
                check=True,
            )
            markdown = output.read_text()

        self.assertIn("| Backend | **100.0%** (1 / 1) (+50.0%) | **50.0%** (1 / 2) (+0%) |", markdown)
        self.assertIn("| Frontend | **100.0%** (2 / 2) (+33.3%) | **75.0%** (3 / 4) (+0%) |", markdown)

    def test_renders_delta_in_collapsed_section(self):
        current = coverage_report.Coverage(85, 100, 70, 100)
        baseline = coverage_report.Coverage(80, 100, 72, 100)

        markdown = coverage_report.render(
            current,
            current,
            baseline,
            baseline,
            "develop",
            "https://example.test/run",
            "abcdef123456",
        )

        self.assertIn("<details>", markdown)
        self.assertIn("Backend 85.0% (+5.0%)", markdown)
        self.assertIn("**70.0%** (70 / 100) (-2.0%)", markdown)

    def test_renders_rounded_zero_delta_as_percentage(self):
        self.assertEqual(coverage_report.delta(34.6, 34.6), " (+0%)")

    def test_uses_baseline_when_suite_was_skipped_as_unchanged(self):
        baseline = coverage_report.Coverage(80, 100, 60, 100)

        self.assertIs(coverage_report.effective_coverage(None, baseline, "unchanged"), baseline)

    def test_does_not_mask_missing_coverage_after_test_attempt(self):
        baseline = coverage_report.Coverage(80, 100, 60, 100)

        for status in ("failure", "skipped", "unknown"):
            with self.subTest(status=status):
                self.assertIsNone(coverage_report.effective_coverage(None, baseline, status))


class UpdatePrCoverageTest(unittest.TestCase):
    def test_appends_and_replaces_one_block(self):
        first = update_pr_coverage.replace_coverage("Human description\n", "## Test coverage\n10%")
        second = update_pr_coverage.replace_coverage(first, "## Test coverage\n20%")

        self.assertIn("Human description", second)
        self.assertNotIn("10%", second)
        self.assertEqual(second.count(update_pr_coverage.START), 1)
        self.assertIn("20%", second)


if __name__ == "__main__":
    unittest.main()
