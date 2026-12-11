# Copyright (c) 2025, Frappe and contributors
# For license information, please see license.txt

import base64
import binascii
import secrets
import time
from collections.abc import Iterator
from contextlib import contextmanager

import frappe
import jwt
from frappe import _
from frappe.utils import get_email_address

from suite import drive
from suite.meet import guest_access, media_route
from suite.meet.api.recording import get_active_recording_state
from suite.meet.doctype.meet_room.meet_room import MeetRoom
from suite.meet.utils.sfu_config import get_sfu_config
from suite.meet.utils.user import validate_guest_name
from suite.utils.rate_limiter import dynamic_rate_limit

_GUEST_PROOF_FIELD = "guest_session_token"
_REDACTED_PROOF = "[REDACTED]"
_MEET_CREATE_SAVEPOINT = "meet_create"


@contextmanager
def _meet_create_transaction() -> Iterator[None]:
    """Roll back a refused create without masking an InnoDB deadlock victim."""
    frappe.db.savepoint(_MEET_CREATE_SAVEPOINT)
    try:
        yield
    except Exception as error:
        drive.rollback_savepoint(_MEET_CREATE_SAVEPOINT, error)
        raise
    else:
        frappe.db.release_savepoint(_MEET_CREATE_SAVEPOINT)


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


def _generate_sfu_token(
    user_id: str,
    meeting_id: str,
    scope: str = "full",
    expires_in: int = 3600,
    **extra,
) -> str:
    """Generate a JWT token for SFU authentication."""
    reserved_claims = {"user_id", "meeting_id", "site", "scope", "exp", "iat", "speech_context"}
    if reserved_claims.intersection(extra):
        frappe.throw(_("Reserved SFU token claims cannot be overridden"), frappe.ValidationError)

    sfu_config = get_sfu_config()
    secret = sfu_config.get("sfu_secret")
    if not secret:
        frappe.throw(_("SFU secret not configured"))

    now = int(time.time())
    payload = {
        "user_id": user_id,
        "meeting_id": meeting_id,
        "site": getattr(frappe.local, "site", None),
        "scope": scope,
        "exp": now + expires_in,
        "iat": now,
        **extra,
    }
    if scope == "full":
        from suite.meet.speech_context import make_hints

        hints = make_hints(frappe.db.get_value("Meet Room", meeting_id, "title") or "", [])
        payload["speech_context"] = {k: hints[k] for k in ("vocabulary_version", "title")}
    return jwt.encode(payload, secret, algorithm="HS256")


def _get_codec_strategy() -> str:
    return frappe.get_cached_doc("Meet Settings").codec_strategy or "svc"


def _is_valid_e2ee_device_id(device_id: str | None) -> bool:
    """A device id is a short opaque client-chosen string (max 64 chars)."""
    if not device_id or not isinstance(device_id, str):
        return False
    return 1 <= len(device_id) <= 64 and all(c.isalnum() or c in "-_." for c in device_id)


def _user_payload(meeting, user) -> tuple[str, str | None, bool, bool]:
    """Return (fullname, avatar, is_host, is_cohost) for a signed-in user."""
    fullname, avatar = frappe.db.get_value("User", user, ["full_name", "user_image"]) or (
        user,
        None,
    )
    is_host = meeting.owner == user
    is_cohost = meeting.is_host_or_cohost(user) and not is_host
    return fullname, avatar, is_host, is_cohost


def _build_sfu_connection_details(meeting: MeetRoom, user: str) -> dict:
    """SFU JWT + endpoint payload for a signed-in user.

    Callers must enforce membership / join ACL first. Mints a full-scope media
    token from server-side identity only (never client-supplied claims).
    """
    if not user or user == "Guest":
        frappe.throw(_("Authentication required"), frappe.AuthenticationError)

    sfu_config = get_sfu_config()
    settings = frappe.get_cached_doc("Meet Settings")
    user_fullname, user_avatar, is_host, is_cohost = _user_payload(meeting, user)
    e2ee_required = bool(getattr(meeting, "e2ee_enabled", False))

    auth_token = _generate_sfu_token(
        user_id=user,
        meeting_id=meeting.name,
        scope="full",
        user_name=user_fullname,
        user_avatar=user_avatar,
        is_host=is_host,
        is_cohost=is_cohost,
        e2ee_required=e2ee_required,
        host_only_chat=bool(meeting.host_only_chat),
    )

    return {
        "sfu_url": sfu_config["sfu_server_url"],
        "sfu_port": sfu_config["sfu_server_port"],
        "auth_token": auth_token,
        "user_id": user,
        "meeting_id": meeting.name,
        "is_host": is_host,
        "is_cohost": is_cohost,
        "codec_strategy": settings.codec_strategy or "svc",
        "recording_enabled": bool(settings.enable_recording),
        "recording": get_active_recording_state(meeting.name),
        "e2ee_required": e2ee_required,
        "user_data": {
            "name": user_fullname,
            "email": get_email_address(user),
            "avatar": user_avatar,
        },
        "expires_in": 3600,
        "host_only_chat": bool(meeting.host_only_chat),
    }


