"""Mail-owned participant identity contracts."""

from typing import NotRequired, TypedDict

import frappe

from suite.composition.http import Route
from suite.mail.doctype.participant_identity.participant_identity import (
    add_participant_identity,
    bulk_delete,
    update_participant_identity,
)
from suite.mail.http.shapes import AccountInput


class CreateIdentity(AccountInput):
    name: str
    email: str
    default: NotRequired[bool]


class UpdateIdentity(CreateIdentity):
    id: str


class DeleteIdentities(TypedDict):
    names: list[str]


CONTRACT_ROUTES = (
    Route(
        "POST",
        "/api/method/suite.mail.doctype.participant_identity.participant_identity.add_participant_identity",
        "add_participant_identity",
        kind="mutation",
        public_name="participantIdentities.create",
        body=CreateIdentity,
        output=str,
        envelope="message",
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.mail.doctype.participant_identity.participant_identity.update_participant_identity",
        "update_participant_identity",
        kind="mutation",
        public_name="participantIdentities.update",
        body=UpdateIdentity,
        output=type(None),
        envelope="message",
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.mail.doctype.participant_identity.participant_identity.bulk_delete",
        "bulk_delete",
        id="delete_participant_identities",
        kind="mutation",
        public_name="participantIdentities.delete",
        body=DeleteIdentities,
        output=type(None),
        envelope="message",
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
)
