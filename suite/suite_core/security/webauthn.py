"""WebAuthn passkey and security key registration and authentication."""

from __future__ import annotations

import hashlib
import json
from typing import Any, Literal, TypedDict

import frappe
import webauthn
from frappe import _
from frappe.utils import cint, now_datetime
from webauthn.helpers import base64url_to_bytes, bytes_to_base64url, options_to_json
from webauthn.helpers.structs import (
    AuthenticatorAttachment,
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from suite.suite_core.security import (
    challenges,
    credential_names,
    notifications,
    policy,
    recovery_codes,
    sessions,
)
from suite.suite_core.security.errors import (
    ChallengeInvalid,
    CredentialConflict,
    LastMethodRequired,
    SecurityError,
)

RegisterMode = Literal["passkey", "security_key"]
AuthPurpose = Literal["login", "second_factor", "reauth", "reauth_second_factor"]

ANONYMOUS_ATTEMPTS_PER_IP = 300


class CredentialSummary(TypedDict):
    name: str
    label: str
    is_passkey: bool
    user_verified: bool
    created_at: str
    last_used_at: str | None
    transports: list[str]


class BeginWebAuthnResult(TypedDict):
    challenge_id: str
    options: dict[str, Any]


class FinishRegisterResult(TypedDict):
    credential: CredentialSummary
    recovery_codes: list[str] | None


def list_credentials(user: str) -> list[CredentialSummary]:
    rows = frappe.get_all(
        "Suite Security Credential",
        filters={"user": user},
        fields=[
            "name",
            "label",
            "is_discoverable",
            "user_verified",
            "creation",
            "last_used_at",
            "transports",
        ],
        order_by="creation asc",
    )
    return [_serialize_credential(row) for row in rows]


def begin_registration(
    user: str,
    *,
    mode: RegisterMode = "passkey",
    origin: str | None = None,
) -> BeginWebAuthnResult:
    """Create WebAuthn registration options for adding a passkey or security key."""
    challenges.require_fresh_proof(user)
    cfg = policy.get_site_policy()
    resolved_origin = (origin or policy.request_origin() or "").strip().rstrip("/")
    if not policy.origin_is_trusted(resolved_origin, cfg):
        frappe.throw(
            _("Passkeys cannot be registered from this address. Sign in at {0}.").format(
                cfg["trusted_sign_in_url"]
            ),
            SecurityError,
        )

    user_doc = frappe.get_cached_value("User", user, ["email", "full_name"], as_dict=True)
    existing = frappe.get_all(
        "Suite Security Credential",
        filters={"user": user},
        pluck="credential_id",
    )
    exclude = [PublicKeyCredentialDescriptor(id=base64url_to_bytes(cid)) for cid in existing if cid]

    if mode == "security_key":
        selection = AuthenticatorSelectionCriteria(
            authenticator_attachment=AuthenticatorAttachment.CROSS_PLATFORM,
            resident_key=ResidentKeyRequirement.PREFERRED,
            user_verification=UserVerificationRequirement.PREFERRED,
        )
    else:
        selection = AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        )

    options = webauthn.generate_registration_options(
        rp_id=cfg["rp_id"],
        rp_name=cfg["rp_name"],
        user_id=hashlib.sha256(user.encode()).digest(),
        user_name=(user_doc.email if user_doc and user_doc.email else user),
        user_display_name=(user_doc.full_name if user_doc and user_doc.full_name else user),
        exclude_credentials=exclude,
        authenticator_selection=selection,
    )
    options_dict = json.loads(options_to_json(options))
    challenge_id = challenges.create_challenge(
        purpose="webauthn_register",
        user=user,
        origin=resolved_origin,
        payload={
            "challenge": bytes_to_base64url(options.challenge),
            "mode": mode,
            "rp_id": cfg["rp_id"],
        },
    )
    return {"challenge_id": challenge_id, "options": options_dict}


