import frappe

METHOD_PATH = "suite.meet.api.meeting.get_public_meeting_preview"


def execute() -> None:
    """Drop the default limit on opening meeting links, and keep one an administrator changed."""

    frappe.db.delete("Rate Limit", {"method_path": METHOD_PATH, "limit": 10, "seconds": 60})
    frappe.cache.hdel("rate_limits", METHOD_PATH)
