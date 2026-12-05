"""Join public Mail/Drive accounting with the site's business storage policy."""

from frappe.utils import get_datetime, now_datetime

from suite import drive, mail
from suite.suite_core.administration import list_users, require_admin
from suite.suite_core.storage import effective_limit, personal_mail_usage, state
from suite.suite_core.utils import is_suite_cloud_configured


def report() -> dict:
    require_admin()
    _doc, policy, cached = state()
    # Mail counts against the plan and each user's cap only where Suite Cloud gives a plan.
    combined = is_suite_cloud_configured()
    directory = mail.is_directory_configured()
    roots = drive.administration_usage()
    fetched_at = cached.get("fetched_at")
    expired = bool(fetched_at and (now_datetime() - get_datetime(fetched_at)).total_seconds() >= 21600)
    personal_by_user: dict[str, tuple[int, int]] = {}
    for root in roots:
        if root["kind"] == "Personal":
            stored, reserved = personal_by_user.get(root["user"], (0, 0))
            personal_by_user[root["user"]] = (
                stored + root["stored_bytes"],
                reserved + root["reserved_bytes"],
            )
    users = []
    for user in list_users():
        stored, reserved = personal_by_user.get(user["name"], (0, 0))
        mail_bytes = personal_mail_usage(cached, user["name"]) if combined else 0
        limit = policy.get("users", {}).get(user["name"], {})
        timestamp = (
            cached.get("entries", {}).get(user.get("account"), {}).get("fetched_at") if combined else None
        )
        users.append(
            {
                **user,
                "drive_bytes": stored,
                "reserved_bytes": reserved,
                "mail_bytes": mail_bytes,
                "combined_bytes": None if mail_bytes is None else stored + mail_bytes,
                "cap_bytes": limit.get("cap"),
                "effective_cap_bytes": effective_limit(limit.get("cap")),
                "mail_fetched_at": timestamp,
            }
        )
    stored = sum(row["stored_bytes"] for row in roots)
    mail_bytes = cached.get("site_mail") if combined else 0
    allowance = cached.get("allowance") if combined else None
    return {
        "has_mail_directory": directory,
        "has_combined_storage": combined,
        "drive_bytes": stored,
        "personal_drive_bytes": sum(row["stored_bytes"] for row in roots if row["kind"] == "Personal"),
        "shared_drive_bytes": sum(row["stored_bytes"] for row in roots if row["kind"] == "Shared"),
        "group_mail_bytes": cached.get("group_mail") if combined else None,
        "pending_invitations": mail.administration_invitation_count() if directory else 0,
        "reserved_bytes": sum(row["reserved_bytes"] for row in roots),
        "mail_bytes": mail_bytes,
        "combined_bytes": None if mail_bytes is None else stored + mail_bytes,
        "allowance_bytes": allowance,
        "effective_allowance_bytes": effective_limit(allowance) if allowance else None,
        "stale": bool(cached.get("stale")) or expired,
        "fetched_at": cached.get("fetched_at"),
        "default_cap_bytes": policy.get("default_cap"),
        "users": users,
        "roots": roots,
    }
