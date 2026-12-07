# Copyright (c) 2025, Frappe and contributors
# For license information, please see license.txt

import frappe

SUITE_USER_ROLE = "Suite User"


def after_app_install(app_name: str | None = None):
    assign_suite_role_to_all_users()


def assign_suite_role_to_all_users():
    if not frappe.db.exists("Role", SUITE_USER_ROLE):
        return

    users = frappe.get_all(
        "User",
        filters={"enabled": 1, "name": ["not in", ["Guest", "Administrator"]]},
        pluck="name",
    )

    for user_name in users:
        user = frappe.get_doc("User", user_name)
        # A Suite Guest, someone from outside the company, stays without Suite User.
        if any(r.role in (SUITE_USER_ROLE, "Suite Guest") for r in user.roles):
            continue
        user.append("roles", {"role": SUITE_USER_ROLE})
        user.save(ignore_permissions=True)
