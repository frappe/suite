import frappe
from frappe.sessions import clear_sessions

ROLES = ("Suite User", "Suite Admin")


def execute() -> None:
    """Give the Suite roles Desk access, sign their Website Users out, then make them System Users."""

    frappe.db.set_value("Role", {"name": ("in", ROLES)}, "desk_access", 1, update_modified=False)

    user = frappe.qb.DocType("User")
    has_role = frappe.qb.DocType("Has Role")
    holders = (
        frappe.qb.from_(has_role)
        .select(has_role.parent)
        .where((has_role.parenttype == "User") & has_role.role.isin(ROLES))
    )
    website_users = (
        frappe.qb.from_(user)
        .select(user.name)
        .where((user.user_type == "Website User") & user.name.isin(holders))
        .run(pluck=True)
    )

    for name in website_users:
        clear_sessions(user=name, force=True)
        frappe.db.set_value("User", name, "user_type", "System User", update_modified=False)
        frappe.db.commit()
        frappe.clear_cache(user=name)

    moved = len(website_users)
    print(f"Suite: Website Users made System Users: {moved}")
