"""Interactive login, second-factor verification, fresh proof, and Admin security overview."""

from __future__ import annotations

from typing import Any, Literal, TypedDict

import frappe
from frappe import _, multi_account
from frappe.auth import LoginManager, validate_ip_address
from frappe.utils import cint
from frappe.utils.password import check_password

from suite.suite_core.security import (
    challenges,
    notifications,
    policy,
    recovery_codes,
    sessions,
    totp,
    webauthn,
)
from suite.suite_core.security.errors import LastMethodRequired, SecurityError

MfaMethod = Literal["passkey", "totp", "recovery_code"]
MfaCodeMethod = Literal["totp", "recovery"]


class SocialLoginProvider(TypedDict):
    name: str
    provider_name: str
    auth_url: str
    icon: str | None


class LoginConfig(TypedDict):
    workspace_name: str
    workspace_logo: str
    password_login_enabled: bool
    login_label: str
    email_link_enabled: bool
    passkey_supported: bool
    trusted_sign_in_url: str
    social_providers: list[SocialLoginProvider]
    allow_multiple_accounts: bool


class LoginResult(TypedDict):
    status: Literal["authenticated", "mfa_required", "password_expired"]
    redirect_to: str | None
    challenge_id: str | None
    methods: list[MfaMethod]
    recovery_codes_remaining: int | None
    enrollment_required: bool
    grace_deadline: str | None


class SignInProvider(TypedDict):
    name: str
    provider_name: str


class AccountSecurityStatus(TypedDict):
    enrolled: bool
    subject_to_policy: bool
    state: policy.UserSecurityState
    grace_deadline: str | None
    totp_enabled: bool
    recovery_codes_remaining: int
    credentials: list[webauthn.CredentialSummary]
    passkey_supported: bool
    trusted_sign_in_url: str
    has_password: bool
    sign_in_providers: list[SignInProvider]


def _usable_providers() -> list[Any]:
    """The enabled providers whose settings are complete enough to sign in with."""
    from frappe.utils.oauth import get_oauth_keys
    from frappe.utils.password import get_decrypted_password

    providers = frappe.get_all(
        "Social Login Key",
        filters={"enable_social_login": 1},
        fields=["name", "client_id", "base_url", "provider_name", "icon"],
        order_by="name",
    )
    usable = []
    for provider in providers:
        if not (provider.client_id and provider.base_url):
            continue
        client_secret = get_decrypted_password(
            "Social Login Key", provider.name, "client_secret", raise_exception=False
        )
        if client_secret and get_oauth_keys(provider.name):
            usable.append(provider)
    return usable


def _configured_social_providers(redirect_to: str | None = None) -> list[SocialLoginProvider]:
    from frappe.utils.oauth import get_oauth2_authorize_url

    safe_dest = policy.safe_redirect_path(redirect_to) if redirect_to else None
    result: list[SocialLoginProvider] = []
    for provider in _usable_providers():
        raw_icon = (provider.icon or "").strip()
        icon = raw_icon if raw_icon.startswith(("/", "https://", "http://")) else None
        result.append(
            {
                "name": provider.name,
                "provider_name": provider.provider_name or provider.name,
                "auth_url": get_oauth2_authorize_url(provider.name, safe_dest),
                "icon": icon,
            }
        )
    return result


def login_config(
    origin: str | None = None, redirect_to: str | None = None, *, hosts_mailboxes: bool
) -> LoginConfig:
    """Public sign-in configuration for the Suite login page."""
    cfg = policy.get_site_policy()
    resolved_origin = (origin or policy.request_origin() or "").strip().rstrip("/")
    workspace_name = frappe.db.get_single_value("Suite Settings", "workspace_name") or ""
    workspace_logo = frappe.db.get_single_value("Suite Settings", "workspace_logo") or ""
    return {
        "workspace_name": workspace_name,
        "workspace_logo": workspace_logo,
        "password_login_enabled": _password_login_is_enabled(),
        "login_label": _login_label(),
        "email_link_enabled": _email_link_is_offered(hosts_mailboxes),
        "passkey_supported": policy.origin_is_trusted(resolved_origin, cfg),
        "trusted_sign_in_url": cfg["trusted_sign_in_url"],
        "social_providers": _configured_social_providers(redirect_to=redirect_to),
        "allow_multiple_accounts": multi_account.is_enabled(),
    }


