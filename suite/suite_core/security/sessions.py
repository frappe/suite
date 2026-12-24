"""Sign out an account's sessions when its sign-in methods change."""

import frappe
from frappe.sessions import delete_session, hash_sid

from suite.suite_core.security import notifications


def revoke_other_sessions(user: str) -> None:
    """Sign the user out everywhere but here."""
    sid = getattr(frappe.session, "sid", None)
    _revoke(user, keep=hash_sid(sid) if sid else None)


def revoke_all_sessions(user: str) -> None:
    _revoke(user, keep=None)


def _revoke(user: str, *, keep: str | None) -> None:
    """Announced twice: deleting a session commits it at once, while other access this request ends,
    such as an API key, ends only with the request."""
    sids = frappe.db.sql_list("SELECT sid FROM `tabSessions` WHERE `user` = %(user)s", {"user": user})
    targets = [sid for sid in sids if sid != keep]
    for sid in targets:
        delete_session(sid_hash=sid, user=user, reason="Sign-in methods changed")
    if targets:
        frappe.publish_realtime("suite_session_revoked", {}, user=user)
    frappe.publish_realtime("suite_session_revoked", {}, user=user, after_commit=True)
    if targets:
        notifications.record_event("sessions_revoked", user, "ok")
