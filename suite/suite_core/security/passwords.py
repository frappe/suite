"""Checks a password where the site keeps it: in Frappe, or in the LDAP directory it signs in from."""

import frappe
from frappe import _
from frappe.utils import cint
from frappe.utils.password import check_password


def ldap_is_enabled() -> bool:
    return bool(cint(frappe.db.get_single_value("LDAP Settings", "enabled")))


def local_login_is_enabled() -> bool:
    return not cint(frappe.get_system_settings("disable_user_pass_login"))


def verify_sign_in(user: str | None, identifier: str, pwd: str) -> tuple[str, bool]:
    """Whom these sign in, and whether by a password kept here rather than in LDAP.

    LDAP is asked by the name as typed: it can know people Frappe has not met yet.
    """
    if local_login_is_enabled() or not ldap_is_enabled():
        try:
            return check_password(user or "", pwd, delete_tracker_cache=False), True
        except frappe.AuthenticationError:
            if not ldap_is_enabled():
                raise
    return _ldap_user(identifier, pwd), False


def confirm(user: str, pwd: str) -> None:
    """Check the password of someone already signed in."""
    if local_login_is_enabled() or not ldap_is_enabled():
        try:
            check_password(user, pwd, delete_tracker_cache=False)
            return
        except frappe.AuthenticationError:
            if not ldap_is_enabled():
                raise
    username, email = frappe.db.get_value("User", user, ["username", "email"])
    for name in filter(None, (username, email)):
        try:
            if _ldap_user(name, pwd) == user:
                return
        except frappe.AuthenticationError:
            continue
    raise frappe.AuthenticationError(_("Incorrect password."))


def _ldap_user(name: str, pwd: str) -> str:
    try:
        return frappe.get_doc("LDAP Settings").authenticate(name, pwd).name
    except frappe.ValidationError as error:
        frappe.clear_messages()
        frappe.logger("suite.security").info("LDAP refused a sign-in: %s", error)
        raise frappe.AuthenticationError(_("Incorrect email or password.")) from error
