import os
import re
from dataclasses import dataclass

import frappe
from frappe import _
from frappe.core.api.file import get_max_file_size
from frappe.utils import get_url

from suite import __version__, drive
from suite.api.account import get_onboarding_state, get_week_start, get_workspace
from suite.suite_core.utils import public_links_allowed

no_cache = 1

DOCUMENT_PATH = re.compile(r"^/d/([^/]+)")
SUITE_TITLE = "Frappe Suite"
SUITE_ICON = "/assets/suite/images/suite.png"


@dataclass(frozen=True)
class LinkPreview:
    title: str
    description: str | None
    image: str
    site_name: str = SUITE_TITLE


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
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
    context.link_preview = link_preview(_request_path())
    context.title = context.link_preview.title
    return context


def link_preview(path: str) -> LinkPreview:
    """Answer the title, description and icon a link unfurler shows for one page address.

    A Writer, Sheets, Slides or Draw document at `/d/<node>` shows its own title and
    app icon only when the caller may read it. Unfurlers fetch as Guest, so in
    practice that means a published document. Every other address, including a
    document the caller cannot read or one that does not exist, answers the
    same generic Suite preview, so a preview never tells a private document
    apart from a missing one.
    """
    generic = LinkPreview(title=SUITE_TITLE, description=None, image=get_url(SUITE_ICON))
    address = DOCUMENT_PATH.match(path)
    if address is None:
        return generic

    try:
        node = drive.get_node(address[1])
    except drive.DriveError:
        return generic

    if node["state"] != "Active":
        return generic

    match node["content_doctype"]:
        case "Writer Document":
            icon, description = "/assets/suite/writer/images/writer.png", _("Document in Writer")
        case "Sheet":
            icon, description = "/assets/suite/sheets/images/sheets.png", _("Spreadsheet in Sheets")
        case "Presentation":
            icon, description = "/assets/suite/slides/images/slides.png", _("Presentation in Slides")
        case "Drawing":
            icon, description = "/assets/suite/draw/images/draw.png", _("Drawing in Draw")
        case _:
            return generic

    return LinkPreview(title=node["title"], description=description, image=get_url(icon))


def _request_path() -> str:
    request = getattr(frappe.local, "request", None)
    return request.path if request else ""


def get_desk_theme():
    if frappe.session.user == "Guest":
        return "Automatic"
    return frappe.get_cached_value("User", frappe.session.user, "desk_theme") or "Light"


def get_boot():
    sentry_dsn = None
    if frappe.get_system_settings("enable_telemetry"):
        sentry_dsn = os.getenv("SUITE_FRONTEND_SENTRY_DSN")

    from suite.meet import media_route
    from suite.suite_core import inference

    if frappe.session.user == "Guest":
        onboarding_state = {"is_onboarded": False, "can_onboard": False}
        workspace = {"workspace_name": "", "workspace_logo": ""}
        allow_public_links = False
        drive_roots = None
        meet_summary_available = False
    else:
        onboarding_state = get_onboarding_state()
        workspace = get_workspace()
        allow_public_links = public_links_allowed()
        drive_roots = drive.root_locations()
        meet_summary_available = inference.is_configured(allow_fetch=False)

    return frappe._dict(
        {
            "site_name": frappe.local.site,
            "meet_media_routing": media_route.enabled(),
            "meet_summary_available": meet_summary_available,
            "socketio_port": frappe.conf.get("socketio_port") or 9000,
            "sentry_dsn": sentry_dsn,
            "sentry_environment": "development" if frappe.conf.developer_mode else "production",
            "sentry_release": f"suite@{__version__}",
            "push_relay_server_url": frappe.conf.get("push_relay_server_url") or "",
            "suite_is_onboarded": onboarding_state["is_onboarded"],
            "suite_can_onboard": onboarding_state["can_onboard"],
            "suite_workspace_name": workspace["workspace_name"],
            "suite_workspace_logo": workspace["workspace_logo"],
            "suite_allow_public_links": allow_public_links,
            "disable_slides_service_worker": bool(frappe.conf.get("disable_slides_service_worker")),
            "max_file_size": get_max_file_size(),
            "drive_roots": drive_roots,
            "first_day_of_the_week": get_week_start(),
        }
    )
