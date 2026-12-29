"""The mail dashboard's admin API: members, groups, mailing lists and domains.

The site holds its members as Frappe Users; the mail directory behind them (accounts, groups,
lists, domains) lives in Mailroom, which owns the cluster. Every directory read or change
here goes through the Mailroom client, scoped to this site. Objects are identified by their
address, which the dashboard uses as the id.
"""

import csv
import io
import json
from contextlib import suppress
from typing import Any, Literal

import frappe
from frappe import _
from frappe.query_builder.functions import Coalesce, Count, IfNull, Max, NullIf
from frappe.utils import cint, flt, get_user_display_id, validate_email_address
from pypika import Case, Order

from suite.mail import mailroom, suite_cloud
from suite.mail.api.utils import get_avatar_url
from suite.mail.directory import GB, get_account_metadata, get_active_domain_names
from suite.mail.directory import get_domains as get_site_domains
from suite.mail.mailroom import get_client
from suite.mail.utils import log_mail_error
from suite.mail.utils.dns import ZoneFileRecord
from suite.mail.utils.dt import from_utc_z, to_utc_z
from suite.mail.utils.logger import log_admin_action
from suite.mail.utils.user import get_account_email
from suite.mail.utils.validation import is_subaddressed_email
from suite.utils.rate_limiter import dynamic_rate_limit
from suite.utils.user import is_suite_admin, is_system_manager, is_user_enabled

PAGE_LENGTHS = (20, 100, 500)
DEFAULT_PAGE_LENGTH = 100


PICKER_PAGE = 20


def check_admin_permission(action: str, target: Any = None) -> str:
    """Ensure the session user is an enabled Suite Admin or System Manager, returning the user.

    The enabled check is defense-in-depth: a disabled admin holding a still-valid session (or an
    API key) must not be able to perform admin actions, e.g. re-enable their own account via
    enable_members. Throws frappe.PermissionError otherwise.

    The Admin Dashboard is Suite Cloud's face on the site, so without a Suite Cloud there is nothing
    to administer and every endpoint refuses. Checked after the role: whether the site is connected
    is not for anyone else to learn.

    Every action that changes something is also written to the admin log with ``target`` (the object
    acted on), so a shared inbox of administrators stays accountable. Reads are not logged: each
    dashboard page issues several and they change nothing.
    """

    user = frappe.session.user
    if (user != "Administrator" and not is_suite_admin(user)) or not is_user_enabled(user):
        frappe.throw(
            _("User {0} does not have permission to {1}.").format(
                frappe.bold(get_user_display_id(user)), action
            ),
            frappe.PermissionError,
        )
    mailroom.is_configured(raise_exception=True)
    if not action.startswith("view "):
        log_admin_action(action, target)
    return user


def check_member_target(member_id: str) -> str:
    """Ensure ``member_id`` is a mail member the session user may act on, returning it.

    The member endpoints save the target User with ``ignore_permissions=True``, which bypasses the
    framework's own guard against editing Administrator and other standard users. Without this check
    a Suite Admin - a role ordinary members get when created with ``is_admin`` - could name any User
    at all and, via change_member_password, take over the Administrator account.

    So the target must be a real mail member (the same predicate get_members lists on), never a
    standard user, and never a System Manager unless the caller is one too.
    """

    if not member_id or member_id in frappe.STANDARD_USERS:
        frappe.throw(_("{0} is not a mail account.").format(frappe.bold(member_id)), frappe.PermissionError)
    if not frappe.db.exists("User Settings", {"user": member_id, "username": ["is", "set"]}):
        frappe.throw(
            _("{0} is not a mail account.").format(frappe.bold(get_user_display_id(member_id))),
            frappe.PermissionError,
        )
    if is_system_manager(member_id) and not is_system_manager(frappe.session.user):
        frappe.throw(
            _("You do not have permission to act on {0}.").format(
                frappe.bold(get_user_display_id(member_id))
            ),
            frappe.PermissionError,
        )
    return member_id


DOMAIN_STATUSES = ("Active", "Pending Verification", "Disabled")


def _domain_status(domain: dict) -> str:
    """One status for every domain view: a domain goes live once its mandatory records resolve."""

    if not domain.get("enabled"):
        return "Disabled"
    return "Active" if domain.get("is_verified") else "Pending Verification"


def _domain_row(domain: dict) -> dict:
    return {
        "id": domain["domain"],
        "name": domain["domain"],
        "description": domain.get("description") or "",
        "status": _domain_status(domain),
        "is_enabled": bool(domain.get("enabled")),
        "catch_all_address": domain.get("catch_all_address") or "",
        "sub_addressing": bool(domain.get("sub_addressing")),
        "allow_relaying": bool(domain.get("allow_relaying")),
        "is_verified": bool(domain.get("is_verified")),
        "is_hosted": bool(domain.get("is_hosted")),
        "last_verified_at": to_utc_z(domain.get("last_verified_at")),
        "created_at": to_utc_z(domain.get("created_at")),
    }


def _dns_record_row(record: dict) -> dict:
    """The record as Mailroom's Mail Domain holds it: relative host, raw value, SRV fields apart."""

    record_type = record.get("type")
    has_priority = record_type in ("MX", "SRV")
    has_srv_fields = record_type == "SRV"
    return {
        "type": record_type,
        "host": record.get("host") or "@",
        "fqdn": record.get("fqdn") or record.get("host"),
        "value": record.get("value") or "",
        "priority": record.get("priority") if has_priority else None,
        "weight": record.get("weight") if has_srv_fields else None,
        "port": record.get("port") if has_srv_fields else None,
        "ttl": record.get("ttl"),
        "category": record.get("category"),
        "group": record.get("group"),
        "is_mandatory": bool(record.get("is_mandatory")),
        "is_verified": bool(record.get("is_verified")),
        "last_checked_at": to_utc_z(record.get("last_checked_at")),
    }


@frappe.whitelist()
def get_domain_ownership_record(name: str) -> dict:
    """The DNS record the site must publish before ``name`` can be added, and whether it is free."""

    check_admin_permission("view domains")
    return get_client().call("mail.domains.check_domain", domain=name)


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def add_domain(name: str, description: str | None = None) -> str:
    """Adds the domain to the site; Mailroom requires its ownership record to resolve first."""

    check_admin_permission("add domains", name)
    domain = get_client().call("mail.domains.create_domain", domain=name, description=description)
    return domain["domain"]


@frappe.whitelist()
def get_domains(
    txt: str | None = None, status: str | None = None, start: int = 0, page_length: int = DEFAULT_PAGE_LENGTH
) -> dict:
    check_admin_permission("view domains")
    if status and status not in DOMAIN_STATUSES:
        frappe.throw(_("Unknown domain status {0}.").format(status))
    rows = [_domain_row(domain) for domain in get_site_domains()]
    if status:
        rows = [row for row in rows if row["status"] == status]
    return _page(_search(rows, txt, ("name", "description")), start, page_length)


@frappe.whitelist()
def get_domain(domain_id: str) -> dict:
    """The domain with the DNS records its owner has to publish, as Mailroom lists them."""

    check_admin_permission("view domains")
    domain = get_client().call("mail.domains.get_domain", domain=domain_id)
    return {
        **_domain_row(domain),
        "dns_record_groups": domain.get("dns_record_groups") or [],
        "dns_records": [_dns_record_row(r) for r in domain.get("dns_records") or []],
    }


@frappe.whitelist(methods=["POST"])
def verify_domain(domain_id: str) -> dict:
    """Asks Mailroom to resolve the domain's records now instead of at the next hourly check."""

    check_admin_permission("verify domains", domain_id)
    result = get_client().call("mail.domains.verify_dns_records", domain=domain_id)
    return result


