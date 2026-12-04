"""Run one partition of Suite's MariaDB integration suite from the bench sites directory."""

import argparse
from pathlib import Path

import frappe
from coverage import Coverage
from frappe.commands.testing import main
from frappe.coverage import STANDARD_EXCLUSIONS


def shard_for(module):
    """Balance whole modules by MariaDB JUnit duration, including new products in the fallback."""
    if module.startswith(("suite.slides.http.", "suite.composition.")):
        return 0
    if module.startswith("suite.drive.http.") or module == "suite.writer.content.tests.test_conversion":
        return 3
    if module.startswith("suite.drive.") or module == "suite.sheets.sync.tests.test_recorded_runs":
        return 1
    if module.startswith(("suite.writer.http.", "suite.mail.")):
        return 2
    if module.startswith(("suite.writer.", "suite.meet.")):
        return 4
    return 5


def modules_for(shard):
    root = Path(frappe.get_app_path("suite"))
    modules = []
    for path, dirs, files in root.walk():
        dirs[:] = [
            d
            for d in dirs
            if not d.startswith(".") and d not in {"locals", "node_modules", "public", "__pycache__"}
        ]
        for name in files:
            if name.startswith("test_") and name.endswith(".py") and name != "test_runner.py":
                module = ".".join((path / name).relative_to(root.parent).with_suffix("").parts)
                if shard_for(module) == shard:
                    modules.append(module)
    return sorted(modules)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("shard", type=int, choices=range(6))
    parser.add_argument("site")
    parser.add_argument("results", type=Path)
    args = parser.parse_args()
    coverage = Coverage(
        source=[str(Path(frappe.get_app_path("suite")).parent)],
        data_file=args.results / f"coverage-{args.shard}",
    )
    coverage.set_option("run:omit", [*STANDARD_EXCLUSIONS, *coverage.get_option("report:omit")])
    coverage.start()
    try:
        frappe.init(args.site)
        modules = modules_for(args.shard)
        if not modules:
            raise RuntimeError(f"No modules assigned to shard {args.shard}")
        main(
            site=args.site,
            app="suite",
            module=modules,
            junit_xml_output=str(args.results / f"junit-{args.shard}.xml"),
        )
    finally:
        coverage.stop()
        coverage.save()
