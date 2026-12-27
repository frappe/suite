"""TOTP authenticator setup, confirmation, verification with replay protection, and removal."""

from __future__ import annotations

import base64
import io
import time
from typing import TypedDict
from urllib.parse import urlparse

import frappe
import pyotp
import pyqrcode
from frappe import _
from frappe.utils import cint
from frappe.utils.password import get_decrypted_password, set_encrypted_password

from suite.suite_core.security import challenges, notifications, policy, recovery_codes, sessions
from suite.suite_core.security.errors import LastMethodRequired, SecurityError

TOTP_PERIOD_SECONDS = 30
TOTP_VALID_WINDOW = 1
TOTP_SETUP_PURPOSE = "totp_setup"


class TotpSetupChallenge(TypedDict):
    challenge_id: str
    secret: str
    qr_svg_data_uri: str


class TotpConfirmResult(TypedDict):
    totp_enabled: bool
    recovery_codes: list[str] | None


def begin_setup(user: str) -> TotpSetupChallenge:
    """Create a pending TOTP secret without replacing any currently active authenticator."""
    challenges.require_fresh_proof(user)
    secret = pyotp.random_base32()
    account_label = frappe.db.get_value("User", user, "email") or user
    otpauth_uri = pyotp.TOTP(secret).provisioning_uri(
        name=account_label,
        issuer_name=_authenticator_entry_name(),
    )
    qr_svg_data_uri = _render_qr_svg_data_uri(otpauth_uri)
    challenge_id = challenges.create_challenge(
        purpose=TOTP_SETUP_PURPOSE,
        user=user,
        payload={"secret": secret},
    )
    return {
        "challenge_id": challenge_id,
        "secret": secret,
        "qr_svg_data_uri": qr_svg_data_uri,
    }


def confirm_setup(user: str, challenge_id: str, code: str) -> TotpConfirmResult:
    """Verify the first code from the pending TOTP secret and activate it."""
    challenges.require_fresh_proof_to_change_methods(user)
    cleaned = _normalize_code(code)
    record = challenges.peek_challenge(challenge_id, purpose=TOTP_SETUP_PURPOSE, user=user)
    secret = str(record["payload"].get("secret") or "")
    matched_step = _match_totp_step(secret, cleaned)
    if matched_step is None:
        frappe.throw(
            _(
                "That code doesn't match this QR code. Use the entry you just added for {0}. "
                "Codes from an earlier QR code won't work."
            ).format(_authenticator_entry_name()),
            SecurityError,
        )

    challenges.consume_challenge(challenge_id, purpose=TOTP_SETUP_PURPOSE, user=user)

    if not frappe.db.exists("Suite Security Factor", user):
        doc = frappe.get_doc({"doctype": "Suite Security Factor", "user": user})
        doc.insert(ignore_permissions=True)

    set_encrypted_password("Suite Security Factor", user, secret, fieldname="totp_secret")
    frappe.db.set_value(
        "Suite Security Factor",
        user,
        {
            "totp_confirmed": 1,
            "totp_last_used_step": matched_step,
        },
    )

    challenges.grant_fresh_proof(user, method="method_added")
    codes = recovery_codes.ensure_generated(user)
    notifications.record_event("totp_confirmed", user, "ok")
    notifications.notify_method_added(user, _("Authenticator app"))
    return {
        "totp_enabled": True,
        "recovery_codes": codes,
    }


def verify_code(user: str, code: str) -> bool:
    """Verify a 6-digit TOTP code for user, rejecting reuse within the validity window."""
    cleaned = _normalize_code(code)
    if len(cleaned) != 6 or not cleaned.isdigit():
        return False

    row = frappe.db.get_value(
        "Suite Security Factor",
        user,
        ["name", "totp_confirmed", "totp_last_used_step"],
        as_dict=True,
        for_update=True,
    )
    if row and cint(row.totp_confirmed):
        secret = get_decrypted_password(
            "Suite Security Factor", user, fieldname="totp_secret", raise_exception=False
        )
        if not secret:
            return False
        matched_step = _match_totp_step(secret, cleaned)
        if matched_step is None:
            return False
        last_step = cint(row.totp_last_used_step)
        if matched_step <= last_step:
            return False
        frappe.db.set_value(
            "Suite Security Factor",
            user,
            {"totp_last_used_step": matched_step},
        )
        return True

    return False


def remove_totp(user: str) -> None:
    """Remove the user's confirmed Suite TOTP authenticator."""
    challenges.require_fresh_proof_to_change_methods(user)
    methods = policy.enrolled_methods(user, for_update=True)
    if not methods["totp"]:
        return

    remaining_after = methods["total"] - 1
    if remaining_after <= 0 and policy.is_subject_to_policy(user):
        frappe.throw(
            _("Add another sign-in method before removing your authenticator app."), LastMethodRequired
        )

    clear(user)
    if remaining_after <= 0:
        recovery_codes.clear_codes(user)
        sessions.revoke_other_sessions(user)

    notifications.record_event("totp_removed", user, "ok")
    notifications.notify_method_removed(user, _("Authenticator app"))


def clear(user: str) -> None:
    if frappe.db.exists("Suite Security Factor", user):
        set_encrypted_password("Suite Security Factor", user, "", fieldname="totp_secret")
        frappe.db.set_value(
            "Suite Security Factor",
            user,
            {"totp_confirmed": 0, "totp_last_used_step": 0},
        )


def _authenticator_entry_name() -> str:
    """The address people sign in at, which tells this site apart from others in an authenticator app.

    A workspace name or passkey domain can be shared with another site that has its own codes.
    """
    site_policy = policy.get_site_policy()
    return urlparse(site_policy["trusted_sign_in_url"]).hostname or site_policy["rp_id"]


def _match_totp_step(secret: str, code: str, *, now_ts: float | None = None) -> int | None:
    if not secret or len(code) != 6 or not code.isdigit():
        return None
    ts = int(now_ts if now_ts is not None else time.time())
    current_step = ts // TOTP_PERIOD_SECONDS
    totp = pyotp.TOTP(secret, interval=TOTP_PERIOD_SECONDS)
    for offset in range(-TOTP_VALID_WINDOW, TOTP_VALID_WINDOW + 1):
        step = current_step + offset
        if totp.at(step * TOTP_PERIOD_SECONDS) == code:
            return step
    return None


def _normalize_code(code: str) -> str:
    return "".join(ch for ch in (code or "") if ch.isdigit())


def _render_qr_svg_data_uri(otpauth_uri: str) -> str:
    buf = io.BytesIO()
    pyqrcode.create(otpauth_uri).svg(buf, scale=4, quiet_zone=2)
    encoded = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/svg+xml;base64,{encoded}"
