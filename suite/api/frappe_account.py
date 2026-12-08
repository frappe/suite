"""The signed-in user's Frappe account connection, from Suite's account settings."""

from typing import TypedDict

import frappe

from suite.composition.http import BadRequest, Route, refusals_as_bad_request
from suite.suite_core import frappe_account
from suite.suite_core.frappe_account import oauth


class FrappeAccountConnectRequest(TypedDict, total=False):
    return_to: str


class FrappeAccountConnect(TypedDict):
    authorize_url: str


class Disconnected(TypedDict):
    count: int


@frappe.whitelist(methods=["GET"])
def frappe_account_get() -> frappe_account.Status:
    """Whether the signed-in user can connect their Frappe account, and who they connected as."""

    return frappe_account.status(frappe.session.user)


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def frappe_account_connect(return_to: str | None = None) -> FrappeAccountConnect:
    """Where to send the signed-in user to sign in on the Frappe site. They come back to
    `return_to`, a page on this site."""

    return {"authorize_url": oauth.authorize_url(frappe.session.user, return_to)}


@frappe.whitelist(methods=["DELETE"])
def frappe_account_delete() -> Disconnected:
    """Signs the signed-in user out on the Frappe site and forgets their connection."""

    oauth.disconnect(frappe.session.user)
    return {"count": 1}


ROUTES = (
    Route(
        "GET",
        "account/frappe",
        "frappe_account_get",
        errors=(frappe.PermissionError,),
        output=frappe_account.Status,
        kind="query",
        public_name="frappeAccount.get",
    ),
    Route(
        "POST",
        "account/frappe/connect",
        "frappe_account_connect",
        body=FrappeAccountConnectRequest,
        errors=(BadRequest,),
        output=FrappeAccountConnect,
        kind="mutation",
        public_name="frappeAccount.connect",
    ),
    Route(
        "DELETE",
        "account/frappe",
        "frappe_account_delete",
        errors=(frappe.PermissionError,),
        output=Disconnected,
        kind="mutation",
        public_name="frappeAccount.disconnect",
    ),
)
