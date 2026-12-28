from typing import Any

import frappe
from frappe import _
from frappe.core.doctype.user.user import _get_user_for_update_password
from frappe.core.doctype.user.user import update_password as update_frappe_password
from frappe.model.document import Document
from frappe.rate_limiter import rate_limit
from frappe.utils import cint
from frappe.utils.data import sha256_hash

from suite.mail import mailroom
from suite.mail.directory import delete_account as delete_mail_account
from suite.mail.directory import set_account_enabled
from suite.mail.utils.user import is_jmap_configured
from suite.utils import execute_with_logging


def create_user_settings(doc: Document, method: str | None = None) -> None:
    """Create User Settings for the new user if not already present."""

    if not frappe.db.exists("User Settings", {"user": doc.name}):
        settings = frappe.new_doc("User Settings")
        settings.user = doc.name
        settings.insert(ignore_permissions=True, ignore_mandatory=True)


def delete_user_accounts(doc: Document, method: str | None = None) -> None:
    """Delete User Accounts when the user is deleted."""

    for account in frappe.db.get_all("User Account", filters={"user": doc.name}, pluck="name"):
        frappe.delete_doc("User Account", account, ignore_permissions=True, delete_permanently=True)


def delete_provider_imports(doc: Document, method: str | None = None) -> None:
    """Delete the user's provider imports, with what each holds, when the user is deleted."""

    from suite.mail import provider_import

    provider_import.forget_user(doc.name)


def delete_account_exports(doc: Document, method: str | None = None) -> None:
    """Delete the user's account exports, with their zips, when the user is deleted."""

    from suite.mail import account_export

    account_export.forget_user(doc.name)


def delete_user_settings(doc: Document, method: str | None = None) -> None:
    """Delete User Settings when the user is deleted."""

    for settings in frappe.db.get_all("User Settings", filters={"user": doc.name}, pluck="name"):
        frappe.delete_doc("User Settings", settings, ignore_permissions=True, delete_permanently=True)


def _apply_new_password_proof(user: str) -> None:
    """Let a non-enrolled user's recent password check count for follow-up settings."""

    from suite.suite_core import security
    from suite.suite_core.security import challenges

    if user and frappe.session.user == user and not security.is_enrolled(user):
        challenges.grant_fresh_proof(user, method="password")


@frappe.whitelist(allow_guest=True, methods=["POST"])
@rate_limit(limit=10, seconds=600, user_based=True)
def update_password(
    new_password: str, logout_all_sessions: int = 0, key: str | None = None, old_password: str | None = None
) -> Any:
    """Frappe's update_password, except that the user's own password ends a temporary one.

    Frappe signs the user in again after a change. An enrolled user has just proven their second
    factor by then, so that sign-in counts as verified.

    The new password stays in Suite: the mail server never takes it."""

    try:
        from frappe.utils.password import MAX_PASSWORD_SIZE
    except ImportError:
        from frappe.auth import MAX_PASSWORD_SIZE

    if len(new_password) > MAX_PASSWORD_SIZE:
        frappe.throw(_("Password size exceeded the maximum allowed size."))

    from suite.suite_core import security
    from suite.suite_core.account_state import read
    from suite.suite_core.security import notifications

    user = (
        frappe.db.get_value("User", {"reset_password_key": sha256_hash(key)}) if key else frappe.session.user
    )
    if user and read(user).get("must_change_password"):
        return _replace_temporary_password(user, new_password, key, old_password, logout_all_sessions)

    if user and key and security.is_enrolled(user):
        return _reset_password_without_login(user, new_password, key, logout_all_sessions)

    if not key and user and user != "Guest" and security.is_enrolled(user):
        security.require_fresh_proof(user)
        frappe.flags.suite_mfa_verified = True
    try:
        if not key and user and user != "Guest":
            _check_current_password(user, old_password)
        result = update_frappe_password(
            new_password=new_password,
            logout_all_sessions=logout_all_sessions,
            key=key,
            old_password=old_password,
        )
    finally:
        frappe.flags.suite_mfa_verified = False
    if user and user != "Guest" and frappe.local.response.get("http_status_code") != 410:
        _apply_new_password_proof(user)
        notifications.notify_password_changed(user)
    return result


