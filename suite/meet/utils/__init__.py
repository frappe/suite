# Copyright (c) 2025, Frappe and contributors
# For license information, please see license.txt

import frappe

from suite.utils.user import GUEST_ROLE

SUITE_USER_ROLE = "Suite User"


def after_app_install(app_name: str | None = None):
    if app_name == "suite":
        assign_suite_role_to_all_users()


def assign_suite_role_to_all_users() -> None:
    """Give every enabled System User the Suite User role, skipping and logging any who fail validation on save."""

    if not frappe.db.exists("Role", SUITE_USER_ROLE):
        return

    users = frappe.get_all(
        "User",
        filters={
            "enabled": 1,
            "user_type": "System User",
            "name": ["not in", ["Guest", "Administrator"]],
        },
        pluck="name",
    )

    for user_name in users:
        user = frappe.get_doc("User", user_name)
        if any(r.role in (SUITE_USER_ROLE, GUEST_ROLE) for r in user.roles):
            continue

        user.append("roles", {"role": SUITE_USER_ROLE})
        frappe.db.savepoint("assign_suite_role")
        try:
            user.save(ignore_permissions=True)
        except frappe.ValidationError:
            frappe.db.rollback(save_point="assign_suite_role")
            frappe.clear_last_message()
            frappe.log_error(
                title=f"Suite: could not give {user.email} the {SUITE_USER_ROLE} role",
                reference_doctype="User",
                reference_name=user_name,
            )
