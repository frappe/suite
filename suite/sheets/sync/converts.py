"""Converting every sheet still on today's sync to the new sync.

A site's update queues it once (suite.sheets.patches.convert_sheets_to_new_sync), and every hour `retry_left` queues it
again for the sheets still left, so a killed or failed job leaves none behind; it also runs by hand with
`pilot frappe --site <site> execute suite.sheets.sync.converts.convert_all`. A sheet starts on the new sync with what it
holds now as its first copy; one that fails is listed, with its reason in the Error Log, and stays on today's sync.
Its `MAX_TRIES`th failure adds one more Error Log entry naming it, and from then on the hourly retry leaves it.
Failures are counted from the Error Log, so a sheet gets `MAX_TRIES` more tries once its entries are cleared. A
converter bundle of another version is not the sheet's failure: the run stops there, uses up no try, and says once an
hour that the bundle needs a rebuild.

A queued convert works in turns of `TURN_S`: it then queues the sheets left behind the jobs that wait, as a bench's
only worker may be the one it holds.
"""

import base64
import time

import frappe
from frappe.query_builder import DocType, Table
from frappe.utils.background_jobs import get_queue, is_job_enqueued
from frappe.utils.logging import connection_for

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
from suite.sheets.sync.systems import new_sync_setting, system_of
from suite.sheets.sync.tables import DOC_TABLE

TIMEOUT = 6 * 60 * 60
TURN_S = 30
JOB_ID = "suite-sheets-convert-all"
JOB_IDS = (JOB_ID, "suite-sheets-convert-all-next")
FIRST_TURN = {"number": 0, "converted": 0, "failed": 0}
QUEUE = "long"
CONVERT_ALL = "suite.sheets.sync.converts.convert_all"
MAX_TRIES = 3
STAYS = "Sheets: a sheet stays on today's sync"
FINISHED = "Sheets: convert to the new sync finished"
GIVEN_UP = f"Sheets: a sheet failed to convert {MAX_TRIES} times; the hourly convert leaves it"


class ConvertFailed(Exception):
    """A sheet that stays on today's sync, and why."""


def convert_all(nodes: list[str] | None = None, turn: dict[str, int] | None = None) -> dict:
    """Convert each sheet in `nodes`, or every sheet, that is still on today's sync; print and answer the outcome.
    With `turn`, its number and the totals of the turns before it, stop after `TURN_S` and queue the rest."""
    converted: dict[str, list[str]] = {}
    failed: dict[str, str] = {}
    nodes = nodes if nodes is not None else frappe.get_all("Sheet", pluck="node", order_by="creation")
    left: list[str] = []
    ends = time.monotonic() + TURN_S
    for index, node in enumerate(nodes):
        if turn and index and time.monotonic() >= ends:
            left = nodes[index:]
            break

        if not node or not is_old(node):
            continue

        try:
            converted[node] = convert(node)
        except node_child.ConverterOutOfDate as stale:
            frappe.db.rollback()
            node_child.report_out_of_date(stale)
            print(f"Stopped: {node_child.OUT_OF_DATE} (it answers apply version {stale.answered}).")
            break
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
    log_failures(failed)
    before = turn or FIRST_TURN
    totals = {"converted": before["converted"] + len(converted), "failed": before["failed"] + len(failed)}
    if left:
        queue_turn(left, {"number": before["number"] + 1, **totals})
    else:
        frappe.log_error(
            title=FINISHED, message=f"Converted {totals['converted']}, failed {totals['failed']}"
        )
    return {"converted": converted, "failed": failed}


def queue_convert(nodes: list[str] | None = None) -> None:
    """Put `convert_all` of `nodes`, or every sheet, on the long queue, unless a convert is queued or running there;
    raise when the queue can't be reached."""
    get_queue(QUEUE)
    if not is_convert_queued():
        queue_turn(nodes, FIRST_TURN)


def queue_turn(nodes: list[str] | None, turn: dict[str, int]) -> None:
    """Put one turn of the convert behind the jobs that wait. Turns alternate between `JOB_IDS`, as the running one
    still holds its own."""
    job_id = JOB_IDS[turn["number"] % len(JOB_IDS)]
    frappe.enqueue(
        CONVERT_ALL, queue=QUEUE, timeout=TIMEOUT, job_id=job_id, deduplicate=True, nodes=nodes, turn=turn
    )


def is_convert_queued() -> bool:
    """Whether a turn of the convert waits or runs."""
    return any(is_job_enqueued(job_id) for job_id in JOB_IDS)


def retry_left() -> None:
    """Every hour, on a site set to `new`: queue the convert of the sheets still on today's sync that failed fewer
    than `MAX_TRIES` times, unless a convert is queued or running. With none left it only reads `left_behind`."""
    if new_sync_setting() != "new":
        return

    left = left_behind()
    if not left or is_convert_queued():
        return

    nodes = [node for node in left if is_old(node) and tries(node) < MAX_TRIES]
    if nodes:
        queue_convert(nodes)


def left_behind() -> list[str]:
    """Answer, in one query, every sheet with no live row on the new sync, oldest first; none where its tables are
    missing."""
    sheet = DocType("Sheet")
    doc = Table(DOC_TABLE)
    query = (
        frappe.qb.from_(sheet)
        .left_join(doc)
        .on((doc.node == sheet.node) & (doc.state == "live"))
        .select(sheet.node)
        .where(sheet.node.isnotnull())
        .where(sheet.node != "")
        .where(doc.id.isnull())
        .orderby(sheet.creation)
    )
    try:
        return query.run(pluck=True)
    except Exception as error:
        if frappe.db.is_table_missing(error):
            return []

        raise


def tries(node: str) -> int:
    """Answer how many times converting `node` failed, from its entries in the Error Log."""
    return connection_for("Error Log").count(
        "Error Log", {"method": STAYS, "reference_doctype": "Drive Node", "reference_name": node}
    )


def log_failures(failed: dict[str, str]) -> None:
    """Put each sheet that stays on today's sync, and each that just failed for the `MAX_TRIES`th time, in the
    Error Log."""
    for node, reason in failed.items():
        frappe.log_error(
            title=STAYS, message=f"{node}: {reason}", reference_doctype="Drive Node", reference_name=node
        )
        if tries(node) == MAX_TRIES:
            frappe.log_error(
                title=GIVEN_UP,
                message=f"{node} failed to convert {MAX_TRIES} times, so the hourly convert leaves it on today's "
                f"sync. Convert it by hand with convert_all(nodes=['{node}']).",
                reference_doctype="Drive Node",
                reference_name=node,
            )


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
    except node_child.ConverterOutOfDate:
        raise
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
