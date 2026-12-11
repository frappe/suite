"""App passwords and API keys of a mail account, as Mailroom holds them.

Mail clients sign in with an app password and scripts reach the account with an API key: the Suite
password never reaches the mail server. Mailroom keeps no secret, so a new credential's secret is
answered once and never again. Suite signs in with an app password of its own, named "Suite"
("Suite Cloud" on older accounts): it is listed, but cannot be revoked or named for another use,
since without it Suite could no longer reach the account.
"""

from typing import Literal, TypedDict

import frappe
from frappe import _

from suite.mail.mailroom import get_client

Kind = Literal["app_password", "api_key"]
KINDS: tuple[Kind, ...] = ("app_password", "api_key")
SUITE_LOGIN = "Suite"
SUITE_LOGINS = (SUITE_LOGIN, "Suite Cloud")
DESCRIPTION_LENGTH = 140


class Credential(TypedDict):
    id: str
    description: str
    created_at: str | None
    expires_at: str | None
    is_suite_login: bool


class NewCredential(Credential):
    secret: str


def get_credentials(email: str, kind: Kind) -> list[Credential]:
    """The account's credentials of ``kind``, newest first."""

    rows = get_client().call(f"mail.accounts.list_{_checked(kind)}s", email=email)["items"]
    credentials = [_credential(row) for row in rows]
    return sorted(credentials, key=lambda row: row["created_at"] or "", reverse=True)


def create_credential(
    email: str, kind: Kind, description: str, expires_at: str | None = None
) -> NewCredential:
    """Creates a credential and answers it with its secret, which cannot be read again."""

    description = (description or "").strip()
    if not description:
        frappe.throw(_("Give it a name, so you can tell it apart later."))
    if len(description) > DESCRIPTION_LENGTH:
        frappe.throw(_("Keep the name under {0} characters.").format(DESCRIPTION_LENGTH))
    if description in SUITE_LOGINS:
        frappe.throw(_("{0} is reserved for Suite's own sign-in. Choose another name.").format(description))
    row = get_client().call(
        f"mail.accounts.create_{_checked(kind)}",
        email=email,
        description=description,
        expires_at=expires_at or None,
    )
    return {**_credential(row), "secret": row["secret"]}


def revoke_credential(email: str, kind: Kind, credential_id: str) -> None:
    """Revokes one credential; apps signed in with it lose access at once."""

    rows = get_client().call(f"mail.accounts.list_{_checked(kind)}s", email=email)["items"]
    row = next((row for row in rows if row["id"] == credential_id), None)
    if row is None:
        frappe.throw(_("This credential no longer exists."), frappe.DoesNotExistError)
    if is_suite_login(row):
        frappe.throw(_("Suite's own sign-in cannot be revoked."), frappe.PermissionError)
    get_client().call(f"mail.accounts.delete_{kind}", email=email, id=credential_id)


def is_suite_login(row: dict) -> bool:
    return row.get("description") in SUITE_LOGINS


def _checked(kind: str) -> Kind:
    if kind not in KINDS:
        frappe.throw(_("Unknown credential type {0}.").format(kind))
    return kind  # type: ignore[return-value]


def _credential(row: dict) -> Credential:
    return {
        "id": row["id"],
        "description": row.get("description") or "",
        "created_at": row.get("created_at"),
        "expires_at": row.get("expires_at"),
        "is_suite_login": is_suite_login(row),
    }
