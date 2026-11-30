import frappe
from frappe.utils import cint

from suite.drive._core.previews import PREVIEW_LONGEST_SIDE, is_plausible_preview_size


def execute() -> None:
    """Move a legacy `preview_size` to the pixel default.

    Idempotent: a value already in the pixel range is left as it is, so
    running it again after the value has moved to 512 is a no-op.
    """
    value = cint(frappe.db.get_single_value("Drive Disk Settings", "preview_size"))
    if not is_plausible_preview_size(value):
        frappe.db.set_single_value("Drive Disk Settings", "preview_size", PREVIEW_LONGEST_SIDE)
