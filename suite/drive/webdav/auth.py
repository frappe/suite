"""HTTP Basic authentication against Frappe credentials.

The Basic pair is either the Frappe username and password, or the user's
api_key:api_secret — tried in that order of specificity: a key lookup first
(keys are generated hashes, never emails), then the password path. API
credentials are their own factor, so they work for 2FA accounts and when
password login is disabled site-wide — the same stance frappe's token auth
takes. Passwords are verified with frappe's own check_password; a short-lived
HMAC cache skips the deliberately-slow hash verification that clients would
otherwise trigger on every single request.
"""

import base64
import binascii
import hashlib
import hmac
import secrets

import frappe
from frappe.auth import LoginAttemptTracker, validate_ip_address
from frappe.utils import cint, get_user_by_email
from frappe.utils.password import check_password, get_decrypted_password, passlibctx
from werkzeug.wrappers import Request

from suite.drive.webdav.errors import AuthRequired, Forbidden

try:
    from frappe.utils.password import MAX_PASSWORD_SIZE
except ImportError:
    from frappe.auth import MAX_PASSWORD_SIZE

try:
    from frappe.utils.password import check_api_secret
except ImportError:
    check_api_secret = None

REALM = "Frappe Drive"
CRED_CACHE_TTL = 600
LOCKOUT_KEY_NS = "webdav:"


def authenticate(request: Request) -> str:
    """Return the canonical user for this request's Basic credentials, or raise 401/403."""
    credentials = _parse_basic(request.headers.get("Authorization"))
    if not credentials:
        raise _challenge("Authentication required.")

    user, password = credentials
    if not user or not password or user == "Guest" or len(password) > MAX_PASSWORD_SIZE:
        raise _challenge("Incorrect user or password.")

    trackers = _trackers(user)
    if _locked_out(trackers):
        raise Forbidden(
            "Too many failed login attempts. Try again later.",
            headers={"Retry-After": str(_lock_interval())},
        )

    api_user = _api_key_user(user)
    if api_user is not None:
        if _api_secret_valid(api_user.name, password) and cint(api_user.enabled):
            _validate_ip_policy(api_user.name)
            for tracker in trackers:
                tracker.add_success_attempt()
            return api_user.name
        _record_failure(trackers)
        raise _challenge("Incorrect user or password.")

    if frappe.get_system_settings("disable_user_pass_login"):
        raise Forbidden("Password login is disabled on this site, so WebDAV is unavailable.")

    from suite import mail

    user = mail.resolve_business_user(user) or get_user_by_email(user) or user

    canonical = _verify_cached(user, password)
    verified_now = False
    if not canonical:
        try:
            canonical = check_password(user, password, delete_tracker_cache=False)
        except frappe.AuthenticationError:
            if not _stored_hash_fingerprint(user):
                _equalize_hash_timing(password)
            _record_failure(trackers)
            _delete_cache(user)
            raise _challenge("Incorrect user or password.") from None
        verified_now = True

    if not cint(frappe.db.get_value("User", canonical, "enabled")):
        _record_failure(trackers)
        _delete_cache(user)
        raise _challenge("Incorrect user or password.")

    if _requires_two_factor(canonical):
        _delete_cache(user)
        raise _challenge("Incorrect user or password.")

    _validate_ip_policy(canonical)

    if verified_now:
        _store_cache(user, password, canonical)
    for tracker in trackers:
        tracker.add_success_attempt()
    return canonical


def _validate_ip_policy(user: str) -> None:
    try:
        validate_ip_address(user)
    except frappe.AuthenticationError:
        raise _challenge("Incorrect user or password.") from None


def _parse_basic(header: str | None) -> tuple[str, str] | None:
    if not header:
        return None
    scheme, _, token = header.partition(" ")
    if scheme.lower() != "basic" or not token:
        return None
    try:
        raw = base64.b64decode(token.strip())
    except binascii.Error, ValueError:
        return None
    try:
        decoded = raw.decode("utf-8")
    except UnicodeDecodeError:
        decoded = raw.decode("latin-1")
    if ":" not in decoded:
        return None
    user, _, password = decoded.partition(":")
    return user.strip(), password


def _challenge(message: str) -> AuthRequired:
    return AuthRequired(
        message,
        headers={"WWW-Authenticate": f'Basic realm="{REALM}", charset="UTF-8"'},
    )


