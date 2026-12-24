"""Make the import table, and copy into it what an import kept where it was kept before: the workbook of each sheet
that waits for its first cells (a moved log on the content layer, with no row on the new sync, and the workbook in
`sheets_data`), and the notes of each sheet whose import has started (`import_notes` in a small `sheets_data`). Nothing
is taken out of `sheets_data` or the log."""

import gzip
import json

import frappe
from frappe.query_builder import Table
from frappe.query_builder.functions import Length
from frappe.utils import now_datetime

from suite import drive
from suite.content.db import Unhex, insert_into
from suite.content.tables import table
from suite.sheets.content import APP
from suite.sheets.doctype.sheet.storage import decode_sheets_data
from suite.sheets.sync.imports import NOTES
from suite.sheets.sync.tables import DOC_TABLE, IMPORT_TABLE, ensure_tables

NOTES_MAX_BYTES = 1 << 16
FAILED = "Sheets: an import could not be moved to the import table"
SAVEPOINT = "sheets_move_import"


def execute() -> None:
    """Make the table, then copy each waiting workbook and each import's notes; a row that fails is logged and left.
    A deadlock rolls back the whole transaction, so it fails the patch, and the next migrate copies what is still
    missing."""
    ensure_tables()
    for node, stored, started in kept_before():
        frappe.db.savepoint(SAVEPOINT)
        try:
            body = decode_sheets_data(stored)
            if started:
                notes = json.loads(body).get(NOTES)
                if isinstance(notes, dict):
                    keep(node, {"notes": json.dumps(notes)})
            else:
                json.loads(body)
                keep(node, {"workbook": Unhex(gzip.compress(body.encode(), compresslevel=1).hex())})
        except Exception as error:
            drive.rollback_savepoint(SAVEPOINT, error)
            if isinstance(error, frappe.QueryDeadlockError):
                raise
            frappe.log_error(title=FAILED, message=node)


def keep(node: str, values: dict) -> None:
    """Insert one row of the import table."""
    insert_into(IMPORT_TABLE, {"node": node, **values, "created": now_datetime()}).run()  # type: ignore[operator]  # frappe adds run() at runtime


def kept_before() -> list[tuple[str, str, bool]]:
    """Answer each sheet with a moved log and no row in the import table, with its `sheets_data` and whether it has
    started on the new sync; a started one only when its `sheets_data` is small enough to hold only notes."""
    moved, synced, staged = Table(table(APP, "doc")), Table(DOC_TABLE), Table(IMPORT_TABLE)
    sheet = frappe.qb.DocType("Sheet")
    query = (
        frappe.qb.from_(moved)
        .join(sheet)
        .on(sheet.node == moved.node)
        .left_join(synced)
        .on((synced.node == moved.node) & (synced.state == "live"))
        .left_join(staged)
        .on(staged.node == moved.node)
        .select(moved.node, sheet.sheets_data, synced.id)
        .where(moved.mode == "moved")
        .where(staged.node.isnull())
        .where(sheet.sheets_data.isnotnull())
        .where(synced.id.isnull() | (Length(sheet.sheets_data) <= NOTES_MAX_BYTES))
    )
    try:
        return [(node, stored, bool(started)) for node, stored, started in query.run()]
    except Exception as error:
        if frappe.db.is_table_missing(error):
            return []

        raise
