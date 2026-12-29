"""Self-serve signup: the domains visitors may create their own account on.

Suite Settings holds the switch and the domains. Mail checks them as they are saved, since only it
knows which domains are the site's. On a site without a mail directory the domains are those of the
visitors' own email addresses, so any domain name will do.
"""

import re

import frappe
from frappe import _
from frappe.model.document import Document

from suite.mail import mailroom
from suite.mail.directory import get_active_domain_names

DOMAIN_NAME = re.compile(r"(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}")

RESERVED_NAMES = frozenset(
    {
        "abuse",
        "admin",
        "administrator",
        "ftp",
        "hostmaster",
        "info",
        "mailer-daemon",
        "marketing",
        "news",
        "no-reply",
        "noc",
        "noreply",
        "postmaster",
        "root",
        "sales",
        "security",
        "support",
        "usenet",
        "uucp",
        "webmaster",
        "www",
    }
)


def get_signup_domains() -> list[str]:
    domains = frappe.db.get_single_value("Suite Settings", "signup_domains")
    return domains.split("\n") if domains else []


def validate_settings(settings: Document, method: str | None = None) -> None:
    """Runs as Suite Settings is saved: signup needs domains, and with a mail directory they are the site's own."""

    if frappe.flags.in_migrate:
        return
    if not settings.allow_signup:
        settings.signup_domains = ""
        return
    if not (settings.has_value_changed("allow_signup") or settings.has_value_changed("signup_domains")):
        return

    domains = [domain.strip().lower() for domain in (settings.signup_domains or "").split("\n")]
    domains = [domain for domain in domains if domain]
    if not domains:
        frappe.throw(_("Please add at least one Signup Domain."))

    if mailroom.is_configured():
        site_domains = set(get_active_domain_names())
        for domain in domains:
            if domain not in site_domains:
                frappe.throw(
                    _("Domain {0} is not an active mail domain of this site.").format(frappe.bold(domain))
                )
    else:
        for domain in domains:
            if not DOMAIN_NAME.fullmatch(domain):
                frappe.throw(_("{0} is not a domain name.").format(frappe.bold(domain)))
    settings.signup_domains = "\n".join(domains)
