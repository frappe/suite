"""Building a spreadsheet as an .xlsx file in a request with no tab open, as an agent asks for it.

The browser's own export code, run in Node, builds the file from the newest saved copy and every change after it. Only
sheets on the new sync can be built here.
"""

import base64

import frappe

from suite.sheets.sync import agent, contents, fast_copies, node, places, rows

TIMEOUT_S = 90
OLD_FORMAT = "download_old_format"
TOO_LARGE = "download_too_large"
TOO_SLOW = "download_too_slow"


class DownloadRefused(Exception):
    """The sheet can't be built as a file here. `reason` is a fixed code for the caller to word."""

    def __init__(self, reason: str) -> None:
        super().__init__(reason)
        self.reason = reason


def xlsx(node_name: str) -> bytes:
    """Answer the spreadsheet at `node_name` as an .xlsx file, as it is now.

    Raises DownloadRefused for a sheet that is not on the new sync, one with too many cells, or one that takes too
    long to build, and agent.NoPlace when every calculation place of the server stays taken; no part of the file is
    answered then.
    """
    doc = rows.find_doc(node_name)
    if not doc:
        raise DownloadRefused(OLD_FORMAT)

    now = contents.read(doc.id)
    fast = fast_copies.load(doc.id, now.copy_rev)
    frappe.db.rollback()
    header = {"xlsx": {"revs": now.applied_revs, **({"fast": True} if fast else {})}}
    parts = contents.parts_of(now, now.applied_revs)
    try:
        with places.place_now(agent.WAIT_S) as has_place:
            if not has_place:
                raise agent.NoPlace

            answer = node.ask(header, [*parts, fast] if fast else parts, TIMEOUT_S)
    except node.NodeTimedOut:
        raise DownloadRefused(TOO_SLOW) from None

    if "refused" in answer:
        raise DownloadRefused(answer["refused"]["reason"])

    return base64.b64decode(answer["xlsx"])
