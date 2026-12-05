"""Run queued chunks of an app's tests in one process on one site.

`run-parallel-tests` runs one chunk per process, so each chunk paid for a
fresh Frappe start and a full coverage XML report. This worker sets the site
up once, then runs chunk after chunk from a shared queue, and saves coverage
once. Run it from `sites/` with the bench Python.

It ends with os._exit because tests can leave non-daemon threads behind, which
would keep the process alive.
"""

import argparse
import fcntl
import os
import sys
import traceback


def take_chunk(queue_path):
    """The next chunk number from the shared counter, or None when none are left."""
    with open(queue_path, "r+") as queue:
        fcntl.flock(queue, fcntl.LOCK_EX)
        chunk = int(queue.read())
        if chunk < 1:
            return None
        queue.seek(0)
        queue.truncate()
        queue.write(str(chunk - 1))
        return chunk


def run_chunk(runner, chunk, chunks):
    """Run one chunk the way `run-parallel-tests` does, without exiting; whether it passed."""
    print(f"::group::Chunk {chunk}/{chunks} on {runner.site}", flush=True)
    try:
        runner.build_number = chunk
        runner.setup_test_file_list()
        runner.run_tests()
        runner.retry_failed()
        runner.test_result.printErrors()
        print(runner.test_result)
        return not (runner.test_result.failures or runner.test_result.errors)
    except Exception:
        traceback.print_exc()
        return False
    finally:
        print("::endgroup::", flush=True)


def main(options):
    """Run chunks until the queue is empty; the exit code.

    Save coverage per worker so the parent can build one combined report.
    """
    coverage = None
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

    from frappe.parallel_test_runner import ParallelTestRunner

    runner = ParallelTestRunner(options.app, site=options.site, total_builds=options.chunks)
    runner.setup_test_site()
    passed = True
    while (chunk := take_chunk(options.queue)) is not None:
        passed = run_chunk(runner, chunk, options.chunks) and passed

    if coverage:
        coverage.stop()
        coverage.save()
    return 0 if passed else 1


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--app", required=True)
    parser.add_argument("--site", required=True)
    parser.add_argument("--queue", required=True)
    parser.add_argument("--chunks", type=int, required=True)
    parser.add_argument("--coverage", action="store_true")
    code = main(parser.parse_args())
    sys.stdout.flush()
    sys.stderr.flush()
    os._exit(code)
