"""Single-use hashed recovery codes with atomic consumption."""

from __future__ import annotations

import hashlib
import hmac
import json
import secrets
from datetime import datetime

import frappe
from frappe import _
from frappe.utils import now_datetime

RECOVERY_CODE_COUNT = 10
_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"


def _normalize(code: str) -> str:
    return "".join(ch for ch in code.upper() if ch.isalnum())


def _format_code(raw: str) -> str:
    return f"{raw[:4]}-{raw[4:]}"


def _pepper() -> bytes:
    secret = (
        getattr(frappe.conf, "encryption_key", None)
        or getattr(frappe.local, "site", None)
        or "suite-recovery"
    )
    return str(secret).encode("utf-8")


def _hash_code(normalized: str, salt: str) -> str:
    return hmac.new(_pepper(), f"{salt}:{normalized}".encode(), hashlib.sha256).hexdigest()


def _parse_entries(raw: str | None) -> list[dict]:
    if not raw:
        return []
    try:
        entries = json.loads(raw)
    except ValueError:
        return []
    return [entry for entry in entries if isinstance(entry, dict) and entry.get("hash")]


def remaining_count(user: str) -> int:
    """Count unused recovery codes for a user."""
    raw = frappe.db.get_value("Suite Security Factor", user, "recovery_codes_json")
    return sum(1 for entry in _parse_entries(raw) if not entry.get("used_at"))


def generate_and_store(user: str) -> list[str]:
    """Generate a fresh set of recovery codes, replacing any previous set immediately."""
    plaintext_codes: list[str] = []
    entries: list[dict] = []
    for _idx in range(RECOVERY_CODE_COUNT):
        raw = "".join(secrets.choice(_ALPHABET) for _ch in range(8))
        salt = secrets.token_hex(8)
        plaintext_codes.append(_format_code(raw))
        entries.append(
            {
                "salt": salt,
                "hash": _hash_code(raw, salt),
                "used_at": None,
            }
        )

    frappe.db.get_value("User", user, "name", for_update=True)
    if not frappe.db.exists("Suite Security Factor", user):
        frappe.get_doc({"doctype": "Suite Security Factor", "user": user}).insert(ignore_permissions=True)
    _store(user, json.dumps(entries), now_datetime())
    return plaintext_codes


def ensure_generated(user: str) -> list[str] | None:
    """Generate recovery codes if the user has none yet; otherwise return None."""
    if remaining_count(user) > 0:
        return None
    return generate_and_store(user)


def clear_codes(user: str) -> None:
    """Invalidate all recovery codes for a user."""
    if frappe.db.exists("Suite Security Factor", user):
        _store(user, "", None)


def _store(user: str, codes_json: str, generated_at: datetime | None) -> None:
    """Write only the code fields. Saving the document would delete the authenticator secret,
    because Frappe drops a stored password that the document was loaded without."""
    frappe.db.set_value(
        "Suite Security Factor",
        user,
        {"recovery_codes_json": codes_json, "recovery_codes_generated_at": generated_at},
    )


def consume(user: str, code: str) -> int:
    """Atomically verify and consume one unused recovery code; return remaining count."""
    normalized = _normalize(code or "")
    if len(normalized) != 8:
        frappe.throw(_("Invalid recovery code."), frappe.AuthenticationError)

    row = frappe.db.get_value(
        "Suite Security Factor",
        user,
        ["name", "recovery_codes_json"],
        as_dict=True,
        for_update=True,
    )
    if not row or not row.recovery_codes_json:
        frappe.throw(_("Invalid recovery code."), frappe.AuthenticationError)

    entries = _parse_entries(row.recovery_codes_json)
    matched_index: int | None = None
    for index, entry in enumerate(entries):
        if entry.get("used_at"):
            continue
        salt = str(entry.get("salt") or "")
        expected = str(entry.get("hash") or "")
        candidate = _hash_code(normalized, salt)
        if hmac.compare_digest(candidate, expected):
            matched_index = index
            break

    if matched_index is None:
        frappe.throw(_("Invalid recovery code."), frappe.AuthenticationError)

    entries[matched_index]["used_at"] = now_datetime().isoformat()
    frappe.db.set_value(
        "Suite Security Factor",
        user,
        "recovery_codes_json",
        json.dumps(entries),
        update_modified=True,
    )
    return sum(1 for entry in entries if not entry.get("used_at"))
