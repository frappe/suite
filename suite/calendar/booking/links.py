"""The signed link in a booker's email that leads to their booking
(specs/calendar/003-booking-pages.md, "Reschedule and cancel").

The link names the booking and nothing else; whether it still works is decided by the booking
itself, so it never expires on its own. It is signed with a purpose of its own, so no other
signed Suite link can stand in for it.
"""

import base64
import hashlib
import hmac
import json

import frappe
from frappe import _
from frappe.utils import get_url

PURPOSE = "booking"


def manage_url(slug: str, booking: str) -> str:
    return get_url(f"/book/{slug}/{sign(booking)}", allow_header_override=False)


def sign(booking: str) -> str:
    body = _encode(json.dumps({"p": PURPOSE, "b": booking}, separators=(",", ":"), sort_keys=True).encode())
    return f"{body}.{_signature(body)}"


def booking_of(token: str) -> str | None:
    """The booking a token names, or None for a token this site did not sign for a booking."""

    try:
        body, signature = (token or "").split(".", 1)
        if not hmac.compare_digest(signature, _signature(body)):
            return None
        payload = json.loads(_decode(body))
    except (ValueError, TypeError):
        return None
    if not isinstance(payload, dict) or payload.get("p") != PURPOSE or not isinstance(payload.get("b"), str):
        return None
    return payload["b"]


def _signature(body: str) -> str:
    return _encode(hmac.new(_secret(), body.encode(), hashlib.sha256).digest())


def _secret() -> bytes:
    key = frappe.local.conf.get("encryption_key")
    if not key:
        frappe.throw(_("Site encryption key is not configured; cannot sign booking links."))
    return f"{PURPOSE}:{key}".encode()


def _encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).decode().rstrip("=")


def _decode(data: str) -> bytes:
    return base64.urlsafe_b64decode(data + "=" * (-len(data) % 4))
