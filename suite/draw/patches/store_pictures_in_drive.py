"""Move pictures older drawings embed as data URLs into Drive media nodes below each drawing.

Runs `suite.draw.pictures.store_pictures` on every drawing with no log and an Active node, before any
drawing converts; that module says how the move works and what happens to the drawings it skips. A
drawing that fails rolls back alone and keeps its data URLs, and the migrate carries on. Each failure lands
in the Error Log, and the retry is `bench --site <site> execute
suite.draw.patches.store_pictures_in_drive.execute`.
"""

import frappe

from suite.content import log, tables
from suite.draw.content import APP
from suite.draw.pictures import store_pictures

ONLINE = True


def execute() -> None:
    retry = f"bench --site {frappe.local.site} execute suite.draw.patches.store_pictures_in_drive.execute"
    has_logs = tables.table(APP, "doc") in frappe.db.get_tables(cached=False)
    failed = []
    for drawing in frappe.get_all("Drawing", filters={"node": ("is", "set")}, fields=["name", "node"]):
        if has_logs and log.find(APP, drawing.node):
            continue
        if frappe.db.get_value("Drive Node", drawing.node, "state") != "Active":
            continue

        try:
            store_pictures(drawing.name, drawing.node)
            frappe.db.commit()
        except Exception as error:
            frappe.db.rollback()
            frappe.log_error(
                f"Draw: could not move the pictures of {drawing.name} to Drive",
                f"{error!r}\n\nRetry with: {retry}\n\n{frappe.get_traceback()}",
            )
            frappe.db.commit()
            failed.append(drawing.name)

    if failed:
        names = ", ".join(failed)
        print(
            f"Draw: could not move the pictures of {names} to Drive. See the Error Log. Retry with: {retry}"
        )
