"""Active browser session inspection and revocation across apps and realtime."""

from __future__ import annotations

from typing import TypedDict

import frappe
from frappe import _
from frappe.sessions import delete_session, hash_sid

from suite.suite_core.security import challenges, credential_names, notifications


class SessionInfo(TypedDict):
    sid: str
    device: str
    last_active: str
    is_current: bool


def list_sessions(user: str) -> list[SessionInfo]:
    """List active sessions for user with browser and OS, last activity, and current marker."""
    current = _current_sid_hash()
    rows = frappe.db.sql(
        """
        SELECT sid, lastupdate, sessiondata
        FROM `tabSessions`
        WHERE user = %(user)s
        ORDER BY lastupdate DESC
        """,
        {"user": user},
        as_dict=True,
    )
    return [
        {
            "sid": str(row.sid),
            "device": _describe_device(row.get("sessiondata")),
            "last_active": str(row.lastupdate) if row.lastupdate else "",
            "is_current": str(row.sid) == current,
        }
        for row in rows
    ]


def revoke_session(user: str, target_sid: str) -> int:
    """Revoke one active session owned by user, by its stored id, and notify realtime subscribers."""
    owner = frappe.db.get_value("Sessions", {"sid": target_sid}, "user")
    if owner != user:
        raise frappe.DoesNotExistError(_("Session not found."))

    delete_session(sid_hash=target_sid, user=user, reason="Revoked from Account Security")
    challenges.clear_fresh_proof(user, sid_hash=target_sid)
    _publish_revocation(user, [target_sid])
    notifications.record_event("session_revoked", user, "ok")
    return 1


def revoke_other_sessions(user: str, *, keep_sid: str | None = None) -> int:
    """Revoke every active session for user except keep_sid (defaults to current session)."""
    current = hash_sid(keep_sid) if keep_sid else (_current_sid_hash() if keep_sid is None else None)
    sids = frappe.db.sql_list(
        """
        SELECT sid FROM `tabSessions`
        WHERE user = %(user)s
        """,
        {"user": user},
    )
    revoked: list[str] = []
    for sid in sids:
        if current and sid == current:
            continue
        delete_session(sid_hash=sid, user=user, reason="Signed out other sessions")
        challenges.clear_fresh_proof(user, sid_hash=sid)
        revoked.append(str(sid))

    if revoked:
        _publish_revocation(user, revoked)
        notifications.record_event("sessions_revoked_others", user, "ok")
    return len(revoked)


def revoke_all_sessions(user: str) -> int:
    """Revoke every active session for user, including the current one."""
    return revoke_other_sessions(user, keep_sid="")


def _publish_revocation(user: str, sids: list[str]) -> None:
    try:
        frappe.publish_realtime(
            "suite_session_revoked",
            {"sids": sids},
            user=user,
        )
    except Exception:
        pass


def _current_sid_hash() -> str | None:
    sid = getattr(frappe.session, "sid", None)
    return hash_sid(sid) if sid else None


def _describe_device(sessiondata: str | None) -> str:
    try:
        data = frappe.parse_json(sessiondata or "{}") or {}
    except ValueError:
        data = {}
    user_agent = data.get("user_agent") if isinstance(data, dict) else None
    return credential_names.describe_user_agent(user_agent or "") or _("Browser session")