@frappe.whitelist(methods=["POST"])
def update_domain(
    domain_id: str,
    description: str | None = None,
    catch_all_address: str | None = None,
    sub_addressing: bool | None = None,
    allow_relaying: bool | None = None,
) -> dict:
    """Description and the delivery settings; an empty catch-all means unknown addresses bounce.

    Relaying forwards mail for addresses the cluster does not hold to the domain's MX, so a domain
    can keep some mailboxes elsewhere.
    """

    check_admin_permission("update domains", domain_id)
    changes: dict[str, Any] = {}
    if description is not None:
        changes["description"] = description.strip()
    if catch_all_address is not None:
        catch_all_address = catch_all_address.strip().lower()
        if catch_all_address:
            validate_email_address(catch_all_address, throw=True)
        changes["catch_all_address"] = catch_all_address
    if sub_addressing is not None:
        changes["sub_addressing"] = bool(sub_addressing)
    if allow_relaying is not None:
        changes["allow_relaying"] = bool(allow_relaying)
    if not changes:
        return get_domain(domain_id)
    return _domain_row(get_client().call("mail.domains.update_domain", domain=domain_id, **changes))


@frappe.whitelist(methods=["POST"])
def set_domain_enabled(domain_id: str, enabled: bool) -> dict:
    """Disabling also drops the domain's verification in Mailroom; enabling needs a fresh verify."""

    check_admin_permission("enable domains" if enabled else "disable domains", domain_id)
    return _domain_row(
        get_client().call("mail.domains.update_domain", domain=domain_id, enabled=bool(enabled))
    )


@frappe.whitelist(methods=["POST"])
def delete_domain(domain_id: str) -> None:
    check_admin_permission("delete domains", domain_id)
    get_client().call("mail.domains.delete_domain", domain=domain_id)


@frappe.whitelist()
def get_enabled_domains() -> list[str]:
    """Domains offered when adding accounts, groups and lists: only active ones take them.

    A Mailroom that cannot be reached is an error, not an empty list: the dialogs that offer
    these would otherwise tell an admin that the site has no domains.
    """

    check_admin_permission("view domains")
    return get_active_domain_names()


def _domain_records(domain_id: str) -> list[dict]:
    domain = get_client().call("mail.domains.get_domain", domain=domain_id)
    return [_dns_record_row(r) for r in domain.get("dns_records") or []]


@frappe.whitelist()
def get_domain_dns_zone(domain_id: str) -> str:
    """The records as zone-file lines, for pasting into a provider that accepts them."""

    check_admin_permission("view domains")
    return "".join(f"{ZoneFileRecord(record)}\n" for record in _domain_records(domain_id))


@frappe.whitelist()
def get_domain_dns_csv(domain_id: str) -> str:
    check_admin_permission("view domains")
    output = io.StringIO()
    writer = csv.DictWriter(
        output,
        fieldnames=["type", "host", "fqdn", "value", "priority", "weight", "port", "ttl"],
        extrasaction="ignore",
    )
    writer.writeheader()
    for record in _domain_records(domain_id):
        writer.writerow(record)
    return output.getvalue()


@frappe.whitelist()
def get_domain_dns_json(domain_id: str) -> str:
    check_admin_permission("view domains")
    return json.dumps(_domain_records(domain_id), indent=4)


REPORT_PERIODS = (0, 7, 30, 90)


@frappe.whitelist()
def get_dmarc_summary(domain_id: str | None = None, days: int = 30) -> dict:
    """Pass rates over the reports whose period ended in the last ``days``, by domain, source and reporter."""

    check_admin_permission("view domains")
    summary = get_client().call(
        "mail.dmarc.get_dmarc_summary", domain=_report_domain(domain_id), days=_report_period(days)
    )
    return {
        "since": to_utc_z(summary.get("since")),
        "until": to_utc_z(summary.get("until")),
        "totals": _dmarc_totals(summary.get("totals") or {}),
        "domains": [{"domain": r.get("domain"), **_dmarc_totals(r)} for r in summary.get("domains") or []],
        "sources": [
            {"source_ip": r.get("source_ip"), **_dmarc_totals(r)} for r in summary.get("sources") or []
        ],
        "reporters": [
            {"reporter": r.get("reporter"), **_dmarc_totals(r)} for r in summary.get("reporters") or []
        ],
    }


@frappe.whitelist()
def get_dmarc_reports(
    domain_id: str | None = None,
    txt: str | None = None,
    days: int = 30,
    start: int = 0,
    page_length: int = DEFAULT_PAGE_LENGTH,
) -> dict:
    """The reports whose period ended in the last ``days``, newest first: the same window as the summary."""

    check_admin_permission("view domains")
    start, page_length = _paging(start, page_length)
    page = get_client().call(
        "mail.dmarc.list_dmarc_reports",
        domain=_report_domain(domain_id),
        search=(txt or "").strip() or None,
        days=_report_period(days),
        start=start,
        limit=page_length,
    )
    return {
        "items": [_dmarc_report_row(r) for r in page.get("items") or []],
        "total": cint(page.get("total")),
    }


@frappe.whitelist()
def get_dmarc_report(report_id: str) -> dict:
    """One report with its per-source records, as the reporter sent them."""

    check_admin_permission("view domains")
    report_id = (report_id or "").strip()
    if not report_id:
        frappe.throw(_("Report not found."), frappe.DoesNotExistError)
    report = get_client().call("mail.dmarc.get_dmarc_report", report=report_id)
    return {
        **_dmarc_report_row(report),
        "records": [_dmarc_record_row(r) for r in report.get("records") or []],
    }


def _dmarc_report_row(report: dict) -> dict:
    return {
        "id": report["name"],
        "domain": report.get("policy_domain"),
        "reporter": report.get("reporter"),
        "reporter_email": report.get("reporter_email"),
        "report_id": report.get("report_id"),
        "version": report.get("version"),
        "subject": report.get("subject"),
        "to": report.get("to") or [],
        "date_range_begin": to_utc_z(report.get("date_range_begin")),
        "date_range_end": to_utc_z(report.get("date_range_end")),
        "received_at": to_utc_z(report.get("received_at")),
        "policy": report.get("policy") or {},
        "errors": report.get("errors"),
        **_dmarc_totals(report.get("totals") or {}),
    }


def _dmarc_record_row(record: dict) -> dict:
    return {
        "source_ip": record.get("source_ip"),
        "count": cint(record.get("count")),
        "disposition": record.get("disposition"),
        "dkim": record.get("dkim"),
        "spf": record.get("spf"),
        "header_from": record.get("header_from"),
        "envelope_from": record.get("envelope_from"),
        "envelope_to": record.get("envelope_to"),
        "override_reasons": record.get("override_reasons"),
        "dkim_results": record.get("dkim_results") or [],
        "spf_results": record.get("spf_results") or [],
    }


def _dmarc_totals(row: dict) -> dict:
    """Counts as integers plus the pass rate the tiles show; ``None`` when nothing was counted."""

    messages = cint(row.get("messages"))
    passed = cint(row.get("passed"))
    return {
        "reports": cint(row.get("reports")),
        "messages": messages,
        "passed": passed,
        "failed": cint(row.get("failed")),
        "dkim_passed": cint(row.get("dkim_passed")),
        "spf_passed": cint(row.get("spf_passed")),
        "pass_rate": round(passed * 100 / messages) if messages else None,
    }


@frappe.whitelist()
def get_tls_summary(domain_id: str | None = None, days: int = 30) -> dict:
    """Success rates over the reports whose period ended in the last ``days``, by domain and
    reporter, and the failed sessions by result type."""

    check_admin_permission("view domains")
    summary = get_client().call(
        "mail.tls.get_tls_summary", domain=_report_domain(domain_id), days=_report_period(days)
    )
    return {
        "since": to_utc_z(summary.get("since")),
        "until": to_utc_z(summary.get("until")),
        "totals": _tls_totals(summary.get("totals") or {}),
        "domains": [{"domain": r.get("domain"), **_tls_totals(r)} for r in summary.get("domains") or []],
        "reporters": [
            {"reporter": r.get("reporter"), **_tls_totals(r)} for r in summary.get("reporters") or []
        ],
        "failures": [
            {
                "result_type": r.get("result_type"),
                "reports": cint(r.get("reports")),
                "failed": cint(r.get("failed")),
            }
            for r in summary.get("failures") or []
        ],
    }


