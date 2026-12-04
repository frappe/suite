"""Asking the browser's own sync code, run in Node, to apply a sheet's changes.

It is part of the converter bundle and runs like it: an empty environment, a heap limit and a timeout, and no access to
files other than the bundle. `places` limits how many run at once, so there is no lock here.
"""

import json
import subprocess

from suite.content import checker, convert
from suite.sheets.content import CONVERTER_BUILD

HEAP_MB = 1024
TIMEOUT_S = 240


class CoreFailed(Exception):
    """The child is missing, crashed, ran out of time or memory, or found its own answer wrong."""


def ask(header: dict, parts: list[bytes]) -> dict:
    """Answer the child's reply to `header` on `parts`, or raise `CoreFailed`."""
    node_path = checker.usable_node(convert.NODE_MIN)
    if not node_path or not CONVERTER_BUILD.is_file():
        raise CoreFailed("it needs Node and the built Sheets converter")

    command = [
        node_path,
        "--permission",
        f"--allow-fs-read={CONVERTER_BUILD.resolve()}",
        f"--max-old-space-size={HEAP_MB}",
        str(CONVERTER_BUILD.resolve()),
    ]
    frames = checker.framed([json.dumps(header).encode(), *parts])
    try:
        done = subprocess.run(
            command, input=frames, capture_output=True, timeout=TIMEOUT_S, env={}, check=True
        )
        return json.loads(done.stdout)
    except subprocess.CalledProcessError as error:
        raise CoreFailed(f"exit {error.returncode}: {reason_in(error.stderr)}") from error
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        raise CoreFailed(type(error).__name__) from error


def reason_in(stderr: bytes) -> str:
    """Answer the line of a crashed child's output that names its error, without what could quote a sheet."""
    lines = stderr.decode(errors="replace").splitlines()
    named = next((line for line in lines if "Error" in line or "FATAL" in line), "")
    return checker.plain_reason(named)
