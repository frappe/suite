"""Site-wide Account Security policy, grace periods, WebAuthn origins, and state evaluation."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Literal, TypedDict
from urllib.parse import ParseResult, urlparse

import frappe
from frappe import _
from frappe.utils import cint, get_datetime, get_url, now_datetime

from suite.suite_core.security.errors import SecurityError

PolicyMode = Literal["Optional", "Admins only", "Everyone"]
UserSecurityState = Literal["enrolled", "overdue", "in_grace", "optional"]

VALID_POLICIES: tuple[PolicyMode, ...] = ("Optional", "Admins only", "Everyone")


class SiteSecurityPolicy(TypedDict):
    policy: PolicyMode
    grace_days: int
    rp_id: str
    rp_name: str
    allowed_origins: list[str]
    trusted_sign_in_url: str


class EnrolledMethods(TypedDict):
    passkey: bool
    totp: bool
    total: int


def get_site_policy() -> SiteSecurityPolicy:
    """Return the site's normalized Account Security policy and WebAuthn relying-party config."""
    raw_policy = frappe.db.get_single_value("Suite Settings", "mfa_policy") or "Optional"
    policy: PolicyMode = raw_policy if raw_policy in VALID_POLICIES else "Optional"
    grace_days = max(0, cint(frappe.db.get_single_value("Suite Settings", "mfa_grace_days")))

    site_url = get_url(allow_header_override=False)
    parsed = urlparse(site_url)
    default_host = (parsed.hostname or getattr(frappe.local, "site", "") or "localhost").lower()
    default_origin = _browser_origin(parsed)

    configured_rp_id = (frappe.db.get_single_value("Suite Settings", "webauthn_rp_id") or "").strip().lower()
    rp_id = configured_rp_id or default_host

    raw_origins = frappe.db.get_single_value("Suite Settings", "webauthn_allowed_origins") or ""
    allowed_origins = [line.strip().rstrip("/") for line in raw_origins.splitlines() if line.strip()]
    if not allowed_origins and default_origin:
        allowed_origins = [default_origin.rstrip("/")]

    workspace_name = (frappe.db.get_single_value("Suite Settings", "workspace_name") or "").strip()
    rp_name = workspace_name or "Frappe Suite"
    trusted_sign_in_url = f"{allowed_origins[0]}/login" if allowed_origins else "/login"

    return {
        "policy": policy,
        "grace_days": grace_days,
        "rp_id": rp_id,
        "rp_name": rp_name,
        "allowed_origins": allowed_origins,
        "trusted_sign_in_url": trusted_sign_in_url,
    }


def _browser_origin(site: ParseResult) -> str:
    """The origin a browser would report for the site.

    Passkeys need HTTPS everywhere but localhost, and a site behind a TLS proxy can know itself by a
    plain `http://` address, so that address stands for the HTTPS one.
    """
    if not site.hostname:
        return ""
    is_local = site.hostname == "localhost" or site.hostname.endswith(".localhost")
    if site.scheme == "https" or is_local:
        return f"{site.scheme}://{site.netloc}"
    return f"https://{site.hostname}"


def origin_is_trusted(origin: str | None, policy: SiteSecurityPolicy | None = None) -> bool:
    """Check whether an HTTP Origin matches the site's trusted WebAuthn origins and RP ID."""
    if not origin:
        return False
    normalized = origin.strip().rstrip("/")
    cfg = policy or get_site_policy()
    if normalized not in cfg["allowed_origins"]:
        return False
    parsed = urlparse(normalized)
    host = (parsed.hostname or "").lower()
    rp_id = cfg["rp_id"].lower()
    return host == rp_id or host.endswith(f".{rp_id}")


def request_origin() -> str | None:
    """Extract the Origin header (or scheme+host fallback) from the current HTTP request."""
    request = getattr(frappe.local, "request", None)
    if not request:
        return None
    origin = request.headers.get("Origin")
    if origin:
        return origin.strip().rstrip("/")
    host = request.headers.get("Host") or getattr(request, "host", "")
    scheme = request.headers.get("X-Forwarded-Proto") or getattr(request, "scheme", "https")
    return _browser_origin(urlparse(f"{scheme.split(',')[0].strip()}://{host}")) or None


def safe_redirect_path(target: str | None, default: str = "/home") -> str:
    """Return target only if it is a safe local path on this site; otherwise return default."""
    if not target or not isinstance(target, str):
        return default
    cleaned = target.strip()
    if not cleaned or "\r" in cleaned or "\n" in cleaned or "\\" in cleaned:
        return default
    parsed = urlparse(cleaned)
    if parsed.scheme or parsed.netloc:
        return default
    if not cleaned.startswith("/") or "//" in parsed.path:
        return default
    return cleaned


def is_admin_user(user: str) -> bool:
    if user == "Administrator":
        return True
    roles = set(frappe.get_roles(user))
    return "Suite Admin" in roles or "System Manager" in roles


def is_subject_to_policy(user: str, policy: PolicyMode | None = None) -> bool:
    """Whether this user is covered by the site's mandatory enrollment policy."""
    if not user or user in ("Guest", "Administrator"):
        return False
    mode = policy if policy is not None else get_site_policy()["policy"]
    if mode == "Optional":
        return False
    if mode == "Everyone":
        return True
    return is_admin_user(user)


