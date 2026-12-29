"""Suite admission and application controls for a pinned alternate call."""

import unicodedata
from uuid import UUID, uuid4

import frappe
from frappe import _

from suite.meet import (
    chat_history,
    content_share,
    guest_access,
    link_guessing,
    media_recording,
    media_route,
)
from suite.meet.api.meeting import (
    _redact_guest_proof_from_request,
    _user_payload,
    complete_guest_join,
    guest_join_identity,
)
from suite.meet.call_keys import CallKeys
from suite.meet.media_route import subject
from suite.meet.utils.user import get_user_info, validate_guest_name
from suite.utils.rate_limiter import dynamic_rate_limit
from suite.utils.user import is_suite_guest


def _caption_title(title: str | None) -> str:
    """Answer the room title as a hint for captions, or nothing when Flock would refuse it."""
    title = unicodedata.normalize("NFKC", title or "").strip()
    bad = len(title) > 160 or "<|" in title or "|>" in title
    return "" if bad or any(unicodedata.category(c)[0] == "C" for c in title) else title


def room_doc(meeting_id, *, lock=False):
    return frappe.get_doc("Meet Room", meeting_id, for_update=lock)


def _preview_participants(room, call):
    user = frappe.session.user
    if (
        user == "Guest"
        or is_suite_guest(user)
        or not call
        or call.get("state") != "active"
        or (room.meeting_type == "restricted" and not room.is_user_approved(user))
    ):
        return []
    active_ids = media_route.present(call)
    if not active_ids:
        return []
    member_ids = [pid for pid in active_ids if not pid.startswith("guest_")]
    users = (
        {
            u.name: u
            for u in frappe.get_all(
                "User", filters={"name": ["in", member_ids]}, fields=["name", "full_name", "user_image"]
            )
        }
        if member_ids
        else {}
    )
    participants = []
    for pid in active_ids:
        if pid.startswith("guest_"):
            if info := get_user_info(pid):
                participants.append(
                    {
                        "user_id": pid,
                        "subject": subject(pid),
                        "full_name": info["full_name"],
                        "avatar_url": None,
                        "is_guest": True,
                    }
                )
        elif u := users.get(pid):
            participants.append(
                {
                    "user_id": pid,
                    "subject": subject(pid),
                    "full_name": u.full_name or pid,
                    "avatar_url": u.user_image,
                    "is_guest": False,
                }
            )
    return participants


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def route(meeting_id: str):
    link_guessing.refuse_guesser()
    if not frappe.db.exists("Meet Room", meeting_id):
        link_guessing.record_wrong_link(meeting_id)
        return media_route.DENIED
    room = room_doc(meeting_id)
    if frappe.session.user == "Guest":
        if not room.allow_guest or not frappe.get_cached_doc("Meet Settings").allow_guest:
            link_guessing.record_wrong_link(meeting_id)
            return media_route.DENIED
    elif not room.can_join(frappe.session.user):
        link_guessing.record_wrong_link(meeting_id)
        return media_route.DENIED
    if media_route.load(room):
        room.lock_for_update()
        if call := media_route.load(room):
            media_route.release_retired_call(room, call)
    described = media_route.describe(room)
    if "unavailable" not in described:
        described["participants"] = _preview_participants(room, media_route.load(room))
    return described


def connection(value):
    try:
        return UUID(value).hex
    except AttributeError, ValueError, TypeError:
        frappe.throw(_("Invalid participant connection"))


def current_call(room, call_id):
    call = media_route.load(room)
    if not call or call["id"] != call_id or call["state"] != "active":
        media_route.access_denied()
    return call


def identity(room, guest_name=None, guest_id=None, guest_session_token=None):
    if frappe.session.user != "Guest":
        user = frappe.session.user
        if not room.can_join(user):
            media_route.access_denied()
        return user, None, None
    if not room.allow_guest or not frappe.get_cached_doc("Meet Settings").allow_guest:
        media_route.access_denied()
    if guest_name:
        existing = guest_join_identity(room.name, guest_name, guest_id, guest_session_token)
        lease, proof = complete_guest_join(room, guest_name, existing, guest_session_token)
    else:
        _redact_guest_proof_from_request()
        lease = guest_access.authorize(
            room.name, guest_id, guest_session_token, statuses={"admitted", "pending"}
        )
        proof = guest_session_token
    return lease.guest_id, lease, proof


