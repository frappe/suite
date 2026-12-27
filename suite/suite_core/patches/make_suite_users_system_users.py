import frappe

ONLINE = True

ROLES = ("Suite User", "Suite Admin")


def execute() -> None:
    """Give the Suite roles Desk access, then make their Website Users System Users, who stay signed in."""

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
        frappe.db.set_value("User", name, "user_type", "System User", update_modified=False)
        update_sessions(name)
        frappe.db.commit()
        frappe.clear_cache(user=name)

    moved = len(website_users)
    print(f"Suite: Website Users made System Users: {moved}")


def update_sessions(user: str) -> None:
    """Store the new type in the user's sessions, which copied it at sign-in. Desk and realtime read the copy.
    A session whose data can't be read signs nobody in, so it stays as it is."""
    sessions = frappe.qb.DocType("Sessions")
    for sid, stored in (
        frappe.qb.from_(sessions)
        .select(sessions.sid, sessions.sessiondata)
        .where(sessions.user == user)
        .run()
    ):
        data = read_session(stored)
        if data is None:
            continue
        data["user_type"] = "System User"
        frappe.qb.update(sessions).set(sessions.sessiondata, frappe.as_json(data, indent=None)).where(
            sessions.sid == sid
        ).run()
        if cached := frappe.cache.hget("session", sid):
            cached["user_type"] = "System User"
            frappe.cache.hset("session", sid, cached)


def read_session(stored: str | None) -> dict | None:
    """Answer a session's stored data, or None when it is not a JSON object."""
    try:
        data = frappe.parse_json(stored or "{}")
    except ValueError:
        return None
    return data if isinstance(data, dict) else None
