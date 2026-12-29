import frappe
from frappe import _
from frappe.rate_limiter import rate_limit
from frappe.utils import escape_html, validate_email_address
from frappe.utils.caching import redis_cache

from suite import mail
from suite.mail.utils.user import can_use_mail
from suite.suite_core.administration import require_admin
from suite.suite_core.setup import build_setup_args, uses_suite_setup_wizard
from suite.utils import user_context
from suite.utils.user import GUEST_ROLE

ALLOWED_LOGO_EXTENSIONS = ("png", "jpg", "jpeg", "webp")
WEEKDAYS = ("Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday")
SIGNUP_ROLES = ["Suite User"]


@frappe.whitelist()
def get_onboarding_state() -> dict[str, bool]:
    """Router's dev fallback; production reads these from window globals (www/suite.py)."""
    return {
        "is_onboarded": bool(frappe.db.get_single_value("Suite Settings", "is_onboarded")),
        "can_onboard": frappe.session.user == "Administrator" or "Suite Admin" in frappe.get_roles(),
    }


@frappe.whitelist(methods=["POST"])
def mark_onboarded(timezone: str | None = None) -> None:
    """Finish the site's setup as a Suite Admin.

    Frappe lets only a System Manager run its setup engine, which a site's owner is not, so that
    call alone runs as Administrator.
    """
    require_admin()
    from suite import mail

    if mail.is_directory_configured():
        from suite.composition.admin_onboarding import prepare_completion

        if not prepare_completion():
            return

    if not frappe.is_setup_complete() and uses_suite_setup_wizard():
        from frappe.desk.page.setup_wizard.setup_wizard import complete_app_setup

        setup_args = build_setup_args(timezone)
        with user_context("Administrator"):
            complete_app_setup(**setup_args)

    frappe.db.set_single_value("Suite Settings", "is_onboarded", 1)

    from suite.composition.welcome import finish_site_setup

    finish_site_setup(frappe.session.user)


@frappe.whitelist()
def get_workspace() -> dict[str, str]:
    return {
        "workspace_name": frappe.db.get_single_value("Suite Settings", "workspace_name") or "",
        "workspace_logo": frappe.db.get_single_value("Suite Settings", "workspace_logo") or "",
    }


@frappe.whitelist(methods=["POST"])
def update_workspace(workspace_name: str, workspace_logo: str = "") -> None:
    require_admin()

    workspace_name = workspace_name.strip()
    if not workspace_name:
        frappe.throw(_("Workspace name is required"))

    validate_workspace_logo(workspace_logo)

    settings = frappe.get_single("Suite Settings")
    old_logo = settings.workspace_logo
    settings.workspace_name = workspace_name
    settings.workspace_logo = workspace_logo
    settings.save(ignore_permissions=True)

    if old_logo and old_logo != workspace_logo:
        delete_logo_file(old_logo)


def update_public_links(allow_public_links: bool) -> None:
    """Turn public links on or off for the whole workspace.

    Off pauses existing public and link grants rather than deleting them, so turning it back on restores
    every one of them.
    """
    require_admin()
    settings = frappe.get_single("Suite Settings")
    settings.allow_public_links = 1 if allow_public_links else 0
    settings.save(ignore_permissions=True)


def get_week_start() -> str:
    """The weekday every calendar in the workspace starts its week on: System Settings' First Day of the Week."""
    return frappe.db.get_single_value("System Settings", "first_day_of_the_week") or "Sunday"


def update_week_start(first_day_of_the_week: str) -> None:
    require_admin()
    if first_day_of_the_week not in WEEKDAYS:
        frappe.throw(_("Choose a day of the week"))
    settings = frappe.get_single("System Settings")
    settings.first_day_of_the_week = first_day_of_the_week
    settings.save(ignore_permissions=True)


def validate_workspace_logo(workspace_logo: str) -> None:
    """The logo is served as a world-readable public file, so only site-local
    raster uploads are allowed: no external URLs (beacons), no /private paths,
    no SVG (stored XSS when opened directly)."""
    if not workspace_logo:
        return

    if not workspace_logo.startswith("/files/"):
        frappe.throw(_("Workspace logo must be an image uploaded to this site"))

    if workspace_logo.rsplit(".", 1)[-1].lower() not in ALLOWED_LOGO_EXTENSIONS:
        frappe.throw(_("Workspace logo must be a PNG, JPEG, or WebP image"))

    file = frappe.db.get_value(
        "File",
        {"file_url": workspace_logo, "is_private": 0},
        ["name", "owner", "attached_to_doctype", "attached_to_name"],
        as_dict=True,
    )
    if not file:
        frappe.throw(_("Workspace logo file not found"))
    if file.attached_to_doctype == "Suite Settings" and file.attached_to_name == "Suite Settings":
        return
    if file.owner != frappe.session.user or file.attached_to_doctype or file.attached_to_name:
        frappe.throw(_("Choose an image uploaded by you for this business"), frappe.PermissionError)
    frappe.db.set_value(
        "File",
        file.name,
        {
            "attached_to_doctype": "Suite Settings",
            "attached_to_name": "Suite Settings",
            "attached_to_field": "workspace_logo",
        },
    )


