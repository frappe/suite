"""HTTP routes for Suite Account Security: login, passkeys, TOTP, recovery, and Admin policy."""

from __future__ import annotations

from typing import Any, Literal, NotRequired, TypedDict

import frappe
from frappe import _

from suite.composition.http import BadRequest, Route, refusals_as_bad_request
from suite.suite_core import security
from suite.suite_core.security.errors import (
    ChallengeExpired,
    ChallengeInvalid,
    CredentialConflict,
    FreshProofRequired,
    LastMethodRequired,
    RateLimited,
    SecurityError,
)


class Empty(TypedDict):
    pass


class LoginConfigQuery(TypedDict):
    redirect_to: NotRequired[str | None]


class PasswordLoginInput(TypedDict):
    usr: str
    pwd: str
    redirect_to: NotRequired[str | None]


class EmailLinkInput(TypedDict):
    email: str
    redirect_to: NotRequired[str | None]


class VerifyCodeInput(TypedDict):
    challenge_id: str
    code: str
    method: security.MfaCodeMethod


class BeginMfaWebAuthnInput(TypedDict):
    challenge_id: NotRequired[str | None]


class FinishWebAuthnLoginInput(TypedDict):
    challenge_id: str
    credential: dict[str, Any]
    mfa: NotRequired[bool]
    redirect_to: NotRequired[str | None]


class StartAdminRecoveryInput(TypedDict):
    usr: str
    pwd: str
    recovery_token: str


class RedirectOutput(TypedDict):
    redirect_to: str


class BeginReauthWebAuthnInput(TypedDict):
    after_password: NotRequired[bool]


class ReauthVerifyInput(TypedDict):
    method: Literal["password", "webauthn"]
    password: NotRequired[str | None]
    totp_code: NotRequired[str | None]
    recovery_code: NotRequired[str | None]
    challenge_id: NotRequired[str | None]
    credential: NotRequired[dict[str, Any] | None]


class BeginRegisterWebAuthnInput(TypedDict):
    mode: NotRequired[Literal["passkey", "security_key"]]


class FinishRegisterWebAuthnInput(TypedDict):
    challenge_id: str
    credential: dict[str, Any]
    label: NotRequired[str]


class RenameCredentialInput(TypedDict):
    label: str


class RemoveFactorInput(TypedDict):
    kind: Literal["credential", "totp", "all"]
    credential: NotRequired[str | None]


class ConfirmTotpInput(TypedDict):
    challenge_id: str
    code: str


class RecoveryCodesOutput(TypedDict):
    recovery_codes: list[str]


class OkOutput(TypedDict):
    ok: bool


class UpdatePolicyInput(TypedDict):
    policy: Literal["Optional", "Admins only", "Everyone"]
    grace_days: int
    rp_id: NotRequired[str | None]
    allowed_origins: NotRequired[list[str] | None]


class AdminResetUserInput(TypedDict):
    reason: str


_AUTH_ERRORS = (
    BadRequest,
    frappe.AuthenticationError,
    SecurityError,
    ChallengeExpired,
    ChallengeInvalid,
    RateLimited,
)

_MANAGE_ERRORS = (
    BadRequest,
    frappe.AuthenticationError,
    frappe.PermissionError,
    frappe.DoesNotExistError,
    SecurityError,
    ChallengeExpired,
    ChallengeInvalid,
    CredentialConflict,
    FreshProofRequired,
    LastMethodRequired,
    RateLimited,
)


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
def security_login_config_get(redirect_to: str | None = None) -> security.LoginConfig:
    return security.login_config(redirect_to=redirect_to)


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def security_login_password(usr: str, pwd: str, redirect_to: str | None = None) -> security.LoginResult:
    return security.password_login(usr, pwd, redirect_to=redirect_to)


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def security_login_email_link(email: str, redirect_to: str | None = None) -> OkOutput:
    """Frappe sends the link and limits how often. It never says whether the address has an account."""
    from frappe.www.login import send_login_link

    send_login_link(email, redirect_to)
    return {"ok": True}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def security_login_verify_code(
    challenge_id: str, code: str, method: security.MfaCodeMethod
) -> security.LoginResult:
    return security.verify_mfa_code(challenge_id, code, method)


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def security_login_webauthn_begin(challenge_id: str | None = None) -> security.BeginWebAuthnResult:
    if challenge_id:
        return security.begin_mfa_webauthn(challenge_id)
    return security.begin_passkey_login()


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def security_login_webauthn_finish(
    challenge_id: str,
    credential: dict[str, Any],
    mfa: bool = False,
    redirect_to: str | None = None,
) -> security.LoginResult:
    if mfa:
        return security.finish_mfa_webauthn(challenge_id, credential)
    return security.finish_passkey_login(challenge_id, credential, redirect_to=redirect_to)


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
def security_recovery_start(usr: str, pwd: str, recovery_token: str) -> RedirectOutput:
    if "recovery_token" in frappe.request.args:
        frappe.throw(
            _("Send the recovery authorization in the request body, not in the address."), BadRequest
        )
    result = security.start_admin_recovery(usr, pwd, recovery_token)
    return {"redirect_to": result["redirect_to"]}


