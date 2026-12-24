"""Audited administrator recovery reset and out-of-band recovery flow."""

from __future__ import annotations

import hashlib
import hmac
import secrets
from datetime import timedelta
from typing import NoReturn, TypedDict

import frappe
from frappe import _
from frappe.utils import cint, get_datetime, now_datetime
from frappe.utils.password import set_encrypted_password

from suite.suite_core.administration import require_admin, revoke_api_access
from suite.suite_core.security import (
    challenges,
    notifications,
    passwords,
    policy,
    recovery_codes,
    sessions,
)
from suite.suite_core.security.errors import SecurityError
from suite.utils.user import is_outranked_by

ADMIN_RECOVERY_TTL_HOURS = 24


class AdminResetResult(TypedDict):
    user: str
    recovery_token: str
    expires_at: str


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.strip().encode("utf-8")).hexdigest()


def admin_reset_user(actor: str, target_user: str, reason: str) -> AdminResetResult:
    """Reset a locked user's factors with Admin fresh proof, reason, and single-use token.

    Sessions go last: deleting one commits, and by then the account must already be restricted.
    """
    require_admin()
    challenges.require_fresh_proof(actor)

    cleaned_user = frappe.db.get_value("User", {"name": (target_user or "").strip()}, "name")
    cleaned_reason = (reason or "").strip()
    if not cleaned_user:
        raise frappe.DoesNotExistError(_("User not found."))
    if cleaned_user == actor:
        frappe.throw(
            _("Ask another administrator to reset your own two-factor authentication."), SecurityError
        )
    if cleaned_user in ("Guest", "Administrator"):
        frappe.throw(_("This account cannot be reset here."), SecurityError)
    if is_outranked_by(actor, cleaned_user):
        frappe.throw(
            _("A business Admin cannot reset a technical manager's sign-in methods."), frappe.PermissionError
        )
    if len(cleaned_reason) < 5:
        frappe.throw(_("Record a brief reason for this recovery reset."), SecurityError)

    policy.lock_account(cleaned_user)
    revoke_api_access(cleaned_user)

    for cred_name in frappe.db.get_values(
        "Suite Security Credential", {"user": cleaned_user}, "name", for_update=True, pluck=True
    ):
        frappe.delete_doc("Suite Security Credential", cred_name, ignore_permissions=True, force=True)

    recovery_codes.clear_codes(cleaned_user)
    policy.clear_frappe_legacy_2fa(cleaned_user)

    token = secrets.token_urlsafe(24)
    expires_at = now_datetime() + timedelta(hours=ADMIN_RECOVERY_TTL_HOURS)

    if not frappe.db.exists("Suite Security Factor", cleaned_user):
        doc = frappe.get_doc({"doctype": "Suite Security Factor", "user": cleaned_user})
        doc.insert(ignore_permissions=True)

    set_encrypted_password("Suite Security Factor", cleaned_user, "", fieldname="totp_secret")
    frappe.db.set_value(
        "Suite Security Factor",
        cleaned_user,
        {
            "totp_confirmed": 0,
            "totp_confirmed_at": None,
            "totp_last_used_step": 0,
            "admin_recovery_required": 1,
            "admin_recovery_token_hash": _hash_token(token),
            "admin_recovery_expires_at": expires_at,
            "admin_recovery_reason": cleaned_reason,
            "admin_recovery_by": actor,
        },
    )

    challenges.revoke_user_challenges(cleaned_user)
    sessions.revoke_all_sessions(cleaned_user)

    notifications.record_event("admin_recovery_reset", cleaned_user, "ok")
    notifications.notify_admin_reset(cleaned_user)
    return {
        "user": cleaned_user,
        "recovery_token": token,
        "expires_at": expires_at.isoformat(),
    }


