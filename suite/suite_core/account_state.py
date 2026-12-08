"""Persistent access prerequisites. Never stores a temporary password or invitation token."""

import frappe
from frappe import _
from frappe.utils import get_datetime, now_datetime


def read(user: str, *, for_update: bool = False) -> dict:
    return (
        frappe.db.get_value(
            "Suite Account State",
            user,
            ["account", "operation", "status", "must_change_password", "temporary_expires_at"],
            as_dict=True,
            for_update=for_update,
        )
        or {}
    )


def read_all() -> dict[str, dict]:
    """Every user's state at once, keyed by user, for directory listings."""
    return {
        state.name: state
        for state in frappe.get_all(
            "Suite Account State",
            fields=["name", "account", "operation", "status", "must_change_password", "temporary_expires_at"],
        )
    }


def is_mail_locked(user: str) -> bool:
    """Whether the provider holds the user's Mail account locked: its setup is unfinished or a
    temporary password is still owed. A user without a state went through neither."""
    state = read(user)
    return bool(state) and (state.get("status") != "Active" or bool(state.get("must_change_password")))


def write(user: str, **values) -> None:
    frappe.db.get_value("User", user, "name", for_update=True)
    doc = (
        frappe.get_doc("Suite Account State", user)
        if frappe.db.exists("Suite Account State", user)
        else frappe.get_doc({"doctype": "Suite Account State", "user": user})
    )
    doc.update(values)
    doc.save(ignore_permissions=True)


def require_temporary_valid(user: str) -> None:
    state = read(user)
    if state.get("must_change_password") and (
        not state.get("temporary_expires_at") or get_datetime(state["temporary_expires_at"]) <= now_datetime()
    ):
        frappe.throw(
            _("Your temporary password has expired. Ask an Admin for a replacement."),
            frappe.AuthenticationError,
        )


def end_temporary_password(user: str, *, allow_expired: bool = False) -> None:
    """The user has chosen their own password. A reset link may end an expired temporary one."""
    if not allow_expired:
        require_temporary_valid(user)
    write(user, must_change_password=0, temporary_expires_at=None, status="Active")