def _check_current_password(user: str, old_password: str | None) -> None:
    """Refuse a wrong one without Frappe's AuthenticationError, which ends the session."""
    from suite.suite_core.security.errors import SecurityError

    try:
        frappe.local.login_manager.check_password(user, old_password or "")
    except frappe.AuthenticationError:
        frappe.throw(_("Incorrect password."), SecurityError)


def _reset_password_without_login(
    user: str, new_password: str, key: str, logout_all_sessions: int = 0
) -> str:
    """Apply a password reset for an MFA-enrolled user without auto-signing them in."""
    from frappe.core.doctype.user.user import handle_password_test_fail, test_password_strength
    from frappe.utils import today
    from frappe.utils.password import is_password_reused
    from frappe.utils.password import update_password as set_local_password

    from suite.suite_core.security import notifications

    result = _get_user_for_update_password(key, None)
    if result.get("message"):
        frappe.local.response.http_status_code = 410
        return result.message
    feedback = test_password_strength(new_password).get("feedback")
    if feedback and not feedback.get("password_policy_validation_passed", False):
        handle_password_test_fail(feedback)
    if is_password_reused(user, new_password):
        frappe.throw(
            _("New password cannot be the same as your current password. Please choose a different password.")
        )
    frappe.get_doc("User", user).validate_reset_password()
    logout = cint(logout_all_sessions) or cint(frappe.get_system_settings("logout_on_password_reset"))
    set_local_password(user, new_password, logout_all_sessions=bool(logout))
    frappe.db.set_value("User", user, {"reset_password_key": "", "last_password_reset_date": today()})
    notifications.record_event("password_reset", user, "ok")
    notifications.notify_password_changed(user)
    return "/login"


def _replace_temporary_password(
    user: str,
    new_password: str,
    key: str | None,
    old_password: str | None,
    logout_all_sessions: int = 0,
) -> Any:
    """The user's own password ends the temporary one. With a mail directory, the Mail account is
    unlocked last."""

    from frappe.core.doctype.user.user import handle_password_test_fail, test_password_strength
    from frappe.utils import today
    from frappe.utils.password import check_password
    from frappe.utils.password import update_password as set_local_password

    from suite.suite_core import security
    from suite.suite_core.security import notifications

    if not key and security.is_enrolled(user):
        security.require_fresh_proof(user)
    if not key and user != "Guest":
        _check_current_password(user, old_password)
    result = _get_user_for_update_password(key, old_password)
    if result.get("message"):
        frappe.local.response.http_status_code = 410
        return result.message
    try:
        unchanged = check_password(user, new_password) == user
    except frappe.AuthenticationError:
        unchanged = False
    if unchanged:
        frappe.throw(_("Choose a password different from your temporary password"))
    feedback = test_password_strength(new_password).get("feedback")
    if feedback and not feedback.get("password_policy_validation_passed", False):
        handle_password_test_fail(feedback)
    logout = cint(logout_all_sessions) or cint(frappe.get_system_settings("logout_on_password_reset"))
    set_local_password(user, new_password, logout_all_sessions=False)
    frappe.db.set_value("User", user, {"reset_password_key": "", "last_password_reset_date": today()})
    if mailroom.is_configured():
        from suite.mail.account_lifecycle import complete_password_change

        complete_password_change(user, allow_expired=bool(key))
    else:
        from suite.suite_core.account_state import end_temporary_password

        end_temporary_password(user, allow_expired=bool(key))
    if logout:
        from frappe.sessions import clear_sessions

        clear_sessions(user, keep_current=frappe.session.user == user, force=True)
    notifications.notify_password_changed(user)
    if frappe.session.user == "Guest":
        if security.is_enrolled(user) or security.requires_frappe_2fa(user):
            return "/login"
        frappe.local.login_manager.login_as(user)
    _apply_new_password_proof(user)
    return "/home"


def delete_push_subscriptions_on_disable(doc: Document, method: str | None = None) -> None:
    """Delete this site's push subscriptions on the mail server when the user is disabled.

    Only the subscriptions wearing the site's device client id go; the user's custom ones stay.
    Ordered ahead of apply_disabled_account_role: that role may revoke the account's access on
    Stalwart, after which the JMAP delete would be refused.
    """

    if doc.flags.in_insert or doc.enabled or not doc.has_value_changed("enabled"):
        return
    if not is_jmap_configured(doc.name):
        return

    from suite.mail.doctype.push_subscription.push_subscription import delete_site_push_subscriptions

    user = doc.name
    execute_with_logging(
        lambda: delete_site_push_subscriptions(user),
        title="Failed to delete push subscriptions on mail server",
        with_context=False,
        module="Mail",
    )


