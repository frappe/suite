"""Typed Suite administration workflows: Mail's on a site with a mail directory, Core's without one."""

from typing import NotRequired, TypedDict

import frappe
from frappe import _

from suite import mail
from suite.composition.http import BadRequest, Route, refusals_as_bad_request


class CreationResult(TypedDict):
    success: bool
    user: str
    status: str
    error: str | None
    temporary_password: str | None
    expires_at: str | None


class UserInput(TypedDict):
    user: str


class NewUser(TypedDict):
    email: str
    first_name: str
    last_name: NotRequired[str]


class RecreateInput(UserInput):
    address: str


class DeleteInput(UserInput):
    confirmation: str


class TemporaryCredential(TypedDict):
    user: str
    temporary_password: str
    expires_at: str


class OnboardingOptions(TypedDict):
    has_mail_directory: bool
    domains: list[str]
    supplied_domain: str | None
    account: str | None
    ready: bool
    backup_email: str


class OnboardingInput(TypedDict):
    address: str
    password: str


class ProviderHealth(TypedDict):
    has_mail_directory: bool
    suspended: bool
    stale: bool
    fetched_at: str | None
    alerts: list[str]
    mail_service: mail.MailService | None


ROUTES = (
    Route(
        "GET",
        "admin/health",
        "admin_health_get",
        output=ProviderHealth,
        kind="query",
        public_name="admin.health",
        errors=(frappe.PermissionError,),
    ),
    Route(
        "POST",
        "users",
        "users_post",
        body=NewUser,
        output=TemporaryCredential,
        kind="mutation",
        public_name="users.create",
        errors=(BadRequest, frappe.PermissionError),
    ),
    Route(
        "POST",
        "users/{user}/temporary-password",
        "temporary_password_post",
        body=UserInput,
        output=TemporaryCredential,
        kind="mutation",
        public_name="users.replaceTemporaryPassword",
        errors=(BadRequest, frappe.PermissionError),
    ),
    Route(
        "POST",
        "users/{user}/mail-account",
        "mail_account_post",
        body=RecreateInput,
        output=CreationResult,
        kind="mutation",
        public_name="users.recreateMail",
        errors=(BadRequest, frappe.PermissionError),
    ),
    Route(
        "DELETE",
        "users/{user}/mail-account",
        "mail_account_delete",
        query=DeleteInput,
        output=CreationResult,
        kind="mutation",
        public_name="users.deleteMail",
        errors=(BadRequest, frappe.PermissionError),
    ),
    Route(
        "GET",
        "onboarding/mail",
        "onboarding_get",
        output=OnboardingOptions,
        kind="query",
        public_name="site.mailOnboarding",
        errors=(BadRequest, frappe.PermissionError),
    ),
    Route(
        "POST",
        "onboarding/mail",
        "onboarding_post",
        body=OnboardingInput,
        output=CreationResult,
        kind="mutation",
        public_name="site.setupMail",
        errors=(BadRequest, frappe.PermissionError),
    ),
)


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def users_post(email: str, first_name: str, last_name: str | None = None) -> TemporaryCredential:
    """On a site with a mail directory a user comes with a Mail account, so Mail creates them."""
    from suite.api.account import get_invite_roles
    from suite.suite_core.administration import create_user, require_admin

    require_admin()
    if mail.is_directory_configured():
        frappe.throw(_("Add this user with their Mail account"))
    return create_user(email, first_name, last_name, roles=get_invite_roles())


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def temporary_password_post(user: str) -> TemporaryCredential:
    if not mail.is_directory_configured():
        from suite.suite_core.administration import replace_temporary_password

        return replace_temporary_password(user)
    return mail.administer_account("replace_temporary", user=user)


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def mail_account_post(user: str, address: str) -> CreationResult:
    return mail.administer_account("recreate", user=user, address=address)


@frappe.whitelist(methods=["DELETE"])
@refusals_as_bad_request
def mail_account_delete(user: str, confirmation: str) -> CreationResult:
    return mail.administer_account("delete", user=user, confirmation=confirmation)


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def onboarding_get() -> OnboardingOptions:
    return mail.administer_account("onboarding_options")


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def onboarding_post(address: str, password: str) -> CreationResult:
    return mail.administer_account("onboard", address=address, password=password)


@frappe.whitelist(methods=["GET"])
def admin_health_get() -> ProviderHealth:
    from suite.suite_core.administration import require_admin

    require_admin()
    return mail.provider_health(domains=True)
