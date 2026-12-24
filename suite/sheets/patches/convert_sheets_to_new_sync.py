"""Queue the convert of every sheet still on today's sync, once."""

import frappe

from suite.sheets.sync import converts


def execute() -> None:
    """Queue the convert once migrate has committed this patch."""
    frappe.db.after_commit.add(queue_convert)


def queue_convert() -> None:
    """Put the convert on the long queue. When the queue can't be reached, log it and leave the convert for later,
    since `frappe.enqueue` would run it inside migrate."""
    try:
        converts.queue_convert()
    except Exception:
        frappe.log_error("Sheets: queueing the convert to the new sync failed")