@frappe.whitelist()
def get_tls_reports(
    domain_id: str | None = None,
    txt: str | None = None,
    days: int = 30,
    start: int = 0,
    page_length: int = DEFAULT_PAGE_LENGTH,
) -> dict:
    """The reports whose period ended in the last ``days``, newest first: the same window as the summary."""

    check_admin_permission("view domains")
    start, page_length = _paging(start, page_length)
    page = get_client().call(
        "mail.tls.list_tls_reports",
        domain=_report_domain(domain_id),
        search=(txt or "").strip() or None,
        days=_report_period(days),
        start=start,
        limit=page_length,
    )
    return {
        "items": [_tls_report_row(r) for r in page.get("items") or []],
        "total": cint(page.get("total")),
    }


@frappe.whitelist()
def get_tls_report(report_id: str) -> dict:
    """One report with the policies the sender applied and the failures it ran into."""

    check_admin_permission("view domains")
    report_id = (report_id or "").strip()
    if not report_id:
        frappe.throw(_("Report not found."), frappe.DoesNotExistError)
    report = get_client().call("mail.tls.get_tls_report", report=report_id)
    return {
        **_tls_report_row(report),
        "policies": [_tls_policy_row(p) for p in report.get("policies") or []],
        "failures": [_tls_failure_row(f) for f in report.get("failures") or []],
    }


def _tls_report_row(report: dict) -> dict:
    return {
        "id": report["name"],
        "domain": report.get("policy_domain"),
        "reporter": report.get("reporter"),
        "reporter_email": report.get("reporter_email"),
        "contact_info": report.get("contact_info"),
        "report_id": report.get("report_id"),
        "subject": report.get("subject"),
        "to": report.get("to") or [],
        "date_range_begin": to_utc_z(report.get("date_range_begin")),
        "date_range_end": to_utc_z(report.get("date_range_end")),
        "received_at": to_utc_z(report.get("received_at")),
        "policy_types": report.get("policy_types") or [],
        **_tls_totals(report.get("totals") or {}),
    }


def _tls_policy_row(policy: dict) -> dict:
    return {
        "policy_type": policy.get("policy_type"),
        "policy_domain": policy.get("policy_domain"),
        "mx_hosts": policy.get("mx_hosts") or [],
        "policy_strings": policy.get("policy_strings") or [],
        "successful": cint(policy.get("successful")),
        "failed": cint(policy.get("failed")),
    }


def _tls_failure_row(failure: dict) -> dict:
    return {
        "result_type": failure.get("result_type"),
        "count": cint(failure.get("count")),
        "policy_type": failure.get("policy_type"),
        "policy_domain": failure.get("policy_domain"),
        "sending_mta_ip": failure.get("sending_mta_ip"),
        "receiving_mx_hostname": failure.get("receiving_mx_hostname"),
        "receiving_mx_helo": failure.get("receiving_mx_helo"),
        "receiving_ip": failure.get("receiving_ip"),
        "failure_reason_code": failure.get("failure_reason_code"),
        "additional_information": failure.get("additional_information"),
    }


def _tls_totals(row: dict) -> dict:
    """Counts as integers plus the success rate the tiles show; ``None`` when nothing was counted."""

    sessions = cint(row.get("sessions"))
    successful = cint(row.get("successful"))
    return {
        "reports": cint(row.get("reports")),
        "sessions": sessions,
        "successful": successful,
        "failed": cint(row.get("failed")),
        "success_rate": round(successful * 100 / sessions) if sessions else None,
    }


def _report_domain(domain_id: str | None) -> str | None:
    """A domain the way Mailroom names one, or None for all of the site's domains.

    Frappe checks the annotated types on the way in; this only settles the spelling.
    """

    return (domain_id or "").strip().lower() or None


def _report_period(days) -> int:
    days = cint(days)
    if days not in REPORT_PERIODS:
        frappe.throw(_("Period must be one of {0} days.").format(", ".join(map(str, REPORT_PERIODS))))
    return days


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def add_member(
    username: str,
    domain: str,
    is_admin: bool,
    send_invite: bool,
    backup_email: str,
    first_name: str | None = None,
    last_name: str | None = None,
    password: str | None = None,
    expires_at: str | None = None,
    aliases: list | None = None,
    groups: list | None = None,
    mailing_lists: list | None = None,
    quota_gb: float | None = None,
    locale: str | None = None,
    time_zone: str | None = None,
    disable_receiving: bool = False,
) -> dict:
    """Creates a member, right away or by invitation.

    ``username``/``domain`` are the primary address (becomes the User); ``aliases`` are additional
    full email addresses attached to the same account. ``groups`` and ``mailing_lists`` are the
    addresses of groups and lists the account joins once it is created — right away when invites
    are off, on verification otherwise. Suite sets no disk quota: the account takes the default
    of the site's Mail Tenant.
    ``disable_receiving`` makes the account send-only: mail addressed to it bounces back.

    ``locale`` and ``time_zone``, like the name and password, only apply when the account is created
    right away; an invited member picks their own on the setup form.
    """

    check_admin_permission("add members", f"{username}@{domain}")
    from suite.suite_core.account_state import write
    from suite.suite_core.storage import state

    if not send_invite and not (first_name or "").strip():
        frappe.throw(_("First name is required to create an account right away"))
    state(lock=True)
    address = f"{username}@{domain}".strip().lower()
    holder = frappe.db.get_value("User Settings", {"username": address}, "user", for_update=True)
    completed = (
        frappe.db.get_value(
            "Mail Account Request",
            {"account": address, "is_verified": 1, "suite_user": holder},
            ["invited_by", "is_admin", "send_invite"],
            as_dict=True,
            for_update=True,
        )
        if holder
        else None
    )
    if completed:
        if (
            completed.invited_by != frappe.session.user
            or bool(completed.is_admin) != bool(is_admin)
            or bool(completed.send_invite) != bool(send_invite)
        ):
            frappe.throw(_("This business address is already claimed"))
        from suite.suite_core.account_state import read

        return {
            "success": True,
            "user": holder,
            "status": read(holder).get("status", "Active"),
            "error": None,
            "temporary_password": None,
            "expires_at": None,
        }
    pending = frappe.db.get_value(
        "Mail Account Request", {"account": address, "is_verified": 0}, "name", for_update=True
    )
    if pending:
        account_request = frappe.get_doc("Mail Account Request", pending, for_update=True)
        if bool(account_request.is_admin) != bool(is_admin) or bool(account_request.send_invite) != bool(
            send_invite
        ):
            frappe.throw(
                _(
                    "This address has an existing creation request. Revoke it before changing its role or creation path."
                )
            )
        if send_invite:
            return {
                "success": True,
                "user": address,
                "status": "Pending",
                "error": None,
                "temporary_password": None,
                "expires_at": None,
            }
    else:
        account_request = frappe.new_doc("Mail Account Request")
    account_request.account = f"{username}@{domain}"
    account_request.aliases = "\n".join(_listify(aliases))
    account_request.groups = "\n".join(str(g) for g in _listify(groups))
    account_request.mailing_lists = "\n".join(str(ml) for ml in _listify(mailing_lists))
    if quota_gb is not None and flt(quota_gb) > 0:
        account_request.quota_gb = flt(quota_gb)
    account_request.is_admin = cint(is_admin)
    account_request.disable_receiving = cint(disable_receiving)
    account_request.invited_by = frappe.session.user
    account_request.backup_email = backup_email
    account_request.send_invite = cint(send_invite)
    account_request.first_name = first_name
    account_request.last_name = last_name
    account_request.locale = locale
    account_request.time_zone = time_zone
    account_request.expires_at = from_utc_z(expires_at)
    if account_request.is_new():
        account_request.insert(ignore_permissions=True)

    if not send_invite:
        return create_account_now(account_request, first_name, last_name, locale, time_zone)
    return {
        "success": True,
        "user": address,
        "status": "Pending",
        "error": None,
        "temporary_password": None,
        "expires_at": None,
    }


