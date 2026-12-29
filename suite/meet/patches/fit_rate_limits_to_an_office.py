import frappe

from suite.meet.install import MEET_MEDIA_RATE_LIMITS

PREVIEW = "suite.meet.api.meeting.get_public_meeting_preview"
OLD_LIMITS = {
    "suite.meet.api.media.enter": 300,
    "suite.meet.api.media.status": 1200,
    "suite.meet.api.keys.changes": 1200,
}


def execute() -> None:
    """Drop the limit on opening links and raise those an office shares, unless they were changed."""

    empty = ["is", "not set"]
    default = {"seconds": 60, "key_": empty, "value": empty, "allowed_ips": empty, "blocked_ips": empty}
    frappe.db.delete("Rate Limit", {**default, "method_path": PREVIEW, "limit": 10, "ip_based": 1})
    for row in MEET_MEDIA_RATE_LIMITS:
        if old := OLD_LIMITS.get(row["method_path"]):
            unchanged = {**default, "method_path": row["method_path"], "limit": old, "ip_based": 0}
            frappe.db.set_value("Rate Limit", unchanged, "limit", row["limit"])
    frappe.cache.delete_value("rate_limits")
