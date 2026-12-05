"""Server-owned media call pin and alternate platform transport."""

import hashlib
import json
import os
import re
import stat
import time
from urllib.parse import urlsplit
from uuid import uuid4

import frappe
import requests
from frappe import _

from suite.meet import chat_history

MEET = {"backend": "meet"}
HUMAN_EMPTY_GRACE_SECONDS = 60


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


def configuration(room):
    config = frappe.conf.get("meet_media_platform") or {}
    if not isinstance(config, dict) or room.e2ee_enabled or room.name not in config.get("rooms", []):
        return None
    api_url = endpoint(config.get("api_url"))
    signaling_url = endpoint(config.get("signaling_url"), websocket=True)
    exclusion_url = endpoint(config.get("meet_sfu_url"))
    sdk_url = config.get("sdk_url", "")
    project = config.get("project", "")
    transport = config.get("transport", "direct-or-relay")
    grant_ttl = config.get("grant_ttl", 300)
    if not (
        api_url
        and signaling_url
        and exclusion_url
        and re.fullmatch(r"/(?:files|assets)/[a-zA-Z0-9/_\-.]+\.m?js", sdk_url)
        and ".." not in sdk_url
        and re.fullmatch(r"[a-zA-Z0-9_-]{1,128}", project)
        and config.get("credential_file")
        and transport in ("direct-or-relay", "relay-udp", "relay-tcp")
        and type(grant_ttl) is int
        and 15 <= grant_ttl <= 300
    ):
        return None
    return {
        "project": project,
        "api_url": api_url,
        "signaling_url": signaling_url,
        "exclusion_url": exclusion_url,
        "sdk_url": sdk_url,
        "transport": transport,
        "grant_ttl": grant_ttl,
    }


def public_route(room, call):
    from suite.meet import media_recording

    return {
        "backend": "alternate",
        "call": call.get("id"),
        "sdk_url": call["sdk_url"],
        "end_to_end_encrypted": False,
        "e2ee_pending": bool(room.e2ee_enabled),
        "transport": call.get("transport", "direct-or-relay"),
        "recording": media_recording.allowed(room),
        "transcription": media_recording.transcription_allowed(room),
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


def read_credential(project):
    config = frappe.conf.get("meet_media_platform") or {}
    try:
        fd = os.open(config.get("credential_file", ""), os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
        with os.fdopen(fd) as stream:
            info = os.fstat(stream.fileno())
            if stat.S_ISREG(info.st_mode) and info.st_uid == os.getuid() and not info.st_mode & 0o077:
                credential = json.load(stream)
                if credential["id"] == project and isinstance(credential["secret"], str):
                    return credential["secret"]
    except (OSError, KeyError, TypeError, ValueError):
        pass
    credential = None
    unavailable()


def platform(call, operation, **payload):
    return authority_request(
        f"{call['api_url']}/v1/{operation}",
        read_credential(call["project"]),
        {"room": call["room"], **payload},
    )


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


def release_retired_call(room, call):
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
        receipt = authority_request(
            f"{call['api_url']}/v1/operations/{endpoint_id}", read_credential(call["project"])
        )
        if (receipt.get("enforcement") or {}).get("delivered_at"):
            return
        time.sleep(0.1)
    unavailable()