def create_account_now(
    account_request, first_name: str, last_name: str | None, locale: str | None, time_zone: str | None
) -> dict:
    """Creates the requested account right away and answers the one-time temporary password.

    A failure is an outcome, not an error: the request and its partial Suite user stay behind as
    "Setup failed" so the admin can retry it (same operation, no duplicate account) or remove it.
    The failure is logged with its traceback, and its reason is what the admin reads.
    """

    from suite.suite_core.account_state import write

    printed = len(frappe.local.message_log)
    try:
        credential = account_request.force_verify_and_create_account(
            first_name, last_name, None, locale, time_zone
        )
    except frappe.QueryDeadlockError:
        raise
    except Exception as e:
        log_mail_error(f"Account setup failed for {account_request.account}", frappe.get_traceback())
        del frappe.local.message_log[printed:]
        account_request.is_verified = 0
        account_request.save(ignore_permissions=True)
        if account_request.suite_user:
            write(
                account_request.suite_user,
                account=account_request.account,
                operation=account_request.name,
                status="Setup failed",
            )
        reason = frappe.utils.strip_html(str(e)).strip()
        return {
            "success": False,
            "user": account_request.account,
            "status": "Setup failed",
            "error": _("Account setup failed: {0}").format(reason)
            if reason
            else _("Account setup failed. Retry this creation; normal access remains blocked."),
            "temporary_password": None,
            "expires_at": None,
        }
    return {**credential, "success": True, "status": "Password change required", "error": None}


def _failed_creation(name: str):
    """The locked request of a direct creation that did not finish; anything else is refused."""

    request = frappe.get_doc("Mail Account Request", name, for_update=True)
    if request.is_verified or request.send_invite or not request.invited_by:
        frappe.throw(_("Only an account creation that failed can be retried or removed"))
    return request


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def retry_account_creation(name: str) -> dict:
    """Retries a failed direct creation under the same operation, so no second account is made."""

    check_admin_permission("retry account creation", name)
    from suite.suite_core.storage import state

    state(lock=True)
    request = _failed_creation(name)
    names = (
        frappe.db.get_value("User", request.suite_user, ["first_name", "last_name"])
        if request.suite_user
        else None
    )
    first_name, last_name = names or (
        request.first_name or request.account.split("@", 1)[0],
        request.last_name,
    )
    return create_account_now(request, first_name, last_name, request.locale, request.time_zone)


@frappe.whitelist(methods=["POST"])
def remove_failed_creation(name: str) -> None:
    """Removes a failed direct creation: the request, its never-used Suite user and its Mail account.

    Only a Mail account this creation made (its setup description names the request) is deleted;
    one at the same address with any other owner is left alone. A user who has signed in, or whose
    setup is not in the failed state, is refused rather than deleted.
    """

    check_admin_permission("remove failed account creation", name)
    from suite.mail.directory import delete_account_by_email, find_account
    from suite.suite_core.account_state import read
    from suite.suite_core.storage import state

    state(lock=True)
    request = _failed_creation(name)
    user = request.suite_user
    if user and (
        read(user).get("status") != "Setup failed" or frappe.db.get_value("User", user, "last_login")
    ):
        frappe.throw(_("This user is in use; disable and delete them from their account page instead"))
    account = find_account(request.account)
    if account and account.get("description") == f"Suite setup {request.name}":
        delete_account_by_email(request.account)
    frappe.delete_doc("Mail Account Request", request.name, ignore_permissions=True)
    if user:
        frappe.delete_doc("Suite Account State", user, ignore_permissions=True, ignore_missing=True)
        frappe.delete_doc("User", user, ignore_permissions=True)
    log_admin_action("remove failed account creation", request.account)


@frappe.whitelist()
def get_members(
    search: str | None = None,
    is_admin: bool | None = None,
    is_enabled: bool | None = None,
    start: int = 0,
    page_length: int = DEFAULT_PAGE_LENGTH,
) -> dict:
    check_admin_permission("view members")
    start, page_length = _paging(start, page_length)

    USER = frappe.qb.DocType("User")
    HAS_ROLE = frappe.qb.DocType("Has Role")
    USER_SETTINGS = frappe.qb.DocType("User Settings")

    admin_case = Case().when(HAS_ROLE.role == "Suite Admin", 1).else_(0)
    is_admin_expr = Max(admin_case)

    query = (
        frappe.qb.from_(USER)
        .left_join(HAS_ROLE)
        .on(USER.name == HAS_ROLE.parent)
        .left_join(USER_SETTINGS)
        .on(USER.name == USER_SETTINGS.user)
        .select(
            USER.name,
            USER.email,
            USER.full_name,
            USER.user_image,
            USER.last_active,
            USER.enabled,
            USER_SETTINGS.username.as_("account"),
            is_admin_expr.as_("is_admin"),
        )
        .where(IfNull(USER_SETTINGS.username, "") != "")
        .groupby(USER.name)
    )
    if is_enabled is not None:
        query = query.where(USER.enabled == (1 if is_enabled else 0))
    if search:
        query = query.where(
            USER.name.like(f"%{search}%")
            | USER.email.like(f"%{search}%")
            | USER.full_name.like(f"%{search}%")
        )
    if is_admin is not None:
        query = query.having(is_admin_expr == (1 if is_admin else 0))

    total = frappe.qb.from_(query.as_("members")).select(Count("*")).run()[0][0]
    users = (
        query.orderby(is_admin_expr, order=Order.desc)
        .orderby(USER.name, order=Order.asc)
        .limit(page_length)
        .offset(start)
        .run(as_dict=True)
    )
    for user in users:
        user["full_name"] = _display_name(user)
        if not user.get("user_image"):
            user["user_image"] = get_avatar_url(user["email"])
        user["is_admin"] = bool(user.get("is_admin"))
        user["enabled"] = bool(user.get("enabled"))
        user["last_active"] = to_utc_z(user.get("last_active"))

    _attach_quotas(users)
    return {"items": users, "total": total}


def _attach_quotas(users: list[dict]) -> None:
    """Allotted quota and usage per listed account, one Mailroom call for the page; None when unknown."""

    for user in users:
        user["quota_gb"] = None
        user["used_bytes"] = None
    emails = [user["account"] for user in users if user.get("account")]
    if not emails:
        return
    try:
        quotas = get_client().call("mail.accounts.get_quotas", emails=emails)
    except Exception:
        frappe.clear_last_message()
        log_mail_error("Mailroom quota lookup failed")
        return
    for user in users:
        quota = quotas.get(user.get("account"))
        if quota:
            allotted = quota.get("disk_quota_gb")
            user["quota_gb"] = flt(allotted) if allotted is not None else None
            user["used_bytes"] = _bytes_or_none(quota.get("used_disk_bytes"))


def _bytes_or_none(value) -> int | None:
    return None if value is None else cint(value)


def _quota_usage(account: dict) -> dict:
    return _build_quota_usage(
        int(flt(account.get("disk_quota_gb")) * GB), cint(account.get("used_disk_bytes"))
    )


def _build_quota_usage(total: int, used: int) -> dict:
    """A total of 0 means unlimited storage, so percentages and the available figure are meaningless."""

    total = max(total or 0, 0)
    used = max(used or 0, 0)
    if total <= 0:
        return {
            "total": 0,
            "used": used,
            "available": 0,
            "used_percentage": 0,
            "available_percentage": 0,
            "unlimited": True,
        }
    available = max(total - used, 0)
    used_percentage = min((used / total) * 100, 100)
    return {
        "total": total,
        "used": used,
        "available": available,
        "used_percentage": used_percentage,
        "available_percentage": 100 - used_percentage,
        "unlimited": False,
    }


def _email_addresses(primary: str, display_name: str | None, aliases: list[dict]) -> list[dict]:
    """The primary address first, then every alias with its own flag and note."""

    rows = [{"email": primary, "description": display_name, "is_primary": True, "enabled": True}]
    for alias in aliases:
        rows.append(
            {
                "email": alias["email"],
                "description": alias.get("description"),
                "is_primary": False,
                "enabled": bool(alias.get("enabled", True)),
            }
        )
    return rows


def _address_ref(email: str) -> dict:
    return {"id": email, "name": email.split("@", 1)[0], "email": email}


