"""Guests: people from outside the company, invited at their own email.

A Guest holds the `Suite Guest` role instead of `Suite User`. Every Suite
product that gates on `Suite User` (Mail, Calendar, Meet rooms, people
search) is therefore closed to them without a check of its own. Drive opens
to them only what is shared with them by name or through a group, and never
more than Edit (`suite.drive._core.principals`).

A Guest has their own My Drive only when the Admin who invited them chose
one, and it always has a storage limit.
"""

import frappe
from frappe import _

from suite.suite_core.administration import require_admin
from suite.suite_core.storage import validate_cap
from suite.utils.user import GUEST_ROLE

MEMBER_ROLE = "Suite User"
ADMIN_ROLES = ("Suite Admin", "System Manager")


def invite(emails: str, drive_bytes: int | None) -> dict[str, list[str]]:
    """Invite people as Guests. `drive_bytes` gives each one a My Drive with that storage limit."""
    require_admin()
    if drive_bytes is not None and validate_cap(drive_bytes) is None:
        frappe.throw(_("Set a storage limit for the Guest's My Drive"))
    addresses = frappe.utils.split_emails(emails)
    members = frappe.get_all("User", filters={"name": ["in", addresses]}, pluck="name")
    if members:
        frappe.throw(
            _("{0} already has an account here. Change them to Guest from the Users list.").format(members[0])
        )

    from frappe.core.api.user_invitation import invite_by_email

    return invite_by_email(
        emails=emails,
        roles=[GUEST_ROLE],
        redirect_to_path="/suite",
        app_name="suite",
        suite_drive_bytes=drive_bytes or 0,
    )


def invited_as_guest(email: str | None) -> bool:
    """Whether a pending Suite invitation for `email` makes its holder a Guest."""
    if not email:
        return False
    invitations = frappe.get_all(
        "User Invitation",
        filters={"email": email, "status": "Pending", "app_name": "suite"},
        pluck="name",
    )
    return bool(invitations) and bool(
        frappe.db.exists(
            "User Role",
            {"parenttype": "User Invitation", "parent": ["in", invitations], "role": GUEST_ROLE},
        )
    )


def is_guest_doc(doc) -> bool:
    return any(row.role == GUEST_ROLE for row in doc.get("roles") or [])


def refuse_guest_admin(doc) -> None:
    """Refuse a User document that holds Suite Guest beside Suite Admin or System Manager."""
    if is_guest_doc(doc) and any(row.role in ADMIN_ROLES for row in doc.get("roles") or []):
        frappe.throw(_("A Guest cannot be an Admin or a System Manager"))


def after_accept(invitation, user, user_inserted: bool) -> None:
    """Give an accepting Guest the My Drive their invitation chose, with its storage limit.

    The limit is kept both where Suite Cloud reads it and on the Drive root, which every site reads.
    """
    if not is_guest_doc(invitation) or not invitation.get("suite_drive_bytes"):
        return
    from suite import drive
    from suite.suite_core.storage import initialize_user_limit

    cap = invitation.suite_drive_bytes
    initialize_user_limit(user.name, cap=cap, use_default=False)
    drive.ensure_personal_root(user.name, quota_bytes=cap)


def set_guest(user: str, guest: bool) -> list[dict]:
    """Switch an existing person between Member and Guest, and answer the new list of users.

    Only a Member with no business mailbox becomes a Guest, because a Guest has
    no Mail. Nothing they own changes: a My Drive they already have stays
    theirs, and Drive caps what is shared with them at Edit while they are a
    Guest, so switching back restores what they had, and their storage limit
    stays as it was. A Guest without a My Drive who becomes a Member gets what
    every Member has: a My Drive with the default limit. Someone with a Role
    Profile is refused either way, because saving them would reset their roles
    to the profile's.
    """
    from suite.suite_core.administration import guard_user_change, list_users

    guard_user_change(user)
    doc = frappe.get_doc("User", user)
    if guest == is_guest_doc(doc):
        return list_users()
    if doc.role_profile_name or doc.get("role_profiles"):
        frappe.throw(_("Remove this person's role profile in Desk first."))
    if guest:
        if any(row.role in ADMIN_ROLES for row in doc.roles):
            frappe.throw(_("Demote this Admin to Member before changing them to Guest"))
        if has_mailbox(user):
            frappe.throw(_("Someone with a business mailbox cannot be a Guest"))
        doc.set("roles", [row for row in doc.roles if row.role != MEMBER_ROLE])
        doc.append_roles(GUEST_ROLE)
    else:
        doc.set("roles", [row for row in doc.roles if row.role != GUEST_ROLE])
        doc.append_roles(MEMBER_ROLE)
    doc.save(ignore_permissions=True)
    if not guest:
        from suite import drive
        from suite.suite_core.storage import initialize_user_limit

        initialize_user_limit(user)
        if drive.ensure_personal_root(user) and not doc.enabled:
            drive.set_user_active(user, active=False)

    from suite.api.account import forget_logged_in_users
    from suite.suite_core.audit import record

    forget_logged_in_users()
    record("users.guest" if guest else "users.member", user, "completed")
    return list_users()


def has_mailbox(user: str) -> bool:
    return bool(frappe.db.get_value("User Settings", {"user": user}, "username"))
