"""Interactive login, second-factor verification, fresh proof, and Admin security overview."""

from __future__ import annotations

from typing import Literal, TypedDict

import frappe
from frappe import _
from frappe.auth import LoginManager, validate_ip_address
from frappe.utils import cint

from suite.suite_core.administration import require_admin
from suite.suite_core.security import (
    challenges,
    frappe_codes,
    notifications,
    passwords,
    policy,
    recovery_codes,
    sessions,
    totp,
    webauthn,
)
from suite.suite_core.security.errors import LastMethodRequired, SecurityError

MfaMethod = Literal["passkey", "security_key", "totp", "recovery_code", "sent_code"]
MfaCodeMethod = Literal["totp", "recovery", "sent_code"]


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
    rp_id: str
    trusted_sign_in_url: str
    social_providers: list[SocialLoginProvider]


class LoginResult(TypedDict):
    status: Literal["authenticated", "mfa_required", "password_expired"]
    redirect_to: str | None
    challenge_id: str | None
    methods: list[MfaMethod]
    recovery_codes_remaining: int | None
    enrollment_required: bool
    grace_deadline: str | None


class AccountSecurityStatus(TypedDict):
    enrolled: bool
    policy: policy.PolicyMode
    subject_to_policy: bool
    state: policy.UserSecurityState
    grace_deadline: str | None
    admin_recovery_required: bool
    has_fresh_proof: bool
    totp_enabled: bool
    frappe_totp_enabled: bool
    recovery_codes_remaining: int
    credentials: list[webauthn.CredentialSummary]
    passkey_supported: bool
    rp_id: str
    trusted_sign_in_url: str


class AdminUserSecurityRow(TypedDict):
    name: str
    email: str
    full_name: str
    is_admin: bool
    enabled: bool
    state: policy.UserSecurityState
    enrolled_methods_count: int
    grace_deadline: str | None


class AdminPolicyOverview(TypedDict):
    policy: policy.PolicyMode
    grace_days: int
    rp_id: str
    allowed_origins: list[str]
    trusted_sign_in_url: str
    actor_can_enforce: bool
    affected_admins_count: int
    affected_users_count: int
    users: list[AdminUserSecurityRow]


def _configured_social_providers(redirect_to: str | None = None) -> list[SocialLoginProvider]:
    from frappe.utils.oauth import get_oauth2_authorize_url, get_oauth_keys
    from frappe.utils.password import get_decrypted_password

    providers = frappe.get_all(
        "Social Login Key",
        filters={"enable_social_login": 1},
        fields=["name", "client_id", "base_url", "provider_name", "icon"],
        order_by="name",
    )
    safe_dest = policy.safe_redirect_path(redirect_to) if redirect_to else None
    result: list[SocialLoginProvider] = []
    for provider in providers:
        if not (provider.client_id and provider.base_url):
            continue
        client_secret = get_decrypted_password(
            "Social Login Key", provider.name, "client_secret", raise_exception=False
        )
        if not client_secret or not get_oauth_keys(provider.name):
            continue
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


def login_config(origin: str | None = None, redirect_to: str | None = None) -> LoginConfig:
    """Public sign-in configuration for the Suite login page."""
    cfg = policy.get_site_policy()
    resolved_origin = (origin or policy.request_origin() or "").strip().rstrip("/")
    workspace_name = frappe.db.get_single_value("Suite Settings", "workspace_name") or ""
    workspace_logo = frappe.db.get_single_value("Suite Settings", "workspace_logo") or ""
    return {
        "workspace_name": workspace_name,
        "workspace_logo": workspace_logo,
        "password_login_enabled": passwords.local_login_is_enabled() or passwords.ldap_is_enabled(),
        "login_label": _login_label(),
        "email_link_enabled": bool(cint(frappe.get_system_settings("login_with_email_link"))),
        "passkey_supported": policy.origin_is_trusted(resolved_origin, cfg),
        "rp_id": cfg["rp_id"],
        "trusted_sign_in_url": cfg["trusted_sign_in_url"],
        "social_providers": _configured_social_providers(redirect_to=redirect_to),
    }