@frappe.whitelist(methods=["GET"])
def security_status_get() -> security.AccountSecurityStatus:
    return security.account_security_status(frappe.session.user)


@frappe.whitelist(methods=["POST"])
def security_reauth_webauthn_begin(after_password: bool = False) -> security.BeginWebAuthnResult:
    return security.begin_reauth_webauthn(frappe.session.user, after_password=after_password)


@frappe.whitelist(methods=["POST"])
def security_reauth_verify(
    method: Literal["password", "webauthn"],
    password: str | None = None,
    totp_code: str | None = None,
    recovery_code: str | None = None,
    challenge_id: str | None = None,
    credential: dict[str, Any] | None = None,
) -> OkOutput:
    security.reauth_verify(
        frappe.session.user,
        method=method,
        password=password,
        totp_code=totp_code,
        recovery_code=recovery_code,
        challenge_id=challenge_id,
        credential=credential,
    )
    return {"ok": True}


@frappe.whitelist(methods=["POST"])
def security_webauthn_register_begin(
    mode: Literal["passkey", "security_key"] = "passkey",
) -> security.BeginWebAuthnResult:
    return security.begin_webauthn_registration(frappe.session.user, mode=mode)


@frappe.whitelist(methods=["POST"])
def security_webauthn_register_finish(
    challenge_id: str, credential: dict[str, Any], label: str | None = None
) -> security.FinishRegisterResult:
    return security.finish_webauthn_registration(
        frappe.session.user, challenge_id=challenge_id, credential=credential, label=label
    )


@frappe.whitelist(methods=["PATCH"])
@refusals_as_bad_request
def security_credential_rename(credential: str, label: str) -> OkOutput:
    security.rename_credential(frappe.session.user, credential, label)
    return {"ok": True}


@frappe.whitelist(methods=["POST"])
def security_factor_remove(
    kind: Literal["credential", "totp", "all"], credential: str | None = None
) -> OkOutput:
    user = frappe.session.user
    if kind == "credential":
        security.remove_credential(user, credential or "")
    elif kind == "totp":
        security.remove_totp(user)
    else:
        security.disable_mfa(user)
    return {"ok": True}


@frappe.whitelist(methods=["POST"])
def security_totp_begin() -> security.TotpSetupChallenge:
    return security.begin_totp_setup(frappe.session.user)


@frappe.whitelist(methods=["POST"])
def security_totp_confirm(challenge_id: str, code: str) -> security.TotpConfirmResult:
    return security.confirm_totp_setup(frappe.session.user, challenge_id, code)


@frappe.whitelist(methods=["POST"])
def security_recovery_codes_regenerate() -> RecoveryCodesOutput:
    return {"recovery_codes": security.regenerate_recovery_codes(frappe.session.user)}


@frappe.whitelist(methods=["GET"])
def security_admin_policy_get() -> security.AdminPolicyOverview:
    return security.admin_policy_overview(frappe.session.user)


@frappe.whitelist(methods=["PATCH"])
def security_admin_policy_patch(
    policy: Literal["Optional", "Admins only", "Everyone"],
    grace_days: int,
    rp_id: str | None = None,
    allowed_origins: list[str] | None = None,
) -> OkOutput:
    security.admin_update_policy(
        frappe.session.user,
        mfa_policy=policy,
        grace_days=grace_days,
        rp_id=rp_id,
        allowed_origins=allowed_origins,
    )
    return {"ok": True}


@frappe.whitelist(methods=["POST"])
def security_admin_user_reset(user: str, reason: str) -> security.AdminResetResult:
    return security.admin_reset_user(frappe.session.user, user, reason)


