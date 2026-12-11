"""App passwords and API keys: a person's own, and a member's for the Admin Dashboard."""

import frappe
from frappe import _

from suite.mail import account_lifecycle, credentials
from suite.mail.api.admin import _require_member_account, check_admin_permission
from suite.mail.utils.user import get_account_email


def get_own_account() -> str:
    """The session user's mail address; someone without a mail account has no credentials."""

    if email := get_account_email(frappe.session.user):
        return email
    frappe.throw(_("You don't have a mail account yet."), frappe.PermissionError)


@frappe.whitelist()
def get_own_credentials(kind: credentials.Kind) -> list[credentials.Credential]:
    return credentials.get_credentials(get_own_account(), kind)


@frappe.whitelist(methods=["POST"])
def create_own_credential(
    kind: credentials.Kind, description: str, expires_at: str | None = None
) -> credentials.NewCredential:
    return credentials.create_credential(get_own_account(), kind, description, expires_at)


@frappe.whitelist(methods=["POST"])
def revoke_own_credential(kind: credentials.Kind, id: str) -> None:
    credentials.revoke_credential(get_own_account(), kind, id)


@frappe.whitelist()
def get_member_credentials(member_id: str, kind: credentials.Kind) -> list[credentials.Credential]:
    check_admin_permission("view members")
    return credentials.get_credentials(_require_member_account(member_id), kind)


@frappe.whitelist(methods=["POST"])
def create_member_credential(
    member_id: str, kind: credentials.Kind, description: str, expires_at: str | None = None
) -> credentials.NewCredential:
    """Creates a credential for a member's account; whoever holds its secret can reach their mail."""

    check_admin_permission(f"create {kind.replace('_', ' ')}s", f"{member_id} ({description})")
    return credentials.create_credential(_require_member_account(member_id), kind, description, expires_at)


@frappe.whitelist(methods=["POST"])
def revoke_member_credential(member_id: str, kind: credentials.Kind, id: str) -> None:
    check_admin_permission(f"revoke {kind.replace('_', ' ')}s", f"{member_id} ({id})")
    credentials.revoke_credential(_require_member_account(member_id), kind, id)


@frappe.whitelist(methods=["POST"])
def renew_member_suite_login(member_id: str) -> None:
    """Gives Suite a new app password for a member's account, for when the one it held was lost."""

    check_admin_permission("reset Suite's app password", member_id)
    _require_member_account(member_id)
    account_lifecycle.renew_suite_login(member_id)
