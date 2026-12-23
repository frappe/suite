"""Authenticated access gates shared by browser, API and Drive WebDAV requests."""

import frappe
from frappe import _

from suite import mail
from suite.suite_core.account_state import read, require_temporary_valid
from suite.utils.user import is_suite_admin


class PasswordChangeRequired(frappe.PermissionError):
    http_status_code = 403


class AccountSetupRequired(frappe.PermissionError):
    http_status_code = 403


_PASSWORD_METHODS = frozenset(
    {
        "logout",
        "login",
        "frappe.translate.get_boot_translations",
        "suite.api.routes.account_get",
        "suite.api.routes.errors_post",
        "suite.api.routes.logout",
        "frappe.handler.logout",
        "suite.mail.events.update_password",
        "frappe.core.doctype.user.user.update_password",
    }
)
_MAIL_ACCOUNT_METHODS = ("suite.mail.", "mail.", "suite.calendar.")
_SPAM_SCAN_METHODS = ("suite.mail.api.spamd.", "mail.api.spamd.")


def _mail_admin_method(method: str) -> bool:
    from suite.mail.http.routes import ROUTES as mail_routes

    for route in mail_routes:
        if (
            isinstance(route.public_name, str)
            and route.public_name.startswith("admin.")
            and method == f"suite.mail.http.routes.{route.handler}"
        ):
            return True
    return method.startswith("suite.mail.api.admin.")


def require_access(user: str, *, method: str = "", page: bool = False) -> None:
    """A temporary password gates every site. The suspension and the Mail account gate need a mail
    directory: without one nobody suspends the site and no user owes a Mail account."""
    if user in ("Guest", "Administrator"):
        return
    has_directory = mail.is_directory_configured()
    if has_directory and mail.provider_health()["suspended"]:
        frappe.throw(_("This site is suspended. Contact your administrator."), frappe.PermissionError)
    current = read(user)
    if current.get("must_change_password"):
        require_temporary_valid(user)
        if method in _PASSWORD_METHODS or page:
            return
        frappe.throw(_("Change your temporary password before using Suite"), PasswordChangeRequired)
    if not has_directory:
        return
    if not method.startswith(_MAIL_ACCOUNT_METHODS) or method.startswith(_SPAM_SCAN_METHODS):
        return
    failed = current.get("status") in ("Setup failed", "Deleted", "Deletion failed")
    account = frappe.db.get_value("User Settings", {"user": user}, "username")
    if failed or not account:
        if is_suite_admin(user) and _mail_admin_method(method):
            return
        frappe.throw(_("Complete business Mail account setup before using Mail"), AccountSetupRequired)


def authenticated_request() -> None:
    request = getattr(frappe.local, "request", None)
    if not request:
        return
    path = request.path
    method = frappe.form_dict.get("cmd") or path.removeprefix("/api/v2/method/").removeprefix("/api/method/")
    page = request.method == "GET" and not path.startswith(
        ("/api/", "/private/", "/files/", "/backups/", "/f/")
    )
    require_access(frappe.session.user, method=method, page=page)


def on_login(login_manager) -> None:
    user = login_manager.user
    if user in ("Guest", "Administrator"):
        return
    require_temporary_valid(user)
    if mail.is_directory_configured() and mail.provider_health()["suspended"]:
        frappe.throw(_("This site is suspended. Contact your administrator."), frappe.AuthenticationError)


def before_login(login_manager) -> None:
    """A business address signs in its current holder, never its deleted identity.

    Frappe finds the user by `User.email`, which for a holder can be another address than the
    business one, and not by the user's ID.
    """
    address = (frappe.form_dict.get("usr") or "").strip().lower()
    if address and mail.is_directory_configured():
        holder = frappe.db.get_value("User Settings", {"username": address}, "user")
        if holder:
            frappe.form_dict.usr = frappe.db.get_value("User", holder, "email")
