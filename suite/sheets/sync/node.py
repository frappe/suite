"""Asking the browser's own sync code, run in Node, to apply a sheet's changes.

It is part of the converter bundle and runs like it: an empty environment, a heap limit and a timeout, and no access to
files other than the bundle. `places` limits how many run at once, so there is no lock here.
"""

import json
import re
import subprocess

import frappe

from suite.content import checker, convert
from suite.sheets.content import CONVERTER_BUILD
from suite.sheets.sync import upgrades

HEAP_MB = 1024
IMPORT_FLAGS = ("--liftoff-only", "--max-semi-space-size=8", "--single-threaded-gc")
TIMEOUT_S = 240
OUT_OF_MEMORY = re.compile(r"heap out of memory|allocation failed|out of memory", re.IGNORECASE)
OUT_OF_DATE = "Sheets: the converter bundle is out of date, rebuild it"
ERROR_LINE = re.compile(r"\s*(\w*Error|FATAL)\b")
NO_OUTPUT = "the converter printed nothing"
NO_ERROR_LINE = "no line of its output names an error"
OUT_OF_DATE_KEY = "suite_sheets_converter_out_of_date"
OUT_OF_DATE_EVERY_S = 60 * 60


class NodeFailed(Exception):
    """The child is missing, crashed, ran out of time or memory, or found its own answer wrong."""


class NodeTimedOut(NodeFailed):
    """The child ran past its time and was stopped."""


class NodeOutOfMemory(NodeFailed):
    """The child stopped because it ran out of memory."""


class ConverterOutOfDate(NodeFailed):
    """The built converter answers another apply version than this code: the bundle needs a rebuild, not the sheet."""

    def __init__(self, answered: object) -> None:
        super().__init__("the built converter is of another version")
        self.answered = answered


def ask(header: dict, parts: list[bytes], timeout_s: float = TIMEOUT_S) -> dict:
    """Answer the child's reply to `header` on `parts`, or raise `NodeFailed`."""
    node_path = checker.usable_node(convert.NODE_MIN)
    if not node_path or not CONVERTER_BUILD.is_file():
        raise NodeFailed("it needs Node and the built Sheets converter")

    bundle = CONVERTER_BUILD.resolve()
    command = [node_path, "--permission", f"--allow-fs-read={bundle}", f"--max-old-space-size={HEAP_MB}"]
    if header.get("workbook"):
        command.extend(IMPORT_FLAGS)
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
        raise ConverterOutOfDate(answer.get("apply"))

    return answer


def is_current() -> bool:
    """Whether Node and a built converter of this code's apply version are here."""
    try:
        ask({"yjs": True}, [])
    except NodeFailed:
        return False

    return True


def report_out_of_date(failed: ConverterOutOfDate) -> None:
    """Put one entry in the Error Log saying the converter bundle needs a rebuild, at most once an hour."""
    if frappe.cache.get_value(OUT_OF_DATE_KEY):
        return

    frappe.cache.set_value(OUT_OF_DATE_KEY, 1, expires_in_sec=OUT_OF_DATE_EVERY_S)
    answered = checker.plain_reason(str(failed.answered))
    frappe.log_error(
        title=OUT_OF_DATE,
        message=f"The built Sheets converter answers apply version {answered}; this code needs "
        f"{upgrades.APPLY_VERSION}. Saved copies and the convert to the new sync wait, and no sheet uses up a try. "
        "Rebuild it with `bench build --app suite`, or run `bench --site <site> migrate`, which rebuilds "
        "out-of-date bundles.",
    )


def reason_in(stderr: bytes) -> str:
    """Answer the line of a crashed child's output that names its error, without what could quote a sheet; say so in
    words when it printed nothing or no line names an error."""
    text = stderr.decode(errors="replace")
    if not text.strip():
        return NO_OUTPUT

    named = next((line.strip() for line in text.splitlines() if ERROR_LINE.match(line)), "")
    return checker.plain_reason(named) or NO_ERROR_LINE
