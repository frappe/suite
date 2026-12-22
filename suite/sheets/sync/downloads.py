"""Building a spreadsheet as an .xlsx file in a request with no tab open, as an agent asks for it.

The browser's own export code, run in Node, builds the file from the newest saved copy and every change after it. Only
sheets on the new sync can be built here.
"""

import base64
import subprocess

import frappe

from suite.sheets.sync import agent, node, rows

TIMEOUT_S = 90
LIMITS = {"cells": 200_000, "box": 1_000_000, "ms": 60_000}
OLD_FORMAT = "download_old_format"
NO_COPY = "download_no_copy"
TOO_LARGE = "download_too_large"
TOO_SLOW = "download_too_slow"
FAILED = "download_failed"


class DownloadRefused(Exception):
    """The sheet can't be built as a file here. `reason` is a fixed code for the caller to word."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def xlsx(node_name: str) -> bytes:
    """Answer the spreadsheet at `node_name` as an .xlsx file, as it is now.

    The file holds at most `LIMITS["cells"]` cells with a value or a look, within `LIMITS["box"]` places from A1 to
    each sheet's last used cell, and is built in at most `LIMITS["ms"]`. Raises DownloadRefused for a sheet that is
    not on the new sync, one past those limits or past the child's memory, or one the child fails on, and
    agent.NoPlace when every calculation place of the server stays taken; no part of the file is answered then. A
    child that never ran stays NodeFailed.
    """
    doc = rows.find_doc(node_name)
    if not doc:
        raise DownloadRefused(OLD_FORMAT)

    try:
        _rev, answer = agent.ask_child(doc.id, "xlsx", {"limits": LIMITS}, TIMEOUT_S)
    except node.NodeTimedOut:
        raise DownloadRefused(TOO_SLOW) from None
    except node.NodeOutOfMemory:
        raise DownloadRefused(TOO_LARGE) from None
    except node.NodeFailed as failed:
        if not isinstance(failed.__cause__, subprocess.CalledProcessError):
            raise

        frappe.log_error(
            title="Sheets: the converter failed on a download",
            message=f"{node_name}: {failed}",
            defer_insert=True,
        )
        raise DownloadRefused(FAILED) from None

    if "refused" in answer:
        raise DownloadRefused(answer["refused"]["reason"])

    return base64.b64decode(answer["xlsx"])
