"""Server-owned media call pin and alternate platform transport."""

import hashlib
import json
import re
import time
from urllib.parse import urlsplit
from uuid import uuid4

import frappe
import requests
from frappe import _

from suite.meet import chat_history, flock

MEET = {"backend": "meet"}
HUMAN_EMPTY_GRACE_SECONDS = 60
STARTING_PIN_TIMEOUT_SECONDS = 30


def load(room):
    raw = room.get("media_call")
    return json.loads(raw) if raw else None


def save(room, call):
    value = json.dumps(call, separators=(",", ":")) if call else None
    frappe.db.set_value("Meet Room", room.name, "media_call", value, update_modified=False)
    room.media_call = value


def require_meet(room):
    if load(room):
        frappe.throw(_("The current call uses a different media backend"), frappe.PermissionError)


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


E2E_ALL_ROOMS_CACHE_KEY = "meet:e2e:flock_all_rooms"


def _e2e_all_rooms_enabled() -> bool:
    return bool(frappe.conf.get("allow_tests") and frappe.cache.get_value(E2E_ALL_ROOMS_CACHE_KEY))


def flock_rooms() -> set[str]:
    return {row.room for row in frappe.get_cached_doc("Meet Settings").get("flock_rooms") or []}


def enabled() -> bool:
    return bool(frappe.conf.get("meet_media_platform")) and (bool(flock_rooms()) or _e2e_all_rooms_enabled())


def signaling_endpoint(api_url):
    url = urlsplit(api_url)
    return f"{'wss' if url.scheme == 'https' else 'ws'}://{url.netloc}{url.path}/signal"


def configuration(room):
    config = frappe.conf.get("meet_media_platform") or {}
    if not isinstance(config, dict) or (room.name not in flock_rooms() and not _e2e_all_rooms_enabled()):
        return None
    try:
        connection = flock.get_client().connection
    except frappe.ValidationError:
        return None
    api_url = endpoint(connection["flock_url"])
    exclusion_url = endpoint(config.get("meet_sfu_url"))
    project = connection["flock_project"]
    transport = config.get("transport", "direct-or-relay")
    grant_ttl = config.get("grant_ttl", 300)
    if not (
        api_url
        and exclusion_url
        and re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", project)
        and transport in ("direct-or-relay", "relay-udp", "relay-tcp")
        and type(grant_ttl) is int
        and 15 <= grant_ttl <= 300
    ):
        return None
    return {
        "project": project,
        "api_url": api_url,
        "signaling_url": signaling_endpoint(api_url),
        "exclusion_url": exclusion_url,
        "transport": transport,
        "grant_ttl": grant_ttl,
        "encrypted": bool(room.e2ee_enabled),
    }


def captions_allowed(room) -> bool:
    config = frappe.conf.get("meet_media_platform") or {}
    return isinstance(config, dict) and bool(config.get("captions")) and not room.e2ee_enabled


def public_route(room, call):
    from suite.meet import media_recording

    return {
        "backend": "alternate",
        "call": call.get("id"),
        "end_to_end_encrypted": bool(call.get("encrypted")),
        "e2ee_pending": bool(room.e2ee_enabled and not call.get("encrypted")),
        "transport": call.get("transport", "direct-or-relay"),
        "recording": media_recording.allowed(room),
        "transcription": media_recording.transcription_allowed(room),
        "captions": captions_allowed(room),
    }


def authority_request(url, credential, payload=None):
    result = _send_authority_request(url, credential, payload)
    del credential
    if result is None:
        unavailable()
    return result


def _send_authority_request(url, credential, payload):
    try:
        response = requests.request(
            "POST" if payload is not None else "GET",
            url,
            json=payload,
            headers={"Authorization": f"Bearer {credential}"},
            timeout=(2, 5),
            allow_redirects=False,
        )
        if response.status_code == 200:
            return response.json()
    except (requests.RequestException, ValueError):
        pass
    return None


def exclusion(room, call, action):
    return authority_request(
        f"{call['exclusion_url']}/internal/media-exclusion",
        frappe.conf.get("sfu_secret", ""),
        {"site": frappe.local.site, "room": room.name, "owner": call["id"], "action": action},
    ).get("status")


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
    call = load(room)
    if call:
        return public_route(room, call)
    config = configuration(room)
    if not config or room.has_active_recording():
        return MEET
    status = exclusion(room, {**config, "id": "0" * 32}, "status")
    if status == "busy":
        return MEET
    if status != "available":
        unavailable()
    return public_route(room, config)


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


def _release_exclusion(room, call):
    if not call.get("exclusion_url"):
        return
    if exclusion(room, call, "release") not in ("released", "conflict"):
        unavailable()


def release_retired_call(room, call):
    if call["state"] == "starting":
        started_at = call.get("started_at")
        if started_at is not None and time.time() - started_at < STARTING_PIN_TIMEOUT_SECONDS:
            return False
        _release_exclusion(room, call)
        save(room, None)
        return True
    if empty_until := call.get("empty_until"):
        if time.time() < empty_until:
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
    if exclusion(room, call, "release") != "released":
        unavailable()
    chat_history.History(call["id"]).clear()
    save(room, None)
    return True


def open_call(room, expected):
    call = load(room)
    if expected and (not call or expected != call["id"]):
        access_denied()
    if call and release_retired_call(room, call):
        return None
    if call and call["state"] == "ending":
        return None
    if call and call["state"] == "active":
        return call
    if not call:
        if room.has_active_recording():
            return None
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

    status = exclusion(room, call, "acquire")
    if status == "busy":
        save(room, None)
        return None
    if status != "held":
        unavailable()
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
    _release_exclusion(room, call)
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
