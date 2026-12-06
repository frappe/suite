"""Shared runtime accelerators and queue helpers for CI backend test workers.

Provides a persistent warm Node child pool for built content converter/checker
bundles, fast test-only PBKDF2 hashing, a file-locked dynamic work-stealing
queue counter, and duration formatting for both SQLite and MariaDB workers.
"""

import fcntl
import os
import select
import shutil
import struct
import subprocess
import tempfile
import threading
import time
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

let callCount = 0;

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
    if (++callCount % 25 === 0 && typeof globalThis.gc === 'function') globalThis.gc();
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

MAX_CALLS_PER_CHILD = 400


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


def take_index(queue_path: str | Path, total: int) -> int | None:
    """Take the next item index from the shared counter, or None when exhausted."""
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