def _login_label() -> str:
    names = [_("Email")]
    if cint(frappe.get_system_settings("allow_login_using_mobile_number")):
        names.append(_("Mobile"))
    if cint(frappe.get_system_settings("allow_login_using_user_name")) or passwords.ldap_is_enabled():
        names.append(_("Username"))
    return " / ".join(names)


def password_login(usr: str, pwd: str, redirect_to: str | None = None) -> LoginResult:
    """Verify a password; create a session only when nothing else is owed.

    `usr` is whatever Frappe's own login accepts: an email address, "Administrator", a username or
    mobile number where the site allows those, or an LDAP name.
    """
    if not passwords.local_login_is_enabled() and not passwords.ldap_is_enabled():
        frappe.throw(_("Login with username and password is not allowed."), frappe.AuthenticationError)

    identifier = (usr or "").strip()
    client_ip = challenges.client_ip()
    challenges.count_attempt("login_ip", client_ip, limit=30)
    if not identifier or not pwd:
        frappe.throw(_("Incorrect email or password."), frappe.AuthenticationError)

    user = _resolve_login_user(identifier)
    attempts = user or identifier
    challenges.count_attempt("login", attempts)
    try:
        canonical, is_local = passwords.verify_sign_in(user, identifier, pwd)
    except frappe.AuthenticationError:
        notifications.record_event("password_login", attempts, "failed")
        frappe.throw(_("Incorrect email or password."), frappe.AuthenticationError)

    challenges.forgive_attempt("login_ip", client_ip)
    _check_account_can_sign_in(canonical)
    safe_dest = policy.safe_redirect_path(redirect_to)

    if is_local and _password_expired(canonical) and not policy.is_admin_recovery_required(canonical):
        return _send_password_reset(canonical)

    if policy.is_enrolled(canonical):
        challenges.forgive_attempt("login", attempts)
        methods = _available_second_factors(canonical)
        mfa_challenge_id = challenges.create_challenge(
            purpose="mfa_login",
            user=canonical,
            payload={"redirect_to": safe_dest},
        )
        notifications.record_event("password_login", canonical, "mfa_required")
        return _second_factor_needed(mfa_challenge_id, methods)

    if policy.is_admin_recovery_required(canonical):
        notifications.record_event("password_login", canonical, "recovery_required")
        frappe.throw(
            _("An administrator reset your sign-in methods. Use the recovery link they gave you."),
            frappe.AuthenticationError,
        )

    if policy.requires_frappe_2fa(canonical):
        challenge_id = challenges.create_challenge(
            purpose="mfa_login",
            user=canonical,
            payload={"redirect_to": safe_dest, "sent_counter": frappe_codes.send(canonical)},
        )
        notifications.record_event("password_login", canonical, "mfa_required")
        return _second_factor_needed(challenge_id, ["sent_code"])

    challenges.clear_rate_limit("login", attempts)
    policy.ensure_grace_started(canonical)
    _complete_frappe_login(canonical)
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


