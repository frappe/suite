"""Asking the browser's own sync code, run in Node, to apply a sheet's changes.

It is part of the converter bundle and runs like it: an empty environment, a heap limit and a timeout, and no access to
files other than the bundle. `places` limits how many run at once, so there is no lock here.
"""

import json
import re
import subprocess

from suite.content import checker, convert
from suite.sheets.content import CONVERTER_BUILD
from suite.sheets.sync import upgrades

HEAP_MB = 1024
TIMEOUT_S = 240
OUT_OF_MEMORY = re.compile(r"heap out of memory|allocation failed|out of memory", re.IGNORECASE)


class NodeFailed(Exception):
    """The child is missing, crashed, ran out of time or memory, or found its own answer wrong."""


class NodeTimedOut(NodeFailed):
    """The child ran past its time and was stopped."""


class NodeOutOfMemory(NodeFailed):
    """The child stopped because it ran out of memory."""


def ask(header: dict, parts: list[bytes], timeout_s: float = TIMEOUT_S) -> dict:
    """Answer the child's reply to `header` on `parts`, or raise `NodeFailed`."""
    node_path = checker.usable_node(convert.NODE_MIN)
    if not node_path or not CONVERTER_BUILD.is_file():
        raise NodeFailed("it needs Node and the built Sheets converter")

    bundle = CONVERTER_BUILD.resolve()
    command = [node_path, "--permission", f"--allow-fs-read={bundle}", f"--max-old-space-size={HEAP_MB}"]
    frames = checker.framed([json.dumps(header).encode(), *parts])
    try:
        done = checker.subprocess.run(
            [*command, str(bundle)], input=frames, capture_output=True, timeout=timeout_s, env={}, check=True
        )
        answer = json.loads(done.stdout)
    except subprocess.CalledProcessError as error:
        failed = (
            NodeOutOfMemory if OUT_OF_MEMORY.search(error.stderr.decode(errors="replace")) else NodeFailed
        )
        raise failed(f"exit {error.returncode}: {reason_in(error.stderr)}") from error
    except subprocess.TimeoutExpired as error:
        raise NodeTimedOut("TimeoutExpired") from error
    except (OSError, subprocess.SubprocessError, ValueError) as error:
        raise NodeFailed(type(error).__name__) from error

    if answer.get("apply") != upgrades.APPLY_VERSION:
        raise NodeFailed("the built converter is of another version")

    return answer


def reason_in(stderr: bytes) -> str:
    """Answer the line of a crashed child's output that names its error, without what could quote a sheet."""
    lines = stderr.decode(errors="replace").splitlines()
    named = next((line for line in lines if "Error" in line or "FATAL" in line), "")
    return checker.plain_reason(named)
