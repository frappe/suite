"""TOTP authenticator setup, confirmation, verification with replay protection, and removal."""

from __future__ import annotations

import base64
import io
import time
from typing import TypedDict

import frappe
import pyotp
import pyqrcode
from frappe import _
from frappe.utils import cint, now_datetime
from frappe.utils.password import get_decrypted_password, set_encrypted_password

from suite.suite_core.security import challenges, notifications, policy, recovery_codes, sessions
from suite.suite_core.security.errors import LastMethodRequired, SecurityError

TOTP_PERIOD_SECONDS = 30
TOTP_VALID_WINDOW = 1
TOTP_SETUP_PURPOSE = "totp_setup"
_LEGACY_REPLAY_PREFIX = "suite:sec:legacy_totp:"


class TotpSetupChallenge(TypedDict):
    challenge_id: str
    secret: str
    otpauth_uri: str
    qr_svg_data_uri: str


class TotpConfirmResult(TypedDict):
    totp_enabled: bool
    recovery_codes: list[str] | None


def begin_setup(user: str) -> TotpSetupChallenge:
    """Create a pending TOTP secret without replacing any currently active authenticator."""
    challenges.require_fresh_proof(user)
    secret = pyotp.random_base32()
    site_policy = policy.get_site_policy()
    account_label = frappe.db.get_value("User", user, "email") or user
    otpauth_uri = pyotp.TOTP(secret).provisioning_uri(
        name=account_label,
        issuer_name=site_policy["rp_name"],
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
        "otpauth_uri": otpauth_uri,
        "qr_svg_data_uri": qr_svg_data_uri,
    }


def confirm_setup(user: str, challenge_id: str, code: str) -> TotpConfirmResult:
    """Verify the first code from the pending TOTP secret and activate it."""
    challenges.require_fresh_proof(user)
    cleaned = _normalize_code(code)
    record = challenges.peek_challenge(challenge_id, purpose=TOTP_SETUP_PURPOSE, user=user)
    secret = str(record["payload"].get("secret") or "")
    matched_step = _match_totp_step(secret, cleaned)
    if matched_step is None:
        frappe.throw(
            _("That verification code is not valid. Check your authenticator app and try again."),
            SecurityError,
        )

    challenges.consume_challenge(challenge_id, purpose=TOTP_SETUP_PURPOSE, user=user)

    frappe.db.get_value("User", user, "name", for_update=True)
    if not frappe.db.exists("Suite Security Factor", user):
        doc = frappe.get_doc({"doctype": "Suite Security Factor", "user": user})
        doc.insert(ignore_permissions=True)

    set_encrypted_password("Suite Security Factor", user, secret, fieldname="totp_secret")
    frappe.db.set_value(
        "Suite Security Factor",
        user,
        {
            "totp_confirmed": 1,
            "totp_confirmed_at": now_datetime(),
            "totp_last_used_step": matched_step,
            "totp_last_used_at": now_datetime(),
            "admin_recovery_required": 0,
            "admin_recovery_token_hash": "",
            "admin_recovery_expires_at": None,
        },
    )

    policy.clear_frappe_legacy_2fa(user)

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
            {
                "totp_last_used_step": matched_step,
                "totp_last_used_at": now_datetime(),
            },
        )
        return True

    if policy.has_frappe_legacy_2fa(user):
        return _verify_frappe_legacy_totp(user, cleaned)

    return False


def remove_totp(user: str) -> None:
    """Remove the user's confirmed Suite TOTP authenticator."""
    challenges.require_fresh_proof(user)
    frappe.db.get_value("User", user, "name", for_update=True)
    methods = policy.enrolled_methods(user, for_update=True)
    if not methods["totp"]:
        return

    remaining_after = methods["total"] - 1
    if remaining_after <= 0 and (
        policy.is_subject_to_policy(user)
        or policy.requires_frappe_2fa(user)
        or policy.is_admin_recovery_required(user)
    ):
        frappe.throw(
            _("Add another sign-in method before removing your authenticator app."), LastMethodRequired
        )

    if frappe.db.exists("Suite Security Factor", user):
        set_encrypted_password("Suite Security Factor", user, "", fieldname="totp_secret")
        frappe.db.set_value(
            "Suite Security Factor",
            user,
            {
                "totp_confirmed": 0,
                "totp_confirmed_at": None,
                "totp_last_used_step": 0,
            },
        )
    policy.clear_frappe_legacy_2fa(user)
    if remaining_after <= 0:
        recovery_codes.clear_codes(user)
        sessions.revoke_other_sessions(user)

    notifications.record_event("totp_removed", user, "ok")
    notifications.notify_method_removed(user, _("Authenticator app"))


def _verify_frappe_legacy_totp(user: str, cleaned: str) -> bool:
    """Claims the code for Suite, which accepts it for longer, and for Frappe's own login endpoint."""
    from frappe.twofactor import claim_totp_code, get_default
    from frappe.utils.password import decrypt

    encrypted = get_default(f"{user}_otpsecret")
    if not encrypted:
        return False
    secret = decrypt(encrypted, key=f"{user}.otpsecret")
    matched_step = _match_totp_step(secret, cleaned)
    if matched_step is None:
        return False
    return _claim_legacy_replay_step(user, matched_step) and claim_totp_code(user, cleaned)


def _claim_legacy_replay_step(user: str, step: int) -> bool:
    replay_key = f"{_LEGACY_REPLAY_PREFIX}{user}:{step}"
    ttl = TOTP_PERIOD_SECONDS * 3
    cache = frappe.cache
    make_key = getattr(cache, "make_key", None)
    raw_set = getattr(cache, "set", None)
    if callable(make_key) and callable(raw_set):
        try:
            return bool(raw_set(make_key(replay_key), b"1", nx=True, ex=ttl))
        except TypeError:
            pass
    if cache.get_value(replay_key, use_local_cache=False):
        return False
    cache.set_value(replay_key, 1, expires_in_sec=ttl)
    return True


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