ROUTES = (
    Route(
        "GET",
        "security/login-config",
        "security_login_config_get",
        allow_guest=True,
        query=LoginConfigQuery,
        output=security.LoginConfig,
        kind="query",
        public_name="security.loginConfig",
    ),
    Route(
        "POST",
        "security/login/password",
        "security_login_password",
        allow_guest=True,
        body=PasswordLoginInput,
        output=security.LoginResult,
        errors=_AUTH_ERRORS,
        kind="mutation",
        public_name="security.loginPassword",
    ),
    Route(
        "POST",
        "security/login/email-link",
        "security_login_email_link",
        allow_guest=True,
        body=EmailLinkInput,
        output=OkOutput,
        errors=(frappe.RateLimitExceededError,),
        kind="mutation",
        public_name="security.sendLoginLink",
    ),
    Route(
        "POST",
        "security/login/verify-code",
        "security_login_verify_code",
        allow_guest=True,
        body=VerifyCodeInput,
        output=security.LoginResult,
        errors=_AUTH_ERRORS,
        kind="mutation",
        public_name="security.verifyMfaCode",
    ),
    Route(
        "POST",
        "security/login/webauthn/begin",
        "security_login_webauthn_begin",
        allow_guest=True,
        body=BeginMfaWebAuthnInput,
        output=security.BeginWebAuthnResult,
        errors=_AUTH_ERRORS,
        kind="mutation",
        public_name="security.beginWebAuthnLogin",
    ),
    Route(
        "POST",
        "security/login/webauthn/finish",
        "security_login_webauthn_finish",
        allow_guest=True,
        body=FinishWebAuthnLoginInput,
        output=security.LoginResult,
        errors=_AUTH_ERRORS,
        kind="mutation",
        public_name="security.finishWebAuthnLogin",
    ),
    Route(
        "POST",
        "security/recovery/start",
        "security_recovery_start",
        allow_guest=True,
        body=StartAdminRecoveryInput,
        output=RedirectOutput,
        errors=_AUTH_ERRORS,
        kind="mutation",
        public_name="security.startAdminRecovery",
    ),
    Route(
        "GET",
        "security/status",
        "security_status_get",
        output=security.AccountSecurityStatus,
        kind="query",
        public_name="security.getStatus",
    ),
    Route(
        "POST",
        "security/reauth/webauthn/begin",
        "security_reauth_webauthn_begin",
        body=BeginReauthWebAuthnInput,
        output=security.BeginWebAuthnResult,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.beginReauthWebAuthn",
    ),
    Route(
        "POST",
        "security/reauth/verify",
        "security_reauth_verify",
        body=ReauthVerifyInput,
        output=OkOutput,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.reauthVerify",
    ),
    Route(
        "POST",
        "security/webauthn/register/begin",
        "security_webauthn_register_begin",
        body=BeginRegisterWebAuthnInput,
        output=security.BeginWebAuthnResult,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.beginPasskeyRegister",
    ),
    Route(
        "POST",
        "security/webauthn/register/finish",
        "security_webauthn_register_finish",
        body=FinishRegisterWebAuthnInput,
        output=security.FinishRegisterResult,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.finishPasskeyRegister",
    ),
    Route(
        "PATCH",
        "security/webauthn/credentials/{credential}",
        "security_credential_rename",
        body=RenameCredentialInput,
        output=OkOutput,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.renameCredential",
    ),
    Route(
        "POST",
        "security/factors/remove",
        "security_factor_remove",
        body=RemoveFactorInput,
        output=OkOutput,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.removeFactor",
    ),
    Route(
        "POST",
        "security/totp/begin",
        "security_totp_begin",
        body=Empty,
        output=security.TotpSetupChallenge,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.beginTotpSetup",
    ),
    Route(
        "POST",
        "security/totp/confirm",
        "security_totp_confirm",
        body=ConfirmTotpInput,
        output=security.TotpConfirmResult,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.confirmTotpSetup",
    ),
    Route(
        "POST",
        "security/recovery-codes/regenerate",
        "security_recovery_codes_regenerate",
        body=Empty,
        output=RecoveryCodesOutput,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.regenerateRecoveryCodes",
    ),
    Route(
        "GET",
        "security/admin/policy",
        "security_admin_policy_get",
        output=security.AdminPolicyOverview,
        errors=(frappe.PermissionError,),
        kind="query",
        public_name="security.adminGetPolicy",
    ),
    Route(
        "PATCH",
        "security/admin/policy",
        "security_admin_policy_patch",
        body=UpdatePolicyInput,
        output=OkOutput,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.adminUpdatePolicy",
    ),
    Route(
        "POST",
        "security/admin/users/{user:path}/reset",
        "security_admin_user_reset",
        body=AdminResetUserInput,
        output=security.AdminResetResult,
        errors=_MANAGE_ERRORS,
        kind="mutation",
        public_name="security.adminResetUser",
    ),
)