def delete_logo_file(file_url: str) -> None:
    file_name = frappe.db.get_value(
        "File",
        {
            "file_url": file_url,
            "attached_to_doctype": "Suite Settings",
            "attached_to_name": "Suite Settings",
        },
    )
    if file_name:
        frappe.delete_doc("File", file_name, ignore_missing=True)


@frappe.whitelist(methods=["POST"])
def invite_users(emails: str) -> dict[str, list[str]]:
    require_admin()

    from frappe.core.api.user_invitation import invite_by_email

    return invite_by_email(
        emails=emails,
        roles=get_invite_roles(),
        redirect_to_path="/suite",
        app_name="suite",
    )


@frappe.whitelist(allow_guest=True, methods=["POST"])
@rate_limit(limit=5, seconds=60 * 60)
def request_signup(email: str) -> None:
    """Self-signup on a site without a mail directory: an invitation to the visitor's own email.

    Its link proves the address is theirs, and they choose a password on accepting. Someone who has
    an account or a pending invitation gets the same answer and no email, so the answer does not
    tell whose address is known here.
    """
    if mail.is_directory_configured() or not frappe.db.get_single_value("Suite Settings", "allow_signup"):
        frappe.throw(_("Signup is disabled."))
    email = email.strip().lower()
    if (
        not email
        or any(ch in email for ch in ',;\r\n<>"')
        or any(ch.isspace() for ch in email)
        or validate_email_address(email, throw=True) != email
    ):
        frappe.throw(
            _("{0} is not a valid Email Address").format(escape_html(email)),
            frappe.InvalidEmailAddressError,
        )
    domains = (frappe.db.get_single_value("Suite Settings", "signup_domains") or "").split("\n")
    if email.rsplit("@", 1)[-1] not in domains:
        frappe.throw(_("Signup is not open to this email address."))
    invited = {"email": email, "status": "Pending", "app_name": "suite"}
    if frappe.db.exists("User", {"email": email}) or frappe.db.exists("User Invitation", invited):
        return

    frappe.db.get_value("DocType", "User Invitation", "name", for_update=True)
    if frappe.db.get_value("User Invitation", invited, "name", for_update=True):
        return

    from frappe.core.api.user_invitation import invite_by_email

    with user_context("Administrator"):
        invite_by_email(emails=email, roles=SIGNUP_ROLES, redirect_to_path="/suite", app_name="suite")


def get_invite_roles() -> list[str]:
    hook = frappe.get_hooks("user_invitation", app_name="suite")
    allowed_roles = (hook if isinstance(hook, dict) else {}).get("allowed_roles") or {}
    user_roles = set(frappe.get_roles())
    roles: set[str] = set()
    for role, granted in allowed_roles.items():
        if role in user_roles:
            roles.update(granted)
    roles.discard(GUEST_ROLE)
    return list(roles)


@frappe.whitelist()
def get_users() -> list[dict]:
    from suite.suite_core.administration import list_users

    return list_users()


@frappe.whitelist()
def get_pending_invites() -> list[dict]:
    require_admin()

    invites = frappe.get_all(
        "User Invitation",
        filters={"status": "Pending", "app_name": "suite"},
        fields=["name", "email", "creation", "invited_by"],
        order_by="creation desc",
    )
    for invite in invites:
        invite["invited_by_name"] = frappe.db.get_value("User", invite["invited_by"], "full_name")
    return invites


def forget_logged_in_users() -> None:
    """Drops what get_logged_in_user remembers, for every user.

    Which apps and settings it offers depends on the site as well as on the user, so a change to the
    site's JMAP server or Mailroom connection must not wait out the hour the answer is kept for.
    """

    key = f"{get_logged_in_user.__module__}.{get_logged_in_user.__qualname__}"
    frappe.cache.delete_keys(key, user="*")


@frappe.whitelist()
@redis_cache(user=True)
def get_logged_in_user() -> dict | None:
    user = frappe.session.user
    if user == "Guest":
        return None

    user_doc = frappe.get_doc("User", user)
    return {
        "name": user_doc.name,
        "email": user_doc.email,
        "full_name": user_doc.full_name or user_doc.name,
        "avatar": user_doc.user_image,
        "time_zone": user_doc.time_zone or None,
        "roles": [role.role for role in user_doc.roles],
        "is_jmap_configured": can_use_mail(user),
        "is_mail_server_configured": mail.is_server_configured(),
        "is_mail_directory_configured": mail.is_directory_configured(),
    }
