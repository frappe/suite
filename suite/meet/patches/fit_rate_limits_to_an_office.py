import frappe

PREVIEW = "suite.meet.api.meeting.get_public_meeting_preview"
LIMITS = {
    PREVIEW: (10, 600),
    "suite.meet.api.media.enter": (300, 1200),
    "suite.meet.api.media.status": (1200, 15000),
    "suite.meet.api.keys.offer": (300, 1200),
    "suite.meet.api.keys.changes": (1200, 15000),
}


def execute() -> None:
    """Raise the default limits that everyone behind one address shares, unless they were changed."""

    default = {"seconds": 60, "methods": "ALL", "enabled": 1, "ignore_in_developer_mode": 1}
    default |= {field: ["is", "not set"] for field in ("key_", "value", "allowed_ips", "blocked_ips")}
    for path, (old, new) in LIMITS.items():
        unchanged = {**default, "method_path": path, "limit": old, "ip_based": int(path == PREVIEW)}
        frappe.db.set_value("Rate Limit", unchanged, "limit", new)
    frappe.cache.delete_value("rate_limits")
