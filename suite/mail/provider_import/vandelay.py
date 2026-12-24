"""Runs Vandelay, which reads a mailbox into a local archive and writes an archive into an account.

Vandelay is a separate program (github.com/stalwartlabs/vandelay). Suite keeps one pinned release
of it in ``bin/`` at the root of the app: fetched when the app is installed, and again by whatever
needs it first when it is missing. A download is used only when it matches the checksum recorded
here. Both of Vandelay's steps keep their place in the archive, so running one again continues
where it stopped and writes nothing twice.
"""

import hashlib
import io
import os
import platform
import re
import stat
import subprocess
import tarfile
import tempfile
from dataclasses import dataclass
from enum import IntEnum

import frappe
import requests

from suite.mail.provider_import.sources import Source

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
THREADS = 4
OUTPUT_KEPT = 4000
CELL_GAP = re.compile(r"\s{2,}")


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


def read(source: Source, password: str, archive: str, *, timeout: float) -> Run:
    """Reads the folders and messages of ``source`` into ``archive``."""

    arguments = ["import", "imap", f"--url={source.url}", f"--auth-basic={source.login}"]
    return _run(arguments, password, archive, timeout)


def write(target: Target, password: str, archive: str, *, timeout: float) -> Run:
    """Writes the folders and messages of ``archive`` into ``target``, skipping what is there."""

    arguments = [
        "export",
        f"--url={target.url}",
        f"--auth-basic={target.login}",
        f"--account-id={target.account}",
        "--objects=mailbox,email",
    ]
    if not target.verify_ssl:
        arguments.append("--allow-invalid-certs")
    return _run(arguments, password, archive, timeout)


def _run(arguments: list[str], password: str, archive: str, timeout: float) -> Run:
    """Runs one step with the password in its environment, where no other process can list it."""

    command = [get_binary(), *arguments, "--color=never", f"--threads={THREADS}", archive]
    finished = subprocess.run(
        command,
        env={**os.environ, "VANDELAY_PASSWORD": password},
        stdin=subprocess.DEVNULL,
        capture_output=True,
        text=True,
        timeout=timeout,
    )
    counts = parse_counts(finished.stdout)
    if finished.returncode in (ExitStatus.OK, ExitStatus.PARTIAL) and not counts:
        raise SummaryMissingError(finished.stdout[-OUTPUT_KEPT:])
    return Run(finished.returncode, counts, f"{finished.stdout}\n{finished.stderr}"[-OUTPUT_KEPT:])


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