def _email_link_is_offered(hosts_mailboxes: bool) -> bool:
    """On a site with its own mailboxes the link lands in an inbox the person must sign in to read,
    so it is offered there only when passwords are off."""
    if not cint(frappe.get_system_settings("login_with_email_link")):
        return False
    return not (hosts_mailboxes and _password_login_is_enabled())


def send_email_login_link(email: str, *, redirect_to: str | None = None, hosts_mailboxes: bool) -> None:
    """Send a one-time email login link when the site offers it, with a local-only redirect target."""
    if not _email_link_is_offered(hosts_mailboxes):
        return
    from frappe.www.login import send_login_link

    safe_dest = policy.safe_redirect_path(redirect_to) if redirect_to else None
    send_login_link(email, safe_dest)


def _password_login_is_enabled() -> bool:
    return not cint(frappe.get_system_settings("disable_user_pass_login"))


def _login_label() -> str:
    names = [_("Email")]
    if cint(frappe.get_system_settings("allow_login_using_mobile_number")):
        names.append(_("Mobile"))
    if cint(frappe.get_system_settings("allow_login_using_user_name")):
        names.append(_("Username"))
    return " / ".join(names)


def password_login(usr: str, pwd: str, redirect_to: str | None = None) -> LoginResult:
    """Verify a password; create a session only when nothing else is owed.

    `usr` is whatever Frappe's own login accepts: an email address, "Administrator", or a username
    or mobile number where the site allows those.
    """
    from suite.composition.access import resolve_login_user

    if not _password_login_is_enabled():
        frappe.throw(_("Login with username and password is not allowed."), frappe.AuthenticationError)

    identifier = (usr or "").strip()
    client_ip = challenges.client_ip()
    challenges.count_attempt("login_ip", client_ip, limit=30)
    if not identifier or not pwd:
        frappe.throw(_("Incorrect email or password."), frappe.AuthenticationError)

    user = resolve_login_user(identifier)
    attempts = user or identifier
    challenges.count_attempt("login", attempts)
    try:
        canonical = check_password(user or "", pwd, delete_tracker_cache=False)
    except frappe.AuthenticationError:
        notifications.record_event("password_login", attempts, "failed")
        frappe.throw(_("Incorrect email or password."), frappe.AuthenticationError)

    challenges.forgive_attempt("login_ip", client_ip)
    _check_account_can_sign_in(canonical)
    safe_dest = policy.safe_redirect_path(redirect_to)

    if _password_expired(canonical):
        return _send_password_reset(canonical)

    if policy.is_enrolled(canonical):
        challenges.forgive_attempt("login", attempts)
        mfa_challenge_id = challenges.create_challenge(
            purpose="mfa_login",
            user=canonical,
            payload={"redirect_to": safe_dest},
        )
        notifications.record_event("password_login", canonical, "mfa_required")
        return _not_signed_in(
            "mfa_required",
            challenge_id=mfa_challenge_id,
            methods=_available_second_factors(canonical),
        )

    if policy.requires_frappe_2fa(canonical):
        notifications.record_event("password_login", canonical, "frappe_2fa")
        frappe.throw(policy.frappe_2fa_message(), frappe.AuthenticationError)

    challenges.clear_rate_limit("login", attempts)
    policy.ensure_grace_started(canonical)
    _complete_frappe_login(canonical, verified=False)
    challenges.grant_fresh_proof(canonical, method="password")
    notifications.record_event("password_login", canonical, "ok")
    return _authenticated_result(canonical, safe_dest)


