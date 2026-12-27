"""Business administration, independent of Mail availability (§2 and §4 of the admin spec)."""

import secrets

import frappe
from frappe import _
from frappe.sessions import clear_sessions
from frappe.utils import add_to_date, get_user_by_email, now_datetime, validate_email_address
from frappe.utils.password import remove_encrypted_password, update_password

from suite.suite_core import account_state
from suite.utils.user import is_outranked_by, is_suite_admin, is_user_enabled, suite_guests

ADMIN_ROLES_SQL = """
SELECT parent FROM `tabHas Role`
WHERE role = 'Suite Admin' AND parenttype = 'User'
FOR UPDATE
"""
TEMPORARY_PASSWORD_DAYS = 7


def require_admin() -> str:
    user = frappe.session.user
    if user == "Guest" or not is_user_enabled(user) or (user != "Administrator" and not is_suite_admin(user)):
        frappe.throw(_("Only an active Suite Admin can administer this site"), frappe.PermissionError)
    return user


def list_users() -> list[dict]:
    require_admin()
    rows = frappe.get_all(
        "User",
        filters={"name": ["not in", ["Administrator", "Guest"]]},
        fields=["name", "email", "full_name", "user_image", "enabled"],
        order_by="full_name asc",
    )
    admins = set(
        frappe.get_all("Has Role", filters={"role": "Suite Admin", "parenttype": "User"}, pluck="parent")
    )
    guests = suite_guests(row["name"] for row in rows)
    lifecycle_by_user = account_state.read_all()
    for row in rows:
        row["full_name"] = row["full_name"] or row["name"]
        row["is_admin"] = row["name"] in admins
        row["is_guest"] = row["name"] in guests
        row["enabled"] = bool(row["enabled"])
        lifecycle = lifecycle_by_user.get(row["name"], {})
        row["account"] = lifecycle.get("account")
        row["setup_status"] = lifecycle.get("status") or "Active"
        row["must_change_password"] = bool(lifecycle.get("must_change_password"))
    return rows


def guard_user_change(user: str, *, is_admin: bool | None = None, enabled: bool | None = None) -> None:
    """Serialize admin demotion/suspension; recovery identities are never targets."""
    caller = require_admin()
    if user in ("Administrator", "Guest"):
        frappe.throw(_("Recovery accounts cannot be changed here"), frappe.PermissionError)
    rows = frappe.db.sql(
        "SELECT name, enabled FROM `tabUser` WHERE name NOT IN ('Administrator', 'Guest') ORDER BY name FOR UPDATE",
        as_dict=True,
    )
    target = next((row for row in rows if row.name == user), None)
    if target is None:
        frappe.throw(_("User does not exist"), frappe.DoesNotExistError)
    if is_outranked_by(caller, user):
        frappe.throw(_("A business Admin cannot change a technical manager"), frappe.PermissionError)
    if enabled is False and user == caller:
        frappe.throw(_("You cannot disable your own account"), frappe.ValidationError)
    admins = {row[0] for row in frappe.db.sql(ADMIN_ROLES_SQL)}
    removing = is_admin is False or enabled is False
    active = {row.name for row in rows if row.enabled and row.name in admins and row.name != "Administrator"}
    if removing and user in active and len(active) == 1:
        frappe.throw(_("The last active Admin cannot be demoted or disabled"), frappe.ValidationError)


def update_user(
    user: str, *, is_admin: bool | None = None, enabled: bool | None = None, full_name: str | None = None
) -> list[dict]:
    guard_user_change(user, is_admin=is_admin, enabled=enabled)
    doc = frappe.get_doc("User", user)
    if full_name is not None:
        if not full_name.strip():
            frappe.throw(_("A display name is required"))
        first, _separator, last = full_name.strip().partition(" ")
        doc.first_name = first
        doc.last_name = last or None
    if is_admin is not None:
        if is_admin:
            doc.append_roles("Suite Admin")
        else:
            doc.set("roles", [row for row in doc.roles if row.role != "Suite Admin"])
    if enabled is not None:
        doc.enabled = int(enabled)
    doc.save(ignore_permissions=True)
    from suite.api.account import forget_logged_in_users

    forget_logged_in_users()
    from suite.suite_core.audit import record

    record("users.update", user, "completed")
    if user == frappe.session.user and is_admin is False:
        return []
    return list_users()


def create_user(email: str, first_name: str, last_name: str | None = None, *, roles: list[str]) -> dict:
    """Creates a Suite user who signs in with their email and a temporary password.

    For a site without a mail directory, where a user is no more than this. The password is
    returned once and saved nowhere else.
    """
    require_admin()
    email = email.strip().lower()
    validate_email_address(email, throw=True)
    if not first_name.strip():
        frappe.throw(_("A first name is required"))
    if get_user_by_email(email, include_standard_users=True):
        frappe.throw(_("A user with this email already exists"))
    user = frappe.get_doc(
        doctype="User",
        email=email,
        first_name=first_name.strip(),
        last_name=(last_name or "").strip() or None,
        send_welcome_email=0,
    )
    user.append_roles(*roles)
    user.insert(ignore_permissions=True)
    credential = issue_temporary_password(user.name)
    from suite.suite_core.audit import record

    record("users.create", user.name, "completed")
    return credential


def replace_temporary_password(user: str) -> dict:
    """Gives a user of a site without a mail directory a new temporary password."""
    require_credential_authority(user)
    canonical = frappe.db.get_value("User", user, "name", for_update=True)
    if not canonical:
        frappe.throw(_("User does not exist"), frappe.DoesNotExistError)
    credential = issue_temporary_password(canonical)
    from suite.suite_core.audit import record

    record("replace_temporary", canonical, "completed")
    return credential


def require_credential_authority(user: str) -> str:
    """Only an Admin issues credentials, never their own nor those of someone who outranks them."""
    caller = require_admin()
    canonical = frappe.db.get_value("User", user, "name") or user
    if canonical.strip().casefold() in ("guest", "administrator"):
        frappe.throw(_("Recovery identities cannot receive temporary passwords"), frappe.PermissionError)
    if canonical.strip().casefold() == caller.casefold():
        frappe.throw(_("Change your own password from account settings"), frappe.PermissionError)
    if is_outranked_by(caller, canonical):
        frappe.throw(
            _("A business Admin cannot replace a technical manager's credentials"), frappe.PermissionError
        )
    return caller


def revoke_api_access(user: str) -> None:
    """Ends the API key and app tokens that would outlive the user's sessions."""
    frappe.db.set_value("User", user, "api_key", None)
    remove_encrypted_password("User", user, "api_secret")
    frappe.db.delete("OAuth Bearer Token", {"user": user})


def issue_temporary_password(user: str) -> dict:
    """Replaces the user's password with one they must change, and revokes what the old one opened."""
    temporary = secrets.token_urlsafe(32)
    update_password(user, temporary)
    clear_sessions(user=user, force=True)
    revoke_api_access(user)
    expiry = add_to_date(now_datetime(), days=TEMPORARY_PASSWORD_DAYS)
    account_state.write(
        user, must_change_password=1, temporary_expires_at=expiry, status="Password change required"
    )
    return {"user": user, "temporary_password": temporary, "expires_at": expiry.isoformat()}
