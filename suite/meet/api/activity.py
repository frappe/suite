"""In-call reactions, hands and polls for alternate media calls."""

from datetime import UTC, datetime
from uuid import uuid4

import frappe
from frappe import _

from suite.meet import media_route
from suite.meet.api.call_admission import Admission, admit
from suite.meet.api.chat import ChatResult, is_emoji
from suite.meet.chat_history import Poll

MAX_ACTIVE_POLLS = 10


def _timestamp() -> str:
    return datetime.now(UTC).isoformat()


def _check_rate(admitted: Admission) -> None:
    admitted.check_rate(_("Too many meeting actions. Try again shortly."), activity="call")


def _check_moderator(admitted: Admission) -> None:
    if not admitted.can_moderate:
        frappe.throw(_("Only hosts and co-hosts can manage polls"), frappe.PermissionError)


@frappe.whitelist(allow_guest=True, methods=["POST"])
def react(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    emoji: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> ChatResult:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    _check_rate(admitted)
    if not is_emoji(emoji):
        frappe.throw(_("Invalid meeting reaction"))
    admitted.history.broadcast_reaction(
        {
            "roomId": meeting_id,
            "reaction": emoji,
            "fromUser": admitted.participant,
            "fromName": admitted.name,
            "timestamp": _timestamp(),
        }
    )
    return {"ok": True}


@frappe.whitelist(allow_guest=True, methods=["POST"])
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
    if target is not None and target != participant:
        host = media_route.subject(admitted.room.owner)
        if raised or not admitted.can_moderate or (target == host and participant != host):
            media_route.access_denied()
        if not any(
            slot.get("endpoint") and media_route.subject(user) == target
            for user, slot in admitted.connections.items()
        ):
            media_route.access_denied()
        participant = target
    _check_rate(admitted)
    admitted.history.set_hand(participant, raised=raised, timestamp=_timestamp())
    return {"ok": True}


@frappe.whitelist(allow_guest=True, methods=["POST"])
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
    _check_moderator(admitted)
    _check_rate(admitted)
    if not question.strip() or len(question.encode("utf-16-le", errors="replace")) > 1000:
        frappe.throw(_("Question must be between 1 and 500 characters."))
    if not isinstance(options, list) or not 2 <= len(options) <= 10:
        frappe.throw(_("Poll must have between 2 and 10 options"))
    if any(
        not isinstance(option, str)
        or not option.strip()
        or len(option.encode("utf-16-le", errors="replace")) > 400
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
        "options": [{"id": f"opt-{uuid4()}", "text": option.strip(), "votes": 0} for option in options],
        "isActive": True,
        "createdAt": _timestamp(),
    }
    polls[poll["pollId"]] = {"poll": poll, "voters": []}
    admitted.history.set_polls(polls, "poll:new", poll)
    return poll


@frappe.whitelist(allow_guest=True, methods=["POST"])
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
    _check_rate(admitted)
    polls = admitted.history.polls()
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


@frappe.whitelist(allow_guest=True, methods=["POST"])
def close_poll(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    poll_id: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> ChatResult:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    _check_moderator(admitted)
    _check_rate(admitted)
    polls = admitted.history.polls()
    if (item := polls.get(poll_id)) is None:
        frappe.throw(_("Poll not found"))
    poll = item["poll"]
    if poll["isActive"]:
        poll["isActive"] = False
        admitted.history.set_polls(polls, "poll:update", poll)
    return {"ok": True}