def _password_expired(user: str) -> bool:
    """Whether the site makes this user replace their password now, by Frappe's own rule."""
    return bool(LoginManager.force_user_to_reset_password(frappe._dict(user=user)))


def _send_password_reset(user: str) -> LoginResult:
    """Email the reset link Frappe's own login sends for an expired password, without signing in.

    This comes before the second factor, so that no recovery code is spent on a sign-in that cannot
    finish. The link goes to the account's own address and does not sign an enrolled user in.
    """
    frappe.get_doc("User", user)._reset_password(send_email=True, password_expired=True)
    notifications.record_event("password_login", user, "password_expired")
    return _not_signed_in("password_expired")


def _not_signed_in(
    status: Literal["mfa_required", "password_expired"],
    *,
    challenge_id: str | None = None,
    methods: list[MfaMethod] | None = None,
) -> LoginResult:
    return {
        "status": status,
        "redirect_to": None,
        "challenge_id": challenge_id,
        "methods": methods or [],
        "recovery_codes_remaining": None,
        "enrollment_required": False,
        "grace_deadline": None,
    }


def begin_second_factor(user: str, *, event: str, redirect_to: str | None = None) -> str:
    """Where to finish a sign-in that began outside the login page, at a provider or in an email.

    The challenge travels in the fragment, so it stays out of server logs and referrers. `from` tells
    the login page whether `redirect_to` is known here: a provider does not say where the person was
    going.
    """
    _check_account_can_sign_in(user)
    challenge_id = challenges.create_challenge(
        purpose="mfa_login",
        user=user,
        payload={"redirect_to": policy.safe_redirect_path(redirect_to)},
    )
    notifications.record_event(event, user, "mfa_required")
    methods = ",".join(_available_second_factors(user))
    return f"/login#verify={challenge_id}&from={event}&methods={methods}"


def verify_mfa_code(challenge_id: str, code: str, method: MfaCodeMethod) -> LoginResult:
    """Complete a pending password login with a TOTP or a recovery code."""
    record = challenges.peek_challenge(challenge_id, purpose="mfa_login")
    user = str(record["user"])
    bucket = "mfa_recovery" if method == "recovery" else "mfa_verify"
    event = f"mfa_{method}"
    challenges.count_attempt(bucket, user)
    _check_account_can_sign_in(user)

    remaining: int | None = None
    if method == "recovery":
        try:
            remaining = recovery_codes.consume(user, code)
        except SecurityError:
            notifications.record_event(event, user, "failed")
            raise
    elif not totp.verify_code(user, code):
        notifications.record_event(event, user, "failed")
        frappe.throw(_("Invalid verification code."), SecurityError)

    challenges.consume_challenge(challenge_id, purpose="mfa_login", user=user)
    challenges.clear_rate_limit(bucket, user)
    _complete_frappe_login(user)
    challenges.grant_fresh_proof(user, method="recovery_code" if method == "recovery" else method)
    notifications.record_event(event, user, "ok")
    if remaining is not None:
        notifications.notify_recovery_code_used(user, remaining)
    safe_dest = policy.safe_redirect_path(record["payload"].get("redirect_to"))
    result = _authenticated_result(user, safe_dest)
    result["recovery_codes_remaining"] = remaining
    return result


def begin_mfa_webauthn(challenge_id: str, *, origin: str | None = None) -> webauthn.BeginWebAuthnResult:
    """Begin a passkey second-factor check for a pending password login."""
    record = challenges.peek_challenge(challenge_id, purpose="mfa_login")
    user = str(record["user"])
    return webauthn.begin_authentication(
        user=user,
        purpose="second_factor",
        origin=origin,
        mfa_challenge_id=challenge_id,
    )


