"""Shared admission for alternate call realtime commands."""

from dataclasses import dataclass

import frappe

from suite.meet import guest_access, media_route
from suite.meet.api import media
from suite.meet.api.meeting import _redact_guest_proof_from_request
from suite.meet.chat_history import History
from suite.meet.doctype.meet_room.meet_room import MeetRoom


@dataclass(frozen=True)
class Admission:
    room: MeetRoom
    history: History
    connections: dict[str, dict[str, object]]
    participant: str
    name: str
    is_guest: bool
    can_moderate: bool
    encrypted: bool


def admit(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    guest_id: str | None,
    guest_session_token: str | None,
    *,
    lock: bool = True,
) -> Admission:
    """Admit a participant, holding the room until the transaction ends.

    `History` reads, changes and writes back, so two commands may not do it at once. `lock=False` is
    for a command that only reads.
    """
    _redact_guest_proof_from_request()
    if frappe.session.user == "Guest" and not guest_access.validate(
        meeting_id, guest_id, guest_session_token
    ):
        media_route.access_denied()
    room = media.room_doc(meeting_id)
    call = media.current_call(room, call_id)
    user, lease, _ = media.admitted_connection(room, call, connection_id, guest_id, guest_session_token)
    if lock:
        frappe.db.rollback()
        room = media.room_doc(meeting_id, lock=True)
        call = media.current_call(room, call_id)
        user, lease, _ = media.admitted_connection(room, call, connection_id, guest_id, guest_session_token)
    name = lease.guest_name if lease else frappe.get_cached_value("User", user, "full_name") or user
    history = media.chat_history_for(room, call, lease)
    participant = media_route.subject(user)
    history.mark_participant(participant)
    return Admission(
        room,
        history,
        call["connections"],
        participant,
        name,
        lease is not None,
        lease is None and room.is_host_or_cohost(user),
        bool(call.get("encrypted")),
    )