def _build_guest_connection_details(
    meeting: MeetRoom,
    lease: guest_access.GuestLease,
    guest_session_token: str | None,
) -> dict:
    settings = frappe.get_cached_doc("Meet Settings")
    if not settings.allow_guest or not meeting.allow_guest:
        frappe.throw(_("Guests are not allowed in this meeting"), frappe.PermissionError)

    expires_in = guest_access.remaining_authorization_ttl(lease)
    if expires_in <= 0:
        frappe.throw(_("Guest lease expired"), frappe.PermissionError)
    sfu_config = get_sfu_config()
    e2ee_required = bool(getattr(meeting, "e2ee_enabled", False))
    auth_token = _generate_sfu_token(
        user_id=lease.guest_id,
        meeting_id=meeting.name,
        expires_in=expires_in,
        user_name=lease.guest_name,
        is_host=False,
        is_cohost=False,
        is_guest=True,
        e2ee_required=e2ee_required,
        host_only_chat=bool(meeting.host_only_chat),
        guest_generation=lease.generation,
    )
    return {
        "status": "joined",
        "meeting_id": meeting.name,
        "guest_id": lease.guest_id,
        "guest_name": lease.guest_name,
        "guest_session_token": guest_session_token,
        "auth_token": auth_token,
        "expires_in": expires_in,
        "sfu_url": sfu_config["sfu_server_url"],
        "sfu_port": sfu_config["sfu_server_port"],
        "codec_strategy": _get_codec_strategy(),
        "host_only_chat": bool(meeting.host_only_chat),
        "e2ee_required": e2ee_required,
        "recording": get_active_recording_state(meeting.name),
        "message": "Successfully joined meeting",
    }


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

    meeting: MeetRoom | None = None
    for attempt in range(3):
        try:
            with _meet_create_transaction():
                try:
                    meeting = frappe.get_doc(
                        {
                            "doctype": "Meet Room",
                            "title": title,
                            "meeting_type": meeting_type,
                            "allow_guest": allow_guest,
                        }
                    ).insert(set_name=link)
                except frappe.DuplicateEntryError:
                    if link is not None:
                        refuse_link("taken")
                    raise
        except frappe.QueryDeadlockError:
            if attempt + 1 == 3:
                raise
            continue
        break
    return meeting.name


@frappe.whitelist(allow_guest=True, methods=["GET", "POST"])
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


@frappe.whitelist()
def get_sfu_connection_details(meeting_id: str) -> dict:
    """
    Get SFU connection details for direct client-to-SFU communication
    """
    meeting: MeetRoom = frappe.get_doc("Meet Room", meeting_id)
    media_route.require_meet(meeting)
    user = frappe.session.user

    if meeting.is_user_banned(user):
        frappe.throw(_("You are banned from this meeting"), frappe.PermissionError)

    if user not in meeting.get_members():
        frappe.throw(_("Not a meeting member"), frappe.PermissionError)

    if not meeting.can_join(user):
        frappe.throw(_("Access denied"), frappe.PermissionError)

    return _build_sfu_connection_details(meeting, user)


@frappe.whitelist()
@dynamic_rate_limit()
def join_meeting(meeting_id: str) -> dict:
    meeting: MeetRoom = frappe.get_doc("Meet Room", meeting_id, for_update=True)
    media_route.require_meet(meeting)

    if meeting.is_user_banned(frappe.session.user):
        frappe.throw(_("You are banned from this meeting"), frappe.PermissionError)

    if meeting.can_join(frappe.session.user):
        result = meeting.join(frappe.session.user)

        if isinstance(result, dict):
            if result.get("status") == "waiting_for_approval":
                sfu_config = get_sfu_config()

                user_fullname, user_avatar = frappe.db.get_value(
                    "User", frappe.session.user, ["full_name", "user_image"]
                ) or (frappe.session.user, None)

                lobby_token = _generate_sfu_token(
                    user_id=frappe.session.user,
                    meeting_id=meeting_id,
                    scope="presence-preview",
                    user_name=user_fullname,
                    user_avatar=user_avatar,
                    is_host=False,
                    is_guest=False,
                )

                return {
                    "status": "waiting_for_approval",
                    "meeting_id": meeting_id,
                    "message": result.get("message", "Waiting for host approval"),
                    "lobby_token": lobby_token,
                    "sfu_url": sfu_config["sfu_server_url"],
                    "sfu_port": sfu_config["sfu_server_port"],
                    "user_data": {
                        "name": user_fullname,
                        "avatar": user_avatar,
                    },
                }
            elif result.get("status") == "joined":
                user = frappe.session.user
                if user not in meeting.get_members():
                    frappe.throw(_("Not a meeting member"), frappe.PermissionError)
                details = _build_sfu_connection_details(meeting, user)
                return {
                    "status": "joined",
                    "message": result.get("message", "Successfully joined meeting"),
                    **details,
                }
    else:
        frappe.throw(_("Access denied"))


