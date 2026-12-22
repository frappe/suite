"""The card a Recording Artifact shows for a Content Share, told to the call's media backend (ADR 0018).

The recorder never opens the shared document. Suite tells the SFU the share's title, the Sharer's name
and the kind of document after each change that commits, and again while the Sharer keeps the share
alive, so an SFU that restarted learns it back. The SFU holds the newest card it was told and hands it
to the recorder in its projection. Telling is best effort: a refused or failed request never affects the
share. A call on Flock has its own recorder, so Flock is told instead, under the same rules.
"""

import time

import frappe
import jwt
import requests
from frappe import _

from suite.meet import flock, media_route

AUDIENCE = "meet-content-share"
TOKEN_TYPE = "meet-content-share+jwt"
TOKEN_LIFETIME = 60
MAX_TITLE = 200
MAX_NAME = 140
KINDS = {
    "Writer Document": "document",
    "Sheet": "spreadsheet",
    "Presentation": "presentation",
    "Drawing": "whiteboard",
}


def tell(room, card: dict | None) -> None:
    """Queue `card` for `room`'s call to its media backend once the caller's transaction commits; None clears it.

    The request runs in a short job, so a slow backend never holds up the caller. The sequence is in
    microseconds, taken now, so of two changes the later one wins however the jobs run. Flock gets no
    card while recording is off for the site, so a document's title is not sent where nothing can show it.
    """
    call = media_route.load(room)
    if call and not call.get("session"):
        return
    if call and card and not frappe.get_cached_doc("Meet Settings").enable_recording:
        return

    target = {"project": call["project"], "session": call["session"]} if call else {"room": room.name}
    frappe.enqueue(
        "suite.meet.recorder_card.send_to_flock" if call else "suite.meet.recorder_card.send",
        queue="short",
        enqueue_after_commit=True,
        card=card,
        sequence=time.time_ns() // 1_000,
        **target,
    )


def card(title: str | None, sharer_name: str, content_doctype: str) -> dict:
    """Answer the card for a share of `content_doctype` titled `title`, cut to what the SFU takes."""
    return {
        "title": ((title or "").strip() or _("Untitled"))[:MAX_TITLE],
        "sharer_name": (sharer_name.strip() or _("Someone"))[:MAX_NAME],
        "kind": KINDS[content_doctype],
    }


def send(room: str, card: dict | None, sequence: int) -> bool:
    """Post the card to the SFU; answer whether it took it. Never raises."""
    base = media_route.endpoint(frappe.conf.get("sfu_server_url"))
    secret = frappe.conf.get("sfu_secret")
    if not base or not secret:
        return False

    now = int(time.time())
    token = jwt.encode(
        {
            "aud": AUDIENCE,
            "site": frappe.local.site,
            "room": room,
            "share": card,
            "sequence": sequence,
            "iat": now,
            "exp": now + TOKEN_LIFETIME,
            "jti": frappe.generate_hash(length=32),
        },
        secret,
        algorithm="HS256",
        headers={"typ": TOKEN_TYPE},
    )
    try:
        response = requests.post(
            f"{base}/v1/content-shares",
            headers={"Authorization": f"Bearer {token}"},
            timeout=(2, 5),
            allow_redirects=False,
        )
    except requests.RequestException:
        return False

    return response.status_code == 200


def send_to_flock(project: str, session: str, card: dict | None, sequence: int) -> bool:
    """Post the card to Flock for the call's session; answer whether it took it. Never raises."""
    payload = {"session": session, "share": card, "sequence": sequence}
    try:
        client = flock.get_client()
        if client.connection["flock_project"] != project:
            return False
        client.call("recording/content-share", payload)
    except (frappe.ValidationError, frappe.PermissionError):
        return False
    return True
