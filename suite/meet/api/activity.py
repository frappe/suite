"""In-call reactions, hands and polls for alternate media calls."""

from datetime import UTC, datetime
from uuid import uuid4

import frappe
from frappe import _

from suite.meet import media_route
from suite.meet.api.call_admission import admit
from suite.meet.api.chat import JS_STRING_TRIM_WHITESPACE, ChatResult
from suite.meet.chat_history import CIPHERTEXT, Poll, encrypted_size
from suite.utils.rate_limiter import dynamic_rate_limit

MAX_ACTIVE_POLLS = 10
MAX_POLL_TEXT_BYTES = 1500


def _timestamp() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds").replace("+00:00", "Z")


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def react(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    emoji: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> ChatResult:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    if not emoji:
        return {"ok": True}
    if not isinstance(emoji, str) or len(emoji) > 64:
        frappe.throw(_("Invalid reaction emoji"))
    admitted.history.broadcast(
        "reaction:message",
        {
            "roomId": meeting_id,
            "reaction": emoji,
            "fromUser": admitted.participant,
            "fromName": admitted.name,
            "timestamp": _timestamp(),
        },
    )
    return {"ok": True}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def hand(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    raised: bool,
    target: str | None = None,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> ChatResult:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    participant = admitted.participant
    if target is not None:
        if raised:
            media_route.access_denied()
        if not admitted.can_moderate:
            frappe.throw(_("Only host or co-host can control participants"), frappe.PermissionError)
        if not any(
            slot.get("endpoint") and media_route.subject(user) == target
            for user, slot in admitted.connections.items()
        ):
            frappe.throw(_("Target participant not found"))
        host = media_route.subject(admitted.room.owner)
        if target == host and participant != host:
            frappe.throw(_("Only the host can control the host"), frappe.PermissionError)
        if target not in admitted.history.hands():
            frappe.throw(_("Participant does not have a raised hand"))
        participant = target
    admitted.history.set_hand(participant, raised=raised, timestamp=_timestamp())
    return {"ok": True}


def _validate_encrypted_poll(question: str, options: list[str]) -> None:
    limit = encrypted_size(MAX_POLL_TEXT_BYTES)
    texts = [question, *options] if isinstance(options, list) else [question]
    if not all(isinstance(text, str) and len(text) <= limit and CIPHERTEXT.fullmatch(text) for text in texts):
        frappe.throw(_("Invalid poll data"))


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def create_poll(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    question: str,
    options: list[str],
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> Poll:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    if not admitted.can_moderate:
        frappe.throw(_("Only hosts can create polls"), frappe.PermissionError)
    if not question:
        frappe.throw(_("Invalid poll data"))
    if admitted.encrypted:
        _validate_encrypted_poll(question, options)
    elif (
        not question.strip(JS_STRING_TRIM_WHITESPACE)
        or len(question.encode("utf-16-le", errors="surrogatepass")) > 1000
    ):
        frappe.throw(_("Question must be between 1 and 500 characters."))
    if not isinstance(options, list) or not 2 <= len(options) <= 10:
        frappe.throw(_("Poll must have between 2 and 10 options"))
    if not admitted.encrypted and any(
        not isinstance(option, str)
        or not option.strip(JS_STRING_TRIM_WHITESPACE)
        or len(option.encode("utf-16-le", errors="surrogatepass")) > 400
        for option in options
    ):
        frappe.throw(_("Poll options must be between 1 and 200 characters."))

    polls = admitted.history.polls()
    if sum(item["poll"]["isActive"] for item in polls.values()) >= MAX_ACTIVE_POLLS:
        frappe.throw(_("A meeting can have up to 10 active polls."))
    poll: Poll = {
        "pollId": f"poll-{uuid4()}",
        "createdBy": admitted.participant,
        "createdByName": admitted.name,
        "question": question,
        "options": [
            {"id": f"opt-{uuid4()}", "text": option.strip(JS_STRING_TRIM_WHITESPACE), "votes": 0}
            for option in options
        ],
        "isActive": True,
        "createdAt": _timestamp(),
    }
    polls[poll["pollId"]] = {"poll": poll, "voters": []}
    admitted.history.set_polls(polls, "poll:new", poll)
    return poll


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def vote(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    poll_id: str,
    option_id: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> ChatResult:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    if admitted.is_guest:
        frappe.throw(_("Guests are not permitted to perform this action."), frappe.PermissionError)
    if not poll_id or not option_id:
        frappe.throw(_("Invalid vote data"))
    polls = admitted.history.polls()
    if not polls:
        frappe.throw(_("No polls in this room"))
    item = polls.get(poll_id)
    if not item:
        frappe.throw(_("Poll not found"))
    poll = item["poll"]
    if not poll["isActive"]:
        frappe.throw(_("Poll is closed"))
    if admitted.participant in item["voters"]:
        frappe.throw(_("You have already voted"))
    option = next((option for option in poll["options"] if option["id"] == option_id), None)
    if option is None:
        frappe.throw(_("Invalid option"))
    option["votes"] += 1
    item["voters"].append(admitted.participant)
    admitted.history.set_polls(polls, "poll:update", poll)
    return {"ok": True}