@frappe.whitelist()
@dynamic_rate_limit()
def refresh_sfu_token(meeting_id: str) -> dict:
    """
    Refresh SFU authentication token for ongoing meetings
    """
    meeting: MeetRoom = frappe.get_doc("Meet Room", meeting_id)
    media_route.require_meet(meeting)

    if meeting.is_user_banned(frappe.session.user):
        frappe.throw(_("You are banned from this meeting"), frappe.PermissionError)

    if frappe.session.user not in meeting.get_members():
        frappe.throw(_("Not a meeting member"), frappe.PermissionError)

    if not meeting.can_join(frappe.session.user):
        frappe.throw(_("Access denied"), frappe.PermissionError)

    user_fullname, user_avatar, is_host, is_cohost = _user_payload(meeting, frappe.session.user)
    e2ee_required = bool(getattr(meeting, "e2ee_enabled", False))

    auth_token = _generate_sfu_token(
        user_id=frappe.session.user,
        meeting_id=meeting_id,
        user_name=user_fullname,
        user_avatar=user_avatar,
        is_host=is_host,
        is_cohost=is_cohost,
        e2ee_required=e2ee_required,
        host_only_chat=bool(meeting.host_only_chat),
    )

    return {
        "auth_token": auth_token,
        "expires_in": 3600,
        "codec_strategy": _get_codec_strategy(),
        "e2ee_required": e2ee_required,
    }


@frappe.whitelist()
def get_sfu_presence_preview_token(meeting_id: str) -> dict:
    """Get a short-lived SFU token scoped for presence preview only.

    This is used by the meeting preview page to fetch live participants
    from the SFU without granting any media capabilities.
    """

    try:
        meeting: MeetRoom = frappe.get_doc("Meet Room", meeting_id)
    except frappe.DoesNotExistError:
        frappe.throw(_("Meeting not found"))
    media_route.require_meet(meeting)

    if meeting.is_user_banned(frappe.session.user):
        frappe.throw(_("You are banned from this meeting"), frappe.PermissionError)

    if not meeting.can_join(frappe.session.user):
        frappe.throw(_("Access denied"), frappe.PermissionError)

    if meeting.meeting_type == "restricted" and not meeting.is_user_approved(frappe.session.user):
        return {"restricted_preview": True}

    sfu_config = get_sfu_config()

    expiry_seconds = 300
    session_id = str(secrets.token_urlsafe(16))
    user_name, user_avatar, is_host, is_cohost = _user_payload(meeting, frappe.session.user)

    auth_token = _generate_sfu_token(
        user_id=frappe.session.user,
        meeting_id=meeting_id,
        scope="presence-preview",
        expires_in=expiry_seconds,
        session_id=session_id,
        user_name=user_name,
        user_avatar=user_avatar,
        is_host=is_host,
        is_cohost=is_cohost,
        is_guest=False,
    )

    return {
        "sfu_url": sfu_config["sfu_server_url"],
        "sfu_port": sfu_config.get("sfu_server_port"),
        "auth_token": auth_token,
        "expires_in": expiry_seconds,
    }


