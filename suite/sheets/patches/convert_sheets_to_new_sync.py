"""Queue the convert of every sheet still on today's sync, once, on a site that puts new sheets on the new sync."""

import frappe

from suite.sheets.sync.systems import new_sync_setting

CONVERT_ALL = "suite.sheets.sync.converts.convert_all"
JOB_ID = "suite-sheets-convert-all"
TIMEOUT = 6 * 60 * 60


def execute() -> None:
    """Queue the convert once migrate has committed this patch; a site set to `off` or `test` converts by hand."""
    if new_sync_setting() == "new":
        frappe.db.after_commit.add(queue_convert)


def queue_convert() -> None:
    """Put the convert on the long queue; one that can't be queued goes to the Error Log, and migrate goes on."""
    try:
        frappe.enqueue(CONVERT_ALL, queue="long", timeout=TIMEOUT, job_id=JOB_ID, deduplicate=True)
    except Exception:
        frappe.log_error("Sheets: queueing the convert to the new sync failed")
