"""Which system keeps a sheet's edits: the shared content log ("old") or Sheets' own sync ("new")."""

from typing import Literal

import frappe

from suite.sheets.sync import rows


def new_sync_setting() -> Literal["off", "test", "new"]:
    """Read which sheets the site lets onto the new sync: none, chosen ones, or every new sheet too, where it says nothing."""
    setting = frappe.conf.get("sheets_new_sync") or "new"
    return setting if setting in {"test", "new"} else "off"


def system_of(node: str) -> Literal["old", "new"]:
    """Read which system `node` is on, whatever the setting says now; "old" where the tables are missing."""
    return "new" if rows.find_doc(node) else "old"
