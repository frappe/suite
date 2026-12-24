"""The code Frappe's own 2FA sends by email or SMS.

A site can require Frappe's 2FA from someone who has no authenticator yet. Their password alone must
not sign them in, or whoever knows it could enroll a factor of their own.
"""

import time

import frappe
import pyotp
from frappe import _
from frappe.twofactor import get_otpsecret_for_, get_verification_obj


def send(user: str) -> int:
    """Send the code the way the site's 2FA method does, and return the token it was made from."""
    secret = get_otpsecret_for_(user)
    token = int(pyotp.TOTP(secret).at(time.time()))
    if not get_verification_obj(user, token, secret).get("token_delivery"):
        frappe.throw(
            _("Could not send your verification code. Ask your administrator for help."),
            frappe.AuthenticationError,
        )
    return token


def matches(user: str, code: str, token: int) -> bool:
    return pyotp.HOTP(get_otpsecret_for_(user)).verify((code or "").strip(), int(token))