@frappe.whitelist()
def get_member(member_id: str) -> dict:
    """The member with their account as Mailroom holds it.

    When the member has no account, or Mailroom cannot be reached, the account sections come
    back empty rather than failing the whole page.
    """

    check_admin_permission("view members")
    check_member_target(member_id)

    user = frappe.db.get_value(
        "User",
        member_id,
        ["name", "email", "full_name", "user_image", "last_active", "enabled", "creation"],
        as_dict=True,
    )
    if not user:
        frappe.throw(_("Account not found"), frappe.DoesNotExistError)

    is_admin = bool(frappe.db.exists("Has Role", {"parent": member_id, "role": "Suite Admin"}))
    full_name = _display_name(user)
    result = {
        "name": user.name,
        "email": user.email,
        "full_name": full_name,
        "user_image": user.user_image or get_avatar_url(user.email),
        "description": full_name,
        "last_active": to_utc_z(user.last_active),
        "joined_on": to_utc_z(user.creation),
        "enabled": bool(user.enabled),
        "is_admin": is_admin,
        "account": None,
        "email_addresses": [],
        "groups": [],
        "mailing_lists": [],
        "quota": _build_quota_usage(0, 0),
        "locale": None,
        "time_zone": None,
        "disable_receiving": False,
    }

    email = get_account_email(member_id)
    if not email:
        return result
    result["account"] = email

    with suppress(Exception):
        account = get_client().call("mail.accounts.get_account", email=email)
        result["locale"] = account.get("locale")
        result["time_zone"] = account.get("time_zone")
        result["disable_receiving"] = bool(account.get("disable_receiving"))
        result["email_addresses"] = _email_addresses(
            account["email"], account.get("display_name"), account.get("aliases") or []
        )
        result["quota"] = _quota_usage(account)
        result["groups"] = [_address_ref(g) for g in account.get("groups") or []]
        result["mailing_lists"] = [_address_ref(ml) for ml in account.get("mailing_lists") or []]
    return result


@frappe.whitelist()
def get_account_requests(
    search: str | None = None,
    status: Literal["All", "Pending", "Accepted", "Expired", "Setup failed"] = "All",
    start: int = 0,
    page_length: int = DEFAULT_PAGE_LENGTH,
) -> dict:
    check_admin_permission("view account requests")
    start, page_length = _paging(start, page_length)

    ACC_REQ = frappe.qb.DocType("Mail Account Request")
    USER = frappe.qb.DocType("User")
    failed = (ACC_REQ.is_verified == 0) & (ACC_REQ.send_invite == 0) & (IfNull(ACC_REQ.invited_by, "") != "")
    query = (
        frappe.qb.from_(ACC_REQ)
        .left_join(USER)
        .on(USER.name == ACC_REQ.invited_by)
        .select(
            ACC_REQ.name,
            ACC_REQ.account,
            ACC_REQ.is_admin,
            ACC_REQ.backup_email,
            Case()
            .when(ACC_REQ.invited_by.isin(frappe.STANDARD_USERS), ACC_REQ.invited_by)
            .else_(Coalesce(NullIf(USER.email, ""), ACC_REQ.invited_by))
            .as_("invited_by"),
            ACC_REQ.is_verified,
            Case()
            .when(ACC_REQ.is_verified == 1, "Accepted")
            .when(failed, "Setup failed")
            .when(ACC_REQ.expires_at <= frappe.utils.now(), "Expired")
            .else_("Pending")
            .as_("status"),
        )
        .orderby(ACC_REQ.creation, order=Order.desc)
    )
    if search:
        query = query.where(ACC_REQ.account.like(f"%{search}%"))
    if status == "Setup failed":
        query = query.where(failed)
    elif status == "Accepted":
        query = query.where(ACC_REQ.is_verified == 1)
    elif status == "Pending":
        query = query.where(~failed & (ACC_REQ.is_verified == 0) & (ACC_REQ.expires_at > frappe.utils.now()))
    elif status == "Expired":
        query = query.where(~failed & (ACC_REQ.is_verified == 0) & (ACC_REQ.expires_at <= frappe.utils.now()))
    total = frappe.qb.from_(query.as_("requests")).select(Count("*")).run()[0][0]
    return {"items": query.limit(page_length).offset(start).run(as_dict=True), "total": total}


@frappe.whitelist(methods=["POST"])
def delete_account_requests(names: list) -> None:
    check_admin_permission("delete account requests", names)
    for name in names:
        if frappe.db.get_value("Mail Account Request", name, "suite_user"):
            frappe.throw(
                _(
                    "Keep the creation request until the partially created Mail account has been recovered or deleted"
                )
            )
        frappe.delete_doc("Mail Account Request", name)


@frappe.whitelist(methods=["POST"])
def delete_members(names: list, confirmation: str = "") -> dict:
    """Delete one disabled member's mailbox, never its Suite User (§4.3)."""
    check_admin_permission("delete Mail account", names)
    if not isinstance(names, list) or len(names) != 1:
        frappe.throw(_("Delete one Mail account at a time with its address confirmation"))
    from suite.mail import administer_account

    return administer_account("delete", user=names[0], confirmation=confirmation)


@frappe.whitelist(methods=["POST"])
def disable_members(names: list[str]) -> list[dict]:
    check_admin_permission("disable members", names)
    return _set_members_enabled(names, enabled=False)


@frappe.whitelist(methods=["POST"])
def enable_members(names: list[str]) -> list[dict]:
    check_admin_permission("enable members", names)
    return _set_members_enabled(names, enabled=True)


def _set_members_enabled(names: list[str], *, enabled: bool) -> list[dict]:
    """Keep successful lifecycle changes when another target fails (§6.2)."""
    from uuid import uuid4

    from suite.suite_core.administration import update_user
    from suite.suite_core.audit import record

    results = []
    for name in dict.fromkeys(names):
        savepoint = f"member_status_{uuid4().hex}"
        frappe.db.savepoint(savepoint)
        messages = len(frappe.local.message_log or [])
        try:
            check_member_target(name)
            update_user(name, enabled=enabled)
        except frappe.QueryDeadlockError:
            raise
        except Exception:
            frappe.db.rollback(save_point=savepoint)
            del frappe.local.message_log[messages:]
            error = (
                _("User could not be reactivated. Check Mail setup and provider access, then retry.")
                if enabled
                else _("User could not be disabled. Check Admin safeguards and provider access, then retry.")
            )
            record("users.update", name, "failed")
            results.append({"user": name, "success": False, "error": error})
        else:
            results.append({"user": name, "success": True, "error": None})
    return results


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def change_member_password(member_id: str, new_password: str) -> None:
    """Refused: an admin replaces a member's password with a one-time temporary one instead."""

    user = check_admin_permission("change member password", member_id)
    if member_id == user:
        frappe.throw(_("Change your own password from your account settings."), frappe.PermissionError)
    check_member_target(member_id)
    frappe.throw(_("Use Replace temporary password to issue a generated one-time credential"))


def _require_member_account(member_id: str) -> str:
    """The mailbox address of a member the caller may act on (see check_member_target)."""

    check_member_target(member_id)
    email = get_account_email(member_id)
    if not email:
        frappe.throw(_("This account has no mailbox on the mail server."))
    return email


@frappe.whitelist()
def get_account_options() -> dict:
    check_admin_permission("view account options")
    return get_account_metadata()


@frappe.whitelist(methods=["POST"])
def update_member(
    member_id: str,
    role: str | None = None,
    description: str | None = None,
    quota_gb: float | None = None,
    locale: str | None = None,
    time_zone: str | None = None,
) -> None:
    """The role only toggles the Suite Admin role on Frappe; the mail account carries no roles."""

    check_admin_permission("update members", member_id)
    check_member_target(member_id)
    if quota_gb not in (None, 0):
        frappe.throw(_("Mail has no storage quota. Set a combined personal cap in Storage instead."))

    member = frappe.get_doc("User", member_id)
    if role is not None:
        from suite.suite_core.administration import guard_user_change

        if role not in ("admin", "user"):
            frappe.throw(_("Choose Admin or Member"))
        guard_user_change(member_id, is_admin=role == "admin")
        if role == "admin":
            member.append_roles("Suite Admin")
        else:
            member.set("roles", [r for r in member.get("roles") if r.role != "Suite Admin"])
    description = (description or "").strip()
    if description:
        first, _sep, last = description.partition(" ")
        member.first_name = first
        member.last_name = last or None
    member.save(ignore_permissions=True)

    from suite.api.account import forget_logged_in_users

    forget_logged_in_users()

    email = get_account_email(member_id)
    if not email:
        return
    changes = {}
    if description:
        changes["display_name"] = description
    if locale is not None:
        changes["locale"] = locale or ""
    if time_zone is not None:
        changes["time_zone"] = time_zone or ""
    if changes:
        get_client().call("mail.accounts.update_account", email=email, **changes)


