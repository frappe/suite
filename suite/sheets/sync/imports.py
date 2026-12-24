"""A new sheet that starts with cells in it: an imported file's, or a program's.

Its workbook waits in the import table until a background calculation has typed it in with the browser's own code, so a
date or a number becomes what it would in a tab. Until then the sheet opens as `preparing`. The table then keeps what the
import changed or left out, for the sheet's first open.
"""

import base64
import gzip
import json
from functools import partial

import frappe
from frappe import _
from frappe.query_builder import Table
from frappe.utils import cint, now_datetime

from suite.content.db import Unhex, insert_into
from suite.sheets.doctype.sheet.storage import MAX_SHEETS_DATA_BYTES
from suite.sheets.sync import fast_copies, places, rows, starts
from suite.sheets.sync import node as node_child
from suite.sheets.sync.contents import beginning
from suite.sheets.sync.tables import DOC_TABLE, IMPORT_TABLE

START = "suite.sheets.sync.imports.start_imported"
FAILED_KEY = "sheets_import_failed:{}"
RETRY_S = 600
NOTES = "import_notes"
PREVIEW_KEY = "sheets_import_preview:{}"
PREVIEW_ROWS = 100
PREVIEW_COLS = 40
PREVIEW_TTL_S = 600
REQUEUES_KEY = "sheets_import_requeues:{}"
MAX_REQUEUES = places.MAX_RUNS
REQUEUES_TTL_S = 24 * 60 * 60