def clear_sessions_on_disable(doc: Document, method: str | None = None) -> None:
    """Log the user out everywhere when they are disabled.

    Clears both the user's Frappe sessions and their cached JMAP session so a disabled user
    loses access immediately instead of continuing on an existing session until it expires.
    """

    if doc.flags.in_insert or doc.enabled or not doc.has_value_changed("enabled"):
        return

    from frappe.sessions import clear_sessions

    from suite.mail.jmap import clear_jmap_session

    clear_sessions(user=doc.name, force=True)
    clear_jmap_session(doc.name)


def apply_disabled_account_role(doc: Document, method: str | None = None) -> None:
    """Locks the user's mail account when the user is disabled.

    Mailroom swaps the account onto its locked role: it keeps receiving mail but can no
    longer log in, send or read.
    """

    if (
        doc.flags.in_insert
        or doc.enabled
        or not doc.has_value_changed("enabled")
        or not mailroom.is_configured()
        or not is_jmap_configured(doc.name)
    ):
        return

    set_account_enabled(doc.name, False)


def remove_disabled_account_role(doc: Document, method: str | None = None) -> None:
    """Unlocks the user's mail account when the user is re-enabled."""

    if (
        doc.flags.in_insert
        or not doc.enabled
        or not doc.has_value_changed("enabled")
        or not mailroom.is_configured()
        or not is_jmap_configured(doc.name)
    ):
        return

    set_account_enabled(doc.name, True)


def delete_account(doc: Document, method: str | None = None) -> None:
    if not mailroom.is_configured() or not is_jmap_configured(doc.name):
        return

    user = doc.name
    execute_with_logging(
        lambda: delete_mail_account(user),
        title="Failed to delete the mail account",
        with_context=False,
        module="Mail",
    )

    from suite.mail.jmap import clear_jmap_session

    clear_jmap_session(user)


def sync_identity_names(doc: Document, method: str | None = None) -> None:
    """Queues renaming the user's own mail and calendar identities after their full name changes."""

    if doc.flags.in_insert or not doc.has_value_changed("full_name") or not is_jmap_configured(doc.name):
        return

    before = doc.get_doc_before_save()
    frappe.enqueue(
        "suite.mail.events.rename_own_identities",
        user=doc.name,
        old_name=before.full_name if before else None,
        new_name=doc.full_name,
        enqueue_after_commit=True,
    )


def rename_own_identities(user: str, old_name: str | None, new_name: str) -> None:
    """Renames the identities on the user's own address that still carry their old name.

    A display name the user chose themselves, or another address's identity, is left alone.
    """

    previous_user = frappe.session.user
    frappe.set_user(user)
    try:
        _rename_identities(user, old_name, new_name)
    finally:
        frappe.set_user(previous_user)


def _rename_identities(user: str, old_name: str | None, new_name: str) -> None:
    from suite.mail.doctype.identity.identity import update_identity
    from suite.mail.doctype.participant_identity.participant_identity import update_participant_identity
    from suite.mail.doctype.user_account.user_account import get_user_jmap_accounts
    from suite.mail.jmap import (
        get_cached_identities,
        get_cached_participant_identities,
        invalidate_jmap_identities_cache,
    )

    email = (frappe.db.get_value("User", user, "email") or user).lower()
    old_name = old_name or ""

    for account in get_user_jmap_accounts(user):
        invalidate_jmap_identities_cache(account)
        for identity in get_cached_identities(account):
            if identity["email"].lower() == email and (identity.get("name") or "") == old_name:
                update_identity(
                    account,
                    identity["id"],
                    new_name,
                    identity.get("replyTo"),
                    identity.get("bcc"),
                    identity.get("textSignature"),
                    identity.get("htmlSignature"),
                )
        for identity in get_cached_participant_identities(account):
            address = identity["calendarAddress"].removeprefix("mailto:")
            if address.lower() == email and (identity.get("name") or "") == old_name:
                update_participant_identity(account, identity["id"], new_name, address)
        invalidate_jmap_identities_cache(account)
