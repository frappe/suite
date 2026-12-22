"""HTTP routes and helpers for active browser session inspection and revocation."""

from __future__ import annotations

import re
from typing import Literal, NotRequired, TypedDict
from zoneinfo import ZoneInfo

import frappe
from frappe import _
from frappe.sessions import delete_session, get_expired_threshold, hash_sid
from frappe.utils import get_datetime, get_system_timezone

from suite.composition.http import BadRequest, Route
from suite.suite_core import audit

_LIST_SESSIONS_SQL = """
SELECT sid, lastupdate, ipaddress, sessiondata
FROM `tabSessions`
WHERE user = %(user)s AND lastupdate >= %(threshold)s
ORDER BY lastupdate DESC
"""

_FIND_OWNED_SESSION_SQL = """
SELECT sid
FROM `tabSessions`
WHERE sid = %(sid)s AND user = %(user)s
LIMIT 1
"""

_LIST_OTHER_SIDS_SQL = """
SELECT sid
FROM `tabSessions`
WHERE user = %(user)s AND sid != %(current)s
"""


DeviceType = Literal["desktop", "mobile", "tablet", "unknown"]

_BROWSER_PATTERNS = (
    ("Edge", re.compile(r"(?:Edg|EdgA|EdgiOS)/(\d+)")),
    ("Opera", re.compile(r"(?:OPR|Opera)/(\d+)")),
    ("Chrome", re.compile(r"(?:Chrome|CriOS)/(\d+)")),
    ("Firefox", re.compile(r"(?:Firefox|FxiOS)/(\d+)")),
    ("Safari", re.compile(r"Version/(\d+).*Safari/")),
)


class SessionInfo(TypedDict):
    sid: str
    device: str
    device_type: DeviceType
    ip_address: str | None
    last_active: str
    is_current: bool


class RevokeSessionsInput(TypedDict):
    session_id: NotRequired[str | None]


class CountOutput(TypedDict):
    count: int


def _current_sid_hash() -> str | None:
    sid = getattr(frappe.session, "sid", None)
    return hash_sid(sid) if sid else None


def _format_last_active(value: object) -> str:
    if not value:
        return ""
    dt = get_datetime(value)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=ZoneInfo(get_system_timezone()))
    return dt.isoformat()


def _parse_sessiondata(sessiondata: str | None) -> dict[str, object]:
    try:
        data = frappe.parse_json(sessiondata or "{}") or {}
    except ValueError:
        return {}
    return data if isinstance(data, dict) else {}


def _extract_ip(row_ip: object, data: dict[str, object]) -> str | None:
    for candidate in (row_ip, data.get("session_ip")):
        if isinstance(candidate, str) and candidate.strip():
            return candidate.strip()
    return None


def _describe_device(data: dict[str, object]) -> tuple[str, DeviceType]:
    ua = data.get("user_agent")
    if not isinstance(ua, str) or not ua:
        return _("Browser session"), "unknown"

    browser = ""
    for name, pattern in _BROWSER_PATTERNS:
        match = pattern.search(ua)
        if match:
            browser = f"{name} {match.group(1)}"
            break
    if not browser and "Safari/" in ua:
        browser = "Safari"

    system = ""
    device_type: DeviceType = "unknown"
    for name, tokens, kind in (
        ("iPhone", ("iPhone",), "mobile"),
        ("iPad", ("iPad",), "tablet"),
        ("Android", ("Android",), "mobile" if "Mobile" in ua else "tablet"),
        ("macOS", ("Macintosh", "Mac OS X"), "desktop"),
        ("Windows", ("Windows",), "desktop"),
        ("Linux", ("Linux",), "desktop"),
    ):
        if any(t in ua for t in tokens):
            system = name
            device_type = kind
            break

    if browser and system:
        return _("{0} on {1}").format(browser, system), device_type
    return browser or system or _("Browser session"), device_type


def _publish_revocation(user: str) -> None:
    try:
        frappe.publish_realtime("suite_session_revoked", {}, user=user)
    except Exception:
        frappe.logger().warning("Failed to publish session revocation for %s", user, exc_info=True)


@frappe.whitelist(methods=["GET"])
def account_sessions_list() -> list[SessionInfo]:
    user = frappe.session.user
    current = _current_sid_hash()
    rows = frappe.db.sql(
        _LIST_SESSIONS_SQL,
        {"user": user, "threshold": get_expired_threshold()},
        as_dict=True,
    )
    result: list[SessionInfo] = []
    for row in rows:
        data = _parse_sessiondata(row.get("sessiondata"))
        device, device_type = _describe_device(data)
        result.append(
            {
                "sid": str(row.sid),
                "device": device,
                "device_type": device_type,
                "ip_address": _extract_ip(row.get("ipaddress"), data),
                "last_active": _format_last_active(row.lastupdate),
                "is_current": str(row.sid) == current,
            }
        )
    return result


@frappe.whitelist(methods=["POST"])
def account_sessions_revoke(session_id: str | None = None) -> CountOutput:
    if frappe.flags.read_only:
        frappe.throw(_("Sessions cannot be revoked in read-only mode."), frappe.PermissionError)

    user = frappe.session.user
    if session_id is not None:
        cleaned = session_id.strip() if isinstance(session_id, str) else ""
        if not cleaned:
            frappe.throw(_("Session id is required."), BadRequest)
        row = frappe.db.sql(_FIND_OWNED_SESSION_SQL, {"sid": cleaned, "user": user}, as_dict=True)
        if not row:
            frappe.throw(_("Session not found."), frappe.DoesNotExistError)
        canonical_sid = str(row[0].sid)
        if canonical_sid == _current_sid_hash():
            frappe.throw(_("Use sign out to end your current session."), BadRequest)
        targets = [canonical_sid]
        reason, event = "Revoked from account settings", "security.session_revoked"
    else:
        current = _current_sid_hash()
        if not current or not frappe.db.sql(
            _FIND_OWNED_SESSION_SQL, {"sid": current, "user": user}, as_dict=True
        ):
            frappe.throw(_("Current session could not be determined."), BadRequest)
        rows = frappe.db.sql_list(
            _LIST_OTHER_SIDS_SQL,
            {"user": user, "current": current},
        )
        targets = [str(sid) for sid in rows]
        reason, event = "Signed out other sessions", "security.sessions_revoked_others"

    revoked = 0
    outcome = "ok"
    try:
        for sid in targets:
            delete_session(sid_hash=sid, user=user, reason=reason)
            revoked += 1
    except Exception:
        outcome = "error"
        raise
    finally:
        if revoked:
            _publish_revocation(user)
            audit.record(event, user, outcome)
    return {"count": revoked}


ROUTES = (
    Route(
        "GET",
        "account/sessions",
        "account_sessions_list",
        output=list[SessionInfo],
        kind="query",
        public_name="account.listSessions",
    ),
    Route(
        "POST",
        "account/sessions/revoke",
        "account_sessions_revoke",
        body=RevokeSessionsInput,
        output=CountOutput,
        errors=(BadRequest, frappe.DoesNotExistError, frappe.PermissionError),
        kind="mutation",
        public_name="account.revokeSessions",
    ),
)
