"""Contracts for app passwords and API keys, a person's own and a member's."""

from collections.abc import Callable
from typing import NotRequired, TypedDict

import frappe

from suite.composition.http import Route, RouteKind
from suite.mail.api import credentials as handlers
from suite.mail.credentials import Credential, Kind, NewCredential


class KindInput(TypedDict):
    kind: Kind


class CreateInput(KindInput):
    description: str
    expires_at: NotRequired[str | None]


class RevokeInput(KindInput):
    id: str


class MemberKindInput(KindInput):
    member_id: str


class MemberCreateInput(CreateInput):
    member_id: str


class MemberInput(TypedDict):
    member_id: str


class MemberRevokeInput(RevokeInput):
    member_id: str


_OPERATIONS: tuple[tuple[Callable[..., object], RouteKind, str, object, object], ...] = (
    (handlers.get_own_credentials, "query", "credentials.list", KindInput, list[Credential]),
    (handlers.create_own_credential, "mutation", "credentials.create", CreateInput, NewCredential),
    (handlers.revoke_own_credential, "mutation", "credentials.revoke", RevokeInput, type(None)),
    (
        handlers.get_member_credentials,
        "query",
        "admin.credentials.list",
        MemberKindInput,
        list[Credential],
    ),
    (
        handlers.create_member_credential,
        "mutation",
        "admin.credentials.create",
        MemberCreateInput,
        NewCredential,
    ),
    (
        handlers.revoke_member_credential,
        "mutation",
        "admin.credentials.revoke",
        MemberRevokeInput,
        type(None),
    ),
    (
        handlers.renew_member_suite_login,
        "mutation",
        "admin.credentials.renewSuiteLogin",
        MemberInput,
        type(None),
    ),
)


CONTRACT_ROUTES = tuple(
    Route(
        "POST",
        f"/api/method/{handler.__module__}.{handler.__name__}",
        handler.__name__,
        id=handler.__name__,
        kind=kind,
        public_name=public_name,
        body=body,
        output=output,
        envelope="message",
        errors=(frappe.PermissionError, frappe.ValidationError, frappe.DoesNotExistError),
    )
    for handler, kind, public_name, body, output in _OPERATIONS
)
