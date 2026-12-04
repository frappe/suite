"""Which system keeps a sheet's edits: the shared content log ("old") or Sheets' own sync ("new")."""

from typing import Literal

import frappe
from frappe.query_builder import Table

from suite.sheets.sync.tables import DOC_TABLE


def new_sync_setting() -> Literal["off", "test", "new"]:
    """Read which sheets the site lets onto the new sync: none, chosen ones, or every new sheet too."""
    setting = frappe.conf.get("sheets_new_sync")
    return setting if setting in {"test", "new"} else "off"


def system_of(node: str) -> Literal["old", "new"]:
    """Read which system `node` is on, whatever the setting says now; "old" where the tables are missing."""
    doc = Table(DOC_TABLE)
    live = frappe.qb.from_(doc).select(1).where(doc.node == node).where(doc.state == "live")
    try:
        return "new" if live.run() else "old"
    except Exception as error:
        if frappe.db.is_table_missing(error):
            return "old"

        raise
