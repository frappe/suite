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
from suite.suite_core.security import challenges, notifications, policy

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


class AdminPolicyOverview(TypedDict):
    policy: policy.PolicyMode
    grace_days: int
    users: list[AdminUserSecurityRow]


def admin_policy_overview() -> AdminPolicyOverview:
    require_admin()
    cfg = policy.get_site_policy()
    return {
        "policy": cfg["policy"],
        "grace_days": cfg["grace_days"],
        "users": _members(cfg),
    }


def admin_update_policy(
    actor: str,
    *,
    mfa_policy: str,
    grace_days: int,
) -> None:
    require_admin()
    challenges.require_fresh_proof(actor)
    policy.validate_policy_update(actor=actor, policy=mfa_policy, grace_days=grace_days)

    settings = frappe.get_single("Suite Settings")
    settings.mfa_policy = mfa_policy
    settings.mfa_grace_days = grace_days
    settings.save(ignore_permissions=True)

    for member in _members(policy.get_site_policy()):
        if member["enabled"] and member["state"] in ("in_grace", "overdue"):
            policy.ensure_grace_started(member["name"], policy=mfa_policy)

    notifications.record_event("policy_updated", None, f"{mfa_policy}:{grace_days}")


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
            fields=["user", "totp_confirmed", "grace_started_at"],
        )
    }

    now = now_datetime()
    rows: list[AdminUserSecurityRow] = []
    for user in users:
        factor = factors.get(user.name) or frappe._dict()
        methods = keys[user.name] + (1 if cint(factor.totp_confirmed) else 0)
        is_admin = user.name in admins
        covered = cfg["policy"] == "Everyone" or (cfg["policy"] == "Admins only" and is_admin)
        started: datetime | None = factor.grace_started_at
        deadline = _deadline(started, cfg["grace_days"], now)
        rows.append(
            {
                "name": user.name,
                "email": user.email or user.name,
                "full_name": user.full_name or user.name,
                "is_admin": is_admin,
                "enabled": bool(cint(user.enabled)),
                "state": policy.security_state(
                    enrolled=methods > 0,
                    covered=covered,
                    overdue=covered and now >= deadline,
                ),
                "enrolled_methods_count": methods,
                "grace_deadline": deadline.isoformat() if covered and not methods else None,
                "grace_days_used": max(0, (now - started).days) if started else 0,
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