def finish_mfa_webauthn(challenge_id: str, credential: dict, *, origin: str | None = None) -> LoginResult:
    """Verify a second-factor WebAuthn assertion and finish the pending password login."""
    user, payload = webauthn.verify_authentication(
        challenge_id=challenge_id,
        credential=credential,
        purpose="second_factor",
        origin=origin,
    )
    mfa_challenge_id = str(payload.get("mfa_challenge_id") or "")
    mfa_record = challenges.consume_challenge(mfa_challenge_id, purpose="mfa_login", user=user)
    _check_account_can_sign_in(user)
    _complete_frappe_login(user)
    challenges.grant_fresh_proof(user, method="webauthn")
    safe_dest = policy.safe_redirect_path(mfa_record["payload"].get("redirect_to"))
    return _authenticated_result(user, safe_dest)


def begin_passkey_login(*, origin: str | None = None) -> webauthn.BeginWebAuthnResult:
    """Begin passwordless discoverable passkey sign-in."""
    return webauthn.begin_authentication(user=None, purpose="login", origin=origin)


def finish_passkey_login(
    challenge_id: str,
    credential: dict,
    *,
    origin: str | None = None,
    redirect_to: str | None = None,
) -> LoginResult:
    """Verify a passwordless passkey assertion (UV required) and create a Frappe session."""
    user, _payload = webauthn.verify_authentication(
        challenge_id=challenge_id,
        credential=credential,
        purpose="login",
        origin=origin,
    )
    _check_account_can_sign_in(user)
    _complete_frappe_login(user)
    challenges.grant_fresh_proof(user, method="passkey")
    safe_dest = policy.safe_redirect_path(redirect_to)
    return _authenticated_result(user, safe_dest)


def reauth_verify(
    user: str,
    *,
    method: Literal["password", "webauthn"],
    password: str | None = None,
    totp_code: str | None = None,
    recovery_code: str | None = None,
    challenge_id: str | None = None,
    credential: dict | None = None,
    origin: str | None = None,
) -> None:
    """Grant fresh step-up proof from a passkey alone, or a password plus a code once enrolled.

    A wrong answer is a SecurityError: Frappe ends the session of a request that fails with its own
    AuthenticationError."""
    challenges.require_browser_session(user)
    if method == "webauthn":
        webauthn.verify_authentication(
            challenge_id=challenge_id or "",
            credential=credential or {},
            purpose="reauth",
            expected_user=user,
            origin=origin,
        )
        challenges.grant_fresh_proof(user, method="reauth_webauthn")
        return

    if not _password_login_is_enabled():
        frappe.throw(_("Login with username and password is not allowed."), SecurityError)
    challenges.count_attempt("reauth", user)
    try:
        check_password(user, password or "", delete_tracker_cache=False)
    except frappe.AuthenticationError:
        frappe.throw(_("Incorrect password."), SecurityError)

    enrolled = policy.is_enrolled(user)
    if enrolled:
        if totp_code:
            if not totp.verify_code(user, totp_code):
                frappe.throw(_("Invalid verification code."), SecurityError)
        elif recovery_code:
            remaining = recovery_codes.consume(user, recovery_code)
            notifications.notify_recovery_code_used(user, remaining)
        else:
            frappe.throw(
                _("Verify with your passkey, authenticator code, or a recovery code."), SecurityError
            )

    challenges.clear_rate_limit("reauth", user)
    challenges.grant_fresh_proof(user, method="reauth_two_factor" if enrolled else "reauth_password")


def begin_reauth_webauthn(user: str, *, origin: str | None = None) -> webauthn.BeginWebAuthnResult:
    """Begin a step-up check with a passkey."""
    return webauthn.begin_authentication(user=user, purpose="reauth", origin=origin)


def disable_mfa(user: str) -> None:
    """Turn off 2FA when policy allows, invalidating codes and signing out other sessions."""
    challenges.require_fresh_proof_to_change_methods(user)
    if policy.is_subject_to_policy(user):
        frappe.throw(
            _("Your organization requires two-factor authentication. It cannot be turned off."),
            LastMethodRequired,
        )

    webauthn.clear(user)
    totp.clear(user)
    recovery_codes.clear_codes(user)
    sessions.revoke_other_sessions(user)
    notifications.record_event("mfa_disabled", user, "ok")
    notifications.notify_mfa_disabled(user)