@frappe.whitelist(allow_guest=True, methods=["POST"])
@dynamic_rate_limit()
def join_meeting_as_guest(
    meeting_id: str,
    guest_name: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> dict:
    """
    Allow guest users to join a meeting without authentication.
    Generates a guest session and JWT token for SFU access.
    """
    lease = guest_join_identity(meeting_id, guest_name, guest_id, guest_session_token)
    if not frappe.db.exists("Meet Room", meeting_id):
        frappe.throw(_("Meeting not found"))
    meeting = frappe.get_doc("Meet Room", meeting_id)
    media_route.require_meet(meeting)
    lease, guest_session_token = complete_guest_join(meeting, guest_name, lease, guest_session_token)
    if lease.status == "pending":
        return {
            "status": "waiting_for_approval",
            "meeting_id": meeting_id,
            "guest_id": lease.guest_id,
            "guest_name": lease.guest_name,
            "guest_session_token": guest_session_token,
            "message": "Waiting for host approval",
            "host_only_chat": bool(meeting.host_only_chat),
        }

    return _build_guest_connection_details(meeting, lease, guest_session_token)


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


@frappe.whitelist(allow_guest=True, methods=["POST"])
@dynamic_rate_limit()
def get_approved_guest_connection_details(
    meeting_id: str,
    guest_id: str,
    guest_session_token: str | None = None,
) -> dict:
    """
    Get SFU connection details for an approved guest.
    This is called after a guest receives approval notification.
    """
    _redact_guest_proof_from_request()
    if not frappe.db.exists("Meet Room", meeting_id):
        frappe.throw(_("Meeting not found"))

    meeting = frappe.get_doc("Meet Room", meeting_id)
    media_route.require_meet(meeting)
    lease = guest_access.authorize(
        meeting_id,
        guest_id,
        guest_session_token,
        statuses={"admitted"},
    )
    return _build_guest_connection_details(meeting, lease, guest_session_token)


@frappe.whitelist(allow_guest=True, methods=["POST"])
@dynamic_rate_limit()
def refresh_guest_sfu_token(
    meeting_id: str,
    guest_id: str,
    guest_session_token: str | None = None,
) -> dict:
    _redact_guest_proof_from_request()
    if not frappe.db.exists("Meet Room", meeting_id):
        frappe.throw(_("Meeting not found"))
    lease = guest_access.authorize(
        meeting_id,
        guest_id,
        guest_session_token,
        statuses={"admitted"},
    )
    meeting = frappe.get_doc("Meet Room", meeting_id)
    media_route.require_meet(meeting)
    return _build_guest_connection_details(
        meeting,
        lease,
        guest_session_token,
    )


@frappe.whitelist(allow_guest=True, methods=["POST"])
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


@frappe.whitelist(allow_guest=True, methods=["GET", "POST"])
@dynamic_rate_limit()
def check_meeting_access(meeting_id: str) -> dict:
    """
    Check if a meeting allows guest access without authentication

    Args:
            meeting_id: The meeting ID to check

    Returns:
            dict: Access information for the meeting
    """
    try:
        meeting: MeetRoom = frappe.get_doc("Meet Room", meeting_id)
    except frappe.DoesNotExistError:
        return {"allow_guest": False}

    settings = frappe.get_cached_doc("Meet Settings")
    if not (settings.allow_guest and meeting.allow_guest):
        return {"allow_guest": False}

    return {"allow_guest": True, "host_only_chat": bool(meeting.host_only_chat)}


@frappe.whitelist()
def register_e2ee_device(
    device_id: str,
    ed25519_public_key: str,
) -> dict:
    """Register a per-device ed25519 public key for the current user.

    Used to bind an epoch member key package to a device identity. The client
    generates the keypair locally and uploads only the public key.
    """
    if not _is_valid_e2ee_device_id(device_id):
        frappe.throw(_("device_id must be 1-64 chars of [a-zA-Z0-9._-]"), frappe.ValidationError)

    if frappe.session.user == "Guest":
        frappe.throw(_("Authentication required"), frappe.AuthenticationError)
    if not isinstance(ed25519_public_key, str):
        frappe.throw(_("ed25519_public_key must be base64"), frappe.ValidationError)

    try:
        raw = base64.b64decode(ed25519_public_key, validate=True)
    except binascii.Error:
        frappe.throw(_("ed25519_public_key must be base64"), frappe.ValidationError)
    if len(raw) != 32 or base64.b64encode(raw).decode("ascii") != ed25519_public_key:
        frappe.throw(_("ed25519_public_key must decode to 32 bytes"), frappe.ValidationError)

    user = frappe.session.user
    if not _update_e2ee_device_key(user, device_id, ed25519_public_key):
        doc = frappe.new_doc("E2EE Device Key")
        doc.user = user
        doc.device_id = device_id
        doc.ed25519_public_key = ed25519_public_key
        try:
            doc.insert(ignore_permissions=True)
        except frappe.DuplicateEntryError:
            if not _update_e2ee_device_key(user, device_id, ed25519_public_key):
                raise

    return {"device_id": device_id, "ed25519_public_key": ed25519_public_key}


def _update_e2ee_device_key(user: str, device_id: str, ed25519_public_key: str) -> bool:
    existing_name = frappe.db.get_value("E2EE Device Key", {"user": user, "device_id": device_id}, "name")
    if not existing_name:
        return False
    frappe.db.set_value(
        "E2EE Device Key",
        existing_name,
        "ed25519_public_key",
        ed25519_public_key,
        update_modified=False,
    )
    return True
