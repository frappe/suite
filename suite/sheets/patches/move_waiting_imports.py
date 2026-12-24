"""Make the import table, and copy into it each sheet that waits for its first cells where the waiting was kept before:
a moved log on the content layer, with no row on the new sync, and the workbook in `sheets_data`. Nothing is taken out
of `sheets_data` or the log."""

import gzip
import json

import frappe
from frappe.query_builder import Table
from frappe.utils import now_datetime

from suite.content.db import Unhex, insert_into
from suite.content.tables import table
from suite.sheets.content import APP
from suite.sheets.doctype.sheet.storage import decode_sheets_data
from suite.sheets.sync.tables import DOC_TABLE, IMPORT_TABLE, ensure_tables


def execute() -> None:
    """Make the table, then copy the waiting sheets; one whose workbook can't be read is logged and left."""
    ensure_tables()
    for node, stored in waiting_before():
        try:
            workbook = decode_sheets_data(stored)
            json.loads(workbook)
        except (ValueError, TypeError, frappe.ValidationError):
            frappe.log_error(title="Sheets: a waiting import could not be moved", message=node)
            continue

        packed = gzip.compress(workbook.encode(), compresslevel=1)
        row = {"node": node, "workbook": Unhex(packed.hex()), "created": now_datetime()}
        insert_into(IMPORT_TABLE, row).run()  # type: ignore[operator]  # frappe adds run() at runtime


def waiting_before() -> list[tuple[str, str]]:
    """Answer each sheet that waits as it was kept before, with its stored `sheets_data`, unless the table has it."""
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
        .select(moved.node, sheet.sheets_data)
        .where(moved.mode == "moved")
        .where(synced.id.isnull())
        .where(staged.node.isnull())
    )
    try:
        return query.run()
    except Exception as error:
        if frappe.db.is_table_missing(error):
            return []

        raise
