"""Routes for a person's exports of their accounts, as a zip to download."""

from typing import NotRequired, TypedDict

import frappe
from frappe.utils.response import send_private_file
from werkzeug.wrappers import Response

from suite.composition.http import BadRequest, Route, refusals_as_bad_request
from suite.mail import account_export
from suite.mail.account_export import (
    AccountExport,
    AccountExportPage,
    AccountExports,
    Content,
    MailFormat,
    Status,
)
from suite.mail.http.shapes import AccountInput, Empty
from suite.utils.rate_limiter import dynamic_rate_limit


class StartInput(AccountInput):
    contents: list[Content]
    mail_format: NotRequired[MailFormat]


class HistoryInput(TypedDict):
    status: NotRequired[Status]
    start: NotRequired[int]
    page_length: NotRequired[int]


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def get_account_exports(account: str) -> AccountExports:
    return account_export.get_exports(frappe.session.user, account)


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def get_account_export_history(
    status: Status | None = None, start: int = 0, page_length: int = 100
) -> AccountExportPage:
    return account_export.get_history(
        frappe.session.user, status=status, start=start, page_length=page_length
    )


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
@refusals_as_bad_request
def start_account_export(
    account: str, contents: list[Content], mail_format: MailFormat = "Maildir"
) -> AccountExport:
    return account_export.start(
        user=frappe.session.user, account=account, contents=contents, mail_format=mail_format
    )


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def cancel_account_export(name: str) -> AccountExport:
    return account_export.cancel(user=frappe.session.user, name=name)


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def download_account_export(name: str) -> Response:
    path, filename = account_export.get_download(frappe.session.user, name)
    return send_private_file(path, filename)


READ_REFUSALS = (BadRequest,)
REFUSALS = (BadRequest, frappe.PermissionError, frappe.DoesNotExistError)
LIMITED_REFUSALS = (*REFUSALS, frappe.RateLimitExceededError)
ROUTES = (
    Route(
        "GET",
        "account-exports",
        "get_account_exports",
        kind="query",
        public_name="accountExports.list",
        query=AccountInput,
        output=AccountExports,
        errors=READ_REFUSALS,
    ),
    Route(
        "GET",
        "account-exports/history",
        "get_account_export_history",
        kind="query",
        public_name="accountExports.history",
        query=HistoryInput,
        output=AccountExportPage,
        page={"offset": "start", "rows": "items", "total": "total"},
        errors=READ_REFUSALS,
    ),
    Route(
        "POST",
        "account-exports",
        "start_account_export",
        kind="mutation",
        public_name="accountExports.start",
        body=StartInput,
        output=AccountExport,
        errors=LIMITED_REFUSALS,
    ),
    Route(
        "POST",
        "account-exports/{name}/cancel",
        "cancel_account_export",
        kind="mutation",
        public_name="accountExports.cancel",
        body=Empty,
        output=AccountExport,
        errors=REFUSALS,
    ),
    Route(
        "GET",
        "account-exports/{name}/download",
        "download_account_export",
        kind="query",
        public_name="accountExports.download",
        stream=True,
        errors=REFUSALS,
    ),
)
