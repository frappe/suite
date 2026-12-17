"""Typed refusals for Suite Account Security."""

from __future__ import annotations

import frappe


class SecurityError(frappe.ValidationError):
    http_status_code = 400


class ChallengeExpired(SecurityError):
    http_status_code = 410


class ChallengeInvalid(SecurityError):
    http_status_code = 401


class FreshProofRequired(SecurityError):
    http_status_code = 403


class LastMethodRequired(SecurityError):
    http_status_code = 409


class CredentialConflict(SecurityError):
    http_status_code = 409


class EnrollmentRequired(frappe.PermissionError):
    http_status_code = 403


class MfaVerificationRequired(frappe.PermissionError):
    http_status_code = 403


class RecoveryRequired(frappe.PermissionError):
    http_status_code = 403


class RateLimited(SecurityError):
    http_status_code = 429
