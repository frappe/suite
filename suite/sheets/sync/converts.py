"""Converting every sheet still on today's sync to the new sync, once, by hand.

Run on a site with `pilot frappe --site <site> execute suite.sheets.sync.converts.convert_all`. A sheet starts on the new
sync with what it holds now as its first copy; one that fails is listed and stays on today's sync.
"""

import base64
from dataclasses import dataclass

import frappe
from frappe.utils.background_jobs import is_job_enqueued

from suite.content import conversions, live, log
from suite.content import snapshot as content_snapshot
from suite.sheets.content import APP
from suite.sheets.sync import copies, fast_copies, rows, starts
from suite.sheets.sync import node as node_child
from suite.sheets.sync.contents import beginning
from suite.sheets.sync.old_log import mark_moved


class ConvertFailed(Exception):
    """A sheet that stays on today's sync, and why."""


@dataclass
class Converted:
    doc_id: str
    dropped: list[str]


def convert_all(nodes: list[str] | None = None) -> dict:
    """Convert each sheet in `nodes`, or every sheet, that is still on today's sync; print and answer the outcome."""
    converted: dict[str, list[str]] = {}
    failed: dict[str, str] = {}
    for node in nodes if nodes is not None else frappe.get_all("Sheet", pluck="node", order_by="creation"):
        if not node or not is_old(node):
            continue

        try:
            converted[node] = convert(node).dropped
        except Exception as error:
            frappe.db.rollback()
            failed[node] = str(error) or type(error).__name__

    print(f"Converted {len(converted)} sheet(s) to the new sync.")
    for node, dropped in converted.items():
        if dropped:
            print(f"  {node}: left out {', '.join(dropped)}")
    if failed:
        print(f"{len(failed)} sheet(s) stay on today's sync:")
    for node, reason in failed.items():
        print(f"  {node}: {reason}")
    return {"converted": converted, "failed": failed}


def is_old(node: str) -> bool:
    """Whether the sheet is on today's sync: not on the new one, and not an import waiting to start on it."""
    if rows.find_doc(node) is not None:
        return False

    old = log.find(APP, node)
    return not (old and old.mode == "moved")


def convert(node: str) -> Converted:
    """Start the sheet on the new sync with what its log holds now, and commit; raise `ConvertFailed` to leave it."""
    old = log.find(APP, node) or first_log(node)
    snapshot = content_snapshot.read(APP, old.id)
    if snapshot is None:
        raise ConvertFailed("its log can't be read")

    parts = [snapshot.checkpoint or b"", *snapshot.payloads()]
    frappe.db.rollback()
    try:
        answer = node_child.ask({"yjs": True}, parts)
    except node_child.NodeFailed as failed:
        raise ConvertFailed(f"the converter failed: {failed}") from None

    locked = log.find(APP, node, for_update=True)
    if not locked or locked.id != old.id:
        raise ConvertFailed("its log changed while converting")
    if not mark_moved(old.id, snapshot.head_rev, compacted=False):
        raise ConvertFailed(why_not_moved(node, locked, snapshot.head_rev))

    files = [base64.b64decode(file) for file in answer["files"]] or copies.empty_copy()
    doc_id = starts.start(node, beginning(files))
    frappe.db.set_value("Sheet", {"node": node}, "html", answer["html"], update_modified=False)
    frappe.db.commit()
    fast = answer.get("fast")
    if fast:
        fast_copies.keep(doc_id, 0, base64.b64decode(fast))
    live.close_rooms(APP, old.id, old.lineage)
    return Converted(doc_id, answer.get("dropped") or [])


def first_log(node: str) -> frappe._dict:
    """Give a sheet that was never opened on today's sync its log there, from its old body, and answer it."""
    outcome = conversions.convert_document(APP, node, opened=True)
    frappe.db.commit()
    made = log.find(APP, node)
    if not made:
        raise ConvertFailed(f"its old body did not convert ({outcome or 'not now'})")
    return made


def why_not_moved(node: str, locked: frappe._dict, head_rev: int) -> str:
    """Answer in words why the log couldn't be marked moved."""
    if locked.head_rev != head_rev:
        return "it changed while converting; run again"
    if locked.suspect:
        return "its log is marked suspect"
    if is_job_enqueued(f"suite-sheets-seed-{node}"):
        return "it is still waiting for its first cells; run again"
    return f"its log is {locked.mode}"