def start_admin_recovery(usr: str, pwd: str, recovery_token: str) -> dict:
    """Authenticate a user with password + single-use Admin recovery token into restricted setup.

    A wrong password, a wrong token and an account that is not being recovered all look the same, so
    this cannot be used to test passwords. Only the right token learns why it does not work.
    """
    from suite.composition.access import require_site_not_suspended, resolve_login_user
    from suite.suite_core.account_state import require_temporary_valid

    client_ip = challenges.client_ip()
    challenges.count_attempt("login_ip", client_ip, limit=30)
    identifier = (usr or "").strip()
    if not identifier or not pwd or not (recovery_token or "").strip():
        _refuse_recovery(identifier, "incomplete")

    resolved = resolve_login_user(identifier)
    attempts = resolved or identifier
    challenges.count_attempt("admin_recovery", attempts)
    try:
        canonical, _is_local = passwords.verify_sign_in(resolved, identifier, pwd)
    except frappe.AuthenticationError:
        _refuse_recovery(attempts, "bad_password")

    row = frappe.db.get_value(
        "Suite Security Factor",
        canonical,
        ["admin_recovery_required", "admin_recovery_token_hash", "admin_recovery_expires_at"],
        as_dict=True,
        for_update=True,
    )
    if (
        not row
        or not cint(row.admin_recovery_required)
        or not row.admin_recovery_token_hash
        or not row.admin_recovery_expires_at
    ):
        _refuse_recovery(canonical, "not_authorized")
    if not hmac.compare_digest(_hash_token(recovery_token), str(row.admin_recovery_token_hash)):
        _refuse_recovery(canonical, "bad_token")

    challenges.forgive_attempt("login_ip", client_ip)
    if now_datetime() >= get_datetime(row.admin_recovery_expires_at):
        notifications.record_event("admin_recovery_start", canonical, "expired")
        frappe.throw(
            _("This recovery authorization has expired. Ask an administrator for a new one."),
            frappe.AuthenticationError,
        )
    if not cint(frappe.db.get_value("User", canonical, "enabled")):
        frappe.throw(_("This account is disabled."), frappe.AuthenticationError)
    require_site_not_suspended()
    require_temporary_valid(canonical)

    frappe.db.set_value(
        "Suite Security Factor",
        canonical,
        {"admin_recovery_token_hash": ""},
    )

    challenges.clear_rate_limit("admin_recovery", attempts)
    frappe.flags.suite_mfa_verified = True
    try:
        frappe.local.login_manager.login_as(canonical)
    finally:
        frappe.flags.suite_mfa_verified = False

    challenges.grant_fresh_proof(canonical, method="admin_recovery")
    notifications.record_event("admin_recovery_start", canonical, "ok")
    return {
        "status": "authenticated",
        "redirect_to": "/suite/security-setup",
        "enrollment_required": True,
        "grace_deadline": None,
        "recovery_codes_remaining": 0,
    }


def _refuse_recovery(user: str, reason: str) -> NoReturn:
    notifications.record_event("admin_recovery_start", user, reason)
    frappe.throw(
        _("These recovery details are not right. Check your password and recovery link."),
        frappe.AuthenticationError,
    )


def delete_user_security_data(user: str) -> None:
    """Delete all passkeys, TOTP secrets, recovery codes, and sessions when a User is deleted."""
    if not user or user in ("Guest", "Administrator"):
        return
    sessions.revoke_all_sessions(user)
    challenges.revoke_user_challenges(user)
    for cred_name in frappe.get_all("Suite Security Credential", filters={"user": user}, pluck="name"):
        frappe.delete_doc("Suite Security Credential", cred_name, ignore_permissions=True, force=True)
    if frappe.db.exists("Suite Security Factor", user):
        frappe.delete_doc("Suite Security Factor", user, ignore_permissions=True, force=True)
    policy.clear_frappe_legacy_2fa(user)


def before_user_rename(old: str, new: str, *, merge: bool) -> None:
    """Frappe is about to point both people's records at one user, who can have only one of these."""
    challenges.revoke_user_challenges(old)
    if not merge:
        policy.move_frappe_legacy_2fa(old, new)
    elif frappe.db.exists("Suite Security Factor", new):
        frappe.delete_doc(
            "Suite Security Factor", old, ignore_permissions=True, force=True, ignore_missing=True
        )


def after_user_rename(old: str, new: str) -> None:
    """The record is named after its user: left behind, it would leave them without a second factor."""
    if frappe.db.exists("Suite Security Factor", old):
        frappe.rename_doc("Suite Security Factor", old, new, force=True, show_alert=False)
