"""The code Frappe's own 2FA sends by email or SMS.

A site can require Frappe's 2FA from someone who has no authenticator yet. Their password alone must
not sign them in, or whoever knows it could enroll a factor of their own.
"""

import secrets

import frappe
import pyotp
from frappe import _
from frappe.twofactor import get_otpsecret_for_, get_verification_obj

_COUNTERS = 2**31


def send(user: str) -> int:
    """Send a code the way the site's 2FA method does, and return the counter it was made from.

    The counter is random, so that each sign-in gets a code that works for no other.
    """
    counter = secrets.randbelow(_COUNTERS)
    delivery = get_verification_obj(user, counter, get_otpsecret_for_(user)) or {}
    if not delivery.get("token_delivery"):
        frappe.throw(
            _("Could not send your verification code. Ask your administrator for help."),
            frappe.AuthenticationError,
        )
    return counter


def matches(user: str, code: str, counter: int) -> bool:
    return pyotp.HOTP(get_otpsecret_for_(user)).verify((code or "").strip(), counter)
