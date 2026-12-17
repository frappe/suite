"""Short-lived single-use challenges, rate limiting, and step-up fresh proof."""

from __future__ import annotations

import json
import pickle
import secrets
from typing import Any

import frappe
from frappe import _

from suite.suite_core.security.errors import (
    ChallengeExpired,
    ChallengeInvalid,
    FreshProofRequired,
    RateLimited,
)

CHALLENGE_TTL_SECONDS = 300
FRESH_PROOF_TTL_SECONDS = 300
RATE_LIMIT_WINDOW_SECONDS = 300
RATE_LIMIT_MAX_ATTEMPTS = 10

_CHALLENGE_PREFIX = "suite:sec:ch:"
_FRESH_PROOF_PREFIX = "suite:sec:reauth:"
_RATE_PREFIX = "suite:sec:rl:"
_USER_CHALLENGES_PREFIX = "suite:sec:uch:"


def _site_name() -> str:
    return str(getattr(frappe.local, "site", "") or "")


def _challenge_key(challenge_id: str) -> str:
    return f"{_CHALLENGE_PREFIX}{challenge_id}"


def _fresh_proof_key(user: str, sid: str) -> str:
    return f"{_FRESH_PROOF_PREFIX}{_site_name()}:{user}:{sid}"


def _user_challenges_key(user: str) -> str:
    return f"{_USER_CHALLENGES_PREFIX}{_site_name()}:{user}"


def create_challenge(
    *,
    purpose: str,
    user: str | None = None,
    origin: str | None = None,
    payload: dict[str, Any] | None = None,
    ttl: int = CHALLENGE_TTL_SECONDS,
) -> str:
    """Create a short-lived single-use challenge bound to site, purpose, user, and origin."""
    challenge_id = secrets.token_urlsafe(32)
    record = {
        "site": _site_name(),
        "purpose": purpose,
        "user": user,
        "origin": origin,
        "payload": payload or {},
    }
    frappe.cache.set_value(_challenge_key(challenge_id), json.dumps(record), expires_in_sec=ttl)
    if user:
        _track_user_challenge(user, challenge_id, ttl)
    return challenge_id


def peek_challenge(
    challenge_id: str,
    *,
    purpose: str,
    user: str | None = None,
    origin: str | None = None,
) -> dict[str, Any]:
    """Read and validate a challenge without consuming it."""
    raw = frappe.cache.get_value(_challenge_key(challenge_id), use_local_cache=False)
    return _validate_challenge_raw(raw, purpose=purpose, user=user, origin=origin)


def consume_challenge(
    challenge_id: str,
    *,
    purpose: str,
    user: str | None = None,
    origin: str | None = None,
) -> dict[str, Any]:
    """Atomically consume a single-use challenge and verify its bindings."""
    if not challenge_id or not isinstance(challenge_id, str):
        frappe.throw(_("This verification challenge has expired. Try again."), ChallengeExpired)

    key = _challenge_key(challenge_id)
    raw = _atomic_pop(key)
    return _validate_challenge_raw(raw, purpose=purpose, user=user, origin=origin)


def delete_challenge(challenge_id: str) -> None:
    if challenge_id:
        frappe.cache.delete_value(_challenge_key(challenge_id))


def revoke_user_challenges(user: str) -> None:
    """Invalidate all tracked pending challenges for a user."""
    key = _user_challenges_key(user)
    raw = frappe.cache.get_value(key, use_local_cache=False)
    if raw:
        try:
            ids = json.loads(raw)
        except ValueError:
            ids = []
        for cid in ids:
            frappe.cache.delete_value(_challenge_key(cid))
    frappe.cache.delete_value(key)


def grant_fresh_proof(user: str, *, method: str, sid: str | None = None) -> None:
    """Record a short-lived step-up proof for the current session."""
    session_hash = _session_hash(sid)
    if not session_hash or user in ("", "Guest"):
        return
    frappe.cache.set_value(
        _fresh_proof_key(user, session_hash),
        json.dumps({"method": method, "site": _site_name()}),
        expires_in_sec=FRESH_PROOF_TTL_SECONDS,
    )


def has_fresh_proof(user: str, *, sid: str | None = None) -> bool:
    session_hash = _session_hash(sid)
    if not session_hash or user in ("", "Guest"):
        return False
    raw = frappe.cache.get_value(_fresh_proof_key(user, session_hash), use_local_cache=False)
    if not raw:
        return False
    try:
        data = json.loads(raw)
    except ValueError:
        return False
    return data.get("site") == _site_name()


