"""REST adapters for Suite-owned account and site workflows."""

from __future__ import annotations

import json
from typing import Literal, NotRequired, TypedDict

import frappe
from frappe import _
from frappe.auth import LoginManager
from frappe.core.doctype.user.user import get_timezones, switch_theme, update_password
from frappe.handler import logout
from frappe.multi_account import begin_add_account, list_accounts, switch_account
from frappe.multi_account import is_enabled as allows_multiple_accounts
from frappe.translate import get_boot_translations

from suite import drive
from suite.api import account, people
from suite.api.admin_lifecycle import ROUTES as LIFECYCLE_ROUTES
from suite.api.admin_lifecycle import (
    admin_health_get,
    mail_account_delete,
    mail_account_post,
    onboarding_get,
    onboarding_post,
    temporary_password_post,
    users_post,
)
from suite.api.admin_storage import ROUTES as STORAGE_ROUTES
from suite.api.admin_storage import (
    storage_default,
    storage_get,
    storage_limits,
)
from suite.api.admin_transfer import ROUTES as TRANSFER_ROUTES
from suite.api.admin_transfer import shared_drives_list, user_transfer, user_transfer_preview
from suite.api.errors import ROUTES as ERROR_ROUTES
from suite.api.errors import errors_post
from suite.api.frappe_account import ROUTES as FRAPPE_ACCOUNT_ROUTES
from suite.api.frappe_account import frappe_account_connect, frappe_account_delete, frappe_account_get
from suite.api.preferences import (
    Language,
    PreferenceChanges,
    Preferences,
    ThemeChange,
    get_preferences,
    languages,
    update_preferences,
)
from suite.api.security import ROUTES as SECURITY_ROUTES
from suite.api.security import (
    security_admin_policy_get,
    security_admin_policy_patch,
    security_admin_user_reset,
    security_credential_rename,
    security_factor_remove,
    security_login_config_get,
    security_login_email_link,
    security_login_password,
    security_login_verify_code,
    security_login_webauthn_begin,
    security_login_webauthn_finish,
    security_reauth_verify,
    security_reauth_webauthn_begin,
    security_recovery_codes_regenerate,
    security_status_get,
    security_totp_begin,
    security_totp_confirm,
    security_webauthn_register_begin,
    security_webauthn_register_finish,
)
from suite.api.sessions import ROUTES as SESSIONS_ROUTES
from suite.api.sessions import (
    account_sessions_list,
    account_sessions_revoke,
)
from suite.composition.http import BadRequest, Route, refusals_as_bad_request
from suite.composition.welcome import complete_welcome, get_started_hidden, hide_get_started, needs_welcome
from suite.suite_core import frappe_account
from suite.suite_core.push import PushResult, subscribe, unsubscribe
from suite.suite_core.security.errors import FreshProofRequired
from suite.suite_core.utils import public_links_allowed
from suite.utils.user import GUEST_ROLE, generate_user_keys

Given = str | int | float | bool | list | dict | None


class AccountRoles(TypedDict):
    system_manager: bool
    suite_admin: bool
    suite_guest: bool


class Account(TypedDict):
    name: str
    email: str
    full_name: str
    avatar: str | None
    time_zone: str | None
    roles: AccountRoles
    is_jmap_configured: bool
    is_mail_server_configured: bool
    is_mail_directory_configured: bool
    must_change_password: bool
    security_enrollment_required: bool
    security_enrollment_deadline: str | None
    setup_required: bool
    needs_welcome: bool
    get_started_hidden: bool
    frappe_account: bool
    allow_multiple_accounts: bool


class SignedInAccount(TypedDict):
    n: int | None
    user: str
    email: str
    full_name: str
    user_image: str | None
    active: bool


class AccountSwitch(TypedDict):
    n: int


class AccountUpdate(TypedDict):
    welcomed: NotRequired[Literal[True]]
    get_started_hidden: NotRequired[bool]


