"""Run dynamically queued modules of Suite's MariaDB test suite on one site.

Each worker sets up its MariaDB site once, lowers PBKDF2 rounds for ephemeral
test fixtures, reuses warm sandboxed Node children for the built content
bundles, steals one test module at a time from a shared LPT queue, and writes
per-shard JUnit XML fragments and coverage data.
"""

import argparse
import json
import os
import sys
import time
import traceback
from pathlib import Path

from backend_test_runtime import (
    enable_fast_passwords,
    format_duration,
    install_node_accelerators,
    take_index,
)


def main(args) -> int:
    import frappe
    import xmlrunner
    from coverage import Coverage
    from frappe.coverage import STANDARD_EXCLUSIONS
    from frappe.testing import TestConfig, TestRunner, discover_module_tests
    from frappe.testing.environment import _cleanup_after_tests, _initialize_test_environment
    from frappe.tests.utils.generators import _clear_test_log
    from frappe.utils import get_bench_path

    wall_start = time.monotonic()
    cpu_start = os.times()

    coverage = Coverage(
        source=[str(Path(frappe.get_app_path("suite")).parent)],
        data_file=args.results / f"coverage-{args.shard}",
    )
    coverage.set_option("run:omit", [*STANDARD_EXCLUSIONS, *coverage.get_option("report:omit")])
    coverage.start()
    collector = getattr(coverage, "_collector", None)
    tracer_name = collector.tracer_name() if collector else "unknown"

    node_pool = None
    xml_output_file = None
    env_initialized = False
    passed = True
    module_timings: list[tuple[float, str]] = []
    setup_dt = 0.0

    try:
        frappe.init(args.site)
        _clear_test_log()
        enable_fast_passwords()
        test_config = TestConfig()
        _initialize_test_environment(args.site, test_config)
        env_initialized = True
        node_pool = install_node_accelerators(get_bench_path())

        xml_output_file = open(args.results / f"junit-{args.shard}.xml", "wb")
        xml_runner = xmlrunner.XMLTestRunner(output=xml_output_file)

        runner = TestRunner(verbosity=1, tb_locals=True, cfg=test_config)
        prepared_categories: set[tuple[str, str]] = set()
        original_prepare = runner._prepare_category

        def prepare_once(category, suite, app):
            key = (app, category.lower())
            if key in prepared_categories:
                return
            prepared_categories.add(key)
            original_prepare(category, suite, app)

        runner._prepare_category = prepare_once

        modules: list[str] = json.loads(args.modules.read_text())
        total = len(modules)
        setup_dt = time.monotonic() - wall_start

        while (idx := take_index(args.queue, total)) is not None:
            module = modules[idx]
            t0 = time.monotonic()
            ok = True
            try:
                runner.per_app_categories.clear()
                discover_module_tests([module], runner, "suite")
                for _app, _category, suite in runner.iterRun():
                    res = xml_runner.run(suite)
                    if not res.wasSuccessful():
                        ok = False
            except Exception:
                traceback.print_exc()
                ok = False
            finally:
                if getattr(frappe.local, "request", None) is not None:
                    frappe.local.request = None
                if getattr(frappe.local, "db", None) is not None:
                    frappe.db.rollback()
                dt = time.monotonic() - t0
                module_timings.append((dt, module))
                passed = passed and ok
    finally:
        if node_pool is not None:
            node_pool.close_all()
        if env_initialized:
            try:
                _cleanup_after_tests()
            except Exception:
                traceback.print_exc()
        if xml_output_file is not None:
            xml_output_file.flush()
            xml_output_file.close()
        cov_save_t0 = time.monotonic()
        coverage.stop()
        coverage.save()
        cov_save_dt = time.monotonic() - cov_save_t0

    wall_total = time.monotonic() - wall_start
    cpu_end = os.times()
    cpu_user = cpu_end.user - cpu_start.user
    cpu_sys = cpu_end.system - cpu_start.system
    module_timings.sort(reverse=True)
    top5 = ", ".join(f"{m.rsplit('.', 1)[-1]}={dt:.1f}s" for dt, m in module_timings[:5])
    print(
        f"[worker-summary] shard={args.shard} site={args.site} modules={len(module_timings)} "
        f"wall={format_duration(wall_total)} setup={format_duration(setup_dt)} "
        f"cov_save={cov_save_dt:.1f}s tracer={tracer_name} "
        f"cpu={cpu_user:.1f}u+{cpu_sys:.1f}s top5=[{top5}]",
        flush=True,
    )
    return 0 if passed else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("shard", type=int, choices=range(6))
    parser.add_argument("site")
    parser.add_argument("results", type=Path)
    parser.add_argument("--modules", type=Path, required=True)
    parser.add_argument("--queue", type=Path, required=True)
    code = main(parser.parse_args())
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(code)