def finish_registration(
    user: str,
    *,
    challenge_id: str,
    credential: dict[str, Any],
    label: str | None = None,
    origin: str | None = None,
) -> FinishRegisterResult:
    """Verify a WebAuthn registration response and store the credential.

    Without a label the credential is named after its provider or browser.
    """
    challenges.require_fresh_proof(user)
    cleaned_label = (label or "").strip()
    if len(cleaned_label) > 120:
        frappe.throw(_("Name must be 120 characters or fewer."), SecurityError)

    resolved_origin = (origin or policy.request_origin() or "").strip().rstrip("/")
    record = challenges.consume_challenge(
        challenge_id,
        purpose="webauthn_register",
        user=user,
        origin=resolved_origin,
    )
    payload = record["payload"]
    mode = payload.get("mode", "passkey")
    rp_id = str(payload["rp_id"])
    expected_challenge = base64url_to_bytes(payload["challenge"])

    try:
        verification = webauthn.verify_registration_response(
            credential=credential,
            expected_challenge=expected_challenge,
            expected_rp_id=rp_id,
            expected_origin=resolved_origin,
            require_user_verification=(mode == "passkey"),
        )
    except Exception:
        notifications.record_event("webauthn_register", user, "invalid")
        frappe.throw(_("Could not verify this passkey. Try again."), ChallengeInvalid)

    credential_id = bytes_to_base64url(verification.credential_id)
    credential_id_hash = _credential_id_hash(credential_id)
    if frappe.db.exists("Suite Security Credential", {"credential_id_hash": credential_id_hash}):
        frappe.throw(_("This passkey or security key is already registered."), CredentialConflict)

    transports = []
    response_obj = credential.get("response") if isinstance(credential, dict) else None
    if isinstance(response_obj, dict) and isinstance(response_obj.get("transports"), list):
        transports = [str(t) for t in response_obj["transports"] if isinstance(t, str)]

    aaguid = str(verification.aaguid or "")
    if not cleaned_label:
        cleaned_label = credential_names.default_label(
            aaguid=aaguid,
            user_agent=frappe.get_request_header("User-Agent"),
            mode=mode,
        )

    is_discoverable = mode == "passkey" or bool(verification.credential_backed_up)
    doc = frappe.get_doc(
        {
            "doctype": "Suite Security Credential",
            "user": user,
            "label": cleaned_label,
            "credential_id": credential_id,
            "credential_id_hash": credential_id_hash,
            "public_key": bytes_to_base64url(verification.credential_public_key),
            "sign_count": cint(verification.sign_count),
            "transports": json.dumps(transports),
            "aaguid": aaguid,
            "is_discoverable": 1 if is_discoverable else 0,
            "user_verified": 1 if verification.user_verified else 0,
            "backup_eligible": 1 if verification.credential_device_type == "multi_device" else 0,
            "backup_state": 1 if verification.credential_backed_up else 0,
        }
    )
    doc.insert(ignore_permissions=True)

    if frappe.db.exists("Suite Security Factor", user):
        frappe.db.set_value(
            "Suite Security Factor",
            user,
            {
                "admin_recovery_required": 0,
                "admin_recovery_token_hash": "",
                "admin_recovery_expires_at": None,
            },
        )

    challenges.grant_fresh_proof(user, method="method_added")
    codes = recovery_codes.ensure_generated(user)
    notifications.record_event("webauthn_register", user, "ok")
    notifications.notify_method_added(user, cleaned_label)
    return {
        "credential": _serialize_credential(doc),
        "recovery_codes": codes,
    }


def begin_authentication(
    *,
    user: str | None = None,
    purpose: AuthPurpose = "login",
    origin: str | None = None,
    mfa_challenge_id: str | None = None,
) -> BeginWebAuthnResult:
    """Create WebAuthn authentication options for passwordless login, 2FA, or reauth."""
    if purpose in ("login", "second_factor"):
        challenges.count_attempt("webauthn_ip", challenges.client_ip(), limit=ANONYMOUS_ATTEMPTS_PER_IP)
    cfg = policy.get_site_policy()
    resolved_origin = (origin or policy.request_origin() or "").strip().rstrip("/")
    if not policy.origin_is_trusted(resolved_origin, cfg):
        frappe.throw(
            _("Passkeys cannot be used from this address. Sign in at {0}.").format(
                cfg["trusted_sign_in_url"]
            ),
            SecurityError,
        )

    allow_credentials: list[PublicKeyCredentialDescriptor] | None = None
    if user:
        cred_filters: dict[str, Any] = {"user": user}
        if purpose == "reauth":
            cred_filters["user_verified"] = 1
        rows = frappe.get_all(
            "Suite Security Credential",
            filters=cred_filters,
            fields=["credential_id"],
        )
        if not rows:
            frappe.throw(_("No passkeys or security keys are registered for this account."), SecurityError)
        allow_credentials = [
            PublicKeyCredentialDescriptor(id=base64url_to_bytes(row.credential_id)) for row in rows
        ]

    uv = (
        UserVerificationRequirement.REQUIRED
        if purpose in ("login", "reauth")
        else UserVerificationRequirement.PREFERRED
    )

    options = webauthn.generate_authentication_options(
        rp_id=cfg["rp_id"],
        allow_credentials=allow_credentials,
        user_verification=uv,
    )
    options_dict = json.loads(options_to_json(options))
    challenge_id = challenges.create_challenge(
        purpose=f"webauthn_{purpose}",
        user=user,
        origin=resolved_origin,
        payload={
            "challenge": bytes_to_base64url(options.challenge),
            "rp_id": cfg["rp_id"],
            "mfa_challenge_id": mfa_challenge_id,
        },
    )
    return {"challenge_id": challenge_id, "options": options_dict}


