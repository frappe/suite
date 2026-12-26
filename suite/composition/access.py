"""Authenticated access gates shared by browser, API and Drive WebDAV requests."""

from urllib.parse import urlparse

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit
from frappe.www.login import get_login_with_email_link_ratelimit
from werkzeug.exceptions import HTTPException
from werkzeug.utils import redirect

from suite import mail
from suite.suite_core import security
from suite.suite_core.account_state import read, require_temporary_valid
from suite.suite_core.security.errors import EnrollmentRequired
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
        "suite.api.routes.security_status_get",
        "suite.api.routes.security_reauth_webauthn_begin",
        "suite.api.routes.security_reauth_verify",
        "suite.mail.events.update_password",
        "frappe.core.doctype.user.user.update_password",
    }
)
_ENROLLMENT_METHODS = frozenset(
    {
        "logout",
        "login",
        "frappe.translate.get_boot_translations",
        "suite.api.routes.account_get",
        "suite.api.routes.account_patch",
        "suite.api.routes.workspace_get",
        "suite.api.routes.errors_post",
        "suite.api.routes.logout",
        "frappe.handler.logout",
        "suite.api.routes.security_status_get",
        "suite.api.routes.security_reauth_webauthn_begin",
        "suite.api.routes.security_reauth_verify",
        "suite.api.routes.security_webauthn_register_begin",
        "suite.api.routes.security_webauthn_register_finish",
        "suite.api.routes.security_totp_begin",
        "suite.api.routes.security_totp_confirm",
    }
)
_PROVIDER_RETURN_METHODS = "frappe.integrations.oauth2_logins."
_PROVIDER_SIGN_IN_METHODS = frozenset(
    {
        "suite.api.routes.security_login_config_get",
        "suite.api.routes.security_login_verify_code",
        "suite.api.routes.security_login_webauthn_begin",
        "suite.api.routes.security_login_webauthn_finish",
    }
)
_ENROLLMENT_PAGES = frozenset(
    {"/login", "/logout", "/suite/security-setup", "/suite/welcome", "/suite/load-error"}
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


def _signs_in_with_provider(method: str) -> bool:
    """Someone confirming who they are signs in again while their session is still held back."""
    return method in _PROVIDER_SIGN_IN_METHODS or method.startswith(_PROVIDER_RETURN_METHODS)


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
        if method in _PASSWORD_METHODS or _signs_in_with_provider(method) or page:
            return
        frappe.throw(_("Change your temporary password before using Suite"), PasswordChangeRequired)
    if security.is_enrollment_overdue(user):
        if method in _ENROLLMENT_METHODS or _signs_in_with_provider(method) or page:
            return
        frappe.throw(
            _("Set up two-factor authentication or a passkey before using Suite"),
            EnrollmentRequired,
        )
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
    user = frappe.session.user
    require_access(user, method=method, page=page)
    setup = path in _ENROLLMENT_PAGES or path == "/join" or path.startswith("/join/")
    if page and not setup and security.is_enrollment_overdue(user):
        raise HTTPException(response=redirect("/suite/security-setup"))


def resolve_login_user(identifier: str) -> str | None:
    """Who a sign-in name belongs to: a business address first, then whoever Frappe's login would
    find under the site's own settings."""
    from frappe.core.doctype.user.user import User

    if mail.is_directory_configured():
        holder = mail.resolve_business_user(identifier)
        if holder:
            return holder
    found = User.find_by_credentials(identifier, "", validate_password=False)
    return found.name if found else None


def require_site_not_suspended() -> None:
    if mail.is_directory_configured() and mail.provider_health()["suspended"]:
        frappe.throw(_("This site is suspended. Contact your administrator."), frappe.AuthenticationError)


def on_social_login(user: str, provider: str | None = None, claims: dict | None = None) -> None:
    """A provider vouches for the person, never for their second factor: who has one verifies it on
    Suite's login page before a session exists.

    Frappe rolls back a request that ends this way, and with it the record of the sign-in."""
    if security.is_enrolled(user):
        location = security.begin_second_factor(user, event="social_login")
        frappe.db.commit()
        raise HTTPException(response=redirect(location))
    frappe.flags.suite_first_factor = "social_login"


@frappe.whitelist(allow_guest=True, methods=["GET"])
@rate_limit(limit=get_login_with_email_link_ratelimit, seconds=60 * 60)
def login_via_key(key: str) -> None:
    """Frappe's emailed sign-in link, sent on to Suite's login page when a second factor is owed.

    Where Frappe would ask for a code of its own, which that page cannot take, the link is refused.
    Frappe commits a GET request only when asked."""
    from frappe.twofactor import get_verification_method
    from frappe.www.login import login_via_key as sign_in

    user_key, redirect_key = f"one_time_login_key:{key}", f"one_time_login_redirect:{key}"
    user = frappe.cache.get_value(user_key)
    if not user or not security.is_enrolled(user):
        if user and security.requires_frappe_2fa(user) and get_verification_method() != "Email":
            frappe.respond_as_web_page(
                _("Not Permitted"), security.frappe_2fa_message(), http_status_code=403
            )
            return
        if user and not _reads_mail_in_suite(user):
            frappe.flags.suite_first_factor = "email_link"
        sign_in(key)
        return

    asked_for = urlparse(frappe.cache.get_value(redirect_key) or "")
    frappe.cache.delete_value([user_key, redirect_key])
    frappe.local.flags.commit = True
    location = security.begin_second_factor(
        user, event="email_link", redirect_to=asked_for._replace(scheme="", netloc="").geturl()
    )
    frappe.local.response.update({"type": "redirect", "location": location})


def _reads_mail_in_suite(user: str) -> bool:
    """Whether a link emailed to this user may land where their Suite session can read it. Opening it
    then proves nothing more than the session does."""
    return mail.is_directory_configured() or mail.can_read_mail(user)


def on_session_creation(login_manager) -> None:
    """Signing in without a password lets someone who may have none set up their first method."""
    if method := frappe.flags.pop("suite_first_factor", None):
        security.grant_fresh_proof(login_manager.user, method=method)


def _require_second_factor(user: str) -> None:
    if getattr(frappe.flags, "suite_mfa_verified", False):
        return
    if not security.is_enrolled(user):
        return
    frappe.throw(
        _("Two-factor authentication is required. Sign in through the Suite login page."),
        frappe.AuthenticationError,
    )


def on_login(login_manager) -> None:
    user = login_manager.user
    if user == "Guest":
        return
    _require_second_factor(user)
    if user == "Administrator":
        return
    require_temporary_valid(user)
    require_site_not_suspended()
    security.ensure_grace_started(user)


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
