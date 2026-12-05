"""Run queued test files of an app in one long-lived process on one SQLite site.

Each worker sets up its SQLite site once, applies non-durable SQLite PRAGMAs
(safe because CI test databases are ephemeral), reuses warm sandboxed Node
children for the built content bundles instead of cold-starting a 15 MB bundle
per request, and steals one test file at a time from a shared LPT queue.

It ends with os._exit because tests can leave non-daemon threads behind, which
would keep the process alive.
"""

import argparse
import fcntl
import json
import os
import select
import shutil
import struct
import subprocess
import sys
import tempfile
import threading
import time
import traceback
from collections import defaultdict
from pathlib import Path

NODE_HARNESS = r"""
const bundle = process.argv[1];
let dataCb = null;
let endCb = null;
const origOn = process.stdin.on.bind(process.stdin);
const origWrite = process.stdout.write.bind(process.stdout);
let onReply = null;

process.stdin.on = (ev, cb) => {
  if (ev === 'data') dataCb = cb;
  else if (ev === 'end') endCb = cb;
  return process.stdin;
};
process.stdout.write = (chunk) => {
  const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk));
  if (onReply) {
    const fn = onReply;
    onReply = null;
    fn(buf);
  }
  return true;
};
process.on('uncaughtException', (err) => {
  process.stderr.write(String(err && err.stack || err) + '\n');
  process.exit(1);
});
process.on('unhandledRejection', (err) => {
  process.stderr.write(String(err && err.stack || err) + '\n');
  process.exit(1);
});

require(bundle);

process.stdin.on = origOn;
let chunks = [];
let totalLen = 0;
let expectedLen = -1;
let busy = false;
const queue = [];

function takeBytes(n) {
  const combined = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks, totalLen);
  const out = combined.subarray(0, n);
  const rest = combined.subarray(n);
  chunks = rest.length ? [rest] : [];
  totalLen = rest.length;
  return out;
}

function pump() {
  if (busy) return;
  while (true) {
    if (expectedLen < 0) {
      if (totalLen < 4) break;
      expectedLen = takeBytes(4).readUInt32LE(0);
    }
    if (totalLen < expectedLen) break;
    const payload = takeBytes(expectedLen);
    expectedLen = -1;
    queue.push(payload);
  }
  if (!queue.length) return;
  busy = true;
  const payload = queue.shift();
  onReply = (replyBuf) => {
    const hdr = Buffer.allocUnsafe(4);
    hdr.writeUInt32LE(replyBuf.length, 0);
    origWrite(hdr);
    origWrite(replyBuf);
    if (typeof globalThis.gc === 'function') globalThis.gc();
    busy = false;
    pump();
  };
  dataCb(payload);
  endCb();
}

origOn('data', (chunk) => {
  chunks.push(chunk);
  totalLen += chunk.length;
  pump();
});
origOn('end', () => process.exit(0));
"""

MAX_CALLS_PER_CHILD = 150


class _WarmNodeChild:
    def __init__(self, args: list[str]):
        self.args = list(args)
        self.calls = 0
        self.stderr_file = tempfile.TemporaryFile()
        cmd = [*args[:-1], "-e", NODE_HARNESS, args[-1]]
        self.proc = subprocess.Popen(
            cmd,
            stdin=subprocess.PIPE,
            stdout=subprocess.PIPE,
            stderr=self.stderr_file,
            env={},
            bufsize=0,
        )

    def _read_exact(self, n: int, deadline: float | None) -> bytes | None:
        fd = self.proc.stdout.fileno()
        chunks = []
        remaining = n
        while remaining > 0:
            wait = None
            if deadline is not None:
                wait = deadline - time.monotonic()
                if wait <= 0:
                    raise TimeoutError()
            ready, _, _ = select.select([fd], [], [], wait)
            if not ready:
                raise TimeoutError()
            chunk = os.read(fd, remaining)
            if not chunk:
                return None
            chunks.append(chunk)
            remaining -= len(chunk)
        return b"".join(chunks)

    def _read_stderr(self) -> bytes:
        self.stderr_file.flush()
        self.stderr_file.seek(0)
        return self.stderr_file.read()

    def _write_all(self, data: bytes) -> None:
        fd = self.proc.stdin.fileno()
        view = memoryview(data)
        total = 0
        while total < len(view):
            written = os.write(fd, view[total:])
            if written <= 0:
                raise BrokenPipeError("short write to node stdin")
            total += written

    def call(self, frames: bytes, timeout: float | None, check: bool) -> subprocess.CompletedProcess:
        self.stderr_file.seek(0)
        self.stderr_file.truncate()
        deadline = None if timeout is None else time.monotonic() + timeout
        try:
            self._write_all(struct.pack("<I", len(frames)) + frames)
            header = self._read_exact(4, deadline)
            if header is None:
                return self._handle_crash(check)
            (length,) = struct.unpack("<I", header)
            body = self._read_exact(length, deadline)
            if body is None:
                return self._handle_crash(check)
            self.calls += 1
            return subprocess.CompletedProcess(self.args, 0, stdout=body, stderr=b"")
        except TimeoutError:
            self.close()
            raise subprocess.TimeoutExpired(self.args, timeout) from None
        except BrokenPipeError:
            return self._handle_crash(check)

    def _handle_crash(self, check: bool) -> subprocess.CompletedProcess:
        try:
            self.proc.wait(timeout=5)
        except subprocess.TimeoutExpired:
            self.proc.kill()
            self.proc.wait()
        rc = self.proc.returncode if self.proc.returncode not in (None, 0) else 1
        stderr = self._read_stderr()
        self.close()
        if check:
            raise subprocess.CalledProcessError(rc, self.args, output=b"", stderr=stderr)
        return subprocess.CompletedProcess(self.args, rc, stdout=b"", stderr=stderr)

    def alive(self) -> bool:
        return self.proc.poll() is None and self.calls < MAX_CALLS_PER_CHILD

    def close(self) -> None:
        try:
            if self.proc.stdin:
                self.proc.stdin.close()
        except OSError:
            pass
        if self.proc.poll() is None:
            self.proc.terminate()
            try:
                self.proc.wait(timeout=2)
            except subprocess.TimeoutExpired:
                self.proc.kill()
                self.proc.wait()
        try:
            if self.proc.stdout:
                self.proc.stdout.close()
        except OSError:
            pass
        try:
            self.stderr_file.close()
        except OSError:
            pass


