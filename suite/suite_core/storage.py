"""Product-neutral combined storage policy; Mail itself is never quota-gated (spec §6-7)."""

import json
from collections.abc import Iterable, Mapping

import frappe
from frappe import _

from suite.suite_core.administration import require_admin

MEASURE_KEY = "suite:storage:measure"
MEASURE_SECONDS = 60


class StorageUnmeasured(frappe.ValidationError):
    """Mail usage or the site allowance isn't measured yet; `measure` measures it."""


def ensure_measured(*, user: str | None, site: bool = True) -> None:
    """Measure storage first when an addition for `user`, or the site with `site`, would find it unmeasured.

    Call it before locking the site's storage row: a measurement calls the provider, and spec §7 makes
    no provider call while that lock is held.
    """
    _doc, _policy, measurements = state()
    if not is_measured(measurements, user=user, site=site):
        measure(user=user, site=site)


def is_measured(measurements: Mapping, *, user: str | None = None, site: bool = True) -> bool:
    """Whether `check_addition` has what it needs: the site's Mail and allowance, and `user`'s Mail."""
    if site and (measurements.get("site_mail") is None or measurements.get("allowance") is None):
        return False
    return user is None or personal_mail_usage(measurements, user) is not None


def measure(*, user: str | None = None, site: bool = True) -> bool:
    """Measure storage now through the `suite_storage_measure` hook; whether storage is measured after.

    A failed measurement, one that raises or still leaves storage unmeasured, keeps the site from
    measuring again for a minute, so a provider that is down is asked once a minute, not by every
    addition. A successful one lifts that pause at once. The measurement is one provider round trip,
    paid by the first addition that finds storage unmeasured.
    """
    measurers = frappe.get_hooks("suite_storage_measure", app_name="suite")
    if len(measurers) > 1:
        raise RuntimeError("Suite storage supports at most one suite_storage_measure hook")
    if not measurers:
        return False
    if not frappe.cache.set(frappe.cache.make_key(MEASURE_KEY), 1, nx=True, ex=MEASURE_SECONDS):
        return False
    try:
        frappe.get_attr(measurers[0])()
    except Exception:
        frappe.log_error("Suite storage measurement failed", defer_insert=True)
        return False
    _doc, _policy, measurements = state()
    if not is_measured(measurements, user=user, site=site):
        return False
    frappe.cache.delete_value(MEASURE_KEY)
    return True


def state(*, lock: bool = False):
    if not frappe.db.exists("Suite Storage State", "site"):
        frappe.get_doc(
            {"doctype": "Suite Storage State", "site_key": "site", "policy": "{}", "measurements": "{}"}
        ).insert(ignore_permissions=True)
    doc = frappe.get_doc("Suite Storage State", "site", for_update=lock)
    return doc, json.loads(doc.policy or "{}"), json.loads(doc.measurements or "{}")


def effective_limit(cap: int | None) -> int | None:
    """A cap or allowance plus its automatic 10% headroom, rounded down to whole bytes (spec §6.2)."""
    return None if cap is None else cap + cap // 10


def personal_mail_usage(measurements: Mapping, user: str) -> int | None:
    """A user's Mail bytes: None while unknown, 0 when the last refresh found no mailbox.

    A refresh writes `personal` with every mailbox, None for one it could not measure, and a
    mailbox change marks its user None. So a site without `personal` was never measured, and a
    user `personal` doesn't list has no mailbox.
    """
    personal = measurements.get("personal")
    return None if personal is None else personal.get(user, 0)


def validate_cap(value) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool) or not isinstance(value, int) or value <= 0:
        frappe.throw(_("A storage cap must be a positive whole number of bytes or uncapped"))
    return value


def update_limits(users: list[str], cap: int | None) -> list[dict]:
    require_admin()
    cap = validate_cap(cap)
    doc, policy, _measurements = state(lock=True)
    limits = policy.setdefault("users", {})
    results = []
    for user in dict.fromkeys(users):
        if user in ("Guest", "Administrator") or not frappe.db.exists("User", user):
            results.append({"user": user, "success": False, "error": _("User does not exist")})
            continue
        limits[user] = {"cap": cap}
        results.append({"user": user, "success": True, "error": None})
    doc.policy = json.dumps(policy)
    doc.save(ignore_permissions=True)
    from suite.suite_core.audit import record

    for result in results:
        record("storage.cap", result["user"], "completed" if result["success"] else "failed")
    return results


def set_default(cap: int | None) -> None:
    require_admin()
    doc, policy, _measurements = state(lock=True)
    policy["default_cap"] = validate_cap(cap)
    doc.policy = json.dumps(policy)
    doc.save(ignore_permissions=True)
    from suite.suite_core.audit import record

    record("storage.default", "site", "completed")


def initialize_user_limit(user: str, *, cap: int | None = None, use_default: bool = True) -> None:
    """Snapshot policy from a trusted creation workflow; subsequent defaults never rewrite it."""
    doc, policy, _measurements = state(lock=True)
    limits = policy.setdefault("users", {})
    if user in limits and use_default:
        return
    limits[user] = {"cap": policy.get("default_cap") if use_default else validate_cap(cap)}
    doc.policy = json.dumps(policy)
    doc.save(ignore_permissions=True)


def forget_users(users: Iterable[str]) -> None:
    """Drop deleted users' limits and Mail usage, the inverse of `initialize_user_limit`."""
    doc, policy, measurements = state(lock=True)
    limits = policy.get("users", {})
    personal = measurements.get("personal", {})
    for user in users:
        limits.pop(user, None)
        personal.pop(user, None)
    doc.policy = json.dumps(policy)
    doc.measurements = json.dumps(measurements)
    doc.save(ignore_permissions=True)


def check_addition(
    policy: Mapping,
    measurements: Mapping,
    *,
    user: str | None,
    site_drive: int,
    personal_drive: int,
    delta: int,
    site_delta: int | None = None,
) -> None:
    """Validate combined projected charge. Drive counters passed here already include reservations."""
    if delta <= 0:
        return
    site_mail = measurements.get("site_mail")
    allowance = measurements.get("allowance")
    growth = delta if site_delta is None else site_delta
    if growth > 0 and (site_mail is None or allowance is None):
        frappe.throw(
            _("Mail usage or the site allowance is unavailable; refresh storage before adding Drive files"),
            StorageUnmeasured,
        )
    site_limit = effective_limit(allowance) if allowance else None
    if growth > 0 and site_limit is not None and site_drive + site_mail + growth > site_limit:
        frappe.throw(_("Combined Mail and Drive usage exceeds the site allowance"))
    if user is None:
        return
    mail = personal_mail_usage(measurements, user)
    if mail is None:
        frappe.throw(
            _("This user's Mail usage is unavailable; refresh storage before adding Drive files"),
            StorageUnmeasured,
        )

    cap = effective_limit(policy.get("users", {}).get(user, {}).get("cap"))
    if cap is not None and personal_drive + mail + delta > cap:
        frappe.throw(_("Combined Mail and Drive usage exceeds the user's storage cap"))