def regenerate_recovery_codes(user: str) -> list[str]:
    challenges.require_fresh_proof(user)
    if not policy.is_enrolled(user):
        frappe.throw(
            _("Enroll a passkey or authenticator app before generating recovery codes."), SecurityError
        )
    codes = recovery_codes.generate_and_store(user)
    notifications.record_event("recovery_codes_regenerated", user, "ok")
    notifications.notify_recovery_codes_regenerated(user)
    return codes


def account_security_status(user: str, *, origin: str | None = None) -> AccountSecurityStatus:
    cfg = policy.get_site_policy()
    resolved_origin = (origin or policy.request_origin() or "").strip().rstrip("/")
    methods = policy.enrolled_methods(user)
    deadline = policy.grace_deadline(user, site_policy=cfg)
    return {
        "enrolled": methods["total"] > 0,
        "subject_to_policy": policy.is_subject_to_policy(user, policy=cfg["policy"]),
        "state": policy.user_security_state(user, site_policy=cfg),
        "grace_deadline": deadline.isoformat() if deadline else None,
        "totp_enabled": methods["totp"],
        "recovery_codes_remaining": recovery_codes.remaining_count(user),
        "credentials": webauthn.list_credentials(user),
        "passkey_supported": policy.origin_is_trusted(resolved_origin, cfg),
        "trusted_sign_in_url": cfg["trusted_sign_in_url"],
        "has_password": _password_login_is_enabled() and _has_password(user),
        "sign_in_providers": _sign_in_providers(),
    }


def _has_password(user: str) -> bool:
    """Whether one is stored. Frappe stores a random one for an account made by a provider sign-in,
    so the person may not know it."""
    auth = frappe.qb.Table("__Auth")
    return bool(
        frappe.qb.from_(auth)
        .select(auth.name)
        .where((auth.doctype == "User") & (auth.name == user) & (auth.fieldname == "password"))
        .where((auth.encrypted == 0) & auth.password.isnotnull() & (auth.password != ""))
        .run()
    )


def _sign_in_providers() -> list[SignInProvider]:
    """The providers the login page offers. Which of them a user has an account with is unknown:
    Frappe matches by email, and gives every user a `frappe` social login row of its own."""
    return [
        {"name": provider.name, "provider_name": provider.provider_name or provider.name}
        for provider in _usable_providers()
    ]


def _check_account_can_sign_in(user: str) -> None:
    from suite.composition.access import require_site_not_suspended
    from suite.suite_core.account_state import require_temporary_valid

    if not cint(frappe.db.get_value("User", user, "enabled")):
        frappe.throw(_("User disabled or missing."), frappe.AuthenticationError)
    if user != "Administrator":
        require_site_not_suspended()
        require_temporary_valid(user)
    validate_ip_address(user)


def _available_second_factors(user: str) -> list[MfaMethod]:
    enrolled = policy.enrolled_methods(user)
    methods: list[MfaMethod] = []
    if enrolled["passkey"]:
        methods.append("passkey")
    if enrolled["totp"]:
        methods.append("totp")
    if recovery_codes.remaining_count(user) > 0:
        methods.append("recovery_code")
    return methods


def _complete_frappe_login(user: str, *, verified: bool = True) -> None:
    frappe.flags.suite_mfa_verified = verified
    try:
        frappe.local.login_manager.login_as(user)
    finally:
        frappe.flags.suite_mfa_verified = False


def _authenticated_result(user: str, redirect_to: str) -> LoginResult:
    enrollment_required = policy.is_enrollment_overdue(user)
    deadline = policy.grace_deadline(user)
    return {
        "status": "authenticated",
        "redirect_to": "/suite/security-setup" if enrollment_required else redirect_to,
        "challenge_id": None,
        "methods": [],
        "recovery_codes_remaining": None,
        "enrollment_required": enrollment_required,
        "grace_deadline": deadline.isoformat() if deadline else None,
    }
