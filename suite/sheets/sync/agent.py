"""Reading and writing the cells of a sheet on the new sync in a request with no tab open, as an agent does.

Each call starts from the newest saved copy and every change after it, so it has the edits of a moment ago. A write is
saved as a browser's change is.
"""

import frappe
import orjson
from frappe.utils.synchronization import filelock

from suite import drive
from suite.sheets.sync import contents, fast_copies, followups, node, rows, saves

LOCK = "sheets_sync_agent"
WAIT_S = 10
TRIES = 4
PASSING = {"a", "b", "c", "d", "e", "behind", "epoch", "frame", "restore", "version"}


class CellsRefused(Exception):
    """The browser's code refuses the request. `refused` says why, for its caller to word."""

    def __init__(self, refused: dict) -> None:
        super().__init__(refused["reason"])
        self.refused = refused


class SaveRefused(Exception):
    """The save refuses the write for good."""


class Busy(Exception):
    """Others keep changing what the write is based on."""


def ask(doc_id: str, kind: str, timeout_s: float = node.TIMEOUT_S, **request: object) -> tuple[int, dict]:
    """Answer the sheet's rev and the child's reply to the agent's request on the sheet as it is now.

    A big sheet's copy has a fast file too, sent last, so the child opens the sheet from it as a browser does.
    """
    now = contents.read(doc_id)
    fast = fast_copies.load(doc_id, now.copy_rev)
    frappe.db.rollback()
    header = {
        "agent": {"revs": now.applied_revs, "kind": kind, **request, **({"fast": True} if fast else {})}
    }
    parts = contents.parts_of(now, now.applied_revs)
    with filelock(LOCK, timeout=WAIT_S):
        answer = node.ask(header, [*parts, fast] if fast else parts, timeout_s)

    if "refused" in answer:
        raise CellsRefused(answer["refused"])

    return now.rev, answer


def write(doc: frappe._dict, op: dict, *, is_new: bool = False) -> int:
    """Save the agent's write as a change of the request's user, and answer the sheet's rev after it.

    The browser's code turns it into a change; when someone else's change is in its way, it does so again on the newest
    sheet. In a sheet that `is_new`, the first tab added is the empty one it has.
    """
    user = frappe.session.user
    browser = saves.start_session(doc.id, frappe.generate_hash(length=32), user)
    for tried in range(TRIES):
        current = rows.load_doc(doc.id) or doc
        rev, answer = ask(doc.id, "write", write=op, browser=browser, isNew=is_new)
        if not answer["ops"]:
            return rev

        change = {"v": 1, "frame": rev, "batch": 1, "ops": answer["ops"]}
        push = {
            "lineage": current.lineage,
            "epoch": int(current.epoch),
            "apply": int(current.apply_version),
            "session": browser,
            "changes": [{"seq": 1, "tries": tried, "change": change}],
        }
        pushed = saves.read_push(orjson.dumps(push))
        [saved] = saves.push_changes(doc.id, pushed, user, drive.agent_for_request())["answers"]
        if "rev" in saved:
            followups.touch(doc.node)
            return saved["rev"]

        if saved["refused"] not in PASSING:
            raise SaveRefused(saved["refused"])

    raise Busy
