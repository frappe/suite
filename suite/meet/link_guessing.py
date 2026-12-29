"""Slow down anyone trying meeting links until one works."""

import hashlib

import frappe
from frappe import _

WRONG_LINKS = 20
WINDOW = 60

_RECORD = """
redis.call('SADD', KEYS[1], ARGV[1])
if redis.call('TTL', KEYS[1]) < 0 then
    redis.call('EXPIRE', KEYS[1], ARGV[2])
end
"""


def refuse_guesser() -> None:
    """Refuse every link, right or wrong, to a caller who tried too many wrong ones.

    A working link has to be refused as well, or the answer would still tell it from a wrong one.
    """
    if frappe.cache.scard(_key()) >= WRONG_LINKS:
        frappe.throw(_("Too many attempts. Try again later."), frappe.RateLimitExceededError)


def record_wrong_link(meeting_id: str) -> None:
    """Remember a link that does not exist or that the caller may not open.

    Opening the same wrong link again does not count, so an office sent one wrong link is not refused.
    """
    frappe.cache.eval(_RECORD, 1, _key(), _digest(meeting_id), WINDOW)


def _key() -> bytes:
    user = frappe.session.user
    if user == "Guest":
        caller = f"ip:{getattr(frappe.local, 'request_ip', None) or 'unknown'}"
    else:
        caller = f"user:{user}"
    return frappe.cache.make_key(f"rl:suite.meet.api.wrong_links:{_digest(caller)}")


def _digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()
