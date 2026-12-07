"""Run queued test files of an app in one long-lived process on one SQLite site.

Each worker sets up its SQLite site once, applies non-durable SQLite PRAGMAs
(safe because CI test databases are ephemeral), reuses warm sandboxed Node
children for the built content bundles instead of cold-starting a 15 MB bundle
per request, and steals one test file at a time from a shared LPT queue.

It ends with os._exit because tests can leave non-daemon threads behind, which
would keep the process alive.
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


def enable_fast_sqlite() -> None:
    from frappe.database.sqlite.database import SQLiteDatabase

    original_get_connection = SQLiteDatabase.get_connection

    def fast_get_connection(self, *args, **kwargs):
        conn = original_get_connection(self, *args, **kwargs)
        cursor = conn.cursor()
        try:
            cursor.execute("PRAGMA synchronous=OFF")
            cursor.execute("PRAGMA temp_store=MEMORY")
            cursor.execute("PRAGMA cache_size=-65536")
            cursor.execute("PRAGMA mmap_size=268435456")
        finally:
            cursor.close()
        return conn

    SQLiteDatabase.get_connection = fast_get_connection


def run_file(runner, file_info: list[str], index: int, total: int) -> tuple[bool, float]:
    rel = os.path.join(*file_info)
    t0 = time.monotonic()
    print(f"::group::File {index + 1}/{total} on {runner.site}: {rel}", flush=True)
    try:
        runner.test_file_list = [file_info]
        runner.run_tests()
        runner.retry_failed()
        runner.test_result.printErrors()
        print(runner.test_result)
        ok = not (runner.test_result.failures or runner.test_result.errors)
    except Exception:
        traceback.print_exc()
        ok = False
    finally:
        import frappe

        if getattr(frappe.local, "request", None) is not None:
            frappe.local.request = None
        if getattr(frappe.local, "db", None) is not None:
            frappe.db.rollback()
        dt = time.monotonic() - t0
        print(f"File elapsed: {format_duration(dt)} ({rel})", flush=True)
        print("::endgroup::", flush=True)
    return ok, dt


def main(options) -> int:
    wall_start = time.monotonic()
    cpu_start = os.times()

    coverage = None
    tracer_name = "none"
    if options.coverage:
        from coverage import Coverage
        from frappe.coverage import FRAPPE_EXCLUSIONS, STANDARD_EXCLUSIONS
        from frappe.utils import get_bench_path

        coverage = Coverage(source=[os.path.join(get_bench_path(), "apps", options.app)], data_suffix=True)
        omit = list(STANDARD_EXCLUSIONS)
        if options.app == "frappe":
            omit.extend(FRAPPE_EXCLUSIONS)
        coverage.set_option("run:omit", [*omit, *coverage.get_option("report:omit")])
        coverage.start()
        collector = getattr(coverage, "_collector", None)
        tracer_name = collector.tracer_name() if collector else "unknown"

    from frappe.utils import get_bench_path

    enable_fast_sqlite()
    enable_fast_passwords()

    from frappe.parallel_test_runner import ParallelTestRunner

    test_files: list[list[str]] = json.loads(Path(options.files).read_text())
    total = len(test_files)

    runner = ParallelTestRunner(options.app, site=options.site, total_builds=1)
    runner.setup_test_site()
    node_pool = install_node_accelerators(get_bench_path())
    setup_dt = time.monotonic() - wall_start

    passed = True
    file_timings: list[tuple[float, str]] = []
    while (idx := take_index(options.queue, total)) is not None:
        file_info = test_files[idx]
        ok, dt = run_file(runner, file_info, idx, total)
        passed = ok and passed
        file_timings.append((dt, os.path.join(*file_info)))

    node_pool.close_all()

    cov_save_t0 = time.monotonic()
    if coverage:
        coverage.stop()
        coverage.save()
    cov_save_dt = time.monotonic() - cov_save_t0

    wall_total = time.monotonic() - wall_start
    cpu_end = os.times()
    cpu_user = cpu_end.user - cpu_start.user
    cpu_sys = cpu_end.system - cpu_start.system
    file_timings.sort(reverse=True)
    top5 = ", ".join(f"{os.path.basename(p)}={dt:.1f}s" for dt, p in file_timings[:5])
    print(
        f"[worker-summary] site={options.site} files={len(file_timings)} "
        f"wall={format_duration(wall_total)} setup={format_duration(setup_dt)} "
        f"cov_save={cov_save_dt:.1f}s tracer={tracer_name} "
        f"cpu={cpu_user:.1f}u+{cpu_sys:.1f}s top5=[{top5}]",
        flush=True,
    )
    return 0 if passed else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--app", required=True)
    parser.add_argument("--site", required=True)
    parser.add_argument("--files", required=True)
    parser.add_argument("--queue", required=True)
    parser.add_argument("--coverage", action="store_true")
    code = main(parser.parse_args())
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(code)
