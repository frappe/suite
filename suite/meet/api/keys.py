"""Key exchange for participants admitted to an encrypted alternate call."""

from typing import TypedDict

import frappe
from frappe import _

from suite.meet import media_route
from suite.meet.api.call_admission import Admission, admit
from suite.meet.call_keys import CallKeys, KeyChanges
from suite.utils.rate_limiter import dynamic_rate_limit

MAX_KEY_PACKAGE = 4 * 1024
MAX_COMMIT = 64 * 1024
MAX_WELCOME = 512 * 1024
MAX_JOINS = 30


class KeyResult(TypedDict):
    accepted: bool


def _admitted(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    guest_id: str | None,
    guest_session_token: str | None,
    *,
    lock: bool = False,
) -> tuple[Admission, CallKeys]:
    admitted = admit(meeting_id, call_id, connection_id, guest_id, guest_session_token, lock=lock)
    if not admitted.encrypted:
        media_route.access_denied()
    return admitted, CallKeys(call_id, admitted.connections)


def _valid_sender(value: object) -> bool:
    return type(value) is int and 0 < value < 2**32


def _valid_text(value: object, limit: int) -> bool:
    return isinstance(value, str) and 0 < len(value) <= limit


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def offer(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    sender_id: int,
    key_package: str,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> KeyResult:
    admitted, keys = _admitted(meeting_id, call_id, connection_id, guest_id, guest_session_token, lock=True)
    if not _valid_sender(sender_id) or not _valid_text(key_package, MAX_KEY_PACKAGE):
        frappe.throw(_("Invalid encryption key message"))
    accepted = keys.offer(admitted.participant, sender_id, key_package)
    if accepted:
        admitted.history.broadcast("keys:changed", {})
    return {"accepted": accepted}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def commit(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    epoch: int,
    joined: list[int],
    commit: str | None = None,
    welcome: str | None = None,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> KeyResult:
    admitted, keys = _admitted(meeting_id, call_id, connection_id, guest_id, guest_session_token, lock=True)
    if (
        type(epoch) is not int
        or not isinstance(joined, list)
        or len(joined) > MAX_JOINS
        or not all(_valid_sender(item) for item in joined)
        or (commit is not None and not _valid_text(commit, MAX_COMMIT))
        or (welcome is not None and not _valid_text(welcome, MAX_WELCOME))
        or bool(joined) != (welcome is not None)
        or (commit is None and welcome is not None)
    ):
        frappe.throw(_("Invalid encryption key message"))
    accepted = keys.commit(admitted.participant, epoch, commit, welcome, joined)
    if accepted:
        admitted.history.broadcast("keys:changed", {})
    return {"accepted": accepted}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
def changes(
    meeting_id: str,
    call_id: str,
    connection_id: str,
    after: int,
    guest_id: str | None = None,
    guest_session_token: str | None = None,
) -> KeyChanges:
    admitted, keys = _admitted(meeting_id, call_id, connection_id, guest_id, guest_session_token)
    if type(after) is not int:
        frappe.throw(_("Invalid encryption key message"))
    return keys.changes(admitted.participant, after)
