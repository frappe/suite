"""Server-owned call pin and its transport to Flock."""

import hashlib
import json
import re
import time
from urllib.parse import urlsplit
from uuid import uuid4

import frappe
from frappe import _

from suite.meet import chat_history, flock
from suite.suite_core.utils import muted_messages

DENIED = {"unavailable": "denied"}
UNCONNECTED = {"unavailable": "unconnected"}
HUMAN_EMPTY_GRACE_SECONDS = 60
JOINING_TIMEOUT_SECONDS = 30
STARTING_PIN_TIMEOUT_SECONDS = 30


def load(room):
    raw = room.get("media_call")
    return json.loads(raw) if raw else None


def save(room, call):
    value = json.dumps(call, separators=(",", ":")) if call else None
    frappe.db.set_value("Meet Room", room.name, "media_call", value, update_modified=False)
    room.media_call = value


def present(call):
    slots = (call.get("connections") or {}).items()
    return [user for user, slot in slots if slot.get("endpoint") and not slot.get("away")]


def in_use(slot):
    """Whether another page holds this place: one that closed, or never finished joining, does not."""
    if slot.get("away"):
        return False
    joining = slot.get("joining")
    return joining is None or time.time() - joining < JOINING_TIMEOUT_SECONDS


def update_empty_grace(call):
    if present(call):
        call.pop("empty_until", None)
        call.pop("end_operation", None)
    elif "empty_until" not in call:
        call.update(empty_until=time.time() + HUMAN_EMPTY_GRACE_SECONDS, end_operation=uuid4().hex)


def set_away(room_id, participant, away):
    """Flock can report a closed page late, so the person keeps their place and an open page clears the mark."""
    if not frappe.db.exists("Meet Room", room_id):
        return
    room = frappe.get_doc("Meet Room", room_id, for_update=True)
    call = load(room)
    if not call or call["state"] != "active":
        return
    for user, slot in call["connections"].items():
        if slot.get("endpoint") and subject(user) == participant:
            slot["away"] = away
            slot.pop("joining", None)
            update_empty_grace(call)
            save(room, call)


def access_denied():
    frappe.throw(_("Meeting access denied"), frappe.PermissionError)


def unavailable():
    frappe.throw(_("The meeting media service is unavailable. Try again shortly."))


def endpoint(value, *, websocket=False):
    if not isinstance(value, str):
        return None
    try:
        url = urlsplit(value)
        _ = url.port
    except ValueError:
        return None
    secure, local = ("wss", "ws") if websocket else ("https", "http")
    if not url.hostname or url.username or url.password or url.query or url.fragment:
        return None
    if url.scheme == secure or (url.scheme == local and url.hostname in ("127.0.0.1", "::1", "localhost")):
        return value.rstrip("/")


def signaling_endpoint(api_url):
    url = urlsplit(api_url)
    return f"{'wss' if url.scheme == 'https' else 'ws'}://{url.netloc}{url.path}/signal"


def options() -> dict:
    values = frappe.conf.get("meet_media_platform")
    return values if isinstance(values, dict) else {}


