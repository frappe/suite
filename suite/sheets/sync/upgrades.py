"""Which version of the code that applies changes a sheet is on, and moving it to the one this site runs.

The version covers IronCalc and all of the browser's own code that changes a sheet, as
`frontend/src/apps/sheets/sync/version.ts` says: two tabs on different versions could apply one change differently.
"""

import frappe
from frappe.query_builder import Table
from pypika.terms import Case

from suite.content.db import changed_rows
from suite.sheets.sync import rows, saves
from suite.sheets.sync.tables import DOC_TABLE

APPLY_VERSION = 1


def upgraded(doc: frappe._dict) -> frappe._dict:
    """Answer the sheet's control row once the sheet is on this site's version.

    Every tab opens the sheet again and no tab on another version can save. Unless the newest saved copy holds every
    change, the sheet has none until the job has made one with the new code, so `copy_rev` is None.
    """
    if doc.apply_version == APPLY_VERSION:
        return doc

    control = Table(DOC_TABLE)
    copy_rev = Case().when(control.copy_rev == control.head_rev, control.copy_rev).else_(None)
    changed = changed_rows(
        frappe.qb.update(control)
        .set(control.copy_rev, copy_rev)
        .set(control.epoch, control.epoch + 1)
        .set(control.apply_version, APPLY_VERSION)
        .where(control.id == doc.id)
        .where(control.apply_version == doc.apply_version)
    )
    frappe.db.commit()
    current = rows.load_doc(doc.id) or doc
    if changed:
        saves.announce(current, int(current.epoch), int(current.head_rev))

    return current