def admitted_connection(room, call, connection_id, guest_id, guest_session_token):
    user, lease, proof = identity(room, guest_id=guest_id, guest_session_token=guest_session_token)
    if (lease and lease.status != "admitted") or (not lease and user not in room.get_members()):
        media_route.access_denied()
    slot = call["connections"].get(user, {})
    if not slot.get("endpoint") or slot.get("connection") != connection(connection_id):
        media_route.access_denied()
    return user, lease, proof


def chat_history_for(room, call, lease):
    history = chat_history.History(
        call["id"],
        allow_guests=bool(room.allow_guest and frappe.get_cached_doc("Meet Settings").allow_guest),
        guest_expiry=lease.expires_at if lease else None,
    )
    history.initialize_visibility(
        subject(user) for user, slot in call["connections"].items() if slot.get("endpoint")
    )
    return history


def chat_access(room, call, user, lease):
    history = chat_history_for(room, call, lease)
    participant = subject(user)
    history.mark_participant(participant)
    return {
        **history.subscription(),
        "participantId": participant,
        "hostOnlyChat": bool(room.host_only_chat),
    }


def issue(room, call, user, lease, slot):
    name, _avatar, host, cohost = (
        _user_payload(room, user)
        if not lease
        else (
            lease.guest_name,
            None,
            False,
            False,
        )
    )
    ttl = call.get("grant_ttl", 300)
    if lease:
        ttl = min(ttl, guest_access.remaining_authorization_ttl(lease))
    if ttl <= 0:
        media_route.access_denied()
    actions = ["publish_audio", "publish_video", "publish_screen", "subscribe"]
    if media_route.captions_allowed(room):
        actions.append("use_captions")
    if not lease and (host or cohost):
        if media_recording.allowed(room):
            actions.append("capture_video")
        if media_recording.transcription_allowed(room):
            actions.append("capture_transcription")
    grant = media_route.platform(
        call,
        "grants",
        session=call["session"],
        incarnation=call["incarnation"],
        subject=subject(user),
        endpoint=slot["endpoint"],
        role="guest" if lease else "host" if host else "cohost" if cohost else "member",
        display_name=name,
        approved=True,
        actions=actions,
        caption_title=_caption_title(room.title),
        ttl=ttl,
        operation_id=uuid4().hex,
    )
    if (
        grant.get("protocol") != 1
        or grant.get("project") != call["project"]
        or grant.get("room") != call["room"]
        or grant.get("session") != call["session"]
        or grant.get("incarnation") != call["incarnation"]
        or not grant.get("token")
    ):
        media_route.unavailable()
    return {
        "status": "joined",
        "route": media_route.public_route(room, call),
        "signaling_url": grant.get("signaling_url") or call["signaling_url"],
        "grant": grant,
        "chat": chat_access(room, call, user, lease),
    }


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def enter(
    meeting_id: str,
    connection_id: str,
    call_id: str | None = None,
    switch_from: str | None = None,
    guest_name: str | None = None,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
):
    _redact_guest_proof_from_request()
    requested = connection(connection_id)
    link_guessing.refuse_guesser()
    try:
        room = room_doc(meeting_id)
    except frappe.DoesNotExistError:
        link_guessing.record_wrong_link(meeting_id)
        raise
    if frappe.session.user == "Guest" and (
        not room.allow_guest or not frappe.get_cached_doc("Meet Settings").allow_guest
    ):
        link_guessing.record_wrong_link(meeting_id)
        media_route.access_denied()
    if frappe.session.user != "Guest" and not room.can_join(frappe.session.user):
        link_guessing.record_wrong_link(meeting_id)
        media_route.access_denied()

    client_ip = str(getattr(frappe.local, "request_ip", None) or "unknown")
    if frappe.session.user == "Guest":
        if guest_name:
            valid, message = validate_guest_name(guest_name)
            if not valid:
                frappe.throw(_(message))
            if guest_access.resume_for_join(room.name, guest_id, guest_session_token) is None:
                guest_access.check_new_guest(room.name, client_ip)
        elif not guest_id or not guest_session_token:
            media_route.access_denied()
        else:
            guest_access.authorize(room.name, guest_id, guest_session_token, statuses={"admitted", "pending"})

    frappe.db.rollback()
    room.recording_policy_lock()
    room.lock_for_update()
    if frappe.session.user == "Guest":
        if not room.allow_guest or not frappe.get_cached_doc("Meet Settings").allow_guest:
            media_route.access_denied()
        if not guest_name:
            guest_access.authorize(room.name, guest_id, guest_session_token, statuses={"admitted", "pending"})
    elif not room.can_join(frappe.session.user):
        media_route.access_denied()
    call = media_route.open_call(room, call_id)
    if not call:
        return {"status": "route_changed"}
    user, lease, proof = identity(room, guest_name, guest_id, guest_session_token)
    response = {"route": media_route.public_route(room, call)}
    if lease:
        response.update(guest_id=user, guest_session_token=proof)
    if lease and lease.status == "pending":
        return {**response, "status": "waiting"}
    slots = call["connections"]
    slot = slots.get(user)
    if not lease and user not in room.get_members():
        if call_id and guest_name is None and slot and slot.get("waiting") == requested:
            if user not in room.get_waiting_room():
                return {**response, "status": "denied"}
            return {**response, "status": "waiting"}
        if room.join(user).get("status") == "waiting_for_approval":
            slots[user] = {"waiting": requested}
            media_route.save(room, call)
            return {**response, "status": "waiting"}
    if slot and slot.get("connection") != requested and slot.get("endpoint"):
        if switch_from != slot["endpoint"]:
            return {**response, "status": "conflict", "conflict": slot["endpoint"]}
        media_route.close_endpoint(call, user, slot["endpoint"])
        chat_history.History(call["id"]).rotate()
        slot = None
    if not slot or not slot.get("endpoint"):
        chat_history_for(room, call, lease)
        slot = slots[user] = {"connection": requested, "endpoint": uuid4().hex}
    slot.pop("away", None)
    media_route.update_empty_grace(call)
    media_route.save(room, call)
    result = issue(room, call, user, lease, slot)
    return {**response, **result}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def renew(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
):
    room = room_doc(meeting_id)
    call = current_call(room, call_id)
    admitted_connection(room, call, connection_id, guest_id, guest_session_token)
    frappe.db.rollback()
    room = room_doc(meeting_id, lock=True)
    call = current_call(room, call_id)
    user, lease, _ = admitted_connection(room, call, connection_id, guest_id, guest_session_token)
    return issue(room, call, user, lease, call["connections"][user])


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def leave(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
):
    room = room_doc(meeting_id)
    call = media_route.load(room)
    if not call or call["id"] != call_id or call["state"] != "active":
        return {"ok": True}
    identity(room, guest_id=guest_id, guest_session_token=guest_session_token)
    frappe.db.rollback()
    room = room_doc(meeting_id, lock=True)
    call = media_route.load(room)
    if not call or call["id"] != call_id or call["state"] != "active":
        return {"ok": True}
    user, lease, _proof = identity(room, guest_id=guest_id, guest_session_token=guest_session_token)
    slot = call["connections"].get(user, {})
    requested = connection(connection_id)
    if slot.get("connection") == requested:
        media_route.close_endpoint(call, user, slot["endpoint"])
        del call["connections"][user]
        chat_history.History(call["id"]).rotate(remove_hand=subject(user))
        media_route.update_empty_grace(call)
        media_route.save(room, call)
    elif lease and lease.status == "pending":
        guest_access.reject(room.name, user)
    elif slot.get("waiting") == requested and not lease:
        room.remove_from_waiting_room(user)
        room.save(ignore_permissions=True)
        del call["connections"][user]
        media_route.save(room, call)
    return {"ok": True}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def status(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
):
    room = room_doc(meeting_id)
    call = media_route.load(room)
    if not call or call["id"] != call_id or call["state"] == "ending":
        return {"status": "ended", "next_call_encrypted": bool(room.e2ee_enabled)}
    lease = None
    if frappe.session.user == "Guest":
        _redact_guest_proof_from_request()
        if not room.allow_guest or not frappe.get_cached_doc("Meet Settings").allow_guest:
            return {"status": "denied"}
        try:
            lease = guest_access.authorize(
                meeting_id, guest_id, guest_session_token, statuses=guest_access.ACTIVE_STATUSES
            )
        except guest_access.GuestAccessDenied:
            return {"status": "denied"}
        user = lease.guest_id
    else:
        user = frappe.session.user
        if not room.can_join(user):
            return {"status": "denied"}

    response = {"route": media_route.public_route(room, call)}
    slot = call["connections"].get(user, {})
    requested = connection(connection_id)
    if slot.get("connection") != requested:
        if slot.get("waiting") == requested or (lease and not slot):
            if user in room.get_members() or (lease and lease.status == "admitted"):
                return {**response, "status": "approved"}
            return {**response, "status": "waiting"}
        if slot.get("connection") and slot.get("endpoint"):
            return {**response, "status": "attachment_replaced"}
        return {**response, "status": "removed"}
    if not slot.get("endpoint") or (lease.status != "admitted" if lease else user not in room.get_members()):
        return {"status": "denied"}
    if slot.get("away"):
        media_route.set_away(room.name, subject(user), False)
    response.update(
        status="joined",
        chat=chat_access(room, call, user, lease),
        role="host" if room.owner == user else "cohost" if room.is_host_or_cohost(user) else "member",
        mute=slot.get("mute"),
    )
    if call.get("encrypted"):
        response["keys_revision"] = CallKeys(call_id, call["connections"]).revision()
    member_users = room.get_members()
    response["chatAvatars"] = {
        subject(member): avatar
        for member, item in call["connections"].items()
        if item.get("endpoint") and member in member_users
        if (avatar := frappe.get_cached_value("User", member, "user_image"))
    }
    if room.is_host_or_cohost(user):
        response["waiting"] = room.get_waiting_room_details()["waiting_users"]
        response["participants"] = {
            subject(participant): participant
            for participant, item in call["connections"].items()
            if item.get("endpoint")
        }
    return response


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def release_media_pin(meeting_id: str):
    if "System Manager" not in frappe.get_roles(frappe.session.user):
        media_route.access_denied()
    room = room_doc(meeting_id, lock=True)
    return {"released": media_route.force_release_pin(room)}


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def control(meeting_id: str, call_id: str, connection_id: str, action: str, target: str | None = None):
    room = room_doc(meeting_id, lock=True)
    call = current_call(room, call_id)
    actor = frappe.session.user
    slots = call["connections"]
    if not room.is_host_or_cohost(actor) or slots.get(actor, {}).get("connection") != connection(
        connection_id
    ):
        media_route.access_denied()

    if action == "end":
        finish_call(room, call)
        return {"ok": True}
    if action == "admit":
        room.approve_join_request(target)
        return {"ok": True}
    if action == "deny":
        room.reject_join_request(target)
        return {"ok": True}
    if target == actor or target == room.owner or not slots.get(target, {}).get("endpoint"):
        media_route.access_denied()
    slot = slots[target]
    if action == "mute":
        slot["mute"] = uuid4().hex
    elif action == "remove":
        media_route.close_endpoint(call, target, slot["endpoint"])
        del slots[target]
        chat_history.History(call["id"]).rotate(remove_hand=subject(target))
        if not target.startswith("guest_"):
            room.remove_member(target)
    elif action == "ban" and target.startswith("guest_"):
        room.ban_guest(target)
        return {"ok": True}
    elif action == "cohost":
        room.validate_can_promote_to_cohost(actor, target)
        result = media_route.platform(
            call,
            "rooms/manage",
            session=call["session"],
            action="role",
            actor=subject(actor),
            subject=subject(target),
            role="cohost",
            operation_id=uuid4().hex,
        )
        if result.get("role") != "cohost":
            media_route.unavailable()
        room.promote_to_cohost(target)
        return {"ok": True}
    else:
        media_route.access_denied()
    media_route.save(room, call)
    return {"ok": True}


def finish_call(room, call):
    call.pop("empty_until", None)
    call.update(state="ending", end_operation=uuid4().hex)
    media_route.save(room, call)
    chat_history.History(call["id"]).clear()
    content_share.end_for_room(room)
    frappe.db.commit()
    media_route.end_call(call)


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def platform_event():
    """Receive one signed media platform event; the signature is the only credential."""
    return media_recording.receive(frappe.request.get_data(), frappe.get_request_header)