_RECEIVING_CALLS = {"accounts": "update_account", "groups": "update_group"}


def _set_receiving_enabled(kind: str, email_id: str, enabled: bool) -> None:
    updated = get_client().call(
        f"mail.{kind}.{_RECEIVING_CALLS[kind]}", email=email_id, disable_receiving=not enabled
    )
    if bool(updated.get("disable_receiving")) == enabled:
        frappe.throw(_("Changing whether an address receives mail is not supported yet."))


@frappe.whitelist(methods=["POST"])
def set_member_receiving_enabled(member_id: str, enabled: bool) -> None:
    """Lets the member's mailbox receive mail again, or makes it send-only: mail addressed to it
    then bounces back to the sender, while the member still logs in and sends."""

    enabled = bool(enabled)
    check_admin_permission(
        "enable receiving for members" if enabled else "disable receiving for members", member_id
    )
    _set_receiving_enabled("accounts", _require_member_account(member_id), enabled)


def _add_alias(kind: str, email_id: str, alias: str, description: str | None) -> None:
    alias = (alias or "").strip().lower()
    validate_email_address(alias, throw=True)
    is_subaddressed_email(alias, raise_exception=True)
    get_client().call(
        f"mail.{kind}.add_alias",
        email=email_id,
        alias=alias,
        description=(description or "").strip() or None,
    )


def _remove_alias(kind: str, email_id: str, alias: str) -> None:
    get_client().call(f"mail.{kind}.remove_alias", email=email_id, alias=(alias or "").strip().lower())


def _set_alias_enabled(kind: str, email_id: str, alias: str, enabled: bool) -> None:
    get_client().call(
        f"mail.{kind}.set_alias_enabled",
        email=email_id,
        alias=(alias or "").strip().lower(),
        enabled=bool(enabled),
    )


@frappe.whitelist(methods=["POST"])
def add_member_email(member_id: str, email: str, description: str | None = None) -> None:
    check_admin_permission("update members", f"{member_id} ({email})")
    _add_alias("accounts", _require_member_account(member_id), email, description)


@frappe.whitelist(methods=["POST"])
def remove_member_email(member_id: str, email: str) -> None:
    check_admin_permission("update members", f"{member_id} ({email})")
    _remove_alias("accounts", _require_member_account(member_id), email)


@frappe.whitelist(methods=["POST"])
def set_member_email_enabled(member_id: str, email: str, enabled: int) -> None:
    check_admin_permission("update members", f"{member_id} ({email})")
    _set_alias_enabled("accounts", _require_member_account(member_id), email, bool(cint(enabled)))


@frappe.whitelist(methods=["POST"])
def add_member_to_groups(member_id: str, group_ids: list) -> None:
    check_admin_permission("update members", member_id)
    email = _require_member_account(member_id)
    account = get_client().call("mail.accounts.get_account", email=email)
    groups = list(dict.fromkeys([*(account.get("groups") or []), *_listify(group_ids)]))
    get_client().call("mail.accounts.set_groups", email=email, groups=groups)


@frappe.whitelist(methods=["POST"])
def remove_member_from_group(member_id: str, group_id: str) -> None:
    check_admin_permission("update members", f"{member_id} ({group_id})")
    email = _require_member_account(member_id)
    account = get_client().call("mail.accounts.get_account", email=email)
    groups = [g for g in account.get("groups") or [] if g != group_id]
    get_client().call("mail.accounts.set_groups", email=email, groups=groups)


@frappe.whitelist(methods=["POST"])
def add_member_to_mailing_lists(member_id: str, list_ids: list) -> None:
    check_admin_permission("update members", member_id)
    email = _require_member_account(member_id)
    for list_id in _listify(list_ids):
        get_client().call("mail.mailing_lists.add_recipients", email=list_id, recipients=[email])


@frappe.whitelist(methods=["POST"])
def remove_member_from_mailing_list(member_id: str, list_id: str) -> None:
    """Removes every address of the member from the list, aliases included."""

    check_admin_permission("update members", f"{member_id} ({list_id})")
    email = _require_member_account(member_id)
    account = get_client().call("mail.accounts.get_account", email=email)
    addresses = [email, *[a["email"] for a in account.get("aliases") or []]]
    get_client().call("mail.mailing_lists.remove_recipients", email=list_id, recipients=addresses)


def _listify(value) -> list:
    if value is None:
        return []
    if isinstance(value, str):
        value = frappe.parse_json(value)
    return list(value or [])


def _paging(start: int | None, page_length: int | None) -> tuple[int, int]:
    page_length = cint(page_length) or DEFAULT_PAGE_LENGTH
    if page_length not in PAGE_LENGTHS:
        frappe.throw(_("Page length must be one of {0}.").format(", ".join(map(str, PAGE_LENGTHS))))
    return max(cint(start), 0), page_length


def _page(rows: list[dict], start: int | None, page_length: int | None) -> dict:
    """A slice plus the total, for the lists the site holds in full."""

    start, page_length = _paging(start, page_length)
    return {"items": rows[start : start + page_length], "total": len(rows)}


def _search(rows: list[dict], search: str | None, fields: tuple[str, ...]) -> list[dict]:
    if not search:
        return rows
    needle = search.lower()
    return [r for r in rows if any(needle in (str(r.get(f) or "")).lower() for f in fields)]


@frappe.whitelist()
def get_accounts(search: str | None = None, limit: int = PICKER_PAGE) -> list[dict]:
    """The accounts matching ``search``, for pickers; a short page, searched in Mailroom."""

    check_admin_permission("view accounts")
    page = get_client().call(
        "mail.accounts.list_accounts", search=search, limit=max(1, min(cint(limit) or PICKER_PAGE, 100))
    )
    return [
        {"id": a["email"], "name": a.get("display_name") or a["email"].split("@", 1)[0], "email": a["email"]}
        for a in page["items"]
    ]


def _group_row(group: dict) -> dict:
    return {
        "id": group["email"],
        "name": group["email"].split("@", 1)[0],
        "email": group["email"],
        "description": group.get("description"),
        "disable_receiving": bool(group.get("disable_receiving")),
        "quota_gb": flt(group.get("disk_quota_gb")),
        "used_bytes": _bytes_or_none(group.get("used_disk_bytes")),
        "created_at": to_utc_z(group.get("created_at")),
    }


@frappe.whitelist()
def get_groups(search: str | None = None, start: int = 0, page_length: int = DEFAULT_PAGE_LENGTH) -> dict:
    check_admin_permission("view groups")
    start, page_length = _paging(start, page_length)
    page = get_client().call("mail.groups.list_groups", search=search, start=start, limit=page_length)
    return {"items": [_group_row(g) for g in page["items"]], "total": page["total"]}


@frappe.whitelist()
def get_group(group_id: str) -> dict:
    check_admin_permission("view groups")
    group = get_client().call("mail.groups.get_group", email=group_id)
    members = group.get("members") or []
    users = {
        username.lower(): user
        for username, user in (
            frappe.get_all(
                "User Settings",
                filters={"username": ("in", members)},
                fields=["username", "user"],
                as_list=True,
            )
            if members
            else ()
        )
    }
    return {
        **_group_row(group),
        "email_addresses": _email_addresses(
            group["email"], group.get("description"), group.get("aliases") or []
        ),
        "members": [{**_address_ref(m), "user": users.get(m.lower())} for m in members],
        "quota": _quota_usage(group),
    }


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def add_group(
    name: str,
    domain: str,
    description: str | None = None,
    members: list | None = None,
    quota_gb: float | None = None,
    disable_receiving: bool = False,
) -> str:
    """``disable_receiving`` makes a group whose address takes no mail: what is sent to it bounces
    back to the sender, while its members' own mail is not affected."""

    email = f"{name}@{domain}"
    check_admin_permission("add groups", email)
    if quota_gb not in (None, 0):
        frappe.throw(_("Group Mail storage is unlimited"))
    group = get_client().call(
        "mail.groups.create_group",
        email=email,
        description=description,
        members=_listify(members) or None,
        disable_receiving=bool(disable_receiving) or None,
    )
    if disable_receiving and not group.get("disable_receiving"):
        get_client().call("mail.groups.delete_group", email=group["email"])
        frappe.throw(_("Groups with receiving disabled are not supported yet."))
    return group["email"]


