from collections.abc import Iterable

import frappe
from frappe import _
from frappe.core.doctype.user.user import User, generate_keys
from frappe.utils.caching import request_cache

from suite.utils import user_context

RESERVED_USERS = ("Guest", "Administrator")
GUEST_ROLE = "Suite Guest"


def is_administrator(user: str) -> bool:
    """Returns True if the user is Administrator else False."""

    return user == "Administrator"


@request_cache
def has_role(user: str, roles: str | list) -> bool:
    """Returns True if the user has any of the given roles else False."""

    if isinstance(roles, str):
        roles = [roles]

    user_roles = frappe.get_roles(user)
    for role in roles:
        if role in user_roles:
            return True

    return False


@request_cache
def is_system_manager(user: str) -> bool:
    """Returns True if the user is Administrator or System Manager else False."""

    return is_administrator(user) or has_role(user, "System Manager")


@request_cache
def is_suite_admin(user: str) -> bool:
    """Returns True if the user is a Suite Admin else False."""

    return has_role(user, "Suite Admin")


@request_cache
def is_suite_user(user: str) -> bool:
    """Returns True if the user is a Suite User else False."""

    return has_role(user, "Suite User")


def is_suite_guest(user: str) -> bool:
    """Returns True if the user is a Suite Guest, a person from outside the company, else False.

    Frappe's anonymous `Guest` user is a different thing, a visitor who is not
    signed in, and Administrator is never a Suite Guest. The answer is read
    fresh each time, so a role change earlier in the same request counts.
    """
    return user not in RESERVED_USERS and GUEST_ROLE in frappe.get_roles(user)


def suite_guests(users: Iterable[str]) -> set[str]:
    """Answer which of `users` are Suite Guests, in one query."""
    wanted = sorted({user for user in users if user and user not in RESERVED_USERS})
    if not wanted:
        return set()
    return set(
        frappe.get_all(
            "Has Role",
            filters={"parenttype": "User", "role": GUEST_ROLE, "parent": ["in", wanted]},
            pluck="parent",
        )
    )


def is_user_enabled(user: str) -> bool:
    """Returns True if the user account is enabled else False."""

    return bool(frappe.db.get_value("User", user, "enabled"))


def assign_role(user: User, role_name: str) -> None:
    """Append `role_name` to an in-memory User doc, creating the Role if missing.

    Meant to be called from a `before_insert` hook so the role is part of the
    document Frappe validates. Assigning roles after insert is too late for
    `User.check_roles_added` (which warns "Newly created user X has no roles
    enabled"), and it costs an extra `User.save` per role.

    When the Role does not yet exist (e.g. programmatic site setup before the
    fixture syncs) it is created with Desk access so it matches its fixture.
    """
    identifier = user.name or user.email
    if not identifier or identifier in RESERVED_USERS:
        return

    if not frappe.db.exists("Role", role_name):
        frappe.get_doc({"doctype": "Role", "role_name": role_name}).insert(ignore_permissions=True)

    if any(row.role == role_name for row in user.get("roles") or []):
        return

    user.append("roles", {"role": role_name})


def assign_suite_role(user: User, method: str | None = None) -> None:
    """Grant the suite-wide "Suite User" role to a new System User.

    Wired to the User `before_insert` hook so new staff get suite access
    (mail, calendar, meet, ...) before Frappe validates the document — see
    `assign_role` for why assignment happens before insert. The role carries
    Desk access, so a Website User, such as another app's customer, is left out.
    """

    if user.user_type == "System User":
        assign_role(user, "Suite User")


@frappe.whitelist(methods=["POST"])
def generate_user_keys(user: str) -> dict:
    """Generates API and Secret keys for the user."""

    session_user = frappe.session.user
    if is_system_manager(session_user) or session_user == user:
        with user_context("Administrator"):
            return generate_keys(user)

    frappe.throw(_("Not permitted"), frappe.PermissionError)
