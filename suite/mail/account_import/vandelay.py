"""Runs Vandelay, which reads a source into a local archive and writes an archive into an account.
It also reads a Suite account into an archive, for an export.

Vandelay is a separate program (github.com/stalwartlabs/vandelay). Suite keeps one pinned release
of it in ``bin/`` at the root of the app: fetched when the app is installed, and again by whatever
needs it first when it is missing. A download is used only when it matches the checksum recorded
here. Both of Vandelay's steps keep their place in the archive, so running one again continues
where it stopped and writes nothing twice.
"""

import contextlib
import hashlib
import io
import os
import platform
import re
import stat
import subprocess
import tarfile
import tempfile
import threading
import time
from collections import deque
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from enum import IntEnum

import frappe
import requests

from suite.mail.account_import import disk, egress
from suite.mail.account_import.sources import Source

VERSION = "2.0.3"
RELEASE_URL = "https://github.com/stalwartlabs/vandelay/releases/download/v{version}/{build}.tar.gz"
BUILDS: dict[tuple[str, str], tuple[str, str]] = {
    ("Linux", "x86_64"): (
        "vandelay-x86_64-unknown-linux-musl",
        "35b37ba0b3c3f709b0500b0693d133a8997ce5d3ecd0c97575c737bd87c7554a",
    ),
    ("Linux", "aarch64"): (
        "vandelay-aarch64-unknown-linux-musl",
        "4a1ea1e410a56bc3caea14d811dbac22ab632b2b4f8c0a0357e9bb71561d11c6",
    ),
    ("Darwin", "x86_64"): (
        "vandelay-x86_64-apple-darwin",
        "2bd2662322c644adb3537289fb96dcacf3c0ad115a37417f40c27aa07d905b3c",
    ),
    ("Darwin", "arm64"): (
        "vandelay-aarch64-apple-darwin",
        "e57844271e778eb63a72698993614e67c4c96ca5b1cc4efd2e53865f86ea0605",
    ),
}
DOWNLOAD_TIMEOUT = (10, 120)
WATCH_EVERY = 5
LINES_KEPT = 200
TRACED = re.compile(r"^(IMAP|JMAP) .* -> ")
FETCHED = re.compile(r"^IMAP UID FETCH (\S+) \([^)]*BODY\.PEEK\[\][^)]*\) -> OK")
SPAN = re.compile(r"^(\d+)(?::(\d+))?$")
UPLOADED = re.compile(r"^JMAP POST \S+/upload/\S+ -> 200 ")
DOWNLOADED = re.compile(r"^JMAP GET \S+/download/\S+ -> 200 ")
OUTPUT_KEPT = 4000
CELL_GAP = re.compile(r"\s{2,}")
SIGN_IN_REFUSED = (
    "the server refused the sign-in as ",
    "LOGIN failed: ",
    "authentication rejected: ",
    " refused (http ",
    "server does not advertise AUTH=",
)
ANSWERED_NO = re.compile(r"(?:PLAIN|XOAUTH2|OAUTHBEARER) failed: server said NO: (.*)$")
MAY_PASS = (
    "[unavailable]",
    "[inuse]",
    "temp",
    "try again",
    "try later",
    "unavailable",
    "over quota",
    "overquota",
    "throttle",
    "rate limit",
    "too many",
)


class ExitStatus(IntEnum):
    OK = 0
    CONNECTION = 2
    PARTIAL = 5


class SummaryMissingError(Exception):
    """Vandelay finished without the table of counts it prints after every run."""


class ChecksumMismatchError(Exception):
    """A downloaded Vandelay is not the release Suite pins: it is never kept or run."""


@dataclass(frozen=True)
class Target:
    """One account on Suite's mail server, and the sign-in Suite holds for it."""

    url: str
    login: str
    account: str
    verify_ssl: bool


@dataclass(frozen=True)
class Run:
    """How one Vandelay step ended: its exit status, its counts by type and column, and the end
    of what it printed."""

    status: int
    counts: dict[str, dict[str, int]]
    output: str

    def count(self, type: str, column: str) -> int:
        return self.counts.get(type, {}).get(column, 0)

    @property
    def is_sign_in_refused(self) -> bool:
        """Whether the server refused the sign-in, rather than not being reached at all.

        Vandelay ends both with the same exit status and tells them apart only in the error it
        ends on: an IMAP or ManageSieve server refused the sign-in, answered an IMAP ``LOGIN``
        with ``NO``, a calendar or contacts server answered 401 or 403, or Google refused a
        service account its token, or an IMAP server does not take a token, or a password that
        acts as someone else, at all. So is a token, or such a password, answered ``NO``, unless the answer is one Vandelay itself takes as passing (``MAY_PASS``
        is its list). A server it could not reach, or that answered ``NO`` as busy, may answer
        the next time.
        """

        if self.status != ExitStatus.CONNECTION:
            return False
        error = self.output.rstrip().rpartition("\n")[2]
        if any(text in error for text in SIGN_IN_REFUSED):
            return True
        answered = ANSWERED_NO.search(error)
        return bool(answered) and not any(text in answered[1].lower() for text in MAY_PASS)


