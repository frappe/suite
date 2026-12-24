"""What an Admin sees and sets for the whole site: the policy, and where each member stands.

Reads every member at once, so that opening the page takes the same few queries on any site.
"""

from __future__ import annotations

from collections import Counter
from datetime import datetime, timedelta
from typing import TypedDict

import frappe
from frappe.utils import cint, now_datetime

from suite.suite_core.administration import require_admin
from suite.suite_core.security import challenges, notifications, policy, recovery_codes

_ADMIN_ROLES = ("Suite Admin", "System Manager")


class AdminUserSecurityRow(TypedDict):
    name: str
    email: str
    full_name: str
    is_admin: bool
    enabled: bool
    state: policy.UserSecurityState
    enrolled_methods_count: int
    grace_deadline: str | None
    grace_days_used: int
    covered_by_frappe_2fa: bool


class AdminPolicyOverview(TypedDict):
    policy: policy.PolicyMode
    grace_days: int
    rp_id: str
    allowed_origins: list[str]
    trusted_sign_in_url: str
    actor_can_enforce: bool
    users: list[AdminUserSecurityRow]


def admin_policy_overview(actor: str) -> AdminPolicyOverview:
    require_admin()
    cfg = policy.get_site_policy()
    actor_can_enforce = actor == "Administrator" or (
        policy.is_enrolled(actor) and recovery_codes.remaining_count(actor) > 0
    )
    return {
        "policy": cfg["policy"],
        "grace_days": cfg["grace_days"],
        "rp_id": cfg["rp_id"],
        "allowed_origins": cfg["allowed_origins"],
        "trusted_sign_in_url": cfg["trusted_sign_in_url"],
        "actor_can_enforce": actor_can_enforce,
        "users": _members(cfg),
    }


def admin_update_policy(
    actor: str,
    *,
    mfa_policy: str,
    grace_days: int,
    rp_id: str | None = None,
    allowed_origins: list[str] | None = None,
) -> None:
    require_admin()
    challenges.require_fresh_proof(actor)
    validated_policy, validated_days, cleaned_rp, cleaned_origins = policy.validate_policy_update(
        actor=actor,
        policy=mfa_policy,
        grace_days=grace_days,
        rp_id=rp_id,
        allowed_origins=allowed_origins,
    )

    settings = frappe.get_single("Suite Settings")
    settings.mfa_policy = validated_policy
    settings.mfa_grace_days = validated_days
    if rp_id is not None:
        settings.webauthn_rp_id = cleaned_rp
    if allowed_origins is not None:
        settings.webauthn_allowed_origins = "\n".join(cleaned_origins)
    settings.save(ignore_permissions=True)

    for member in _members(policy.get_site_policy()):
        if member["enabled"] and member["state"] in ("in_grace", "overdue"):
            policy.ensure_grace_started(member["name"], policy=validated_policy)

    notifications.record_event("policy_updated", None, f"{validated_policy}:{validated_days}")


def _members(cfg: policy.SiteSecurityPolicy) -> list[AdminUserSecurityRow]:
    users = frappe.get_all(
        "User",
        filters={"name": ["not in", ["Guest", "Administrator"]]},
        fields=["name", "email", "full_name", "enabled"],
        order_by="full_name asc",
    )
    admins = _users_with_roles(_ADMIN_ROLES)
    keys = Counter(frappe.get_all("Suite Security Credential", pluck="user"))
    factors = {
        row.user: row
        for row in frappe.get_all(
            "Suite Security Factor",
            fields=["user", "totp_confirmed", "grace_started_at", "admin_recovery_required"],
        )
    }
    frappe_2fa = _covered_by_frappe_2fa({user.name for user in users})
    frappe_authenticators = frappe.defaults.get_defaults_for("__2fa") if frappe_2fa else {}

    now = now_datetime()
    rows: list[AdminUserSecurityRow] = []
    for user in users:
        factor = factors.get(user.name) or frappe._dict()
        by_frappe = user.name in frappe_2fa
        has_authenticator = cint(factor.totp_confirmed) or (
            by_frappe
            and frappe_authenticators.get(f"{user.name}_otpsecret")
            and frappe_authenticators.get(f"{user.name}_otplogin")
        )
        methods = keys[user.name] + (1 if has_authenticator else 0)
        is_admin = user.name in admins
        covered = cfg["policy"] == "Everyone" or (cfg["policy"] == "Admins only" and is_admin)
        started: datetime | None = factor.grace_started_at
        deadline = now if by_frappe else _deadline(started, cfg["grace_days"], now)
        rows.append(
            {
                "name": user.name,
                "email": user.email or user.name,
                "full_name": user.full_name or user.name,
                "is_admin": is_admin,
                "enabled": bool(cint(user.enabled)),
                "state": policy.security_state(
                    recovery_required=bool(cint(factor.admin_recovery_required)),
                    enrolled=methods > 0,
                    covered=covered,
                    overdue=by_frappe or (covered and now >= deadline),
                ),
                "enrolled_methods_count": methods,
                "grace_deadline": deadline.isoformat() if (covered or by_frappe) and not methods else None,
                "grace_days_used": max(0, (now - started).days) if started else 0,
                "covered_by_frappe_2fa": by_frappe,
            }
        )
    return rows


def _deadline(started: datetime | None, grace_days: int, now: datetime) -> datetime:
    if grace_days <= 0:
        return now
    return (started or now) + timedelta(days=grace_days)


def _users_with_roles(roles: tuple[str, ...]) -> set[str]:
    return set(
        frappe.get_all("Has Role", filters={"parenttype": "User", "role": ["in", roles]}, pluck="parent")
    )


def _covered_by_frappe_2fa(users: set[str]) -> set[str]:
    """Whom Frappe's own 2FA covers, leaving out its exception for trusted networks: that is about
    where a person signs in from, not about the person."""
    if not cint(frappe.get_system_settings("enable_two_factor_auth")):
        return set()
    roles = tuple(frappe.get_all("Role", filters={"two_factor_auth": 1}, pluck="name"))
    if "All" in roles:
        return users
    return _users_with_roles(roles) & users if roles else set()
