"""Chat commands for participants admitted to an alternate media call."""

from __future__ import annotations

from datetime import UTC, datetime
from typing import Literal, TypedDict
from uuid import uuid4

import frappe
import regex
from frappe import _

from suite.meet import chat_history
from suite.meet.api.call_admission import Admission, admit
from suite.meet.chat_history import Message, Snapshot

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


def is_emoji(emoji: str) -> bool:
    return len(emoji.encode("utf-16-le", errors="replace")) <= 64 and bool(_EMOJI.fullmatch(emoji))


def _check_can_send(admitted: Admission) -> None:
    if admitted.room.host_only_chat and not admitted.can_moderate:
        frappe.throw(
            _("Only hosts and co-hosts can send messages or add reactions right now."),
            frappe.PermissionError,
        )


@frappe.whitelist(allow_guest=True, methods=["POST"])
def history(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> Snapshot:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    return admitted.history.snapshot(bool(admitted.room.host_only_chat), participant=admitted.participant)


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
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    _check_can_send(admitted)
    admitted.check_rate(_("Too many chat updates. Try again shortly."))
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
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    admitted.check_rate(_("Too many chat updates. Try again shortly."))
    if not is_emoji(emoji):
        frappe.throw(_("Invalid chat reaction"))
    if active:
        _check_can_send(admitted)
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
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    if not admitted.can_moderate:
        frappe.throw(_("Only hosts and co-hosts can pin messages"), frappe.PermissionError)
    admitted.check_rate(_("Too many chat updates. Try again shortly."))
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
