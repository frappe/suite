import frappe
from frappe.utils import get_system_timezone


def user_time_zone() -> str:
    """The time zone of the request's user, which decides a new spreadsheet's date order."""
    return frappe.db.get_value("User", frappe.session.user, "time_zone") or get_system_timezone()
