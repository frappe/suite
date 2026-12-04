"""Starting a sheet on the new sync."""

import secrets

import frappe
from frappe import _
from frappe.utils import now_datetime

from suite import drive
from suite.content import log
from suite.content.db import Unhex, insert_into
from suite.sheets.content import APP
from suite.sheets.sync import copies, rows
from suite.sheets.sync.old_log import mark_moved
from suite.sheets.sync.systems import new_sync_setting
from suite.sheets.sync.tables import DOC_TABLE
from suite.sheets.sync.upgrades import APPLY_VERSION


def start_empty(node: str) -> str:
    """Put a new, empty sheet on the new sync in the caller's transaction, with its first saved copy; answer its id.

    Its log in the shared content layer is kept as a moved one, so that layer never opens or converts the sheet.
    """
    old = log.find(APP, node)
    old_id = old.id if old else log.create(APP, node)
    if not mark_moved(old_id, 0):
        raise drive.DriveConflict(_("Only a new, empty sheet can start on the new sync"))

    doc_id = frappe.generate_hash(length=20)
    lineage = secrets.token_hex(16)
    row = {
        "id": doc_id,
        "node": node,
        "lineage": lineage,
        "head_chain": Unhex(log.chain_seed(lineage).hex()),
        "epoch": 1,
        "apply_version": APPLY_VERSION,
        "copy_rev": 0,
        "state": "live",
        "created": now_datetime(),
    }
    insert_into(DOC_TABLE, row).run()  # type: ignore[operator]  # frappe adds run() at runtime
    files = copies.empty_copy()
    copies.store_copy(doc_id, 0, files)
    rows.save_tabs(doc_id, {}, copies.tabs_in(copies.EMPTY_HEAD))
    return doc_id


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
        start_empty(node)

    frappe.db.commit()
    return node
