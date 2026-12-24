"""Site-wide Account Security policy, grace periods, WebAuthn origins, and state evaluation."""

from __future__ import annotations

from datetime import datetime, timedelta
from typing import Literal, TypedDict
from urllib.parse import ParseResult, urlparse

import frappe
from frappe import _
from frappe.utils import cint, get_datetime, get_url, now_datetime

from suite.suite_core.security.errors import SecurityError
from suite.utils.user import is_suite_admin

PolicyMode = Literal["Optional", "Admins only", "Everyone"]
UserSecurityState = Literal["recovery_required", "enrolled", "overdue", "in_grace", "optional"]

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
    security_key: bool
    totp: bool
    frappe_totp: bool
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
    if host:
        return f"{scheme}://{host}".rstrip("/")
    return None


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
    return "Suite Admin" in roles or "System Manager" in roles or is_suite_admin(user)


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


def must_keep_a_method(user: str) -> bool:
    """Whether this user may not go without a second factor, by Suite's policy, Frappe's 2FA or an
    Admin's reset."""
    return requires_second_factor(user) or is_admin_recovery_required(user)


def requires_second_factor(user: str, policy: PolicyMode | None = None) -> bool:
    return is_subject_to_policy(user, policy=policy) or requires_frappe_2fa(user)


def requires_frappe_2fa(user: str) -> bool:
    """Whether a Frappe site or role 2FA setting covers this user. Administrator can be covered too."""
    if not user or user == "Guest":
        return False
    from frappe.twofactor import two_factor_is_enabled

    return bool(two_factor_is_enabled(user=user))


def has_frappe_legacy_2fa(user: str) -> bool:
    """Whether the user has an existing confirmed Frappe built-in 2FA TOTP enrollment."""
    if not user or user == "Guest":
        return False
    from frappe.twofactor import get_default, two_factor_is_enabled

    if not two_factor_is_enabled(user=user):
        return False
    return bool(get_default(f"{user}_otpsecret") and get_default(f"{user}_otplogin"))


def clear_frappe_legacy_2fa(user: str) -> None:
    """Forget Frappe's own authenticator, which would count again once Suite's is removed."""
    from frappe.twofactor import clear_default

    clear_default(f"{user}_otpsecret")
    clear_default(f"{user}_otplogin")


def move_frappe_legacy_2fa(old: str, new: str) -> None:
    """Carry Frappe's own authenticator over to a new user name: Frappe only forgets the old one."""
    from frappe.twofactor import get_default, set_default

    for name in ("_otpsecret", "_otplogin"):
        if value := get_default(f"{old}{name}"):
            set_default(f"{new}{name}", value)


def lock_account(user: str) -> None:
    """Hold off other changes to this user's sign-in methods until the request ends."""
    frappe.db.get_value("User", user, "name", for_update=True)


def enrolled_methods(user: str, *, for_update: bool = False) -> EnrolledMethods:
    """Return confirmed authentication methods for a user. Recovery codes do not count.

    Pass `for_update` to decide on a change: a plain read answers from the request's snapshot and
    misses a method that a simultaneous request just added or removed.
    """
    if not user or user == "Guest":
        return {
            "passkey": False,
            "security_key": False,
            "totp": False,
            "frappe_totp": False,
            "total": 0,
        }

    creds = frappe.db.get_values(
        "Suite Security Credential",
        {"user": user},
        ["name", "is_discoverable", "user_verified"],
        as_dict=True,
        for_update=for_update,
    )
    has_passkey = any(cint(c.is_discoverable) and cint(c.user_verified) for c in creds)
    has_security_key = any(not (cint(c.is_discoverable) and cint(c.user_verified)) for c in creds)

    totp_confirmed = bool(
        cint(frappe.db.get_value("Suite Security Factor", user, "totp_confirmed", for_update=for_update))
    )
    frappe_totp = (not totp_confirmed) and has_frappe_legacy_2fa(user)

    total = len(creds) + (1 if (totp_confirmed or frappe_totp) else 0)
    return {
        "passkey": has_passkey,
        "security_key": has_security_key,
        "totp": totp_confirmed or frappe_totp,
        "frappe_totp": frappe_totp,
        "total": total,
    }


def is_enrolled(user: str) -> bool:
    return enrolled_methods(user)["total"] > 0


def is_admin_recovery_required(user: str) -> bool:
    if not user or user in ("Guest", "Administrator"):
        return False
    return bool(cint(frappe.db.get_value("Suite Security Factor", user, "admin_recovery_required")))


def ensure_grace_started(user: str, *, policy: PolicyMode | None = None) -> datetime | None:
    """Record when a user first becomes subject to required enrollment. Never restarts."""
    if not is_subject_to_policy(user, policy=policy):
        return None
    if is_enrolled(user):
        return None
    existing = frappe.db.get_value("Suite Security Factor", user, "grace_started_at")
    if existing:
        return get_datetime(existing)

    started = now_datetime()
    if frappe.db.exists("Suite Security Factor", user):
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
    if not user or user in ("Guest", "Administrator"):
        return False
    if is_admin_recovery_required(user):
        return True
    cfg = site_policy or get_site_policy()
    subject = is_subject_to_policy(user, policy=cfg["policy"])
    frappe_2fa = requires_frappe_2fa(user)
    if not subject and not frappe_2fa:
        return False
    if is_enrolled(user):
        return False
    if frappe_2fa:
        return True
    if cfg["grace_days"] <= 0:
        return True
    started = frappe.db.get_value("Suite Security Factor", user, "grace_started_at")
    if not started:
        return False
    return now_datetime() >= get_datetime(started) + timedelta(days=cfg["grace_days"])


def user_security_state(user: str, *, site_policy: SiteSecurityPolicy | None = None) -> UserSecurityState:
    cfg = site_policy or get_site_policy()
    return security_state(
        recovery_required=is_admin_recovery_required(user),
        enrolled=is_enrolled(user),
        covered=is_subject_to_policy(user, policy=cfg["policy"]),
        overdue=is_enrollment_overdue(user, site_policy=cfg),
    )


def security_state(
    *, recovery_required: bool, enrolled: bool, covered: bool, overdue: bool
) -> UserSecurityState:
    if recovery_required:
        return "recovery_required"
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


def validate_policy_update(
    *,
    actor: str,
    policy: str,
    grace_days: int,
    rp_id: str | None = None,
    allowed_origins: list[str] | None = None,
) -> tuple[PolicyMode, int, str, list[str]]:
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

    cleaned_rp = (rp_id or "").strip().lower()
    effective_rp = cleaned_rp or get_site_policy()["rp_id"]
    cleaned_origins = [
        o.strip().rstrip("/") for o in (allowed_origins or []) if isinstance(o, str) and o.strip()
    ]
    for origin in cleaned_origins:
        parsed = urlparse(origin)
        if parsed.scheme not in ("https", "http") or not parsed.netloc:
            frappe.throw(_("Allowed origin '{0}' must be a valid URL.").format(origin), SecurityError)
        host = (parsed.hostname or "").lower()
        if host != effective_rp and not host.endswith(f".{effective_rp}"):
            frappe.throw(
                _("Allowed origin '{0}' does not match relying party ID '{1}'.").format(origin, effective_rp),
                SecurityError,
            )

    return policy, grace_days, cleaned_rp, cleaned_origins
