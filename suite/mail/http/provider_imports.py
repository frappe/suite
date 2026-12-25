"""Contracts for a person's imports of their mail, calendars, contacts and filters from elsewhere."""

from collections.abc import Callable
from typing import NotRequired, TypedDict

import frappe

from suite.composition.http import Route, RouteKind
from suite.mail.api import provider_imports as handlers
from suite.mail.http.shapes import AccountInput
from suite.mail.provider_import import Provider, ProviderImport, ProviderImports, SourceKind


class StartInput(AccountInput):
    source: SourceKind
    provider: NotRequired[Provider]
    email_address: NotRequired[str | None]
    password: NotRequired[str | None]
    host: NotRequired[str | None]
    port: NotRequired[int | None]
    url: NotRequired[str | None]
    file: NotRequired[str | None]


class ResumeInput(TypedDict):
    name: str
    password: NotRequired[str | None]


class NameInput(TypedDict):
    name: str


_OPERATIONS: tuple[tuple[Callable[..., object], RouteKind, str, object, object], ...] = (
    (handlers.get_provider_imports, "query", "providerImports.list", AccountInput, ProviderImports),
    (handlers.start_provider_import, "mutation", "providerImports.start", StartInput, ProviderImport),
    (handlers.resume_provider_import, "mutation", "providerImports.resume", ResumeInput, ProviderImport),
    (handlers.cancel_provider_import, "mutation", "providerImports.cancel", NameInput, ProviderImport),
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