def wait(node: str, workbook: str) -> None:
    """Let a new sheet wait for the cells of `workbook`, in the caller's transaction; refused over the size limit."""
    size = len(workbook.encode())
    if size > MAX_SHEETS_DATA_BYTES:
        frappe.throw(
            _(
                "This spreadsheet is {0} MB, over the {1} MB limit. Remove some data or split it across multiple spreadsheets."
            ).format(f"{size / (1024 * 1024):.1f}", MAX_SHEETS_DATA_BYTES // (1024 * 1024)),
            frappe.ValidationError,
        )

    doc = rows.find_doc(node)
    if doc:
        starts.delete_rows(doc.id)

    starts.leave_old_log(node)
    forget(node)
    frappe.cache.delete_value(PREVIEW_KEY.format(node))
    packed = gzip.compress(workbook.encode(), compresslevel=1)
    row = {"node": node, "workbook": Unhex(packed.hex()), "created": now_datetime()}
    insert_into(IMPORT_TABLE, row).run()  # type: ignore[operator]  # frappe adds run() at runtime
    frappe.db.after_commit.add(partial(places.request_calculation, START, node))


def forget(node: str) -> None:
    """Delete what the import table keeps of the sheet, in the caller's transaction."""
    staged = Table(IMPORT_TABLE)
    frappe.qb.from_(staged).delete().where(staged.node == node).run()


def is_waiting(node: str, *, lock: bool = False) -> bool:
    """Whether the sheet waits for its first cells and isn't on the new sync yet; `lock` keeps it from being purged."""
    query = f"SELECT `node` FROM `{IMPORT_TABLE}` WHERE `node` = %s AND `workbook` IS NOT NULL"
    try:
        found = frappe.db.sql(f"{query} FOR UPDATE" if lock else query, (node,))
    except Exception as error:
        if frappe.db.is_table_missing(error):
            return False

        raise

    return bool(found) and rows.find_doc(node) is None


def packed_workbook(node: str) -> bytes | None:
    """Answer the gzipped JSON of the workbook the sheet waits for, or None."""
    staged = Table(IMPORT_TABLE)
    found = frappe.qb.from_(staged).select(staged.workbook).where(staged.node == node).run()
    return bytes(found[0][0]) if found and found[0][0] is not None else None


def waited_workbook(node: str) -> str | None:
    """Answer the JSON of the workbook the sheet waits for, or None."""
    packed = packed_workbook(node)
    return gzip.decompress(packed).decode() if packed is not None else None


def waiting_state(node: str) -> str:
    """Answer `preparing` for a sheet that waits, asking for it again, or `failed` for a while after it failed."""
    if frappe.cache.get_value(FAILED_KEY.format(node)):
        return "failed"

    places.request_calculation(START, node)
    return "preparing"


def queue_interrupted() -> None:
    """Every few minutes: ask again for each waiting sheet that the calculation places have no trace of.

    A restart that empties Redis forgets every waiting import, and a converter failure ends its calculation. A sheet
    that shows `failed` waits until that ends, and one asked for `MAX_REQUEUES` times this way waits for someone to
    open it.
    """
    for node in waiting_nodes():
        if frappe.cache.get_value(FAILED_KEY.format(node)) or places.knows(START, node):
            continue

        key = REQUEUES_KEY.format(node)
        asked = cint(frappe.cache.get_value(key))
        if asked >= MAX_REQUEUES:
            continue

        frappe.cache.set_value(key, asked + 1, expires_in_sec=REQUEUES_TTL_S)
        places.request_calculation(START, node)


def waiting_nodes() -> list[str]:
    """Answer the sheets that wait for their cells, as `is_waiting` says, which still have their row."""
    staged, synced, sheet = Table(IMPORT_TABLE), Table(DOC_TABLE), frappe.qb.DocType("Sheet")
    query = (
        frappe.qb.from_(staged)
        .join(sheet)
        .on(sheet.node == staged.node)
        .left_join(synced)
        .on((synced.node == staged.node) & (synced.state == "live"))
        .select(staged.node)
        .where(staged.workbook.isnotnull())
        .where(synced.id.isnull())
    )
    try:
        return query.run(pluck=True)
    except Exception as error:
        if frappe.db.is_table_missing(error):
            return []

        raise


def preview_of(node: str) -> dict | None:
    """Answer the first rows and columns of each tab of a waiting sheet as plain values, formulas left out, or None."""
    if not is_waiting(node):
        return None

    key = PREVIEW_KEY.format(node)
    if (kept := frappe.cache.get_value(key)) is not None:
        return kept

    preview = first_screens(waited_workbook(node) or "")
    frappe.cache.set_value(key, preview, expires_in_sec=PREVIEW_TTL_S)
    return preview


def first_screens(workbook: str) -> dict:
    """Cut a workbook's JSON to the first `PREVIEW_ROWS` rows and `PREVIEW_COLS` columns of each tab."""
    try:
        packed = json.loads(workbook).get("sheet") or {}
        sheets = packed.get("sheets") or {}
    except (ValueError, AttributeError):
        return {"tabs": []}

    tabs = []
    for name, sheet in sheets.items() if isinstance(sheets, dict) else ():
        found = sheet.get("rows") if isinstance(sheet, dict) else None
        cut = {}
        for row, values in found.items() if isinstance(found, dict) else ():
            if not row.isdigit() or int(row) >= PREVIEW_ROWS or not isinstance(values, list):
                continue

            plain = [
                value if isinstance(value, str) and not value.startswith("=") else None
                for value in values[:PREVIEW_COLS]
            ]
            while plain and plain[-1] is None:
                plain.pop()

            if plain:
                cut[row] = plain

        tabs.append({"name": str(name), "rows": cut})

    return {"tabs": tabs}


def start_imported(node: str) -> None:
    """Start a waiting sheet with its cells, as a background calculation. Safe to repeat."""
    if not is_waiting(node):
        return

    packed = packed_workbook(node)
    frappe.db.rollback()
    try:
        answer = node_child.ask({"workbook": True}, [packed or b""])
    except node_child.NodeFailed as failed:
        frappe.cache.set_value(FAILED_KEY.format(node), 1, expires_in_sec=RETRY_S)
        frappe.log_error(title="Sheets: a sheet could not start with its cells", message=f"{node}: {failed}")
        return

    if not is_waiting(node, lock=True):
        return

    contents = beginning([base64.b64decode(file) for file in answer["files"]])
    doc_id = starts.start(node, contents)
    staged = Table(IMPORT_TABLE)
    if notes := answer.get("notes"):
        origin = {"lineage": rows.find_doc(node).lineage, "rev": contents.rev}
        kept = json.dumps({**notes, **origin})
        kept_notes = frappe.qb.update(staged).set(staged.workbook, None).set(staged.notes, kept)
        kept_notes.where(staged.node == node).run()
    else:
        forget(node)

    frappe.db.set_value("Sheet", {"node": node}, "html", answer["html"], update_modified=False)
    if fast := answer.get("fast"):
        frappe.db.commit()
        fast_copies.keep(doc_id, contents.rev, base64.b64decode(fast))


def notes_of(doc: frappe._dict) -> dict | None:
    """Answer what the import of a sheet on the new sync changed or left out, until the sheet is first edited."""
    staged = Table(IMPORT_TABLE)
    try:
        found = frappe.qb.from_(staged).select(staged.notes).where(staged.node == doc.node).run()
        notes = json.loads(found[0][0]) if found and found[0][0] else None
    except ValueError:
        return None
    except Exception as error:
        if frappe.db.is_table_missing(error):
            return None

        raise

    if not isinstance(notes, dict):
        return None

    origin = notes.pop("lineage", None), notes.pop("rev", None)
    return notes if origin == (doc.lineage, int(doc.head_rev)) else None
