"""Chat commands for participants admitted to an alternate media call."""

from __future__ import annotations

from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal, TypedDict
from uuid import uuid4

import frappe
import regex
from frappe import _

from suite.meet import chat_history, media_route
from suite.meet.api import media
from suite.meet.api.meeting import _redact_guest_proof_from_request
from suite.meet.chat_history import History, Message, Snapshot
from suite.meet.doctype.meet_room.meet_room import MeetRoom

_EMOJI_UNIT = r"(?:\p{Emoji_Presentation}|\p{Extended_Pictographic})\uFE0F?\p{Emoji_Modifier}?"
_EMOJI = regex.compile(
    rf"(?:\p{{Regional_Indicator}}{{2}}|[0-9#*]\uFE0F?\u20E3|"
    rf"\U0001F3F4[\U000E0061-\U000E007A]{{2,7}}\U000E007F|"
    rf"{_EMOJI_UNIT}(?:\u200D{_EMOJI_UNIT})*)"
)


class SentMessage(TypedDict):
    messageId: str
    timestamp: str
    success: bool


class ChatResult(TypedDict):
    ok: bool


@dataclass(frozen=True)
class Admission:
    room: MeetRoom
    history: History
    participant: str
    name: str
    can_moderate: bool

    def check_can_send(self) -> None:
        if self.room.host_only_chat and not self.can_moderate:
            frappe.throw(
                _("Only hosts and co-hosts can send messages or add reactions right now."),
                frappe.PermissionError,
            )

    def check_rate(self) -> None:
        if not self.history.consume_rate(self.participant):
            frappe.throw(_("Too many chat updates. Try again shortly."), frappe.RateLimitExceededError)


def _admission(
    meeting_id: str, call_id: str, connection_id: str, guest_id: str | None, guest_session_token: str | None
) -> Admission:
    _redact_guest_proof_from_request()
    room = media.room_doc(meeting_id, lock=True)
    call = media.current_call(room, call_id)
    user, lease, _ = media.admitted_connection(room, call, connection_id, guest_id, guest_session_token)
    name = lease.guest_name if lease else frappe.get_cached_value("User", user, "full_name") or user
    return Admission(
        room,
        media.chat_history_for(room, call, lease),
        media_route.subject(user),
        name,
        not lease and room.is_host_or_cohost(user),
    )


@frappe.whitelist(allow_guest=True, methods=["POST"])
def history(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> Snapshot:
    admitted = _admission(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    return admitted.history.snapshot(bool(admitted.room.host_only_chat))


@frappe.whitelist(allow_guest=True, methods=["POST"])
def send(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    message: str,
    reply_to_id: str | None = None,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> SentMessage:
    admitted = _admission(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    admitted.check_can_send()
    admitted.check_rate()
    if not message.strip():
        frappe.throw(_("Invalid chat message"))
    try:
        message_size = len(message.encode("utf-8"))
    except UnicodeEncodeError:
        frappe.throw(_("Invalid chat message"))
    if message_size > chat_history.MAX_TEXT_BYTES:
        frappe.throw(_("This message is too long. Shorten it and try again."))

    outgoing: Message = {
        "messageId": str(uuid4()),
        "fromUser": admitted.participant,
        "fromName": admitted.name,
        "message": message,
        "timestamp": datetime.now(UTC).isoformat(),
    }
    if reply_to_id is not None:
        pinned = admitted.history.pinned()
        original = (
            pinned
            if pinned and pinned["messageId"] == reply_to_id
            else next(
                (item for item in admitted.history.messages() if item["messageId"] == reply_to_id), None
            )
        )
        if original is None:
            frappe.throw(_("Message is no longer available to reply to"))
        outgoing["replyTo"] = {
            "messageId": original["messageId"],
            "fromName": original["fromName"],
            "message": original["message"],
        }
    admitted.history.append(outgoing)
    return {"success": True, "messageId": outgoing["messageId"], "timestamp": outgoing["timestamp"]}


@frappe.whitelist(allow_guest=True, methods=["POST"])
def react(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    message_id: str,
    emoji: str,
    active: bool,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> ChatResult:
    admitted = _admission(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    admitted.check_rate()
    if len(emoji.encode("utf-16-le", errors="replace")) > 64 or not _EMOJI.fullmatch(emoji):
        frappe.throw(_("Invalid chat reaction"))
    if active:
        admitted.check_can_send()
    if not any(item["messageId"] == message_id for item in admitted.history.messages()):
        frappe.throw(_("Message is no longer available to react to"))
    reactions = admitted.history.reactions(message_id)
    reaction = next((item for item in reactions if item["emoji"] == emoji), None)
    if reaction is None and active:
        if len(reactions) >= chat_history.MAX_REACTIONS:
            frappe.throw(_("This message has reached the limit for different reactions"))
        reactions.append({"emoji": emoji, "userIds": [admitted.participant]})
    elif reaction and active and admitted.participant not in reaction["userIds"]:
        reaction["userIds"].append(admitted.participant)
    elif reaction and not active and admitted.participant in reaction["userIds"]:
        reaction["userIds"].remove(admitted.participant)
        if not reaction["userIds"]:
            reactions.remove(reaction)
    else:
        return {"ok": True}
    admitted.history.set_reactions({"messageId": message_id, "reactions": reactions})
    return {"ok": True}


@frappe.whitelist(allow_guest=True, methods=["POST"])
def pin(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    message_id: str,
    action: Literal["pin", "unpin"],
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> ChatResult:
    admitted = _admission(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    if not admitted.can_moderate:
        frappe.throw(_("Only hosts and co-hosts can pin messages"), frappe.PermissionError)
    admitted.check_rate()
    existing = admitted.history.pinned()
    if action == "unpin":
        if existing and existing["messageId"] == message_id:
            admitted.history.set_pin(None)
    elif not existing or existing["messageId"] != message_id:
        message = next(
            (item for item in admitted.history.messages() if item["messageId"] == message_id), None
        )
        if message is None:
            frappe.throw(_("Message is no longer available to pin"))
        admitted.history.set_pin(message)
    return {"ok": True}
