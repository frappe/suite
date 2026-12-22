"""Give back the convert tries that an out-of-date converter bundle used up, once, and queue those sheets again.

Before a stale bundle stopped the run, each sheet it met failed with "the built converter is of another version" and
that counted as one of its `converts.MAX_TRIES`. Only those Error Log entries go; a sheet's other failures still count.
"""

import frappe
from frappe.utils.logging import connection_for, log_table

from suite.sheets.sync import converts
from suite.sheets.sync.systems import new_sync_setting

ONLINE = True

STALE = "%: the converter failed: the built converter is of another version"


def execute() -> None:
    """Delete the stale-bundle tries, and the "given up" entry of each sheet that has tries again, then queue the
    convert once migrate has committed this patch."""
    logs = connection_for("Error Log")
    qb, log = log_table("Error Log")
    stale = qb.from_(log).where(log.method == converts.STAYS).where(log.error.like(STALE))
    given_back = logs.sql(stale.select(log.reference_name).distinct(), pluck=True)
    logs.delete("Error Log", {"method": converts.STAYS, "error": ["like", STALE]})
    for node in given_back:
        if converts.tries(node) < converts.MAX_TRIES:
            logs.delete("Error Log", {"method": converts.GIVEN_UP, "reference_name": node})
    logs.commit()
    if new_sync_setting() == "new":
        frappe.db.after_commit.add(queue_left)


def queue_left() -> None:
    """Queue the sheets left on today's sync that have tries left. When the queue can't be reached, log it: the hourly
    retry queues them later."""
    try:
        converts.retry_left()
    except Exception:
        frappe.log_error("Sheets: queueing the convert to the new sync failed")