def _requires_two_factor(user: str) -> bool:
    from frappe.twofactor import should_run_2fa

    from suite.suite_core.security import webdav_password_blocked

    return bool(should_run_2fa(user)) or webdav_password_blocked(user)


def _api_key_user(api_key: str) -> frappe._dict | None:
    """The user owning this api_key, or None to fall through to password auth.
    Keys are generated hashes and never contain '@', so email logins skip the
    lookup entirely."""
    if "@" in api_key:
        return None
    return frappe.db.get_value("User", {"api_key": api_key}, ["name", "enabled"], as_dict=True)


def _api_secret_valid(user: str, presented: str) -> bool:
    """Frappe before frappe/frappe#50024 stores the secret encrypted, not hashed."""
    if check_api_secret:
        return check_api_secret(user, presented)
    stored = get_decrypted_password("User", user, fieldname="api_secret", raise_exception=False)
    return bool(stored) and hmac.compare_digest(presented.encode(), stored.encode())


def _trackers(user: str) -> list[LoginAttemptTracker]:
    keys = [LOCKOUT_KEY_NS + user.lower()]
    if request_ip := getattr(frappe.local, "request_ip", None):
        keys.append(LOCKOUT_KEY_NS + request_ip)
    interval = _lock_interval()
    attempts = _max_attempts()
    if attempts:
        return [LoginAttemptTracker(key, attempts, interval) for key in keys]
    return [LoginAttemptTracker(key) for key in keys]


def _locked_out(trackers: list[LoginAttemptTracker]) -> bool:
    if not _max_attempts():
        return False
    return any(not tracker.is_user_allowed() for tracker in trackers)


def _record_failure(trackers: list[LoginAttemptTracker]) -> None:
    for tracker in trackers:
        tracker.add_failure_attempt()


def _max_attempts() -> int:
    return cint(frappe.get_system_settings("allow_consecutive_login_attempts"))


def _lock_interval() -> int:
    return cint(frappe.get_system_settings("allow_login_after_fail")) or 60


_DUMMY_HASH: str | None = None


def _equalize_hash_timing(password: str) -> None:
    global _DUMMY_HASH
    try:
        if _DUMMY_HASH is None:
            _DUMMY_HASH = passlibctx.hash("webdav-timing-equalizer")
        passlibctx.verify(password, _DUMMY_HASH)
    except Exception:
        pass


def _cache_key(user: str) -> str:
    return f"webdav_cred:{user.lower()}"


def _verify_cached(user: str, password: str) -> str | None:
    payload = frappe.cache.get_value(_cache_key(user))
    if not payload:
        return None
    try:
        salt_hex, digest_hex, fingerprint, canonical = payload.split(":", 3)
        digest = hmac.new(bytes.fromhex(salt_hex), password.encode("utf-8"), hashlib.sha256)
    except ValueError, AttributeError:
        return None
    if not hmac.compare_digest(digest.hexdigest(), digest_hex):
        return None
    if fingerprint != _stored_hash_fingerprint(canonical):
        _delete_cache(user)
        return None
    return canonical


def _store_cache(user: str, password: str, canonical: str) -> None:
    fingerprint = _stored_hash_fingerprint(canonical)
    if not fingerprint:
        return
    salt = secrets.token_bytes(16)
    digest = hmac.new(salt, password.encode("utf-8"), hashlib.sha256).hexdigest()
    frappe.cache.set_value(
        _cache_key(user),
        f"{salt.hex()}:{digest}:{fingerprint}:{canonical}",
        expires_in_sec=CRED_CACHE_TTL,
    )


def _stored_hash_fingerprint(user: str) -> str | None:
    auth_table = frappe.qb.DocType("__Auth")
    result = (
        frappe.qb.from_(auth_table)
        .select(auth_table.password)
        .where(
            (auth_table.doctype == "User")
            & (auth_table.name == user)
            & (auth_table.fieldname == "password")
            & (auth_table.encrypted == 0)
        )
        .limit(1)
        .run()
    )
    if not result:
        return None
    return hashlib.sha256(result[0][0].encode()).hexdigest()[:16]


def _delete_cache(user: str) -> None:
    frappe.cache.delete_value(_cache_key(user))
