"""Short-lived single-use challenges, rate limiting, and step-up fresh proof."""

from __future__ import annotations

import json
import pickle
import secrets
from typing import Any

import frappe
from frappe import _

from suite.suite_core.security import policy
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
_USER_GENERATION_PREFIX = "suite:sec:ugen:"

_ONE_FACTOR_METHODS = frozenset(
    {"password", "social_login", "email_link", "sent_code", "admin_recovery", "reauth_password"}
)

_COUNT_ATTEMPT = """
local count = redis.call('INCR', KEYS[1])
if count == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return count
"""
_FORGIVE_ATTEMPT = """
if tonumber(redis.call('GET', KEYS[1]) or 0) > 0 then return redis.call('DECR', KEYS[1]) end
return 0
"""


def _site_name() -> str:
    return str(getattr(frappe.local, "site", "") or "")


def _challenge_key(challenge_id: str) -> str:
    return f"{_CHALLENGE_PREFIX}{challenge_id}"


def _fresh_proof_key(user: str, sid: str) -> str:
    return f"{_FRESH_PROOF_PREFIX}{_site_name()}:{user}:{sid}"


def _user_generation(user: str | None) -> str | None:
    """Changes when the user's pending challenges are revoked."""
    if not user:
        return None
    return frappe.cache.get_value(_user_generation_key(user), use_local_cache=False)


def _user_generation_key(user: str) -> str:
    return f"{_USER_GENERATION_PREFIX}{_site_name()}:{user}"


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
        "generation": _user_generation(user),
        "payload": payload or {},
    }
    frappe.cache.set_value(_challenge_key(challenge_id), json.dumps(record), expires_in_sec=ttl)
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
    """Invalidate every pending challenge of a user, however many there are."""
    frappe.cache.set_value(_user_generation_key(user), secrets.token_hex(8))


def grant_fresh_proof(user: str, *, method: str, sid: str | None = None) -> None:
    """Record a short-lived step-up proof for the current session."""
    session_hash = _session_hash(user, sid)
    if not session_hash or user in ("", "Guest"):
        return
    frappe.cache.set_value(
        _fresh_proof_key(user, session_hash),
        json.dumps({"method": method, "site": _site_name()}),
        expires_in_sec=FRESH_PROOF_TTL_SECONDS,
    )


def has_fresh_proof(user: str, *, sid: str | None = None, for_update: bool = False) -> bool:
    """Whether this session proved who it is. Once a user enrolls, one factor is not enough, so a
    proof another session got from the password alone stops counting."""
    session_hash = _session_hash(user, sid)
    if not session_hash or user in ("", "Guest"):
        return False
    raw = frappe.cache.get_value(_fresh_proof_key(user, session_hash), use_local_cache=False)
    if not raw:
        return False
    try:
        data = json.loads(raw)
    except ValueError:
        return False
    if data.get("site") != _site_name():
        return False
    if data.get("method") not in _ONE_FACTOR_METHODS:
        return True
    return policy.enrolled_methods(user, for_update=for_update)["total"] == 0


def require_fresh_proof(user: str, *, sid: str | None = None) -> None:
    if not has_fresh_proof(user, sid=sid):
        frappe.throw(_("Confirm your identity before changing security settings."), FreshProofRequired)


def require_fresh_proof_to_change_methods(user: str) -> None:
    """Allow one change of a user's sign-in methods at a time, each judged after the one before it.

    Without this, two sessions with only the password could both count as the first to enroll. The
    account stays locked until the request ends.
    """
    policy.lock_account(user)
    if not has_fresh_proof(user, for_update=True):
        frappe.throw(_("Confirm your identity before changing security settings."), FreshProofRequired)


def clear_fresh_proof(user: str, *, sid: str | None = None, sid_hash: str | None = None) -> None:
    """Drop a session's step-up proof, by its raw sid or by its stored (hashed) id."""
    session_hash = sid_hash or _session_hash(user, sid)
    if session_hash:
        frappe.cache.delete_value(_fresh_proof_key(user, session_hash))


def require_browser_session(user: str) -> None:
    """Refuse to confirm an identity where the proof could not be kept, before it spends a code."""
    if not _session_hash(user, None):
        frappe.throw(_("Sign in to Suite in a browser to change security settings."), FreshProofRequired)


def _session_hash(user: str, sid: str | None) -> str | None:
    """Fresh proofs are keyed by the stored session id, so a revoke can clear them.

    A request signed with an API key or OAuth token has no session. Frappe puts the user's name
    there, which every such request shares, so a proof from one would count for all of them.
    """
    from frappe.sessions import hash_sid

    session_id = sid or getattr(frappe.session, "sid", None)
    return hash_sid(session_id) if session_id and session_id not in (user, "Guest") else None


def client_ip() -> str:
    """Who to count anonymous attempts against."""
    return str(getattr(frappe.local, "request_ip", "") or "local")


def count_attempt(
    bucket: str,
    identifier: str,
    *,
    limit: int = RATE_LIMIT_MAX_ATTEMPTS,
    window: int = RATE_LIMIT_WINDOW_SECONDS,
) -> None:
    """Count an attempt before checking it, so simultaneous guesses cannot share one count."""
    if frappe.cache.eval(_COUNT_ATTEMPT, 1, _rate_key(bucket, identifier), window) > limit:
        frappe.throw(_("Too many attempts. Wait a few minutes and try again."), RateLimited)


def forgive_attempt(bucket: str, identifier: str) -> None:
    """Take back one counted attempt that turned out to be right."""
    frappe.cache.eval(_FORGIVE_ATTEMPT, 1, _rate_key(bucket, identifier))


def clear_rate_limit(bucket: str, identifier: str) -> None:
    frappe.cache.delete_value(_rate_key(bucket, identifier), make_keys=False)


def _rate_key(bucket: str, identifier: str) -> bytes:
    return frappe.cache.make_key(f"{_RATE_PREFIX}{_site_name()}:{bucket}:{identifier.lower()}")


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
    if record.get("generation") != _user_generation(record.get("user")):
        frappe.throw(_("This verification challenge has expired. Try again."), ChallengeExpired)
    if user is not None and record.get("user") != user:
        frappe.throw(_("This verification challenge belongs to a different account."), ChallengeInvalid)
    if origin is not None and record.get("origin") != origin:
        frappe.throw(_("This verification challenge does not match the current origin."), ChallengeInvalid)
    return record
