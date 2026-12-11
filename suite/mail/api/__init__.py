import frappe
from frappe.translate import get_all_translations


@frappe.whitelist(allow_guest=True, methods=["GET", "POST"], rate_limit=None)
def get_signup_settings() -> dict:
    """Returns client signup settings. Without a mail directory a visitor signs up with their own email."""

    from suite.mail import mailroom

    return {
        "allow_signup": frappe.db.get_single_value("Suite Settings", "allow_signup"),
        "has_mail_directory": mailroom.is_configured(),
    }


@frappe.whitelist(allow_guest=True, methods=["GET", "POST"], rate_limit=None)
def get_signup_domains() -> list:
    """Returns signup domains."""

    from suite.mail.signup import get_signup_domains as _get_signup_domains

    return _get_signup_domains()


@frappe.whitelist(allow_guest=True, methods=["GET", "POST"], rate_limit=None)
def get_branding() -> dict:
    """Returns branding information."""

    return {
        "brand_name": frappe.db.get_single_value("Website Settings", "app_name"),
        "brand_html": frappe.db.get_single_value("Website Settings", "brand_html"),
        "favicon": frappe.db.get_single_value("Website Settings", "favicon"),
    }


@frappe.whitelist(allow_guest=True, methods=["GET", "POST"], rate_limit=None)
def get_translations() -> dict:
    """Returns translations for the current user's language."""

    if frappe.session.user != "Guest":
        language = frappe.db.get_value("User", frappe.session.user, "language")
    else:
        language = frappe.db.get_single_value("System Settings", "language")

    return get_all_translations(language)
