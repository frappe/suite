# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from typing import TYPE_CHECKING

import frappe
from frappe import _

from suite.utils.user import (
    ADMINISTRATOR_RANK,
    MEMBER_RANK,
    is_outranked_by,
    is_suite_admin,
    is_system_manager,
    rank,
)

if TYPE_CHECKING:
    from frappe.model.document import Document as _Record
else:
    _Record = object


class OwnerFromUser(_Record):
    """Keep ``owner`` equal to the record's ``user`` field, and say who may name that user.

    The Suite User role grants access through Frappe's ``if_owner``, which keys off the
    standard ``owner`` (created-by) field rather than the doctype's own ``user`` field.
    Records provisioned by an admin or a background job would otherwise be owned by
    whoever ran the code and stay hidden from the user they belong to. Setting
    ``owner = user`` keeps ``if_owner`` aligned with the intended user regardless of who
    actually created the record.

    Frappe does not apply ``if_owner`` to ``create``, so the session user may name someone else
    only when a role lets them create the doctype for anyone, and never for a user who outranks
    them. Server code acting for a user passes ``ignore_permissions``.

    Mix in *before* ``Document`` so these hooks are picked up:
    ``class Foo(OwnerFromUser, Document): ...``
    """

    if TYPE_CHECKING:
        user: str

    def before_insert(self) -> None:
        if getattr(self, "user", None):
            if not self._acts_for_self() and not self._may_create_for_anyone():
                frappe.throw(_("You can only create this for yourself"), frappe.PermissionError)
            self.owner = self.user

        super_before_insert = getattr(super(), "before_insert", None)
        if callable(super_before_insert):
            super_before_insert()

    def before_validate(self) -> None:
        self._refuse_higher_ranked_user()
        before = self.get_doc_before_save()
        if before and before.user != self.user and not self.flags.get("ignore_permissions"):
            frappe.throw(_("This cannot be given to another user"), frappe.PermissionError)

    def on_trash(self) -> None:
        self._refuse_higher_ranked_user()

    def on_cancel(self) -> None:
        self._refuse_higher_ranked_user()

    def before_update_after_submit(self) -> None:
        self._refuse_higher_ranked_user()

    def _acts_for_self(self) -> bool:
        return bool(self.flags.get("ignore_permissions")) or self.user == frappe.session.user

    def _may_create_for_anyone(self) -> bool:
        if frappe.session.user == "Administrator":
            return True
        roles = frappe.get_roles()
        return any(
            row.create and not row.if_owner and not row.permlevel and row.role in roles
            for row in self.meta.permissions
        )

    def _refuse_higher_ranked_user(self) -> None:
        if not self._acts_for_self() and is_outranked_by(frappe.session.user, self.user):
            frappe.throw(
                _("You do not have permission to change this user's records"), frappe.PermissionError
            )


def refuse_higher_ranked_user(doc: _Record, ptype: str | None = None, user: str | None = None) -> bool:
    """Deny ``user`` a record whose ``user`` field outranks them; Frappe still honours a read share."""
    return not doc.get("user") or not is_outranked_by(user or frappe.session.user, doc.get("user"))


def hide_higher_ranked_users(user: str | None, doctype: str) -> str:
    """Leave out of ``user``'s lists the records that ``refuse_higher_ranked_user`` denies them."""
    caller_rank = rank(user or frappe.session.user)
    if caller_rank == ADMINISTRATOR_RANK:
        return ""

    column = f"`tab{doctype}`.`user`"
    condition = f"coalesce({column}, '') != 'Administrator'"
    if caller_rank == MEMBER_RANK:
        condition += (
            " and not exists (select 1 from `tabHas Role` where `tabHas Role`.`parenttype` = 'User'"
            f" and `tabHas Role`.`parent` = {column} and `tabHas Role`.`role` = 'System Manager')"
        )

    return f"({condition})"


def _is_peer_suite_admin(actor: str, target: str | None) -> bool:
    return bool(
        target
        and actor != target
        and not is_system_manager(actor)
        and is_suite_admin(actor)
        and is_suite_admin(target)
    )


def refuse_user_settings_access(doc: _Record, ptype: str | None = None, user: str | None = None) -> bool:
    """Deny Suite Admins peer settings and deny deleting settings outside system administration."""

    actor = user or frappe.session.user
    target = doc.get("user")
    if target and is_outranked_by(actor, target):
        return False
    if target and _is_peer_suite_admin(actor, target):
        return False
    if ptype == "delete" and actor != "Administrator" and not is_system_manager(actor):
        return False
    return True


def hide_user_settings_records(user: str | None, doctype: str) -> str:
    """Keep peer Suite Admins' settings out of a Suite Admin's lists."""

    actor = user or frappe.session.user
    condition = hide_higher_ranked_users(actor, doctype)
    if not is_system_manager(actor) and is_suite_admin(actor):
        column = f"`tab{doctype}`.`user`"
        peer = (
            f"({column} = {frappe.db.escape(actor)} or not exists ("
            "select 1 from `tabHas Role` where `tabHas Role`.`parenttype` = 'User'"
            f" and `tabHas Role`.`parent` = {column} and `tabHas Role`.`role` = 'Suite Admin'))"
        )
        condition = f"({condition} and {peer})" if condition else peer
    return condition
