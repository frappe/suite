"""Audit logging and security notifications without disclosing secrets."""

from __future__ import annotations

from datetime import UTC, datetime

import frappe
from frappe import _
from frappe.utils import format_datetime, get_system_timezone, get_url
from frappe.utils.data import convert_utc_to_timezone

from suite.suite_core import audit
from suite.suite_core.suite_email import SUITE_MARK


def record_event(action: str, target: str | None, outcome: str) -> None:
    """Write a structured security audit entry without secrets, codes, or tokens."""
    audit.record(f"security.{action}", target, outcome)


def notify_method_added(user: str, method_label: str) -> None:
    _notify(
        user,
        heading=_("New sign-in method added"),
        description=_("You can now use it to confirm it's you when you sign in."),
        if_not_you=_(
            "Open Settings → Security, remove this method and change your password. Then tell your admin."
        ),
        method=method_label,
    )


def notify_method_removed(user: str, method_label: str) -> None:
    _notify(
        user,
        heading=_("Sign-in method removed"),
        description=_("It can no longer be used to sign in to your account."),
        if_not_you=_("Change your password and tell your admin right away."),
        method=method_label,
    )


def notify_mfa_disabled(user: str) -> None:
    _notify(
        user,
        heading=_("Two-factor authentication turned off"),
        description=_("Your passkeys, authenticator app and recovery codes no longer work."),
        if_not_you=_("Change your password and tell your admin right away."),
    )


def notify_recovery_code_used(user: str, remaining: int) -> None:
    _notify(
        user,
        heading=_("Recovery code used"),
        description=_("It worked once and is now gone. You have {0} left.").format(remaining),
        if_not_you=_("Change your password and tell your admin right away."),
    )


def notify_recovery_codes_regenerated(user: str) -> None:
    _notify(
        user,
        heading=_("New recovery codes created"),
        description=_("Your earlier recovery codes no longer work. Keep the new ones somewhere safe."),
        if_not_you=_("Change your password and tell your admin right away."),
    )


def notify_admin_reset(user: str) -> None:
    _notify(
        user,
        heading=_("An admin reset your two-factor authentication"),
        description=_("You were signed out everywhere. Sign in as usual, then set it up again."),
        if_not_you=_("Tell your admin right away."),
    )


def notify_password_changed(user: str) -> None:
    _notify(
        user,
        heading=_("Your password was changed"),
        description=_("Use your new password the next time you sign in."),
        if_not_you=_("Tell your admin right away."),
    )


def notify_backup_email_changed(user: str, old_email: str) -> None:
    _notify(
        user,
        heading=_("Your backup email was changed"),
        description=_(
            "The backup email address for your Suite account was changed. Password reset links and security notices will now go to the new address."
        ),
        if_not_you=_("If you did not make this change, tell your admin right away and change your password."),
        recipient=old_email,
    )


def _notify(
    user: str,
    *,
    heading: str,
    description: str,
    if_not_you: str,
    method: str | None = None,
    recipient: str | None = None,
) -> None:
    """Send a best-effort security notice to the account owner."""
    if not user or user in ("Guest", "Administrator"):
        return
    account = frappe.db.get_value("User", user, ["email", "time_zone"], as_dict=True)
    if not account:
        return
    address = recipient or account.email
    if not address:
        return
    try:
        settings = frappe.get_cached_doc("Suite Settings")
        workspace = settings.workspace_name or ""
        details = [(_("Account"), account.email or user), (_("When"), _now_in(account.time_zone))]
        if method:
            details.insert(0, (_("Method"), method))
        frappe.sendmail(
            recipients=[address],
            subject=f"{heading} · {workspace or _('Suite')}",
            template="security_notice",
            args={
                "workspace_name": workspace,
                "logo_embed": settings.workspace_logo or SUITE_MARK,
                "heading": heading,
                "description": description,
                "details": details,
                "button": _("Open Suite"),
                "link": get_url("/home"),
                "if_not_you": if_not_you,
                "footer": _("Sent by Suite to help keep your account safe."),
            },
            delayed=True,
        )
    except Exception:
        pass


def _now_in(time_zone: str | None) -> str:
    zone = time_zone or get_system_timezone()
    moment = convert_utc_to_timezone(datetime.now(UTC), zone)
    return f"{format_datetime(moment, 'd MMM yyyy, h:mm a')} ({zone})"