@frappe.whitelist(methods=["POST"])
def update_group(group_id: str, description: str | None = None, quota_gb: float | None = None) -> None:
    check_admin_permission("update groups", group_id)
    if quota_gb not in (None, 0):
        frappe.throw(_("Group Mail storage is unlimited"))
    changes = {}
    if description is not None:
        changes["description"] = description
    if changes:
        get_client().call("mail.groups.update_group", email=group_id, **changes)


@frappe.whitelist(methods=["POST"])
def set_group_receiving_enabled(group_id: str, enabled: bool) -> None:
    """Lets the group's address receive mail again, or stops it: mail addressed to it then bounces
    back to the sender."""

    enabled = bool(enabled)
    check_admin_permission(
        "enable receiving for groups" if enabled else "disable receiving for groups", group_id
    )
    _set_receiving_enabled("groups", group_id, enabled)


@frappe.whitelist(methods=["POST"])
def add_group_email(group_id: str, email: str, description: str | None = None) -> None:
    check_admin_permission("update groups", f"{group_id} ({email})")
    _add_alias("groups", group_id, email, description)


@frappe.whitelist(methods=["POST"])
def remove_group_email(group_id: str, email: str) -> None:
    check_admin_permission("update groups", f"{group_id} ({email})")
    _remove_alias("groups", group_id, email)


@frappe.whitelist(methods=["POST"])
def set_group_email_enabled(group_id: str, email: str, enabled: int) -> None:
    check_admin_permission("update groups", f"{group_id} ({email})")
    _set_alias_enabled("groups", group_id, email, bool(cint(enabled)))


@frappe.whitelist(methods=["POST"])
def add_group_members(group_id: str, account_ids: list) -> None:
    check_admin_permission("update groups", group_id)
    group = get_client().call("mail.groups.get_group", email=group_id)
    members = list(dict.fromkeys([*(group.get("members") or []), *_listify(account_ids)]))
    get_client().call("mail.groups.set_members", email=group_id, members=members)


@frappe.whitelist(methods=["POST"])
def remove_group_member(group_id: str, account_id: str) -> None:
    check_admin_permission("update groups", f"{group_id} ({account_id})")
    group = get_client().call("mail.groups.get_group", email=group_id)
    members = [m for m in group.get("members") or [] if m != account_id]
    get_client().call("mail.groups.set_members", email=group_id, members=members)


@frappe.whitelist(methods=["POST"])
def delete_groups(ids: list) -> None:
    check_admin_permission("delete groups", ids)
    for group_id in _listify(ids):
        get_client().call("mail.groups.delete_group", email=group_id)


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def convert_group_to_member(group_id: str, first_name: str, last_name: str | None = None) -> dict:
    """Replaces a group with a member's Mail account at the same addresses, created right away.

    The group's mail and its members' access are deleted with it. The member starts as a Member
    with a one-time temporary password, as add_member creates one without an invitation. The
    creation request is written first, so an address it refuses leaves the group as it was.
    """

    check_admin_permission("convert groups to Mail accounts", group_id)
    from suite.suite_core.storage import state

    first_name = (first_name or "").strip()
    if not first_name:
        frappe.throw(_("First name is required to create an account right away"))
    state(lock=True)
    group = get_client().call("mail.groups.get_group", email=group_id)
    if frappe.db.exists("Mail Account Request", {"account": group["email"], "is_verified": 0}):
        frappe.throw(
            _("This address has an existing creation request. Remove it before converting the group.")
        )
    account_request = frappe.new_doc("Mail Account Request")
    account_request.account = group["email"]
    account_request.aliases = "\n".join(alias["email"] for alias in group.get("aliases") or [])
    account_request.is_admin = 0
    account_request.send_invite = 0
    account_request.disable_receiving = cint(group.get("disable_receiving"))
    account_request.invited_by = frappe.session.user
    account_request.first_name = first_name
    account_request.last_name = last_name
    account_request.insert(ignore_permissions=True)
    get_client().call("mail.groups.delete_group", email=group["email"])
    return create_account_now(account_request, first_name, last_name, None, None)


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def convert_member_to_group(member_id: str, confirmation: str) -> dict:
    """Replaces a disabled member's Mail account with a group at the same addresses.

    The account goes as delete_members takes it: its mail is deleted and the Suite user stays.
    A group that cannot be created once the account is gone is an outcome, not an error: the
    deletion is kept, and the admin adds the group by hand.
    """

    check_admin_permission("convert Mail accounts to groups", member_id)
    from suite.mail import administer_account

    email = _require_member_account(member_id)
    account = get_client().call("mail.accounts.get_account", email=email)
    result = administer_account("delete", user=member_id, confirmation=confirmation)
    if not result["success"]:
        return result
    printed = len(frappe.local.message_log)
    try:
        get_client().call(
            "mail.groups.create_group",
            email=email,
            description=account.get("display_name"),
            aliases=account.get("aliases") or None,
            disable_receiving=bool(account.get("disable_receiving")) or None,
        )
    except Exception:
        log_mail_error(f"Group creation failed for {email}", frappe.get_traceback())
        del frappe.local.message_log[printed:]
        return {
            **result,
            "success": False,
            "error": _(
                "The Mail account was deleted, but the group could not be created. Add it from Groups."
            ),
        }
    return result


def _list_row(mailing_list: dict) -> dict:
    return {
        "id": mailing_list["email"],
        "name": mailing_list["email"].split("@", 1)[0],
        "email": mailing_list["email"],
        "description": mailing_list.get("description"),
        "recipient_count": cint(mailing_list.get("recipient_count")),
    }


@frappe.whitelist()
def get_mailing_lists(
    search: str | None = None, start: int = 0, page_length: int = DEFAULT_PAGE_LENGTH
) -> dict:
    check_admin_permission("view mailing lists")
    start, page_length = _paging(start, page_length)
    page = get_client().call(
        "mail.mailing_lists.list_mailing_lists", search=search, start=start, limit=page_length
    )
    return {"items": [_list_row(ml) for ml in page["items"]], "total": page["total"]}


@frappe.whitelist()
def get_mailing_list(list_id: str, start: int = 0, limit: int = 200, search: str | None = None) -> dict:
    """The list with one page of its recipients; large lists page through ``start``/``limit``."""

    check_admin_permission("view mailing lists")
    client = get_client()
    mailing_list = client.call("mail.mailing_lists.get_mailing_list", email=list_id)
    page = client.call(
        "mail.mailing_lists.list_recipients",
        email=list_id,
        start=max(cint(start), 0),
        limit=max(1, min(cint(limit) or 200, 1000)),
        search=search,
    )
    return {
        **_list_row(mailing_list),
        "email_addresses": _email_addresses(
            mailing_list["email"], mailing_list.get("description"), mailing_list.get("aliases") or []
        ),
        "recipients": [r["email"] for r in page["items"]],
        "recipient_rows": page["items"],
        "recipient_total": page["total"],
    }


