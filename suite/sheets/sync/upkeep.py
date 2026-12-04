"""What background jobs do to a sheet's changes: void one that can't be applied, and trim old ones."""

import gzip
import hashlib

import frappe
import orjson
from frappe.query_builder import Table
from frappe.utils import now_datetime

from suite.content.db import Unhex
from suite.content.log import chain_next
from suite.sheets.sync import rows, saves
from suite.sheets.sync.lists import Tabs, stepped
from suite.sheets.sync.rules import EVERYTHING
from suite.sheets.sync.tables import CHANGE_TABLE, DOC_TABLE


def void(doc_id: str, bad_rev: int, copy_rev: int, copied_tabs: saves.CopiedTabs) -> int:
    """Take back a change that the formula engine refuses, as a change of its own, and answer that one's rev.

    The lists are built again from the saved copy at `copy_rev`, the newest one before `bad_rev`, without any voided
    change. The sheet's epoch moves on, so every tab opens it again.
    """
    doc = rows.lock_doc(doc_id)
    try:
        rev = int(doc.head_rev) + 1
        kept = [orjson.loads(gzip.decompress(packed)) for packed in stored_changes(doc_id, copy_rev)]
        voided = {bad_rev, *(change.get("voids") for change in kept)}
        tabs = copied_tabs(copy_rev) or {}
        for at, change in enumerate(kept, start=copy_rev + 1):
            for op in () if at in voided else change["ops"]:
                tabs = stepped(tabs, op, copied_tabs)

        packed = gzip.compress(orjson.dumps({"v": 1, "frame": rev - 1, "ops": [], "voids": bad_rev}), mtime=0)
        chain = chain_next(bytes(doc.head_chain), rev, hashlib.sha256(packed).digest())
        row = {
            "doc_id": doc_id,
            "rev": rev,
            "user": frappe.session.user,
            "created": now_datetime(),
            "chain": chain,
        }
        rows.insert_changes([{**row, "labels": EVERYTHING, "gz": packed}])
        rows.save_tabs(doc_id, rows.load_tabs(doc_id), tabs)
        control = Table(DOC_TABLE)
        (
            frappe.qb.update(control)
            .set(control.head_rev, rev)
            .set(control.head_chain, Unhex(chain.hex()))
            .set(control.last_layout_rev, rev)
            .set(control.epoch, control.epoch + 1)
            .where(control.id == doc_id)
            .run()
        )
        frappe.db.commit()
    except BaseException:
        frappe.db.rollback()
        raise

    saves.announce(doc, int(doc.epoch) + 1, rev)
    return rev


def stored_changes(doc_id: str, after_rev: int) -> list[bytes]:
    """Load every stored change after `after_rev`, in order."""
    change = Table(CHANGE_TABLE)
    query = frappe.qb.from_(change).select(change.gz).where(change.doc_id == doc_id)
    return [packed for (packed,) in query.where(change.rev > after_rev).orderby(change.rev).run()]


def trim(doc_id: str, through_rev: int, copied: Tabs) -> None:
    """Delete the changes through `through_rev`, and the ids they deleted.

    `copied` are the tabs of the checked saved copy at that rev: what was deleted there can't come back.
    """
    rows.lock_doc(doc_id)
    try:
        before = rows.load_tabs(doc_id)
        after = {tab_id: tab for tab_id, tab in before.items() if tab.alive or is_kept(copied, tab_id)}
        for tab_id, tab in copied.items():
            if tab_id in after:
                for axis in ("row", "col"):
                    deleted = [run[:3] for run in tab.line(axis).runs if not run[3]]
                    if deleted:
                        line = after[tab_id].line(axis).forget(deleted)
                        after[tab_id] = after[tab_id].with_line(axis, line)

        rows.save_tabs(doc_id, before, after)
        change, control = Table(CHANGE_TABLE), Table(DOC_TABLE)
        frappe.qb.from_(change).delete().where(change.doc_id == doc_id).where(change.rev <= through_rev).run()
        update = frappe.qb.update(control).set(control.trimmed_rev, through_rev)
        update.where(control.id == doc_id).where(control.trimmed_rev < through_rev).run()
        frappe.db.commit()
    except BaseException:
        frappe.db.rollback()
        raise


def is_kept(copied: Tabs, tab_id: str) -> bool:
    """Whether a deleted tab can still be restored: the copy doesn't have it, or has it alive."""
    return tab_id not in copied or bool(copied[tab_id].alive)
