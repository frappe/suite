"""Queue the convert of every sheet still on today's sync, once, on a site that puts new sheets on the new sync."""

import frappe
from frappe.utils.background_jobs import get_queue

from suite.sheets.sync import converts
from suite.sheets.sync.systems import new_sync_setting

CONVERT_ALL = "suite.sheets.sync.converts.convert_all"


def execute() -> None:
    """Queue the convert once migrate has committed this patch; a site set to `off` or `test` converts by hand."""
    if new_sync_setting() == "new":
        frappe.db.after_commit.add(queue_convert)


def queue_convert() -> None:
    """Put the convert on the long queue. When the queue can't be reached, log it and leave the convert for later,
    since `frappe.enqueue` would run it inside migrate."""
    try:
        get_queue(converts.QUEUE)
        frappe.enqueue(
            CONVERT_ALL,
            queue=converts.QUEUE,
            timeout=converts.TIMEOUT,
            job_id=converts.JOB_ID,
            deduplicate=True,
        )
    except Exception:
        frappe.log_error("Sheets: queueing the convert to the new sync failed")
