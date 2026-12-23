# Copyright (c) 2025, Frappe and contributors
# For license information, please see license.txt

import secrets

import frappe
from frappe import _

from suite import drive
from suite.meet import guest_access
from suite.meet.doctype.meet_room.meet_room import MeetRoom
from suite.meet.utils.user import validate_guest_name
from suite.utils.rate_limiter import dynamic_rate_limit

_GUEST_PROOF_FIELD = "guest_session_token"
_REDACTED_PROOF = "[REDACTED]"


def _redact_guest_proof_from_request() -> None:
    request = getattr(frappe.local, "request", None)
    if not request:
        return

    if getattr(request, "is_json", False):
        json_body = request.json
        if isinstance(json_body, dict) and _GUEST_PROOF_FIELD in json_body:
            json_body[_GUEST_PROOF_FIELD] = _REDACTED_PROOF

    form = getattr(request, "form", None)
    if form and _GUEST_PROOF_FIELD in form:
        redacted_form = form.copy()
        redacted_form[_GUEST_PROOF_FIELD] = _REDACTED_PROOF
        request.form = redacted_form

    form_dict = getattr(frappe.local, "form_dict", None)
    if form_dict and _GUEST_PROOF_FIELD in form_dict:
        form_dict[_GUEST_PROOF_FIELD] = _REDACTED_PROOF


def _require_trusted_realtime_request() -> None:
    if not getattr(frappe.local, "request", None):
        return

    from frappe.realtime import get_socketio_secret

    provided_secret = frappe.get_request_header("X-Frappe-Socket-Secret")
    trusted_secret = get_socketio_secret()
    if not provided_secret or not secrets.compare_digest(trusted_secret, provided_secret):
        frappe.throw(_("Realtime authentication required"), frappe.PermissionError)


def _user_payload(meeting, user) -> tuple[str, str | None, bool, bool]:
    """Return (fullname, avatar, is_host, is_cohost) for a signed-in user."""
    fullname, avatar = frappe.db.get_value("User", user, ["full_name", "user_image"]) or (
        user,
        None,
    )
    is_host = meeting.owner == user
    is_cohost = meeting.is_host_or_cohost(user) and not is_host
    return fullname, avatar, is_host, is_cohost


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def create(
    meeting_type: str = "open",
    allow_guest: bool = True,
    title: str | None = None,
    link: str | None = None,
) -> str:
    from suite.meet.links import link_status, refuse_link

    if link is not None:
        status = link_status(link)
        if status != "available":
            refuse_link(status)

    global_settings = frappe.get_cached_doc("Meet Settings")
    if not global_settings.allow_guest:
        allow_guest = False

    frappe.db.savepoint("meet_create")
    try:
        meeting: MeetRoom = frappe.get_doc(
            {
                "doctype": "Meet Room",
                "title": title,
                "meeting_type": meeting_type,
                "allow_guest": allow_guest,
            }
        ).insert(set_name=link)
        return meeting.name
    except frappe.DuplicateEntryError:
        frappe.db.rollback(save_point="meet_create")
        if link is not None:
            refuse_link("taken")
        raise
    except Exception as error:
        drive.rollback_savepoint("meet_create", error)
        raise


@frappe.whitelist(allow_guest=True, methods=["GET", "POST"], rate_limit=None)
@dynamic_rate_limit()
def get_public_meeting_preview(meeting_id: str) -> dict:
    """Return title-only data for the meeting preview."""
    meeting: MeetRoom = frappe.get_doc("Meet Room", meeting_id)
    settings = frappe.get_cached_doc("Meet Settings")
    is_public = bool(settings.allow_guest and meeting.allow_guest)
    user = frappe.session.user
    is_participant = user != "Guest" and (meeting.is_host_or_cohost(user) or user in meeting.get_members())
    if not is_public and not is_participant:
        frappe.throw(_("Access denied"), frappe.PermissionError)
    return {"title": meeting.title or meeting_id}


def guest_join_identity(meeting_id, guest_name, guest_id, guest_session_token):
    _redact_guest_proof_from_request()
    is_valid, error_message = validate_guest_name(guest_name)
    if not is_valid:
        frappe.throw(_(error_message))

    rate_limited = not guest_id or not guest_session_token
    if rate_limited:
        guest_access.enforce_fresh_join_rate_limit(
            str(getattr(frappe.local, "request_ip", None) or "unknown")
        )

    lease = guest_access.resume_for_join(meeting_id, guest_id, guest_session_token)
    if lease is None and not rate_limited:
        guest_access.enforce_fresh_join_rate_limit(
            str(getattr(frappe.local, "request_ip", None) or "unknown")
        )

    return lease


def complete_guest_join(meeting, guest_name, lease, guest_session_token):
    if not frappe.get_cached_doc("Meet Settings").allow_guest or not meeting.allow_guest:
        frappe.throw(_("Guests are not allowed in this meeting"))

    if lease is None:
        lease, guest_session_token = guest_access.create_lease(
            meeting.name, guest_name.strip(), admitted=meeting.meeting_type != "restricted"
        )
        if lease.status == "pending":
            waiting_count = len(meeting.get_waiting_room()) + len(guest_access.list_pending(meeting.name))
            meeting.publish_waiting_room_request(lease.guest_id, waiting_count)

    return lease, guest_session_token


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def validate_guest_session(
    meeting_id: str,
    guest_id: str,
    guest_session_token: str | None = None,
) -> dict:
    """Return active validity and any proof-bound lease status."""
    _require_trusted_realtime_request()
    _redact_guest_proof_from_request()
    status = guest_access.get_status(meeting_id, guest_id, guest_session_token)
    result: dict[str, bool | str] = {"valid": status in guest_access.ACTIVE_STATUSES}
    if status is not None:
        result["status"] = status
    return result
