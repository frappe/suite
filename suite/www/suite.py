import os

import frappe
from frappe.core.api.file import get_max_file_size

from suite import __version__, drive
from suite.api.account import get_onboarding_state, get_workspace

no_cache = 1


@frappe.whitelist(allow_guest=True, methods=["GET"])
def get_boot_data() -> dict:
    """Return the page's boot context for Vite, which does not render Jinja."""
    context = frappe._dict()
    get_context(context)
    frappe.local.response_headers["Cache-Control"] = "no-store"
    return {**context.boot, "desk_theme": context.desk_theme}


def get_context(context):
    """Boot context for the unified Suite SPA.

    Serves every former-app prefix (/suite, /drive, /slides, /sheets, /writer,
    /mail, /meet, /calendar) via website_route_rules -> this page. The Vite-built
    bundle is loaded by www/suite.html (regenerated on `bench build`); Vue Router
    dispatches to the right module client-side.
    """
    csrf_token = frappe.sessions.get_csrf_token()
    frappe.db.commit()

    if frappe.session.user == "Guest":
        frappe.local.response_headers["X-Suite-Guest"] = "1"

    context.boot = get_boot()
    context.boot.csrf_token = csrf_token
    context.csrf_token = csrf_token
    context.desk_theme = get_desk_theme()
    context.title = "Frappe Suite"
    return context


def get_desk_theme():
    if frappe.session.user == "Guest":
        return "Automatic"
    return frappe.get_cached_value("User", frappe.session.user, "desk_theme") or "Light"


def get_boot():
    sentry_dsn = None
    if frappe.get_system_settings("enable_telemetry"):
        sentry_dsn = os.getenv("SUITE_FRONTEND_SENTRY_DSN")

    if frappe.session.user == "Guest":
        onboarding_state = {"is_onboarded": False, "can_onboard": False}
        workspace = {"workspace_name": "", "workspace_logo": ""}
        drive_roots = None
    else:
        onboarding_state = get_onboarding_state()
        workspace = get_workspace()
        drive_roots = drive.root_locations()

    return frappe._dict(
        {
            "site_name": frappe.local.site,
            "socketio_port": frappe.conf.get("socketio_port") or 9000,
            "sentry_dsn": sentry_dsn,
            "sentry_environment": "development" if frappe.conf.developer_mode else "production",
            "sentry_release": f"suite@{__version__}",
            "push_relay_server_url": frappe.conf.get("push_relay_server_url") or "",
            "suite_is_onboarded": onboarding_state["is_onboarded"],
            "suite_can_onboard": onboarding_state["can_onboard"],
            "suite_workspace_name": workspace["workspace_name"],
            "suite_workspace_logo": workspace["workspace_logo"],
            "disable_slides_service_worker": bool(frappe.conf.get("disable_slides_service_worker")),
            "max_file_size": get_max_file_size(),
            "drive_roots": drive_roots,
        }
    )
