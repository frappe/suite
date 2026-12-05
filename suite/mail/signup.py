"""Self-serve signup: the mail domains visitors may create their own account on.

Suite Settings holds the switch and the domains. Mail checks them as they are saved, since only it
knows which domains are the site's.
"""

import frappe
from frappe import _
from frappe.model.document import Document

from suite.mail.directory import get_active_domain_names
from suite.suite_core.utils import is_suite_cloud_configured


def get_signup_domains() -> list[str]:
    domains = frappe.db.get_single_value("Suite Settings", "signup_domains")
    return domains.split("\n") if domains else []


def validate_settings(settings: Document, method: str | None = None) -> None:
    """Runs as Suite Settings is saved: signup needs Suite Cloud and domains that are the site's own."""

    if frappe.flags.in_migrate:
        return
    if not settings.allow_signup:
        settings.signup_domains = ""
        return
    if not (settings.has_value_changed("allow_signup") or settings.has_value_changed("signup_domains")):
        return

    is_suite_cloud_configured(raise_exception=True)
    domains = [domain.strip().lower() for domain in (settings.signup_domains or "").split("\n")]
    domains = [domain for domain in domains if domain]
    if not domains:
        frappe.throw(_("Please add at least one Signup Domain."))

    site_domains = set(get_active_domain_names())
    for domain in domains:
        if domain not in site_domains:
            frappe.throw(
                _("Domain {0} is not an active mail domain of this site.").format(frappe.bold(domain))
            )
    settings.signup_domains = "\n".join(domains)
