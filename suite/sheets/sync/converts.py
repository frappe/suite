"""Converting every sheet still on today's sync to the new sync.

A site's update queues it once (suite.sheets.patches.convert_sheets_to_new_sync); it also runs by hand with
`pilot frappe --site <site> execute suite.sheets.sync.converts.convert_all`. A sheet starts on the new sync with what it
holds now as its first copy; one that fails is listed, with its reason in the Error Log, and stays on today's sync.
"""

import base64

import frappe
from frappe.query_builder import Table
from frappe.utils.background_jobs import is_job_enqueued

from suite.content import conversions, live, log
from suite.content import jobs as content_jobs
from suite.content import snapshot as content_snapshot
from suite.content.snapshot import fallback_rev
from suite.content.tables import table
from suite.sheets.content import APP
from suite.sheets.sync import copies, fast_copies, imports, starts
from suite.sheets.sync import node as node_child
from suite.sheets.sync.contents import beginning
from suite.sheets.sync.old_log import mark_moved
from suite.sheets.sync.systems import system_of

TIMEOUT = 6 * 60 * 60
STAYS = "Sheets: a sheet stays on today's sync"
FINISHED = "Sheets: convert to the new sync finished"


class ConvertFailed(Exception):
    """A sheet that stays on today's sync, and why."""


def convert_all(nodes: list[str] | None = None) -> dict:
    """Convert each sheet in `nodes`, or every sheet, that is still on today's sync; print and answer the outcome."""
    converted: dict[str, list[str]] = {}
    failed: dict[str, str] = {}
    for node in nodes if nodes is not None else frappe.get_all("Sheet", pluck="node", order_by="creation"):
        if not node or not is_old(node):
            continue

        try:
            converted[node] = convert(node)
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
    log_outcome(converted, failed)
    return {"converted": converted, "failed": failed}


def log_outcome(converted: dict[str, list[str]], failed: dict[str, str]) -> None:
    """Put each sheet that stays on today's sync, and one line of totals, in the Error Log."""
    for node, reason in failed.items():
        frappe.log_error(
            title=STAYS, message=f"{node}: {reason}", reference_doctype="Drive Node", reference_name=node
        )
    frappe.log_error(title=FINISHED, message=f"Converted {len(converted)}, failed {len(failed)}")


def is_old(node: str) -> bool:
    """Whether the sheet is on today's sync: not on the new one, and not an import waiting to start on it."""
    return system_of(node) == "old" and not imports.is_waiting(node)


def convert(node: str) -> list[str]:
    """Start the sheet on the new sync with what its log holds now, commit, and answer what it left out; raise
    `ConvertFailed` to leave it."""
    old = log.find(APP, node) or first_log(node)
    if body_rev(old.id) != old.head_rev:
        content_jobs.compact(APP, old.id)
        frappe.db.commit()
    snapshot = content_snapshot.read(APP, old.id)
    if snapshot is None:
        raise ConvertFailed("its log can't be read")

    parts = [snapshot.checkpoint or b"", *snapshot.payloads()]
    frappe.db.rollback()
    try:
        files, answer = converted(parts)
    except node_child.NodeFailed as failed:
        raise ConvertFailed(f"the converter failed: {failed}") from None

    locked = log.find(APP, node, for_update=True)
    if not locked or locked.id != old.id:
        raise ConvertFailed("its log changed while converting")
    if not mark_moved(old.id, snapshot.head_rev):
        raise ConvertFailed(why_not_moved(node, locked, snapshot.head_rev))

    doc_id = starts.start(node, beginning(files))
    frappe.db.set_value("Sheet", {"node": node}, "html", answer["html"], update_modified=False)
    frappe.db.commit()
    fast = answer.get("fast")
    try:
        if fast:
            fast_copies.keep(doc_id, 0, base64.b64decode(fast))
    except Exception:
        frappe.log_error(f"Converted sheet {node}: its fast file failed")
    try:
        live.close_rooms(APP, old.id, old.lineage)
    except Exception:
        frappe.log_error(f"Converted sheet {node}: telling its open tabs to reload failed")
    return answer.get("dropped") or []


def converted(parts: list[bytes], timeout_s: float = node_child.TIMEOUT_S) -> tuple[list[bytes], dict]:
    """Convert today's sync's Yjs `parts` with the Node converter; answer the new sync's first saved copy and the
    converter's whole answer, or raise `node_child.NodeFailed`."""
    answer = node_child.ask({"yjs": True}, parts, timeout_s)
    return [base64.b64decode(file) for file in answer["files"]] or copies.empty_copy(), answer


def first_log(node: str) -> frappe._dict:
    """Give a sheet that was never opened on today's sync its log there, from its old body, and answer it."""
    outcome = conversions.convert_document(APP, node, opened=True)
    frappe.db.commit()
    made = log.find(APP, node)
    if not made:
        refused = conversions.refused_attempt(APP, node)
        if not outcome and refused:
            outcome = f"{refused.outcome}: {refused.reason}" if refused.reason else refused.outcome
        raise ConvertFailed(f"its old body did not convert ({outcome or 'not now'})")
    return made


def body_rev(doc_id: str) -> int:
    """Answer the rev the log's body is compacted through, 0 before its first compaction."""
    doc = Table(table(APP, "doc"))
    return frappe.qb.from_(doc).select(doc.body_rev).where(doc.id == doc_id).run()[0][0]


def why_not_moved(node: str, locked: frappe._dict, head_rev: int) -> str:
    """Answer in words why the log couldn't be marked moved."""
    if locked.head_rev != head_rev:
        return "it changed while converting; run again"
    if locked.suspect:
        return "its log is marked suspect"
    if body_rev(locked.id) != head_rev and fallback_rev(APP, locked.id) >= head_rev:
        return "today's sync keeps only an unchecked copy of it, so it needs a convert of its own"
    if body_rev(locked.id) != head_rev:
        return "its log could not be compacted; run again"
    if is_job_enqueued(f"suite-sheets-seed-{node}"):
        return "it is still waiting for its first cells; run again"
    return f"its log is {locked.mode}"