def is_supported() -> bool:
    """Whether Vandelay publishes a build for the machine this site runs on."""

    return (platform.system(), platform.machine()) in BUILDS


def get_directory() -> str:
    return os.path.join(frappe.get_app_source_path("suite"), "bin")


def get_binary() -> str:
    """The pinned Vandelay, fetched first when this machine does not have it yet."""

    binary = os.path.join(get_directory(), f"vandelay-{VERSION}")
    if not os.path.exists(binary):
        install(binary)
    return binary


def install(binary: str) -> None:
    """Downloads the pinned release and puts its program at ``binary``.

    The program is written beside its final place and renamed into it, so a second job that
    finds it missing at the same moment never runs half a file.
    """

    build, checksum = BUILDS[(platform.system(), platform.machine())]
    response = requests.get(RELEASE_URL.format(version=VERSION, build=build), timeout=DOWNLOAD_TIMEOUT)
    response.raise_for_status()
    if hashlib.sha256(response.content).hexdigest() != checksum:
        raise ChecksumMismatchError(build)

    os.makedirs(os.path.dirname(binary), exist_ok=True)
    with tarfile.open(fileobj=io.BytesIO(response.content), mode="r:gz") as release:
        program = release.extractfile(f"{build}/vandelay").read()
    with tempfile.NamedTemporaryFile(dir=os.path.dirname(binary), delete=False) as file:
        file.write(program)
    os.chmod(file.name, stat.S_IRWXU | stat.S_IRGRP | stat.S_IXGRP | stat.S_IROTH | stat.S_IXOTH)
    os.replace(file.name, binary)
    for name in os.listdir(os.path.dirname(binary)):
        if name.startswith("vandelay-") and name != os.path.basename(binary):
            os.remove(os.path.join(os.path.dirname(binary), name))


def count(
    source: Source,
    secret: str,
    archive: str,
    *,
    threads: int,
    timeout: float,
    watch: Callable[[int], None] | None = None,
) -> Run:
    """Counts the folders and messages a read of ``source`` would bring, without reading them."""

    return run_step(
        [*source.arguments, "--dry-run"],
        secret,
        archive,
        timeout,
        watch=watch,
        threads=threads,
        variable=source.secret_variable,
    )


def read(
    source: Source,
    secret: str,
    archive: str,
    *,
    threads: int,
    timeout: float,
    watch: Callable[[int], None] | None = None,
) -> Run:
    """Reads what ``source`` holds into ``archive`` with ``threads`` workers, signing in with
    ``secret``: the password or token ``source`` says, or nothing for an upload or a key file.

    ``watch`` hears how many messages this run has read so far, every few seconds and at the end.
    Only a source that is counted logs them: any other is heard as nothing read until it ends.
    """

    arguments = [*source.arguments, "-vv"] if source.is_counted else source.arguments
    return run_step(
        arguments,
        secret,
        archive,
        timeout,
        count_fetched if source.is_counted else None,
        watch,
        is_proxied=source.is_over_http,
        threads=threads,
        variable=source.secret_variable,
    )


def write(
    target: Target,
    password: str,
    archive: str,
    *,
    objects: str,
    threads: int,
    timeout: float,
    watch: Callable[[int], None] | None = None,
) -> Run:
    """Writes the ``objects`` of ``archive`` into ``target``, skipping what is there, uploading
    ``threads`` messages at once.

    ``watch`` hears how many messages this run has copied so far, every few seconds and at the end.
    """

    arguments = ["export", *get_target_arguments(target, objects), "-vv"]
    return run_step(arguments, password, archive, timeout, count_uploaded, watch, threads=threads)


def count_account(
    target: Target, password: str, archive: str, *, objects: str, threads: int, timeout: float
) -> Run:
    """Counts what a read of the ``objects`` of ``target`` would bring, without reading them."""

    arguments = ["import", "jmap", *get_target_arguments(target, objects), "--dry-run"]
    return run_step(arguments, password, archive, timeout, threads=threads)


def read_account(
    target: Target,
    password: str,
    archive: str,
    *,
    objects: str,
    threads: int,
    timeout: float,
    watch: Callable[[int], None] | None = None,
) -> Run:
    """Reads the ``objects`` of ``target`` into ``archive`` with ``threads`` workers.

    ``watch`` hears how many messages this run has downloaded so far, every few seconds and at
    the end.
    """

    arguments = ["import", "jmap", *get_target_arguments(target, objects), "-vv"]
    return run_step(arguments, password, archive, timeout, count_downloaded, watch, threads=threads)


def get_target_arguments(target: Target, objects: str) -> list[str]:
    arguments = [
        f"--url={target.url}",
        f"--auth-basic={target.login}",
        f"--account-id={target.account}",
        f"--objects={objects}",
    ]
    if not target.verify_ssl:
        arguments.append("--allow-invalid-certs")
    return arguments