def configuration(room):
    """How a new call runs on Flock, or ``None`` without a connection. A wrong option keeps its default."""
    try:
        with muted_messages():
            connection = flock.get_client().connection
    except frappe.ValidationError:
        return None
    api_url = endpoint(connection["flock_url"])
    project = connection["flock_project"]
    if not (api_url and re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", project)):
        return None
    transport, grant_ttl = options().get("transport"), options().get("grant_ttl")
    if transport not in ("direct-or-relay", "relay-udp", "relay-tcp"):
        transport = "direct-or-relay"
    if type(grant_ttl) is not int or not 15 <= grant_ttl <= 300:
        grant_ttl = 300
    return {
        "project": project,
        "api_url": api_url,
        "signaling_url": signaling_endpoint(api_url),
        "transport": transport,
        "grant_ttl": grant_ttl,
        "encrypted": bool(room.e2ee_enabled),
    }


def captions_allowed(room) -> bool:
    return bool(options().get("captions")) and not room.e2ee_enabled


def public_route(room, call):
    from suite.meet import media_recording

    return {
        "call": call.get("id"),
        "end_to_end_encrypted": bool(call.get("encrypted")),
        "e2ee_pending": bool(room.e2ee_enabled and not call.get("encrypted")),
        "transport": call.get("transport", "direct-or-relay"),
        "recording": media_recording.allowed(room),
        "transcription": media_recording.transcription_allowed(room),
        "captions": captions_allowed(room),
    }


def platform(call, operation, **payload):
    return flock_call(call["project"], operation, {"room": call["room"], **payload})


def flock_call(project, operation, payload=None):
    client = flock.get_client()
    if client.connection["flock_project"] != project:
        unavailable()
    try:
        return client.call(operation, payload)
    except flock.FlockRefusedError:
        unavailable()


def describe(room):
    """What the page shows before joining. It only reads: the next join retires a finished call."""
    call = load(room)
    if call and not finished(call):
        return public_route(room, call)
    config = configuration(room)
    return public_route(room, config) if config else UNCONNECTED


def check_session(call, observed):
    if (
        not observed
        or observed.get("project") != call["project"]
        or observed.get("room") != call["room"]
        or not observed.get("session")
        or type(observed.get("incarnation")) is not int
    ):
        unavailable()
    if call.get("session") and (
        observed["session"] != call["session"] or observed["incarnation"] != call["incarnation"]
    ):
        unavailable()


def finished(call):
    if call["state"] == "starting":
        started_at = call.get("started_at")
        return started_at is None or time.time() - started_at >= STARTING_PIN_TIMEOUT_SECONDS
    return call["state"] == "ending" or time.time() >= call.get("empty_until", float("inf"))


def release_retired_call(room, call):
    if call["state"] == "starting":
        if not finished(call):
            return False
        save(room, None)
        return True
    if call.get("empty_until"):
        if not finished(call):
            return False
        call.pop("empty_until")
        call["state"] = "ending"
        save(room, call)
    if call["state"] == "ending":
        end_call(call)
    if call["state"] not in ("active", "ending"):
        return False
    observed = platform(call, "sessions/get", retire_idle=True)
    check_session(call, observed)
    if observed["status"] != "ended":
        return False
    chat_history.History(call["id"]).clear()
    save(room, None)
    return True


def open_call(room, expected):
    call = load(room)
    if expected and (not call or expected != call["id"]):
        access_denied()
    if call and release_retired_call(room, call):
        if expected:
            return None
        call = None
    if call and call["state"] == "ending":
        return None
    if call and call["state"] == "active":
        return call
    if not call:
        config = configuration(room)
        if not config:
            return None
        call = {
            **config,
            "id": uuid4().hex,
            "state": "starting",
            "started_at": time.time(),
            "room": room.name,
            "connections": {},
        }
        save(room, call)
        frappe.db.commit()
        room.lock_for_update()
        call = load(room)
        if not call:
            return None
        if call["state"] != "starting":
            return call if call["state"] == "active" else None

    observed = platform(call, "sessions/ensure", operation_id=call["id"], e2ee_required=False)
    check_session(call, observed)
    if observed["status"] != "active":
        unavailable()
    call.update(state="active", session=observed["session"], incarnation=observed["incarnation"])
    save(room, call)
    return call


def force_release_pin(room):
    call = load(room)
    if not call:
        return False
    if call.get("state") == "active" and call.get("session"):
        try:
            platform(
                call,
                "sessions/end",
                session=call["session"],
                operation_id=call.get("end_operation") or uuid4().hex,
            )
        except frappe.ValidationError:
            pass
    if call.get("id"):
        chat_history.History(call["id"]).clear()
    save(room, None)
    return True


def subject(user):
    return hashlib.sha256(f"{frappe.local.site}\0{user}".encode()).hexdigest()


def end_call(call):
    result = platform(call, "sessions/end", session=call["session"], operation_id=call["end_operation"])
    check_session(call, result)
    if not result.get("accepted"):
        unavailable()


def ban_guest(room, guest_id):
    call = load(room)
    if not call or call["state"] != "active":
        return
    result = platform(
        call,
        "moderation",
        kind="ban_subject",
        subject=subject(guest_id),
        session=call["session"],
        operation_id=uuid4().hex,
    )
    if not result.get("accepted"):
        unavailable()
    if call["connections"].pop(guest_id, None):
        chat_history.History(call["id"]).rotate(remove_hand=subject(guest_id))
    save(room, call)


def close_endpoint(call, user, endpoint_id):
    result = platform(
        call,
        "moderation",
        kind="close_endpoint",
        subject=subject(user),
        session=call["session"],
        endpoint=endpoint_id,
        operation_id=endpoint_id,
    )
    if not result.get("accepted"):
        unavailable()
    if not result.get("connections"):
        return
    deadline = time.monotonic() + 3
    while time.monotonic() < deadline:
        receipt = flock_call(call["project"], f"operations/{endpoint_id}")
        if (receipt.get("enforcement") or {}).get("delivered_at"):
            return
        time.sleep(0.1)
    unavailable()
