"""An Admin's reset of someone's sign-in methods, and what happens to them as users come and go."""

from __future__ import annotations

import frappe
from frappe import _
from frappe.model.rename_doc import rename_doc

from suite.suite_core.administration import require_admin, revoke_api_access
from suite.suite_core.security import (
    challenges,
    notifications,
    policy,
    recovery_codes,
    sessions,
    totp,
    webauthn,
)
from suite.suite_core.security.errors import SecurityError
from suite.utils.user import is_outranked_by


def admin_reset_user(actor: str, target_user: str) -> None:
    """Remove a locked-out user's sign-in methods. Their password signs them in to set up new ones.

    Sessions go last: deleting one commits, and by then nothing else may still be open.
    """
    require_admin()
    challenges.require_fresh_proof(actor)

    user = frappe.db.get_value("User", {"name": (target_user or "").strip()}, "name")
    if not user:
        raise frappe.DoesNotExistError(_("User not found."))
    if user == actor:
        frappe.throw(
            _("Ask another administrator to reset your own two-factor authentication."), SecurityError
        )
    if user in ("Guest", "Administrator"):
        frappe.throw(_("This account cannot be reset here."), SecurityError)
    if is_outranked_by(actor, user):
        frappe.throw(
            _("A business Admin cannot reset a technical manager's sign-in methods."), frappe.PermissionError
        )

    policy.lock_account(user)
    revoke_api_access(user)
    webauthn.clear(user)
    recovery_codes.clear_codes(user)
    totp.clear(user)
    challenges.revoke_user_challenges(user)
    sessions.revoke_all_sessions(user)

    notifications.record_event("admin_reset", user, "ok")
    notifications.notify_admin_reset(user)


def delete_user_security_data(user: str) -> None:
    """Delete all passkeys, TOTP secrets, recovery codes, and sessions when a User is deleted."""
    if not user or user in ("Guest", "Administrator"):
        return
    sessions.revoke_all_sessions(user)
    challenges.revoke_user_challenges(user)
    webauthn.clear(user)
    if frappe.db.exists("Suite Security Factor", user):
        frappe.delete_doc("Suite Security Factor", user, ignore_permissions=True, force=True)


def before_user_rename(old: str, new: str, *, merge: bool) -> None:
    """Frappe is about to point both people's records at one user. In a merge, the methods of the account
    that goes away must not open the one that stays."""
    challenges.revoke_user_challenges(old)
    if merge:
        webauthn.clear(old)
        frappe.delete_doc(
            "Suite Security Factor", old, ignore_permissions=True, force=True, ignore_missing=True
        )


def after_user_rename(old: str, new: str) -> None:
    """The record is named after its user: left behind, it would leave them without a second factor."""
    if frappe.db.exists("Suite Security Factor", old):
        rename_doc("Suite Security Factor", old, new, force=True, ignore_permissions=True, show_alert=False)