def count_fetched(line: str) -> int:
    """How many messages a logged line says were fetched: the size of the set it names. A span
    open at its end, such as ``5:*``, says no size and counts as none."""

    fetched = FETCHED.match(line)
    if not fetched:
        return 0
    spans = (SPAN.match(span) for span in fetched[1].split(","))
    return sum(int(span[2] or span[1]) - int(span[1]) + 1 for span in spans if span)


def count_uploaded(line: str) -> int:
    return 1 if UPLOADED.match(line) else 0


def count_downloaded(line: str) -> int:
    return 1 if DOWNLOADED.match(line) else 0


def run_step(
    arguments: list[str],
    password: str,
    archive: str,
    timeout: float,
    count: Callable[[str], int] | None = None,
    watch: Callable[[int], None] | None = None,
    *,
    is_proxied: bool = False,
    threads: int,
    variable: str = "VANDELAY_PASSWORD",
) -> Run:
    """Runs one step with the password in its environment, where no other process can list it:
    in ``variable``, which is another for a token.

    A proxied step reaches HTTP servers only through ``egress``, so a redirect cannot lead it into
    Suite's own network. The write to Suite's own mail server is never proxied.

    The step is killed when it outlasts ``timeout``, when ``watch`` raises, or with
    ``disk.NoRoomError`` when the disk holding ``archive`` fills. ``watch`` is called every
    few seconds for as long as the step runs, whether or not it has moved anything, and once
    more when it has ended: a disk that fills then does not fail a step that already ended.
    """

    command = [get_binary(), *arguments, "--color=never", f"--threads={threads}", archive]
    deadline = time.monotonic() + timeout
    log = Log(count)
    environment = {**os.environ, variable: password}
    with (
        egress.serve(environment) if is_proxied else contextlib.nullcontext(environment) as environment,
        tempfile.TemporaryFile("w+", errors="replace") as table,
        subprocess.Popen(
            command,
            env=environment,
            stdin=subprocess.DEVNULL,
            stdout=table,
            stderr=subprocess.PIPE,
            text=True,
            errors="replace",
        ) as process,
    ):
        timer = threading.Timer(max(timeout, 0), process.kill)
        timer.start()
        reader = threading.Thread(target=log.follow, args=(process.stderr,), daemon=True)
        reader.start()
        try:
            wait(process, archive, log, watch)
            reader.join()
            if watch:
                watch(log.done)
        except BaseException:
            process.kill()
            raise
        finally:
            timer.cancel()
        table.seek(0)
        printed = table.read()
    if process.returncode < 0 and time.monotonic() >= deadline:
        raise subprocess.TimeoutExpired(command, timeout)
    counts = parse_counts(printed)
    if process.returncode in (ExitStatus.OK, ExitStatus.PARTIAL) and not counts:
        raise SummaryMissingError(printed[-OUTPUT_KEPT:])
    return Run(process.returncode, counts, f"{printed}\n{log.kept}"[-OUTPUT_KEPT:])


def wait(process: subprocess.Popen, archive: str, log: Log, watch: Callable[[int], None] | None) -> None:
    """Waits for ``process`` to end, looking at the disk and calling ``watch`` every few seconds."""

    while process.poll() is None:
        try:
            process.wait(WATCH_EVERY)
        except subprocess.TimeoutExpired:
            if not disk.has_room(os.path.dirname(archive), 0):
                raise disk.NoRoomError("the disk has too little free space for the import's archive")
            if watch:
                watch(log.done)


class Log:
    """What a running step logs: how many messages it reports done, and what it said besides.

    Vandelay holds its archive locked while it runs, so its log is the only account of how far a
    step is. ``count`` says how many messages a line reports done.
    """

    def __init__(self, count: Callable[[str], int] | None) -> None:
        self.count = count
        self.done = 0
        self.lines: deque[str] = deque(maxlen=LINES_KEPT)

    def follow(self, lines: Iterable[str]) -> None:
        """Reads the log until the step ends, keeping what is not the trace of a call."""

        for line in lines:
            self.done += self.count(line) if self.count else 0
            if not TRACED.match(line):
                self.lines.append(line)

    @property
    def kept(self) -> str:
        return "".join(self.lines)


def parse_counts(printed: str) -> dict[str, dict[str, int]]:
    """The table Vandelay prints after a run, as counts by type and then by column."""

    columns: list[str] = []
    counts: dict[str, dict[str, int]] = {}
    for line in printed.splitlines():
        cells = CELL_GAP.split(line.strip())
        if cells[0] == "Type":
            columns = cells[1:]
        elif columns and len(cells) == len(columns) + 1:
            counts[cells[0]] = {
                column: int(cell.replace(",", "")) for column, cell in zip(columns, cells[1:], strict=True)
            }
    return counts