def requires_frappe_2fa(user: str) -> bool:
    """Whether a Frappe site or role 2FA setting covers this user. Administrator can be covered too."""
    if not user or user == "Guest":
        return False
    from frappe.twofactor import two_factor_is_enabled

    return bool(two_factor_is_enabled(user=user))


def frappe_2fa_message() -> str:
    return _(
        "This site still uses Frappe's own two-factor authentication, which Suite's sign-in "
        "page does not support. Ask your administrator to turn it off in System Settings and "
        "require Suite's instead."
    )


def lock_account(user: str) -> None:
    """Hold off other changes to this user's sign-in methods until the request ends."""
    frappe.db.get_value("User", user, "name", for_update=True)


def enrolled_methods(user: str, *, for_update: bool = False) -> EnrolledMethods:
    """Return confirmed authentication methods for a user. Recovery codes do not count.

    Pass `for_update` to decide on a change: a plain read answers from the request's snapshot and
    misses a method that a simultaneous request just added or removed.
    """
    passkeys = frappe.db.get_values(
        "Suite Security Credential", {"user": user}, "name", for_update=for_update
    )
    totp = cint(frappe.db.get_value("Suite Security Factor", user, "totp_confirmed", for_update=for_update))
    return {"passkey": bool(passkeys), "totp": bool(totp), "total": len(passkeys) + (1 if totp else 0)}


def is_enrolled(user: str) -> bool:
    return enrolled_methods(user)["total"] > 0


def ensure_grace_started(user: str, *, policy: PolicyMode | None = None) -> datetime | None:
    """Record when a user first becomes subject to required enrollment. Never restarts."""
    if not is_subject_to_policy(user, policy=policy):
        return None
    if is_enrolled(user):
        return None
    existing = frappe.db.get_value("Suite Security Factor", user, "grace_started_at")
    if existing:
        return get_datetime(existing)

    lock_account(user)
    factor = frappe.db.get_value(
        "Suite Security Factor", user, ["name", "grace_started_at"], as_dict=True, for_update=True
    )
    if factor and factor.grace_started_at:
        return get_datetime(factor.grace_started_at)

    started = now_datetime()
    if factor:
        frappe.db.set_value("Suite Security Factor", user, "grace_started_at", started)
    else:
        doc = frappe.get_doc(
            {
                "doctype": "Suite Security Factor",
                "user": user,
                "grace_started_at": started,
            }
        )
        doc.insert(ignore_permissions=True)
    return started


def grace_deadline(user: str, *, site_policy: SiteSecurityPolicy | None = None) -> datetime | None:
    """Return the enrollment deadline for a covered, unenrolled user, or None."""
    cfg = site_policy or get_site_policy()
    if not is_subject_to_policy(user, policy=cfg["policy"]):
        return None
    if is_enrolled(user):
        return None
    if cfg["grace_days"] <= 0:
        return now_datetime()
    started = frappe.db.get_value("Suite Security Factor", user, "grace_started_at")
    if not started:
        return now_datetime() + timedelta(days=cfg["grace_days"])
    return get_datetime(started) + timedelta(days=cfg["grace_days"])


def is_enrollment_overdue(user: str, *, site_policy: SiteSecurityPolicy | None = None) -> bool:
    """Whether the user must enroll before accessing ordinary Suite apps, APIs, or WebDAV."""
    deadline = grace_deadline(user, site_policy=site_policy)
    return deadline is not None and now_datetime() >= deadline


def user_security_state(user: str, *, site_policy: SiteSecurityPolicy | None = None) -> UserSecurityState:
    cfg = site_policy or get_site_policy()
    return security_state(
        enrolled=is_enrolled(user),
        covered=is_subject_to_policy(user, policy=cfg["policy"]),
        overdue=is_enrollment_overdue(user, site_policy=cfg),
    )


def security_state(*, enrolled: bool, covered: bool, overdue: bool) -> UserSecurityState:
    if enrolled:
        return "enrolled"
    if overdue:
        return "overdue"
    return "in_grace" if covered else "optional"


def webdav_password_blocked(user: str) -> bool:
    """WebDAV rejects account passwords whenever a second factor is required or enrollment is overdue."""
    if not user or user == "Guest":
        return False
    return is_enrolled(user) or is_enrollment_overdue(user)


def validate_policy_update(*, actor: str, policy: str, grace_days: int) -> None:
    """Validate Admin policy inputs and enforce the self-lockout guard."""
    if policy not in VALID_POLICIES:
        frappe.throw(_("Choose Optional, Admins only, or Everyone."), SecurityError)
    if not isinstance(grace_days, int) or grace_days < 0 or grace_days > 365:
        frappe.throw(_("Grace period must be between 0 and 365 days."), SecurityError)

    from suite.suite_core.security import recovery_codes

    if is_subject_to_policy(actor, policy=policy):
        if not is_enrolled(actor) or recovery_codes.remaining_count(actor) <= 0:
            frappe.throw(
                _(
                    "Enroll a passkey or authenticator app and save your recovery codes "
                    "before enabling a policy that covers your own account."
                ),
                SecurityError,
            )