Weekday = Literal["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]


class Site(TypedDict):
    is_onboarded: bool
    can_onboard: bool
    workspace_name: str
    workspace_logo: str
    allow_public_links: bool
    first_day_of_the_week: Weekday


class CompleteOnboarding(TypedDict):
    is_onboarded: Literal[True]
    timezone: NotRequired[str]


class Workspace(TypedDict):
    workspace_name: str
    workspace_logo: str


class UpdateSiteSettings(TypedDict):
    workspace_name: NotRequired[str]
    workspace_logo: NotRequired[str]
    allow_public_links: NotRequired[bool]
    first_day_of_the_week: NotRequired[Weekday]


class User(TypedDict):
    name: str
    email: str
    full_name: str
    user_image: str | None
    is_admin: bool
    is_guest: bool
    enabled: bool
    account: str | None
    setup_status: str
    must_change_password: bool


class UserChanges(TypedDict):
    user: str
    is_admin: NotRequired[bool]
    is_guest: NotRequired[bool]
    enabled: NotRequired[bool]
    full_name: NotRequired[str]


class Invitation(TypedDict):
    name: str
    email: str
    creation: str
    invited_by: str
    invited_by_name: str | None


class InviteUsers(TypedDict):
    emails: str
    guest: NotRequired[bool]
    drive_bytes: NotRequired[int | None]


class SignupRequest(TypedDict):
    email: str


class InvitationResult(TypedDict):
    disabled_user_emails: list[str]
    accepted_invite_emails: list[str]
    pending_invite_emails: list[str]
    invited_emails: list[str]


class PeopleQuery(TypedDict, total=False):
    q: str
    cursor: str
    node: str


class PeopleLookupQuery(TypedDict):
    node: str
    users: list[str]


class UserKeysInput(TypedDict):
    user: str


class UserKeys(TypedDict):
    api_key: str
    api_secret: str


class Timezones(TypedDict):
    timezones: list[str]


class PasswordChange(TypedDict):
    old_password: str
    new_password: str


class PasswordReset(TypedDict):
    key: str
    new_password: str


class LoginInput(TypedDict):
    usr: str
    pwd: str


login = LoginManager.login


class PushToken(TypedDict):
    fcm_token: str
    apps: list[Literal["mail", "calendar"]]


CONTRACT_ROUTES = (
    Route(
        "POST",
        "/api/method/login",
        "login",
        id="frappe.login",
        body=LoginInput,
        output=object,
        kind="mutation",
        public_name="auth.login",
        allow_guest=True,
        envelope="message",
        errors=(frappe.AuthenticationError,),
    ),
    Route(
        "POST",
        "/api/v2/method/logout",
        "logout",
        id="frappe.logout",
        output=object,
        kind="mutation",
        public_name="auth.logout",
    ),
    Route(
        "POST",
        "/api/v2/method/frappe.multi_account.list_accounts",
        "list_accounts",
        id="frappe.multi_account.list_accounts",
        output=list[SignedInAccount],
        kind="query",
        public_name="signedInAccounts.list",
        errors=(frappe.PermissionError,),
    ),
    Route(
        "POST",
        "/api/v2/method/frappe.multi_account.switch_account",
        "switch_account",
        id="frappe.multi_account.switch_account",
        body=AccountSwitch,
        output=str,
        kind="mutation",
        public_name="signedInAccounts.switch",
        errors=(frappe.ValidationError, frappe.PermissionError),
    ),
    Route(
        "POST",
        "/api/v2/method/frappe.multi_account.begin_add_account",
        "begin_add_account",
        id="frappe.multi_account.begin_add_account",
        output=str,
        kind="mutation",
        public_name="signedInAccounts.beginAdd",
        errors=(frappe.ValidationError, frappe.PermissionError),
    ),
    Route(
        "GET",
        "/api/v2/method/frappe.translate.get_boot_translations",
        "get_boot_translations",
        id="frappe.translate.get_boot_translations",
        output=dict[str, str],
        kind="query",
        public_name="translations.get",
        allow_guest=True,
    ),
    Route(
        "POST",
        "/api/v2/method/suite.suite_core.push.subscribe",
        "subscribe",
        id="suite.push.subscribe",
        body=PushToken,
        output=PushResult,
        kind="mutation",
        public_name="push.subscribe",
    ),
    Route(
        "POST",
        "/api/v2/method/suite.suite_core.push.unsubscribe",
        "unsubscribe",
        id="suite.push.unsubscribe",
        body=PushToken,
        output=PushResult,
        kind="mutation",
        public_name="push.unsubscribe",
    ),
    Route(
        "POST",
        "/api/v2/method/frappe.core.doctype.user.user.switch_theme",
        "switch_theme",
        id="frappe.user.switch_theme",
        body=ThemeChange,
        output=type(None),
        kind="mutation",
        public_name="preferences.setTheme",
    ),
    Route(
        "POST",
        "/api/method/frappe.core.doctype.user.user.update_password",
        "update_password",
        id="frappe.user.reset_password",
        kind="mutation",
        public_name="account.resetPassword",
        envelope="message",
        body=PasswordReset,
        output=str,
        errors=(
            frappe.AuthenticationError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/frappe.core.doctype.user.user.get_timezones",
        "get_timezones",
        id="frappe.user.get_timezones",
        kind="query",
        public_name="locales.timezones",
        envelope="message",
        output=Timezones,
    ),
    Route(
        "POST",
        "/api/method/frappe.core.doctype.user.user.update_password",
        "update_password",
        id="frappe.user.update_password",
        kind="mutation",
        public_name="account.changePassword",
        envelope="message",
        body=PasswordChange,
        output=str,
        errors=(
            frappe.AuthenticationError,
            frappe.ValidationError,
            FreshProofRequired,
        ),
    ),
    Route(
        "POST",
        "/api/v2/method/suite.utils.user.generate_user_keys",
        "generate_user_keys",
        id="suite.generate_user_keys",
        kind="mutation",
        public_name="account.generateKeys",
        body=UserKeysInput,
        output=UserKeys,
        errors=(frappe.PermissionError,),
    ),
)

_ON_NODE_ERRORS = (frappe.PermissionError, drive.DriveForbidden, drive.DriveNotFound)

ROUTES = (
    *LIFECYCLE_ROUTES,
    *TRANSFER_ROUTES,
    *STORAGE_ROUTES,
    *ERROR_ROUTES,
    *FRAPPE_ACCOUNT_ROUTES,
    *SESSIONS_ROUTES,
    *SECURITY_ROUTES,
    Route(
        "GET",
        "preferences",
        "get_preferences",
        output=Preferences,
        kind="query",
        public_name="preferences.get",
    ),
    Route(
        "PATCH",
        "preferences",
        "update_preferences",
        body=PreferenceChanges,
        output=Preferences,
        kind="mutation",
        public_name="preferences.update",
    ),
    Route(
        "GET", "languages", "languages", output=list[Language], kind="query", public_name="locales.languages"
    ),
    Route(
        "GET",
        "account",
        "account_get",
        allow_guest=True,
        output=Account | None,
        kind="query",
        public_name="account.get",
    ),
    Route(
        "PATCH",
        "account",
        "account_patch",
        body=AccountUpdate,
        errors=(BadRequest,),
        output=Account,
        kind="mutation",
        public_name="account.update",
    ),
    Route("GET", "site", "site_get", output=Site, kind="query", public_name="site.get"),
    Route(
        "GET",
        "workspace",
        "workspace_get",
        allow_guest=True,
        output=Workspace,
        kind="query",
        public_name="site.workspace",
    ),
    Route(
        "PATCH",
        "site",
        "site_patch",
        body=CompleteOnboarding | UpdateSiteSettings,
        errors=(BadRequest, frappe.PermissionError),
        output=Site,
        kind="mutation",
        public_name={
            "CompleteOnboarding": "site.completeOnboarding",
            "UpdateSiteSettings": "site.updateSettings",
        },
    ),
    Route(
        "GET",
        "users",
        "users_get",
        errors=(frappe.PermissionError,),
        output=list[User],
        kind="query",
        public_name="users.list",
    ),
    Route(
        "GET",
        "invitations",
        "invitations_get",
        errors=(frappe.PermissionError,),
        output=list[Invitation],
        kind="query",
        public_name="invitations.list",
    ),
    Route(
        "PATCH",
        "users",
        "users_patch",
        body=UserChanges,
        output=list[User],
        errors=(BadRequest, frappe.PermissionError, frappe.DoesNotExistError),
        kind="mutation",
        public_name="users.update",
    ),
    Route(
        "POST",
        "invitations",
        "invitations_post",
        body=InviteUsers,
        errors=(BadRequest, frappe.PermissionError),
        output=InvitationResult,
        kind="mutation",
        public_name="invitations.create",
    ),
    Route(
        "POST",
        "signup",
        "signup_post",
        body=SignupRequest,
        errors=(BadRequest,),
        output=type(None),
        allow_guest=True,
        kind="mutation",
        public_name="signup.request",
    ),
    Route(
        "GET",
        "people",
        "people_get",
        errors=(BadRequest, people.BadCursor, *_ON_NODE_ERRORS),
        query=PeopleQuery,
        output=people.PeoplePage,
        kind="query",
        public_name="people.list",
        page={"cursor": "cursor", "rows": "rows", "next": "next_cursor"},
    ),
    Route(
        "GET",
        "people/lookup",
        "people_lookup",
        errors=(BadRequest, people.BadLookup, *_ON_NODE_ERRORS),
        query=PeopleLookupQuery,
        output=list[people.PersonUser],
        kind="query",
        public_name="people.lookup",
    ),
)


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
def account_get() -> Account | None:
    row = account.get_logged_in_user()
    if row is None:
        frappe.local.response["data"] = None
        return None
    from suite import mail
    from suite.suite_core import security
    from suite.suite_core.account_state import read

    lifecycle = read(row["name"])
    deadline = security.grace_deadline(row["name"])
    suite_guest = row["name"] != "Administrator" and GUEST_ROLE in row.get("roles", [])
    configured = mail.is_directory_configured() and row["name"] != "Administrator" and not suite_guest
    return {
        **row,
        "must_change_password": bool(lifecycle.get("must_change_password")),
        "security_enrollment_required": security.is_enrollment_overdue(row["name"]),
        "security_enrollment_deadline": deadline.isoformat() if deadline else None,
        "setup_required": bool(
            configured
            and (
                lifecycle.get("status") in ("Setup failed", "Deleted", "Deletion failed")
                or not row.get("is_jmap_configured")
            )
        ),
        "needs_welcome": needs_welcome(row["name"]),
        "get_started_hidden": get_started_hidden(row["name"]),
        "frappe_account": frappe_account.available(),
        "allow_multiple_accounts": allows_multiple_accounts(),
        "roles": {
            "system_manager": "System Manager" in row.get("roles", []),
            "suite_admin": row["name"] == "Administrator" or "Suite Admin" in row.get("roles", []),
            "suite_guest": suite_guest,
        },
    }


@frappe.whitelist(methods=["PATCH"])
def account_patch(welcomed: Given = None, get_started_hidden: Given = None) -> Account:
    if welcomed is None and get_started_hidden is None:
        frappe.throw(_("Nothing to update"), BadRequest)
    if welcomed is not None and welcomed is not True:
        frappe.throw(_("The welcome can only be marked complete"), BadRequest)
    if get_started_hidden is not None and not isinstance(get_started_hidden, bool):
        frappe.throw(_("get_started_hidden must be true or false"), BadRequest)
    if welcomed:
        complete_welcome(frappe.session.user)
    if get_started_hidden is not None:
        hide_get_started(frappe.session.user, get_started_hidden is True)
    result = account_get()
    if result is None:
        frappe.throw(_("Sign in to finish the welcome"), BadRequest)
    return result


@frappe.whitelist(methods=["GET"])
def site_get() -> Site:
    return {
        **account.get_onboarding_state(),
        **account.get_workspace(),
        "allow_public_links": public_links_allowed(),
        "first_day_of_the_week": account.get_week_start(),
    }


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
def workspace_get() -> Workspace:
    branding = account.get_workspace()
    return {"workspace_name": branding["workspace_name"], "workspace_logo": branding["workspace_logo"]}


@frappe.whitelist(methods=["PATCH"])
@refusals_as_bad_request
def site_patch(
    is_onboarded: Given = None,
    timezone: Given = None,
    workspace_name: Given = None,
    workspace_logo: Given = None,
    allow_public_links: Given = None,
    first_day_of_the_week: Given = None,
) -> Site:
    onboarding = is_onboarded is not None or timezone is not None
    branding = workspace_name is not None or workspace_logo is not None
    settings = branding or allow_public_links is not None or first_day_of_the_week is not None
    if onboarding == settings:
        frappe.throw(_("Change onboarding or site settings in one request"), BadRequest)
    if onboarding:
        if is_onboarded is not True:
            frappe.throw(_("A site can only be marked onboarded"), BadRequest)
        account.mark_onboarded(timezone=_optional_text(timezone, "timezone"))
        return site_get()
    if allow_public_links is not None and not isinstance(allow_public_links, bool):
        frappe.throw(_("allow_public_links must be true or false"), BadRequest)
    if first_day_of_the_week is not None and first_day_of_the_week not in account.WEEKDAYS:
        frappe.throw(_("first_day_of_the_week must be a day of the week"), BadRequest)
    if branding:
        account.update_workspace(
            _required_text(workspace_name, "workspace_name"),
            _optional_text(workspace_logo, "workspace_logo") or "",
        )
    if isinstance(allow_public_links, bool):
        account.update_public_links(allow_public_links)
    if first_day_of_the_week is not None:
        account.update_week_start(first_day_of_the_week)
    return site_get()


@frappe.whitelist(methods=["GET"])
def users_get() -> list[User]:
    return account.get_users()


@frappe.whitelist(methods=["PATCH"])
@refusals_as_bad_request
def users_patch(
    user: Given = None,
    is_admin: Given = None,
    is_guest: Given = None,
    enabled: Given = None,
    full_name: Given = None,
) -> list[User]:
    from suite.suite_core.administration import update_user

    if is_guest is not None:
        if not isinstance(is_guest, bool) or any(
            value is not None for value in (is_admin, enabled, full_name)
        ):
            frappe.throw(_("Change a person to Guest or Member on its own"), BadRequest)
        from suite.composition.guests import set_guest

        return set_guest(_required_text(user, "user"), is_guest)
    if (is_admin is None and enabled is None and full_name is None) or any(
        value is not None and not isinstance(value, bool) for value in (is_admin, enabled)
    ):
        frappe.throw(_("Choose an Admin role or an access status"), BadRequest)
    return update_user(
        _required_text(user, "user"),
        is_admin=is_admin,
        enabled=enabled,
        full_name=_optional_text(full_name, "full_name"),
    )


@frappe.whitelist(methods=["GET"])
def invitations_get() -> list[Invitation]:
    return account.get_pending_invites()


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def invitations_post(
    emails: Given = None, guest: Given = None, drive_bytes: Given = None
) -> InvitationResult:
    if guest is not None and not isinstance(guest, bool):
        frappe.throw(_("Suite argument guest is invalid"), BadRequest)
    if drive_bytes is not None and (
        not guest or isinstance(drive_bytes, bool) or not isinstance(drive_bytes, int)
    ):
        frappe.throw(_("Only a Guest invitation takes a My Drive storage limit"), BadRequest)
    if guest:
        from suite.composition.guests import invite

        return invite(_required_text(emails, "emails"), drive_bytes)
    return account.invite_users(_required_text(emails, "emails"))


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@refusals_as_bad_request
def signup_post(email: Given = None) -> None:
    account.request_signup(_required_text(email, "email"))


@frappe.whitelist(methods=["GET"])
def people_get(q: Given = None, cursor: Given = None, node: Given = None) -> people.PeoplePage:
    return people.search(
        _optional_text(q, "q"),
        _optional_text(cursor, "cursor"),
        _optional_text(node, "node"),
    )


@frappe.whitelist(methods=["GET"])
def people_lookup(node: Given = None, users: Given = None) -> list[people.PersonUser]:
    return people.look_up(_required_text(node, "node"), _required_text_list(users, "users"))


@frappe.whitelist(
    allow_guest=True, methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"], rate_limit=None
)
def unknown() -> None:
    raise frappe.DoesNotExistError(_("That Suite address does not exist"))


def _optional_text(value: Given, name: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        frappe.throw(_("Suite argument {0} is invalid").format(name), BadRequest)
    return value


def _required_text_list(value: Given, name: str) -> list[str]:
    """A list sent in a query string, which the client writes as JSON."""
    if value is None:
        frappe.throw(_("Suite argument {0} is required").format(name), BadRequest)
    try:
        answer = json.loads(value) if isinstance(value, str) else value
    except ValueError:
        answer = None
    if not isinstance(answer, list) or not all(isinstance(item, str) for item in answer):
        frappe.throw(_("Suite argument {0} is invalid").format(name), BadRequest)
    return answer


def _required_text(value: Given, name: str) -> str:
    answer = _optional_text(value, name)
    if not answer or not answer.strip():
        frappe.throw(_("Suite argument {0} is required").format(name), BadRequest)
    return answer
