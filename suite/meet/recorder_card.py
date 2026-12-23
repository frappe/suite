"""The card a Recording Artifact shows for a Content Share, told to Flock (ADR 0018).

The recorder never opens the shared document. Suite tells Flock the share's title, the Sharer's name
and the kind of document after each change that commits, and again while the Sharer keeps the share
alive, so a Flock that restarted learns it back. Telling is best effort: a refused or failed request
never affects the share.
"""

import time

import frappe
from frappe import _

from suite.meet import flock, media_route

MAX_TITLE = 200
MAX_NAME = 140
KINDS = {
    "Writer Document": "document",
    "Sheet": "spreadsheet",
    "Presentation": "presentation",
    "Drawing": "whiteboard",
}


def tell(room, card: dict | None) -> None:
    """Queue `card` for `room`'s call to Flock once the caller's transaction commits; None clears it.

    The request runs in a short job, so a slow Flock never holds up the caller. The sequence is in
    microseconds, taken now, so of two changes the later one wins however the jobs run. Flock gets no
    card while recording is off for the site, so a document's title is not sent where nothing can show it.
    """
    call = media_route.load(room)
    if not call or not call.get("session"):
        return
    if card and not frappe.get_cached_doc("Meet Settings").enable_recording:
        return

    frappe.enqueue(
        "suite.meet.recorder_card.send_to_flock",
        queue="short",
        enqueue_after_commit=True,
        card=card,
        sequence=time.time_ns() // 1_000,
        project=call["project"],
        session=call["session"],
    )


def card(title: str | None, sharer_name: str, content_doctype: str) -> dict:
    """Answer the card for a share of `content_doctype` titled `title`, cut to what Flock takes."""
    return {
        "title": ((title or "").strip() or _("Untitled"))[:MAX_TITLE],
        "sharer_name": (sharer_name.strip() or _("Someone"))[:MAX_NAME],
        "kind": KINDS[content_doctype],
    }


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
