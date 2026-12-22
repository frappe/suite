import frappe

from suite.content import log
from suite.draw.content import APP, turn_on

ONLINE = True


def execute() -> None:
    """Turn Draw's collaboration on, which it then stays."""
    already_on = log.mode(APP) == "on"
    turn_on()
    if not already_on:
        row = {"parent": "Suite Collab Settings", "parentfield": "apps", "app": APP}
        frappe.db.set_value("Suite Collab App", row, "conversion_paused", 1)
        frappe.clear_document_cache("Suite Collab Settings", "Suite Collab Settings")


def expand() -> None:
    """The new editor needs its switch on from its first request. The old release has no such app."""
    execute()
