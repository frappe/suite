"""The 6-digit code a page that verifies the booker's email mails before a booking is made
(specs/calendar/003-booking-pages.md, "Abuse").

A code is kept in the cache, hashed, for one page and one address. It is checked before the
booking is tried and used up only once the booking is made, so a slot taken meanwhile leaves it
good for another time. Codes are limited per address here and per IP address on the route.
"""

import hashlib
import hmac
import secrets

import frappe
from frappe import _

LIFETIME = 10 * 60
MAX_TRIES = 5
MAX_SENT = 5
SENT_WINDOW = 60 * 60


class BookingCodeRefused(frappe.ValidationError):
    """The emailed code is missing, wrong, or used up."""

    http_status_code = 400


def issue(page: str, email: str) -> str:
    """A new code for `email` on `page`, replacing any earlier one. Raises
    `frappe.RateLimitExceededError` once the address has had `MAX_SENT` codes this hour."""

    sent_key = _key("sent", page, email)
    sent = frappe.cache.incr(frappe.cache.make_key(sent_key))
    if sent == 1:
        frappe.cache.expire_key(sent_key, SENT_WINDOW)
    if sent > MAX_SENT:
        frappe.throw(_("Too many codes for this email. Try again later."), frappe.RateLimitExceededError)

    code = f"{secrets.randbelow(10**6):06d}"
    frappe.cache.set_value(
        _key("code", page, email), {"hash": _hash(code), "tries": 0}, expires_in_sec=LIFETIME
    )
    return code


def check(page: str, email: str, code: str | None) -> None:
    """Raise `BookingCodeRefused` unless `code` is the one mailed to `email` for `page`. A wrong
    code counts as one of its `MAX_TRIES`; a right one stays good until `spend`."""

    key = _key("code", page, email)
    held = frappe.cache.get_value(key, use_local_cache=False)
    if not held or held["tries"] >= MAX_TRIES:
        frappe.throw(_("That code has expired. Ask for a new one."), BookingCodeRefused)
    if not code or not hmac.compare_digest(held["hash"], _hash(code.strip())):
        held["tries"] += 1
        frappe.cache.set_value(key, held, expires_in_sec=LIFETIME)
        frappe.throw(_("That code is not right."), BookingCodeRefused)


def spend(page: str, email: str) -> None:
    """Use up the code for `email` on `page`, once the booking it let through is made."""

    frappe.cache.delete_value(_key("code", page, email))


def _key(kind: str, page: str, email: str) -> str:
    return f"booking-code:{kind}:{page}:{hashlib.sha256(email.encode()).hexdigest()}"


def _hash(code: str) -> str:
    return hashlib.sha256(code.encode()).hexdigest()