class PersistentNodePool:
    def __init__(self, allowed_bundles: set[str]):
        self.allowed_bundles = allowed_bundles
        self._lock = threading.Lock()
        self._idle: dict[tuple[str, ...], list[_WarmNodeChild]] = defaultdict(list)

    def _acquire(self, args: list[str]) -> _WarmNodeChild:
        key = tuple(args)
        with self._lock:
            bucket = self._idle[key]
            while bucket:
                child = bucket.pop()
                if child.alive():
                    return child
                child.close()
        return _WarmNodeChild(args)

    def _release(self, child: _WarmNodeChild) -> None:
        if not child.alive():
            child.close()
            return
        key = tuple(child.args)
        with self._lock:
            self._idle[key].append(child)

    def run(
        self, args: list[str], frames: bytes, timeout: float | None, check: bool
    ) -> subprocess.CompletedProcess:
        child = self._acquire(args)
        ok = False
        try:
            result = child.call(frames, timeout, check)
            ok = result.returncode == 0
            return result
        finally:
            if ok:
                self._release(child)
            else:
                child.close()

    def close_all(self) -> None:
        with self._lock:
            for bucket in self._idle.values():
                for child in bucket:
                    child.close()
            self._idle.clear()


class _FastSubprocessProxy:
    def __init__(self, pool: PersistentNodePool):
        self._pool = pool

    def run(
        self,
        args,
        *,
        input=None,
        capture_output=False,
        timeout=None,
        env=None,
        check=False,
        **kwargs,
    ):
        if (
            capture_output
            and env == {}
            and isinstance(args, list)
            and len(args) >= 2
            and isinstance(input, bytes | bytearray)
            and args[-1] in self._pool.allowed_bundles
            and not kwargs
        ):
            return self._pool.run(args, bytes(input), timeout, check)
        return subprocess.run(
            args,
            input=input,
            capture_output=capture_output,
            timeout=timeout,
            env=env,
            check=check,
            **kwargs,
        )

    def __getattr__(self, name: str):
        return getattr(subprocess, name)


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


def enable_fast_passwords() -> None:
    from frappe.utils.password import passlibctx

    passlibctx.update(pbkdf2_sha256__default_rounds=1000, pbkdf2_sha256__min_rounds=1000)


def install_node_accelerators(bench_path: str) -> PersistentNodePool:
    from suite.content import checker, selftest
    from suite.sheets.sync import node as sheets_node

    app_root = Path(bench_path) / "apps" / "suite" / "suite"
    allowed = {
        str((app_root / product / "content" / "dist" / f"{kind}.cjs").resolve())
        for product in ("writer", "slides", "sheets")
        for kind in ("converter", "checker")
    }
    pool = PersistentNodePool(allowed)
    proxy = _FastSubprocessProxy(pool)
    checker.subprocess = proxy
    sheets_node.subprocess = proxy

    original_node_version = selftest.node_version
    version_cache: dict[str | None, str | None] = {}

    def cached_node_version() -> str | None:
        node_path = shutil.which("node")
        if node_path not in version_cache:
            version_cache[node_path] = original_node_version()
        return version_cache[node_path]

    selftest.node_version = cached_node_version
    checker.node_version = cached_node_version
    return pool


def take_index(queue_path: str, total: int) -> int | None:
    """Take the next file index from the shared counter, or None when exhausted."""
    with open(queue_path, "r+") as queue:
        fcntl.flock(queue, fcntl.LOCK_EX)
        idx = int(queue.read())
        if idx >= total:
            return None
        queue.seek(0)
        queue.truncate()
        queue.write(str(idx + 1))
        return idx


def format_duration(seconds: float) -> str:
    mins = int(seconds // 60)
    secs = seconds - mins * 60
    return f"{mins}m {secs:04.1f}s"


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
