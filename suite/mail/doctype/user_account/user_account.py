# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt


from uuid import uuid7

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.query_builder.functions import Lower
from frappe.utils import get_user_display_id
from frappe.utils.caching import request_cache

from suite.utils.permissions import OwnerFromUser
from suite.utils.user import is_administrator, is_system_manager, users_outranking


class UserAccount(OwnerFromUser, Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        account: DF.Link
        user: DF.Link
        user_settings: DF.Link
    # end: auto-generated types

    def autoname(self) -> None:
        self.name = str(uuid7())


def get_user_for_jmap_account(
    account: str,
    allow_system_manager: bool = True,
    raise_exception: bool = False,
    ignore_permissions: bool = False,
) -> str | None:
    """Returns the user for the given JMAP account ID. If no user is found, it returns None. If raise_exception is True, it raises an exception if the account does not belong to any user.

    Pass ignore_permissions=True to resolve a linked user regardless of the session user's
    role — for background jobs and unauthenticated flows (e.g. Guest RSVP requests) that
    act on an account they don't own.
    """

    return _resolve_account_user(
        account, frappe.session.user, allow_system_manager, raise_exception, ignore_permissions
    )


@request_cache
def _resolve_account_user(
    account: str,
    user: str,
    allow_system_manager: bool,
    raise_exception: bool,
    ignore_permissions: bool,
) -> str | None:
    """`get_user_for_jmap_account` for a named session user, so that a job which acts as several
    users in turn is not given the first one's answer for the rest."""

    if frappe.db.exists("JMAP Account", account):
        account_users = frappe.db.get_all("User Account", {"account": account}, pluck="user")

        if account_users:
            if user in account_users:
                return user

            elif (
                ignore_permissions
                or is_administrator(user)
                or (allow_system_manager and is_system_manager(user))
            ):
                return _account_owner(account, account_users)

            elif raise_exception:
                frappe.throw(
                    _("JMAP account {0} does not belong to the user {1}.").format(
                        frappe.bold(account), frappe.bold(get_user_display_id(user))
                    )
                )

        elif raise_exception:
            frappe.throw(_("JMAP account {0} does not belong to any user.").format(frappe.bold(account)))

    elif raise_exception:
        frappe.throw(_("JMAP account {0} does not exist.").format(frappe.bold(account)))


@request_cache
def get_user_jmap_accounts(user: str | None = None, raise_exception: bool = False) -> list[str]:
    """Returns the list of JMAP accounts for the given user. If no user is provided, it defaults to the current session user.

    Cached per request: the returned list is shared, so callers must treat it as read-only.
    """

    user = user or frappe.session.user
    accounts = frappe.db.get_all("User Account", {"user": user}, pluck="account")

    if not accounts and raise_exception:
        frappe.throw(
            _("User {0} does not have any JMAP accounts configured.").format(
                frappe.bold(get_user_display_id(user))
            )
        )

    return accounts


def get_account_users(account: str) -> list[str]:
    """Every user who holds the JMAP account: one for a personal account, each member for a shared one."""

    return frappe.db.get_all("User Account", {"account": account}, pluck="user")


@request_cache
def outranked_accounts(user: str) -> frozenset[str]:
    """Personal accounts whose owner outranks `user`."""

    if not (above := users_outranking(user)):
        return frozenset()
    JMAP_ACCOUNT = frappe.qb.DocType("JMAP Account")
    USER_SETTINGS = frappe.qb.DocType("User Settings")
    return frozenset(
        frappe.qb.from_(JMAP_ACCOUNT)
        .join(USER_SETTINGS)
        .on(Lower(USER_SETTINGS.username) == Lower(JMAP_ACCOUNT["_name"]))
        .select(JMAP_ACCOUNT.name)
        .where((JMAP_ACCOUNT.is_personal == 1) & USER_SETTINGS.user.isin(above))
        .run(pluck=True)
    )


def hide_outranked_accounts(user: str, column: str, keep: list[str]) -> str:
    """Leave out of `user`'s lists the rows whose `column` is an account in `outranked_accounts`, less `keep`."""

    if accounts := outranked_accounts(user) - set(keep):
        return f"ifnull({column}, '') not in ({', '.join(frappe.db.escape(account) for account in accounts)})"
    return ""


def is_jmap_account_belongs_to_user(
    account: str, user: str | None = None, raise_exception: bool = False
) -> bool:
    """Checks if the given JMAP account ID belongs to the specified user. If no user is provided, it defaults to the current session user."""

    user = user or frappe.session.user
    exists = bool(frappe.db.exists("User Account", {"user": user, "account": account}))

    if raise_exception and not exists:
        frappe.throw(
            _("JMAP account {0} does not belong to the user {1}.").format(
                frappe.bold(account), frappe.bold(get_user_display_id(user))
            )
        )

    return exists


def holds_account(account: str, user: str | None = None, raise_exception: bool = False) -> bool:
    """Whether the whole account is the user's: their own, or a team's that no one signs in as."""

    user = user or frappe.session.user
    holds = account_held_by(account, user)

    if raise_exception and not holds:
        is_jmap_account_belongs_to_user(account, user, raise_exception=True)
        frappe.throw(
            _("Only the owner of JMAP account {0} can do this.").format(frappe.bold(account)),
            frappe.PermissionError,
        )

    return holds


def reader_holds_account(account: str) -> bool:
    """Whether the user `get_account_client` reads the account as holds it."""

    user = get_user_for_jmap_account(account)
    return bool(user) and holds_account(account, user)


@request_cache
def account_held_by(account: str, user: str) -> bool:
    """`holds_account` for a named user, cached; a personal account with no owner found is held by no one."""

    if not is_jmap_account_belongs_to_user(account, user):
        return False

    name, is_personal = frappe.db.get_value("JMAP Account", account, ["_name", "is_personal"]) or (None, 0)
    USER_SETTINGS = frappe.qb.DocType("User Settings")
    owners = (
        frappe.qb.from_(USER_SETTINGS)
        .select(USER_SETTINGS.user)
        .where(Lower(USER_SETTINGS.username) == (name or "").lower())
        .run(pluck=True)
    )
    if name and owners:
        return user in owners

    return not is_personal


def get_user_personal_jmap_account(user: str | None = None, raise_exception: bool = False) -> str | None:
    """Returns the personal JMAP account ID for the given user. If no user is provided, it defaults to the current session user."""

    user = user or frappe.session.user
    user_accounts = get_user_jmap_accounts(user, raise_exception=raise_exception)
    personal_accounts = frappe.db.get_all(
        "JMAP Account", {"is_personal": True, "name": ("in", user_accounts)}, ["name", "_name"]
    )

    if personal_accounts:
        if account := pick_personal_account(personal_accounts, get_username(user)):
            return account
        if raise_exception:
            frappe.throw(
                _("User {0} has multiple personal JMAP accounts configured.").format(
                    frappe.bold(get_user_display_id(user))
                )
            )

    elif raise_exception:
        frappe.throw(
            _("User {0} does not have a personal JMAP account configured.").format(
                frappe.bold(get_user_display_id(user))
            )
        )


def get_username(user: str) -> str | None:
    """The user's login on the mail server."""

    return frappe.db.get_value("User Settings", {"user": user}, "username")


def pick_personal_account(personal_accounts: list[dict], username: str | None) -> str | None:
    """Which of a user's accounts flagged personal is theirs.

    `is_personal` is the account's own flag, the same for everyone linked to it: a colleague's
    account that shares a calendar with the user is personal — to the colleague. So where the
    user has more than one, theirs is the one named after their login, and it is ambiguous only
    when none or several are.
    """

    if len(personal_accounts) == 1:
        return personal_accounts[0]["name"]
    own = [account["name"] for account in personal_accounts if username and account["_name"] == username]
    return own[0] if len(own) == 1 else None


def _account_owner(account: str, users: list[str]) -> str:
    """Of the users linked to an account, the one whose login it is — the rest have something in
    it shared with them, and acting as one of them would reach only that. A team account nobody
    logs into as has no owner, and any member will do."""

    if len(users) > 1:
        name = frappe.db.get_value("JMAP Account", account, "_name")
        if owner := frappe.db.get_value("User Settings", {"user": ("in", users), "username": name}, "user"):
            return owner
    return users[0]


def get_enabled_account_user(account: str) -> str | None:
    """A user a background job can act as on the account, or None when there is none.

    Acting as Administrator resolves the account to its owner, or for a team account to its first
    member, who may be disabled or have no login although another member could connect.
    """

    users = frappe.db.get_all("User Account", {"account": account}, pluck="user")
    if not users:
        return None

    USER_SETTINGS = frappe.qb.DocType("User Settings")
    USER = frappe.qb.DocType("User")
    logins = dict(
        (
            frappe.qb.from_(USER_SETTINGS)
            .inner_join(USER)
            .on(USER_SETTINGS.user == USER.name)
            .where(USER_SETTINGS.user.isin(users))
            .where(USER_SETTINGS.username.isnotnull() & (USER_SETTINGS.username != ""))
            .where(USER.enabled == 1)
            .select(USER_SETTINGS.user, USER_SETTINGS.username)
        ).run()
    )
    name, is_personal = frappe.db.get_value("JMAP Account", account, ["_name", "is_personal"]) or (None, 0)

    personal_owners = (
        {user for user in logins if get_user_personal_jmap_account(user) == account} if is_personal else set()
    )

    return pick_account_user(users, logins, name, bool(is_personal), personal_owners)


def pick_account_user(
    users: list[str],
    logins: dict[str, str],
    name: str | None,
    is_personal: bool,
    personal_owners: set[str],
) -> str | None:
    """Which of an account's users to act as, given the enabled ones that can connect (user → login).

    A personal account only as its owner, one of `personal_owners`: anyone else linked to it has only
    a share, and acting as them would reach just that. A team account as the member whose login it is
    named after, or else its first member that can connect.
    """

    if is_personal:
        return next((user for user in users if user in logins and user in personal_owners), None)

    name = (name or "").casefold()
    if owner := next((user for user, login in logins.items() if name and login.casefold() == name), None):
        return owner
    return next((user for user in users if user in logins), None)


ACCOUNT_APPS_CACHE_SECONDS = 600


def account_apps_cache_key(user: str) -> str:
    return f"mail|account_apps|{user}"


def get_account_apps(user: str | None = None) -> dict[str, dict[str, bool]]:
    """For each of the user's accounts, whether it has anything for them in mail and in calendar.

    Sharing one calendar puts the sharer's whole account in the user's session, and so among
    their accounts, though nothing else in it is theirs to see. Mail lists an account only where
    the user can see a mailbox; calendar only where they can write to a calendar — one shared
    read-only shows under Shared Calendars instead. The user's own account always has both.

    Asked of the mail server per account, so kept for a few minutes, and dropped whenever the
    user's accounts change.
    """

    from suite.mail.jmap import get_account_client, get_across_accounts

    user = user or frappe.session.user
    cache_key = account_apps_cache_key(user)
    if (cached := frappe.cache.get_value(cache_key)) is not None:
        return cached

    accounts = get_user_jmap_accounts(user)
    personal = get_user_personal_jmap_account(user)
    others = [account for account in accounts if account != personal]
    apps = {account: {"mail": True, "calendar": True} for account in accounts if account == personal}
    try:
        if others:
            client = get_account_client(others[0])
            mailboxes = get_across_accounts(
                client, others, lambda b, a: b.mail.mailbox.get(properties=["id"], accountId=a)
            )
            calendars = {}
            if "calendars" in client.capabilities.attrs:
                calendars = get_across_accounts(
                    client,
                    others,
                    lambda b, a: b.calendars.calendar.get(properties=["myRights"], accountId=a),
                )
            for account in others:
                apps[account] = {
                    "mail": bool(mailboxes.get(account)),
                    "calendar": any(
                        (row.get("myRights") or {}).get("mayWriteAll") for row in calendars.get(account) or []
                    ),
                }
    except Exception:
        frappe.log_error(title="Account apps check failed")
        apps = {account: {"mail": True, "calendar": True} for account in accounts}
        frappe.cache.set_value(cache_key, apps, expires_in_sec=60)
        return apps

    frappe.cache.set_value(cache_key, apps, expires_in_sec=ACCOUNT_APPS_CACHE_SECONDS)
    return apps


def on_doctype_update() -> None:
    frappe.db.add_unique("User Account", ["user", "account"], constraint_name="unique_user_account")
