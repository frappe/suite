# Copyright (c) 2025, Frappe and contributors
# For license information, please see license.txt


import frappe
import regex
from frappe.utils.caching import redis_cache

from suite.meet import guest_access

_GUEST_NAME = regex.compile(
    r"(?=.*[\p{L}\p{N}])[\p{L}\p{M}\p{N}\s.()'\N{RIGHT SINGLE QUOTATION MARK}\-\u200c\u200d]+", regex.DOTALL
)


def is_guest_user(user_id: str) -> bool:
    """Check if a user ID is a guest identifier."""
    return user_id.startswith("guest_")


@redis_cache(ttl=5 * 60)
def get_user_info(user_id: str) -> dict | None:
    """
    Get user information for both authenticated users and guests.

    Returns dict with full_name, user_image, and is_guest flag.
    Returns None if user not found or guest session expired.
    """
    if not user_id:
        return None

    if is_guest_user(user_id):
        guest_lease = guest_access.get_guest(user_id)
        if not guest_lease:
            return None

        return {
            "full_name": guest_lease.guest_name,
            "is_guest": True,
        }

    user_info = frappe.db.get_value("User", user_id, ["full_name", "user_image"], as_dict=True)

    if not user_info:
        return None

    return {
        "full_name": user_info.get("full_name") or user_id,
        "user_image": user_info.get("user_image"),
        "is_guest": False,
    }


def validate_guest_name(guest_name: str) -> tuple[bool, str | None]:
    """
    Validate guest name.

    Returns (is_valid, error_message).
    """
    if not guest_name or not guest_name.strip():
        return False, "Guest name is required"

    guest_name = guest_name.strip()

    if len(guest_name) < 2:
        return False, "Guest name must be at least 2 characters"

    if len(guest_name) > 50:
        return False, "Guest name must be at most 50 characters"

    if not _GUEST_NAME.fullmatch(guest_name):
        return False, "Guest name contains invalid characters"

    return True, None