def verify_authentication(
    *,
    challenge_id: str,
    credential: dict[str, Any],
    purpose: AuthPurpose,
    expected_user: str | None = None,
    origin: str | None = None,
) -> tuple[str, dict[str, Any]]:
    """Verify a WebAuthn assertion, update sign_count and last_used_at, and return (user, payload)."""
    anonymous = purpose in ("login", "second_factor")
    if anonymous:
        challenges.count_attempt("webauthn_ip", challenges.client_ip(), limit=ANONYMOUS_ATTEMPTS_PER_IP)
    resolved_origin = (origin or policy.request_origin() or "").strip().rstrip("/")
    record = challenges.consume_challenge(
        challenge_id,
        purpose=f"webauthn_{purpose}",
        user=expected_user,
        origin=resolved_origin,
    )
    payload = record["payload"]
    raw_id = credential.get("id") or credential.get("rawId") if isinstance(credential, dict) else None
    if not isinstance(raw_id, str) or not raw_id:
        frappe.throw(_("Invalid passkey response."), ChallengeInvalid)

    row = frappe.db.get_value(
        "Suite Security Credential",
        {"credential_id_hash": _credential_id_hash(raw_id)},
        ["name", "user", "public_key", "sign_count", "is_discoverable", "user_verified"],
        as_dict=True,
        for_update=True,
    )
    if not row:
        frappe.throw(_("This passkey is not recognized."), ChallengeInvalid)
    challenged_user = expected_user or record.get("user")
    if challenged_user and row.user != challenged_user:
        frappe.throw(_("This passkey belongs to a different account."), ChallengeInvalid)

    require_uv = purpose in ("login", "reauth")
    if require_uv and not cint(row.user_verified):
        frappe.throw(_("This security key requires a password first."), ChallengeInvalid)

    try:
        verification = webauthn.verify_authentication_response(
            credential=credential,
            expected_challenge=base64url_to_bytes(payload["challenge"]),
            expected_rp_id=str(payload["rp_id"]),
            expected_origin=resolved_origin,
            credential_public_key=base64url_to_bytes(row.public_key),
            credential_current_sign_count=cint(row.sign_count),
            require_user_verification=require_uv,
        )
    except Exception:
        notifications.record_event(f"webauthn_{purpose}", row.user, "invalid")
        frappe.throw(_("Could not verify this passkey. Try again."), ChallengeInvalid)

    frappe.db.set_value(
        "Suite Security Credential",
        row.name,
        {
            "sign_count": cint(verification.new_sign_count),
            "last_used_at": now_datetime(),
        },
    )
    if anonymous:
        challenges.forgive_attempt("webauthn_ip", challenges.client_ip())
        challenges.forgive_attempt("webauthn_ip", challenges.client_ip())
    notifications.record_event(f"webauthn_{purpose}", row.user, "ok")
    return row.user, payload


def _credential_id_hash(credential_id: str) -> str:
    """A security key's ID can be far longer than an indexed column, so its hash is what is unique."""
    return hashlib.sha256(credential_id.rstrip("=").encode()).hexdigest()


def rename_credential(user: str, credential_name: str, label: str) -> CredentialSummary:
    cleaned = (label or "").strip()
    if not cleaned:
        frappe.throw(_("Give this passkey or security key a name."), SecurityError)
    if len(cleaned) > 120:
        frappe.throw(_("Name must be 120 characters or fewer."), SecurityError)
    doc = _load_owned_credential(user, credential_name)
    doc.label = cleaned
    doc.save(ignore_permissions=True)
    return _serialize_credential(doc)


def remove_credential(user: str, credential_name: str) -> None:
    challenges.require_fresh_proof(user)
    frappe.db.get_value("User", user, "name", for_update=True)
    doc = _load_owned_credential(user, credential_name)
    methods = policy.enrolled_methods(user, for_update=True)
    remaining_after = methods["total"] - 1
    if remaining_after <= 0 and (
        policy.is_subject_to_policy(user)
        or policy.requires_frappe_2fa(user)
        or policy.is_admin_recovery_required(user)
    ):
        frappe.throw(
            _("Add another sign-in method before removing your last passkey or security key."),
            LastMethodRequired,
        )

    label = doc.label
    frappe.delete_doc("Suite Security Credential", doc.name, ignore_permissions=True, force=True)
    if remaining_after <= 0:
        recovery_codes.clear_codes(user)
        sessions.revoke_other_sessions(user)

    notifications.record_event("webauthn_remove", user, "ok")
    notifications.notify_method_removed(user, label)


def _load_owned_credential(user: str, credential_name: str):
    if not frappe.db.exists("Suite Security Credential", credential_name):
        raise frappe.DoesNotExistError(_("Passkey not found."))
    doc = frappe.get_doc("Suite Security Credential", credential_name)
    if doc.user != user:
        raise frappe.DoesNotExistError(_("Passkey not found."))
    return doc


def _serialize_credential(row: Any) -> CredentialSummary:
    raw_transports = getattr(row, "transports", None) or (
        row.get("transports") if isinstance(row, dict) else None
    )
    transports: list[str] = []
    if isinstance(raw_transports, str) and raw_transports:
        try:
            parsed = json.loads(raw_transports)
            if isinstance(parsed, list):
                transports = [str(item) for item in parsed]
        except ValueError:
            pass
    is_discoverable = bool(cint(row.is_discoverable))
    user_verified = bool(cint(row.user_verified))
    created = getattr(row, "creation", None)
    last_used = getattr(row, "last_used_at", None)
    return {
        "name": str(row.name),
        "label": str(row.label),
        "is_passkey": is_discoverable and user_verified,
        "user_verified": user_verified,
        "created_at": str(created) if created else "",
        "last_used_at": str(last_used) if last_used else None,
        "transports": transports,
    }
