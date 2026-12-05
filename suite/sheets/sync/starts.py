"""Starting and ending a sheet on the new sync."""

import gzip
import secrets

import frappe
import orjson
from frappe import _
from frappe.query_builder import Table
from frappe.utils import now_datetime

from suite import drive
from suite.content import log
from suite.content.db import Unhex, insert_into
from suite.sheets.content import APP
from suite.sheets.sync import copies, fast_copies, rows
from suite.sheets.sync.contents import Contents, beginning
from suite.sheets.sync.labels import EVERYTHING
from suite.sheets.sync.lists import Tabs, replayed
from suite.sheets.sync.old_log import mark_moved
from suite.sheets.sync.systems import new_sync_setting
from suite.sheets.sync.tables import COLUMNS, DOC_TABLE

DELETE_PURGED = "suite.sheets.sync.starts.delete_purged"


def start(node: str, contents: Contents) -> str:
    """Put a new sheet on the new sync with these contents, in the caller's transaction, and answer its id.

    It goes on from their rev and browser number, so nothing new in it can get an id that the contents use.
    """
    leave_old_log(node)
    doc = frappe._dict(id=frappe.generate_hash(length=20), lineage=secrets.token_hex(16))
    doc.head_chain = log.chain_seed(doc.lineage)
    stored = [rows.StoredChange(rev, packed, EVERYTHING) for rev, packed in contents.changes.items()]
    chain = rows.insert_changes(doc, stored, frappe.session.user) if stored else doc.head_chain
    row = {
        "id": doc.id,
        "node": node,
        "lineage": doc.lineage,
        "head_rev": contents.rev,
        "head_chain": Unhex(chain.hex()),
        "last_layout_rev": contents.rev,
        "trimmed_rev": contents.copy_rev,
        "epoch": 1,
        "apply_version": contents.apply_version,
        "copy_rev": contents.copy_rev,
        "next_browser": contents.next_browser,
        "state": "live",
        "created": now_datetime(),
    }
    insert_into(DOC_TABLE, row).run()  # type: ignore[operator]  # frappe adds run() at runtime
    for rev, files in contents.copies.items():
        copies.store_copy(doc.id, rev, files)

    rows.save_tabs(doc.id, {}, tabs_of(contents))
    return doc.id


def leave_old_log(node: str) -> None:
    """Keep the new sheet's log in the shared content layer as a moved one: that layer never opens or converts it."""
    old = log.find(APP, node)
    old_id = old.id if old else log.create(APP, node)
    if not (old and old.mode == "moved") and not mark_moved(old_id, 0):
        raise drive.DriveConflict(_("Only a new, empty sheet can start on the new sync"))


def tabs_of(contents: Contents) -> Tabs:
    """Answer the tabs that the changes lead to."""

    def copied_tabs(rev: int) -> Tabs | None:
        files = contents.copies.get(rev)
        return copies.tabs_in(files[0]) if files else None

    applied = (orjson.loads(gzip.decompress(contents.changes[rev])) for rev in contents.applied_revs)
    return replayed(copied_tabs(contents.copy_rev) or {}, applied, copied_tabs)


def purge(node: str) -> None:
    """Mark the sheet purged in Drive's transaction, for a job to delete its rows once that commits."""
    doc = rows.find_doc(node)
    if doc is None:
        return

    control = Table(DOC_TABLE)
    frappe.qb.update(control).set(control.state, "purged").where(control.id == doc.id).run()
    frappe.enqueue(DELETE_PURGED, doc_id=doc.id, enqueue_after_commit=True)


def delete_purged(doc_id: str) -> None:
    """Delete a purged sheet's rows, its control row last. Safe to run again."""
    control = Table(DOC_TABLE)
    purged = frappe.qb.from_(control).select(1).where(control.id == doc_id).where(control.state == "purged")
    if purged.run():
        delete_rows(doc_id)
        frappe.db.commit()


def delete_rows(doc_id: str) -> None:
    """Delete everything a sheet has in the new sync's tables, in the caller's transaction."""
    for name in reversed(COLUMNS):
        table = Table(name)
        key = table.id if name == DOC_TABLE else table.doc_id
        frappe.qb.from_(table).delete().where(key == doc_id).run()

    frappe.db.delete(fast_copies.DOCTYPE, {"doc_id": doc_id})


def create_test_sheet(user: str, title: str = "New sync test") -> str:
    """Create an empty sheet on the new sync in `user`'s own drive, and answer its node.

    For `frappe execute`, on a site whose `sheets_new_sync` is `test` or `new`.
    """
    setting = new_sync_setting()
    if setting == "off":
        raise drive.DriveConflict(_("Set sheets_new_sync to test or new in the site's config first"))

    frappe.set_user(user)
    home = drive.personal_root_for(user) or drive.ensure_personal_root(user)
    if not home:
        raise drive.DriveNotFound(_("{0} has no drive of their own").format(user))

    node = drive.create_document(home, f"{title} {frappe.generate_hash(length=6)}", content_doctype="Sheet")
    if setting == "test":
        start(node, beginning(copies.empty_copy()))

    frappe.db.commit()
    return node
