"""Audit logging and security notifications without disclosing secrets."""

from __future__ import annotations

import frappe
from frappe import _

from suite.suite_core import audit


def record_event(action: str, target: str | None, outcome: str) -> None:
    """Write a structured security audit entry without secrets, codes, or tokens."""
    audit.record(f"security.{action}", target, outcome)


def notify_user(user: str, subject: str, message: str) -> None:
    """Send a best-effort security notice to the account owner."""
    if not user or user in ("Guest", "Administrator"):
        return
    email = frappe.db.get_value("User", user, "email")
    if not email:
        return
    try:
        frappe.sendmail(
            recipients=[email],
            subject=subject,
            message=message,
            delayed=True,
        )
    except Exception:
        pass


def notify_method_added(user: str, method_label: str) -> None:
    notify_user(
        user,
        _("New sign-in method added to your Suite account"),
        _(
            "A new sign-in method ({0}) was added to your account. "
            "If you did not make this change, sign out other sessions and contact your administrator."
        ).format(method_label),
    )


def notify_method_removed(user: str, method_label: str) -> None:
    notify_user(
        user,
        _("Sign-in method removed from your Suite account"),
        _(
            "A sign-in method ({0}) was removed from your account. "
            "If you did not make this change, contact your administrator immediately."
        ).format(method_label),
    )


def notify_recovery_code_used(user: str, remaining: int) -> None:
    notify_user(
        user,
        _("A recovery code was used on your Suite account"),
        _(
            "A recovery code was used to sign in to your account ({0} remaining). "
            "If this was not you, change your password and contact your administrator immediately."
        ).format(remaining),
    )


def notify_recovery_codes_regenerated(user: str) -> None:
    notify_user(
        user,
        _("New recovery codes generated for your Suite account"),
        _(
            "A new set of recovery codes was generated for your account. "
            "All previous recovery codes are now invalid."
        ),
    )


def notify_admin_reset(user: str) -> None:
    notify_user(
        user,
        _("Your two-factor authentication was reset by an administrator"),
        _(
            "An administrator reset the two-factor authentication methods on your account. "
            "All active sessions were signed out. Sign in with your password to set it up again."
        ),
    )


def notify_password_changed(user: str) -> None:
    notify_user(
        user,
        _("Your Suite password was changed"),
        _(
            "The password for your Suite account was changed. "
            "If you did not make this change, contact your administrator immediately."
        ),
    )
