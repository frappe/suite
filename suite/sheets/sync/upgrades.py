"""The version of the code that applies changes, which a sheet's tabs must all share.

It covers IronCalc and all of the browser's own code that changes a sheet: two versions could apply one change
differently. Raise it here and in `frontend/src/apps/sheets/sync/version.ts` together.
"""

import frappe
from frappe.query_builder import Table

from suite.content.db import changed_rows
from suite.sheets.sync import rows, saves
from suite.sheets.sync.tables import DOC_TABLE

APPLY_VERSION = 1


def upgraded(doc: frappe._dict) -> frappe._dict:
    """Answer the sheet's control row once the sheet is on this site's version.

    The first one to open it after a deploy moves it there. Tabs on the old version can't save any more, and every tab
    opens the sheet again: it applies the same changes to the same saved copy, now with the new code.
    """
    if doc.apply_version == APPLY_VERSION:
        return doc

    control = Table(DOC_TABLE)
    changed = changed_rows(
        frappe.qb.update(control)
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
