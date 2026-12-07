"""A moved sheet's log in the shared content layer, kept as it was when the sheet left."""

import frappe
from frappe.query_builder import Table
from frappe.utils import now_datetime
from frappe.utils.background_jobs import is_job_enqueued

from suite.content import copies, log
from suite.content.db import changed_rows
from suite.content.tables import table
from suite.sheets.content import APP


def mark_moved(doc_id: str, head_rev: int, *, compacted: bool = True) -> bool:
    """Mark the log moved in the caller's transaction, with nothing left due for the content layer's jobs.

    False, changing nothing, unless it ends at `head_rev`, is compacted through it, and is neither suspect, being
    restored nor still waiting for its first cells. Its readable copy no longer counts as current. A caller that read
    every row to `head_rev` itself passes `compacted=False`, so a log not compacted that far moves too.
    """
    if is_job_enqueued(f"suite-sheets-seed-{log.node_of(APP, doc_id)}"):
        return False

    doc = Table(table(APP, "doc"))
    abandoned_restore = (doc.mode == "restoring") & (doc.restore_deadline <= now_datetime())
    query = (
        frappe.qb.update(doc)
        .set(doc.mode, "moved")
        .set(doc.trimmed_rev, head_rev)
        .set(doc.touched_rev, head_rev)
        .set(doc.touched_at, None)
        .set(doc.versioned_rev, head_rev)
        .set(doc.versioned_at, None)
        .set(doc.copy_owed, 0)
        .where(doc.id == doc_id)
        .where(doc.head_rev == head_rev)
        .where(doc.suspect.isnull())
        .where((doc.mode == "active") | abandoned_restore)
    )
    if compacted:
        query = query.where(doc.body_rev == head_rev)
    if not changed_rows(query):
        return False

    copies.locked_projection(APP, doc_id)
    projection = Table(table(APP, "projection"))
    (
        frappe.qb.update(projection)
        .set(projection.projected_rev, head_rev)
        .set(projection.projection_hash, None)
        .where(projection.doc_id == doc_id)
        .run()
    )
    return True
