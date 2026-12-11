"""Preserve access through outages; distinguish explicit provider suspension from failure."""

import frappe
from frappe import _
from frappe.utils import now_datetime

from suite.mail import MailService, mailroom
from suite.mail.directory import get_domains
from suite.mail.suite_cloud import get_client
from suite.mail.tenant_client import ServiceSuspendedError
from suite.suite_core.utils import is_suite_cloud_configured, muted_messages


def ping(cached: dict) -> None:
    """Record whether Suite Cloud answers, with no message for the user whose request this is.

    A suspension is an answer, so it leaves the status fresh; the client records the suspension."""
    try:
        with muted_messages():
            get_client().call("tenant.ping")
    except ServiceSuspendedError:
        pass
    except Exception:
        cached["stale"] = True
        return
    cached.update(stale=False, fetched_at=now_datetime().isoformat())


def status(*, refresh: bool = False, domains: bool = False) -> dict:
    if not mailroom.is_configured():
        return {
            "has_mail_directory": False,
            "suspended": False,
            "stale": False,
            "fetched_at": None,
            "alerts": [],
            "mail_service": None,
        }
    cached = frappe.cache.get_value("suite:provider_health") or {}
    due = refresh or not frappe.cache.get_value("suite:provider_health_attempt")
    if due and is_suite_cloud_configured():
        frappe.cache.set_value("suite:provider_health_attempt", True, expires_in_sec=60)
        ping(cached)
        frappe.cache.set_value("suite:provider_health", cached)
    alerts = []
    if cached.get("stale"):
        alerts.append(
            _(
                "The latest site status could not be loaded. Existing access and last successful measurements are preserved."
            )
        )
    mail_service = get_mail_service(alerts) if domains else None
    return {
        "has_mail_directory": True,
        "suspended": bool(frappe.cache.get_value("suite:provider_suspended")),
        "stale": bool(cached.get("stale")),
        "fetched_at": cached.get("fetched_at"),
        "alerts": alerts,
        "mail_service": mail_service,
    }


def get_mail_service(alerts: list[str]) -> MailService:
    """Whether Mailroom answers for the site, adding an alert for each domain that needs attention."""
    try:
        domains = get_domains()
    except ServiceSuspendedError:
        alerts.append(
            _("Mail is suspended for this site. Users can't read or send mail until it is resumed.")
        )
        return "suspended"
    except Exception:
        alerts.append(
            _(
                "Mail administration is unavailable. Mail keeps working; domains and accounts can't be changed until it is back."
            )
        )
        return "unavailable"
    for domain in domains:
        if not domain.get("enabled") or not domain.get("is_verified"):
            alerts.append(
                _(
                    "Mail domain {0} needs attention. Review its DNS and verification; Suite login remains available."
                ).format(domain["domain"])
            )
    return "available"