def _second_factor_needed(challenge_id: str, methods: list[MfaMethod]) -> LoginResult:
    return _not_signed_in("mfa_required", challenge_id=challenge_id, methods=methods)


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

    Someone without a method of their own gets the code Frappe's 2FA sends. The challenge travels in
    the fragment, so it stays out of server logs and referrers.
    """
    _check_account_can_sign_in(user)
    payload: dict = {"redirect_to": policy.safe_redirect_path(redirect_to)}
    available = _available_second_factors(user)
    if not policy.is_enrolled(user):
        payload["sent_counter"] = frappe_codes.send(user)
        available = ["sent_code"]
    challenge_id = challenges.create_challenge(purpose="mfa_login", user=user, payload=payload)
    notifications.record_event(event, user, "mfa_required")
    methods = ",".join(available)
    return f"/login#verify={challenge_id}&methods={methods}"


def verify_mfa_code(challenge_id: str, code: str, method: MfaCodeMethod) -> LoginResult:
    """Complete a pending password login with a TOTP, a recovery code or the code Frappe sent."""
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
        except frappe.AuthenticationError:
            notifications.record_event(event, user, "failed")
            raise
    elif not _code_matches(user, code, method, record["payload"].get("sent_counter")):
        notifications.record_event(event, user, "failed")
        frappe.throw(_("Invalid verification code."), frappe.AuthenticationError)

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


def _code_matches(user: str, code: str, method: MfaCodeMethod, sent_counter: int | None) -> bool:
    """A user who enrolled after the code was sent owes their own factor instead."""
    if method == "totp":
        return totp.verify_code(user, code)
    return (
        sent_counter is not None
        and not policy.is_enrolled(user)
        and frappe_codes.matches(user, code, sent_counter)
    )


def begin_mfa_webauthn(challenge_id: str, *, origin: str | None = None) -> webauthn.BeginWebAuthnResult:
    """Begin a passkey or security-key second-factor check for a pending password login."""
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
    """Grant fresh step-up proof from a passkey alone, or a password plus a factor once enrolled.

    With `method="password"`, `credential` answers `begin_reauth_webauthn(after_password=True)`: a
    key that cannot verify its holder counts beside the password, never alone.
    """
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

    challenges.count_attempt("reauth", user)
    try:
        passwords.confirm(user, password or "")
    except frappe.AuthenticationError:
        frappe.throw(_("Incorrect password."), frappe.AuthenticationError)

    enrolled = policy.is_enrolled(user)
    if enrolled:
        if totp_code:
            if not totp.verify_code(user, totp_code):
                frappe.throw(_("Invalid verification code."), frappe.AuthenticationError)
        elif recovery_code:
            remaining = recovery_codes.consume(user, recovery_code)
            notifications.notify_recovery_code_used(user, remaining)
        elif credential:
            webauthn.verify_authentication(
                challenge_id=challenge_id or "",
                credential=credential,
                purpose="reauth_second_factor",
                expected_user=user,
                origin=origin,
            )
        else:
            frappe.throw(
                _("Verify with your passkey, security key, authenticator code, or a recovery code."),
                SecurityError,
            )

    challenges.clear_rate_limit("reauth", user)
    challenges.grant_fresh_proof(user, method="reauth_two_factor" if enrolled else "reauth_password")


def begin_reauth_webauthn(
    user: str, *, after_password: bool = False, origin: str | None = None
) -> webauthn.BeginWebAuthnResult:
    """Begin a step-up check with a passkey alone, or with any registered key beside the password."""
    purpose = "reauth_second_factor" if after_password else "reauth"
    return webauthn.begin_authentication(user=user, purpose=purpose, origin=origin)


def disable_mfa(user: str) -> None:
    """Turn off 2FA when policy allows, invalidating codes and signing out other sessions."""
    challenges.require_fresh_proof(user)
    frappe.db.get_value("User", user, "name", for_update=True)
    if (
        policy.is_subject_to_policy(user)
        or policy.requires_frappe_2fa(user)
        or policy.is_admin_recovery_required(user)
    ):
        frappe.throw(
            _("Your organization requires two-factor authentication. It cannot be turned off."),
            LastMethodRequired,
        )

    for cred_name in frappe.get_all("Suite Security Credential", filters={"user": user}, pluck="name"):
        frappe.delete_doc("Suite Security Credential", cred_name, ignore_permissions=True, force=True)

    if frappe.db.exists("Suite Security Factor", user):
        from frappe.utils.password import set_encrypted_password

        set_encrypted_password("Suite Security Factor", user, "", fieldname="totp_secret")
        frappe.db.set_value(
            "Suite Security Factor",
            user,
            {
                "totp_confirmed": 0,
                "totp_confirmed_at": None,
                "totp_last_used_step": 0,
            },
        )
    policy.clear_frappe_legacy_2fa(user)
    recovery_codes.clear_codes(user)
    sessions.revoke_other_sessions(user)
    notifications.record_event("mfa_disabled", user, "ok")
    notifications.notify_method_removed(user, _("Two-factor authentication"))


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
        "policy": cfg["policy"],
        "subject_to_policy": policy.is_subject_to_policy(user, policy=cfg["policy"]),
        "state": policy.user_security_state(user, site_policy=cfg),
        "grace_deadline": deadline.isoformat() if deadline else None,
        "admin_recovery_required": policy.is_admin_recovery_required(user),
        "has_fresh_proof": challenges.has_fresh_proof(user),
        "totp_enabled": methods["totp"] and not methods["frappe_totp"],
        "frappe_totp_enabled": methods["frappe_totp"],
        "recovery_codes_remaining": recovery_codes.remaining_count(user),
        "credentials": webauthn.list_credentials(user),
        "passkey_supported": policy.origin_is_trusted(resolved_origin, cfg),
        "rp_id": cfg["rp_id"],
        "trusted_sign_in_url": cfg["trusted_sign_in_url"],
    }


def admin_policy_overview(actor: str) -> AdminPolicyOverview:
    require_admin()
    cfg = policy.get_site_policy()
    raw_users = frappe.get_all(
        "User",
        filters={"name": ["not in", ["Guest", "Administrator"]]},
        fields=["name", "email", "full_name", "enabled"],
        order_by="full_name asc",
    )
    rows: list[AdminUserSecurityRow] = []
    affected_admins = 0
    affected_users = 0
    for u in raw_users:
        is_adm = policy.is_admin_user(u.name)
        methods = policy.enrolled_methods(u.name)
        state = policy.user_security_state(u.name, site_policy=cfg)
        deadline = policy.grace_deadline(u.name, site_policy=cfg)
        if cint(u.enabled) and methods["total"] == 0:
            affected_users += 1
            if is_adm:
                affected_admins += 1
        rows.append(
            {
                "name": u.name,
                "email": u.email or u.name,
                "full_name": u.full_name or u.name,
                "is_admin": is_adm,
                "enabled": bool(cint(u.enabled)),
                "state": state,
                "enrolled_methods_count": methods["total"],
                "grace_deadline": deadline.isoformat() if deadline else None,
            }
        )

    actor_can_enforce = actor == "Administrator" or (
        policy.is_enrolled(actor) and recovery_codes.remaining_count(actor) > 0
    )
    return {
        "policy": cfg["policy"],
        "grace_days": cfg["grace_days"],
        "rp_id": cfg["rp_id"],
        "allowed_origins": cfg["allowed_origins"],
        "trusted_sign_in_url": cfg["trusted_sign_in_url"],
        "actor_can_enforce": actor_can_enforce,
        "affected_admins_count": affected_admins,
        "affected_users_count": affected_users,
        "users": rows,
    }


def admin_update_policy(
    actor: str,
    *,
    mfa_policy: str,
    grace_days: int,
    rp_id: str | None = None,
    allowed_origins: list[str] | None = None,
) -> None:
    require_admin()
    challenges.require_fresh_proof(actor)
    validated_policy, validated_days, cleaned_rp, cleaned_origins = policy.validate_policy_update(
        actor=actor,
        policy=mfa_policy,
        grace_days=grace_days,
        rp_id=rp_id,
        allowed_origins=allowed_origins,
    )

    settings = frappe.get_single("Suite Settings")
    settings.mfa_policy = validated_policy
    settings.mfa_grace_days = validated_days
    if rp_id is not None:
        settings.webauthn_rp_id = cleaned_rp
    if allowed_origins is not None:
        settings.webauthn_allowed_origins = "\n".join(cleaned_origins)
    settings.save(ignore_permissions=True)

    if validated_policy != "Optional":
        for u in frappe.get_all(
            "User",
            filters={"name": ["not in", ["Guest", "Administrator"]], "enabled": 1},
            pluck="name",
        ):
            policy.ensure_grace_started(u, policy=validated_policy)

    notifications.record_event("policy_updated", None, f"{validated_policy}:{validated_days}")


def _resolve_login_user(identifier: str) -> str | None:
    from suite.composition.access import resolve_login_user

    return resolve_login_user(identifier)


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
    if enrolled["security_key"]:
        methods.append("security_key")
    if enrolled["totp"]:
        methods.append("totp")
    if recovery_codes.remaining_count(user) > 0:
        methods.append("recovery_code")
    return methods


def _complete_frappe_login(user: str) -> None:
    frappe.flags.suite_mfa_verified = True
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