@frappe.whitelist()
def get_mailing_list_recipients(
    list_id: str, search: str | None = None, start: int = 0, page_length: int = DEFAULT_PAGE_LENGTH
) -> dict:
    """One page of a list's recipients, searched and paged in Mailroom."""

    check_admin_permission("view mailing lists")
    start, page_length = _paging(start, page_length)
    page = get_client().call(
        "mail.mailing_lists.list_recipients",
        email=list_id,
        start=start,
        limit=page_length,
        search=(search or "").strip() or None,
    )
    return {
        "items": [{"email": r["email"], "enabled": bool(r.get("enabled", True))} for r in page["items"]],
        "total": page["total"],
    }


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def add_mailing_list(
    name: str, domain: str, recipients: list | None = None, description: str | None = None
) -> str:
    email = f"{name}@{domain}"
    check_admin_permission("add mailing lists", email)
    mailing_list = get_client().call(
        "mail.mailing_lists.create_mailing_list",
        email=email,
        description=description,
        recipients=_listify(recipients) or None,
    )
    return mailing_list["email"]


@frappe.whitelist(methods=["POST"])
def update_mailing_list(list_id: str, description: str | None = None) -> None:
    check_admin_permission("update mailing lists", list_id)
    if description is not None:
        get_client().call("mail.mailing_lists.update_mailing_list", email=list_id, description=description)


@frappe.whitelist(methods=["POST"])
def add_mailing_list_email(list_id: str, email: str, description: str | None = None) -> None:
    check_admin_permission("update mailing lists", f"{list_id} ({email})")
    _add_alias("mailing_lists", list_id, email, description)


@frappe.whitelist(methods=["POST"])
def remove_mailing_list_email(list_id: str, email: str) -> None:
    check_admin_permission("update mailing lists", f"{list_id} ({email})")
    _remove_alias("mailing_lists", list_id, email)


@frappe.whitelist(methods=["POST"])
def set_mailing_list_email_enabled(list_id: str, email: str, enabled: int) -> None:
    check_admin_permission("update mailing lists", f"{list_id} ({email})")
    _set_alias_enabled("mailing_lists", list_id, email, bool(cint(enabled)))


@frappe.whitelist(methods=["POST"])
def add_mailing_list_recipients(list_id: str, recipients: list) -> None:
    check_admin_permission("update mailing lists", list_id)
    emails = [e.strip() for e in _listify(recipients) if e and str(e).strip()]
    if emails:
        get_client().call("mail.mailing_lists.add_recipients", email=list_id, recipients=emails)


@frappe.whitelist(methods=["POST"])
def remove_mailing_list_recipient(list_id: str, email: str) -> None:
    check_admin_permission("update mailing lists", f"{list_id} ({email})")
    get_client().call(
        "mail.mailing_lists.remove_recipients", email=list_id, recipients=[(email or "").strip()]
    )


@frappe.whitelist(methods=["POST"])
def delete_mailing_lists(ids: list) -> None:
    check_admin_permission("delete mailing lists", ids)
    for list_id in _listify(ids):
        get_client().call("mail.mailing_lists.delete_mailing_list", email=list_id)


@frappe.whitelist()
def get_overview() -> dict:
    """Counts for the dashboard landing page.

    The member figures are local; the directory counts come from Mailroom and the customer's
    details from Suite Cloud. Each degrades to ``None`` on its own, so one unreachable subsystem
    doesn't blank the whole page.
    """

    check_admin_permission("view overview")

    overview: dict = {
        "members": None,
        "pending_invites": None,
        "domains": None,
        "groups": None,
        "mailing_lists": None,
        "limits": None,
    }

    with suppress(Exception):
        disabled = _disabled_accounts()
        overview["disabled_accounts"] = disabled
        overview["members"] = {"total": _member_count(), "disabled": len(disabled)}

    with suppress(Exception):
        invites = _invite_counts()
        overview["invites"] = invites
        overview["pending_invites"] = invites["pending"]

    mail: dict = {}
    with suppress(Exception):
        mail = get_client().call("tenant.ping")
        usage = mail.get("usage") or {}
        overview["domains"] = usage.get("domains")
        overview["groups"] = usage.get("groups")
        overview["mailing_lists"] = usage.get("mailing_lists")

    customer: dict = {}
    with suppress(Exception):
        customer = suite_cloud.get_client().call("tenant.ping")

    if mail or customer:
        overview |= _site_overview(customer, mail)

    with suppress(Exception):
        overview["domains_needing_attention"] = [
            {"name": row["name"], "status": row["status"], "last_verified_at": row["last_verified_at"]}
            for row in (_domain_row(d) for d in get_site_domains())
            if row["status"] != "Active"
        ]

    with suppress(Exception):
        overview["recent_accounts"] = _recent_accounts(RECENT_ACCOUNTS)

    with suppress(Exception):
        settings = frappe.get_cached_doc("Suite Settings")
        overview["workspace"] = {"name": settings.workspace_name, "logo": settings.workspace_logo}

    return overview


def _site_overview(customer: dict, mail: dict) -> dict:
    """Suite Cloud's storage allowance covers Drive as well as Mail, so it is not Mailroom's limit."""

    max_gb = (customer.get("limits") or {}).get("max_disk_gb")
    limits = {k: v for k, v in (mail.get("limits") or {}).items() if k != "max_disk_gb"}
    if max_gb is not None:
        limits["max_disk_gb"] = max_gb
    return {
        "limits": limits,
        "storage": {
            "used_bytes": _bytes_or_none((mail.get("usage") or {}).get("used_disk_bytes")),
            "max_gb": max_gb,
        },
        "site": {
            **{field: customer.get(field) for field in ("tenant", "title", "status", "contact_email")},
            **{field: mail.get(field) for field in ("cluster", "mail_hostname", "jmap_url")},
        },
    }


RECENT_ACCOUNTS = 6


def _member_count() -> int:
    USER = frappe.qb.DocType("User")
    USER_SETTINGS = frappe.qb.DocType("User Settings")
    return (
        frappe.qb.from_(USER)
        .join(USER_SETTINGS)
        .on(USER.name == USER_SETTINGS.user)
        .select(Count("*"))
        .where(IfNull(USER_SETTINGS.username, "") != "")
    ).run()[0][0]


def _invite_counts() -> dict:
    now = frappe.utils.now()
    soon = frappe.utils.add_to_date(now, hours=24)
    open_filters = {"is_verified": 0, "expires_at": [">", now]}
    return {
        "pending": frappe.db.count("Mail Account Request", open_filters),
        "expiring_soon": frappe.db.count(
            "Mail Account Request", {"is_verified": 0, "expires_at": ["between", [now, soon]]}
        ),
        "expired": frappe.db.count("Mail Account Request", {"is_verified": 0, "expires_at": ["<=", now]}),
    }


def _disabled_accounts() -> list[dict]:
    """Members with a mailbox who cannot sign in, by address, for the overview's attention list."""

    USER = frappe.qb.DocType("User")
    USER_SETTINGS = frappe.qb.DocType("User Settings")
    rows = (
        frappe.qb.from_(USER)
        .join(USER_SETTINGS)
        .on(USER.name == USER_SETTINGS.user)
        .select(USER.name, USER.email, USER.full_name)
        .where((IfNull(USER_SETTINGS.username, "") != "") & (USER.enabled == 0))
        .orderby(USER.name, order=Order.asc)
    ).run(as_dict=True)
    for row in rows:
        row["full_name"] = _display_name(row)
    return rows


def _display_name(user: dict) -> str:
    """A member's full name, else their email, else their user ID."""
    return user.get("full_name") or user.get("email") or user["name"]


def _recent_accounts(limit: int) -> list[dict]:
    """The newest members with a mailbox, as the accounts list shows them."""

    USER = frappe.qb.DocType("User")
    USER_SETTINGS = frappe.qb.DocType("User Settings")
    rows = (
        frappe.qb.from_(USER)
        .join(USER_SETTINGS)
        .on(USER.name == USER_SETTINGS.user)
        .select(USER.name, USER.email, USER.full_name, USER.user_image, USER.enabled, USER.creation)
        .where(IfNull(USER_SETTINGS.username, "") != "")
        .orderby(USER.creation, order=Order.desc)
        .limit(limit)
    ).run(as_dict=True)
    for row in rows:
        row["full_name"] = _display_name(row)
        row["user_image"] = row.get("user_image") or get_avatar_url(row["email"])
        row["enabled"] = bool(row["enabled"])
        row["joined_on"] = to_utc_z(row.pop("creation"))
    return rows
