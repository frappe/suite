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
from suite.utils.rate_limiter import dynamic_rate_limit

_EMOJI_UNIT = r"(?:\p{Emoji_Presentation}|\p{Extended_Pictographic})\uFE0F?\p{Emoji_Modifier}?"
_EMOJI = regex.compile(
    rf"(?:\p{{Regional_Indicator}}{{2}}|[0-9#*]\uFE0F?\u20E3|"
    rf"\U0001F3F4[\U000E0061-\U000E007A]{{2,7}}\U000E007F|"
    rf"{_EMOJI_UNIT}(?:\u200D{_EMOJI_UNIT})*)"
)


JS_STRING_TRIM_WHITESPACE = "\t\n\v\f\r \u00a0\u1680\u2000\u2001\u2002\u2003\u2004\u2005\u2006\u2007\u2008\u2009\u200a\u2028\u2029\u202f\u205f\u3000\ufeff"


class ChatRestricted(frappe.PermissionError):
    pass


class SentMessage(TypedDict):
    messageId: str
    timestamp: str
    success: bool


class ChatResult(TypedDict):
    ok: bool


def _utf8_size_as_encoded_by_javascript(text: str) -> int:
    return len(text.encode("utf-16-le", "surrogatepass").decode("utf-16-le", "replace").encode())


def is_emoji(emoji: str) -> bool:
    return len(emoji.encode("utf-16-le", errors="replace")) <= 64 and bool(_EMOJI.fullmatch(emoji))


def _restricted(admitted: Admission) -> bool:
    return bool(admitted.room.host_only_chat and not admitted.can_moderate)


def _validate_message(admitted: Admission, message: str) -> None:
    if not isinstance(message, str):
        frappe.throw(_("Invalid chat message"))
    limit = chat_history.MAX_TEXT_BYTES
    if admitted.encrypted:
        limit = chat_history.encrypted_size(limit)
        if not chat_history.CIPHERTEXT.fullmatch(message):
            frappe.throw(_("Invalid chat message"))
    if _utf8_size_as_encoded_by_javascript(message) > limit:
        frappe.throw(_("This message is too long. Shorten it and try again."))
    if not message.strip(JS_STRING_TRIM_WHITESPACE) or not admitted.name:
        frappe.throw(_("Invalid chat message"))
    if _restricted(admitted):
        frappe.throw(_("Only hosts and co-hosts can send messages right now."), ChatRestricted)


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def edit(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    message_id: str,
    message: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> ChatResult:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    _validate_message(admitted, message)
    if not admitted.history.edit(admitted.participant, message_id, message):
        frappe.throw(_("You can only edit your own available messages."), frappe.PermissionError)
    return {"ok": True}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def history(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> Snapshot:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token, lock=False)
    return admitted.history.snapshot(bool(admitted.room.host_only_chat), participant=admitted.participant)


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def send(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    message: str,
    reply_to_id: str | None = None,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
    client_id: str | None = None,
) -> SentMessage:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    _validate_message(admitted, message)
    if client_id is not None and (not isinstance(client_id, str) or len(client_id) > 64):
        frappe.throw(_("Invalid client ID"))
    if client_id and (sent := admitted.history.sent(admitted.participant, client_id)):
        return {"success": True, "messageId": sent["messageId"], "timestamp": sent["timestamp"]}

    outgoing: Message = {
        "roomId": f"{frappe.local.site}::{meeting_id}",
        "messageId": str(uuid4()),
        "fromUser": admitted.participant,
        "fromName": admitted.name,
        "message": message,
        "timestamp": datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z"),
    }
    if client_id:
        outgoing["clientId"] = client_id
    if reply_to_id is not None:
        pinned = admitted.history.pinned()
        original = (
            pinned
            if pinned and pinned["messageId"] == reply_to_id
            else next(
                (
                    item
                    for item in admitted.history.visible_messages(admitted.participant)
                    if item["messageId"] == reply_to_id
                ),
                None,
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


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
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
    if (
        not isinstance(message_id, str)
        or not isinstance(emoji, str)
        or not is_emoji(emoji)
        or type(active) is not bool
    ):
        frappe.throw(_("Invalid chat reaction"))
    if active and _restricted(admitted):
        frappe.throw(_("Only hosts and co-hosts can add reactions right now."), frappe.PermissionError)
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
    admitted.history.set_reactions({"messageId": message_id, "reactions": reactions})
    return {"ok": True}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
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
    if not isinstance(message_id, str) or not message_id or action not in ("pin", "unpin"):
        frappe.throw(_("Invalid chat message"))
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
        pinned: chat_history.PinnedMessage = {
            "messageId": message["messageId"],
            "fromUser": message["fromUser"],
            "fromName": message["fromName"],
            "message": message["message"],
            "timestamp": message["timestamp"],
        }
        if message.get("edited"):
            pinned["edited"] = True
        if "replyTo" in message:
            pinned["replyTo"] = message["replyTo"]
        admitted.history.set_pin(pinned)
    return {"ok": True}