def require_fresh_proof(user: str, *, sid: str | None = None) -> None:
    if not has_fresh_proof(user, sid=sid):
        frappe.throw(_("Confirm your identity before changing security settings."), FreshProofRequired)


def clear_fresh_proof(user: str, *, sid: str | None = None, sid_hash: str | None = None) -> None:
    """Drop a session's step-up proof, by its raw sid or by its stored (hashed) id."""
    session_hash = sid_hash or _session_hash(sid)
    if session_hash:
        frappe.cache.delete_value(_fresh_proof_key(user, session_hash))


def _session_hash(sid: str | None) -> str | None:
    """Fresh proofs are keyed by the stored session id, so a revoke can clear them."""
    from frappe.sessions import hash_sid

    session_id = sid or getattr(frappe.session, "sid", None)
    return hash_sid(session_id) if session_id else None


def check_rate_limit(
    bucket: str,
    identifier: str,
    *,
    limit: int = RATE_LIMIT_MAX_ATTEMPTS,
    window: int = RATE_LIMIT_WINDOW_SECONDS,
) -> None:
    """Enforce a sliding-window counter per site, bucket, and identifier."""
    key = f"{_RATE_PREFIX}{_site_name()}:{bucket}:{identifier.lower()}"
    count = int(frappe.cache.get_value(key, use_local_cache=False) or 0)
    if count >= limit:
        frappe.throw(_("Too many attempts. Wait a few minutes and try again."), RateLimited)


def record_rate_failure(
    bucket: str,
    identifier: str,
    *,
    window: int = RATE_LIMIT_WINDOW_SECONDS,
) -> None:
    key = f"{_RATE_PREFIX}{_site_name()}:{bucket}:{identifier.lower()}"
    count = int(frappe.cache.get_value(key, use_local_cache=False) or 0) + 1
    frappe.cache.set_value(key, count, expires_in_sec=window)


def clear_rate_limit(bucket: str, identifier: str) -> None:
    key = f"{_RATE_PREFIX}{_site_name()}:{bucket}:{identifier.lower()}"
    frappe.cache.delete_value(key)


def _track_user_challenge(user: str, challenge_id: str, ttl: int) -> None:
    key = _user_challenges_key(user)
    raw = frappe.cache.get_value(key, use_local_cache=False)
    try:
        existing = json.loads(raw) if raw else []
    except ValueError:
        existing = []
    existing = [cid for cid in existing[-19:] if isinstance(cid, str)]
    existing.append(challenge_id)
    frappe.cache.set_value(key, json.dumps(existing), expires_in_sec=max(ttl, CHALLENGE_TTL_SECONDS))


def _atomic_pop(key: str) -> Any:
    """Read and delete a cached value in one step, so a challenge works only once.

    Frappe's cache pickles values, so the raw GETDEL result is unpickled here.
    """
    cache = frappe.cache
    getdel = getattr(cache, "getdel", None)
    if not callable(getdel):
        raw = cache.get_value(key, use_local_cache=False)
        cache.delete_value(key)
        return raw
    raw = getdel(cache.make_key(key))
    return None if raw is None else pickle.loads(raw)


def _validate_challenge_raw(
    raw: Any,
    *,
    purpose: str,
    user: str | None,
    origin: str | None,
) -> dict[str, Any]:
    if not raw:
        frappe.throw(_("This verification challenge has expired. Try again."), ChallengeExpired)
    try:
        record = json.loads(raw) if isinstance(raw, str) else raw
    except ValueError:
        frappe.throw(_("Invalid verification challenge."), ChallengeInvalid)
    if not isinstance(record, dict):
        frappe.throw(_("Invalid verification challenge."), ChallengeInvalid)
    if record.get("site") != _site_name():
        frappe.throw(_("This verification challenge belongs to a different site."), ChallengeInvalid)
    if record.get("purpose") != purpose:
        frappe.throw(_("Invalid verification challenge."), ChallengeInvalid)
    if user is not None and record.get("user") != user:
        frappe.throw(_("This verification challenge belongs to a different account."), ChallengeInvalid)
    if origin is not None and record.get("origin") != origin:
        frappe.throw(_("This verification challenge does not match the current origin."), ChallengeInvalid)
    return record
