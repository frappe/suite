"""Routes for a person's imports of their mail, calendars, contacts and filters from elsewhere."""

from typing import NotRequired, TypedDict

import frappe
from frappe import _
from frappe.utils import escape_html

from suite.composition.http import BadRequest, Route, refusals_as_bad_request
from suite.mail import account_import
from suite.mail.account_import import (
    AccountImport,
    AccountImportPage,
    AccountImports,
    Authentication,
    Provider,
    SignIn,
    SourceKind,
    Status,
    Upload,
    oauth,
)
from suite.mail.http.shapes import AccountInput, Empty
from suite.utils.rate_limiter import dynamic_rate_limit

MAX_CHUNK_BYTES = 16 * 1024**2


class StartInput(AccountInput):
    source: SourceKind
    provider: NotRequired[Provider]
    email_address: NotRequired[str | None]
    password: NotRequired[str | None]
    host: NotRequired[str | None]
    port: NotRequired[int | None]
    url: NotRequired[str | None]
    upload_id: NotRequired[str | None]
    authentication: NotRequired[Authentication]
    act_as: NotRequired[str | None]


class SignInInput(AccountInput):
    source: SourceKind
    provider: NotRequired[Provider]
    email_address: NotRequired[str | None]
    host: NotRequired[str | None]
    port: NotRequired[int | None]
    url: NotRequired[str | None]
    authorization_url: NotRequired[str | None]
    token_url: NotRequired[str | None]
    client_id: NotRequired[str | None]
    client_secret: NotRequired[str | None]
    scope: NotRequired[str | None]


class ResumeInput(TypedDict):
    password: NotRequired[str | None]


class HistoryInput(TypedDict):
    status: NotRequired[Status]
    source: NotRequired[SourceKind]
    start: NotRequired[int]
    page_length: NotRequired[int]


class OpenUploadInput(TypedDict):
    filename: str
    size: int


class ChunkInput(TypedDict):
    offset: int


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def get_account_imports(account: str) -> AccountImports:
    return account_import.get_imports(frappe.session.user, account)


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def get_account_import_history(
    status: Status | None = None,
    source: SourceKind | None = None,
    start: int = 0,
    page_length: int = 100,
) -> AccountImportPage:
    return account_import.get_history(
        frappe.session.user, status=status, source=source, start=start, page_length=page_length
    )


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
@refusals_as_bad_request
def start_account_import(
    account: str,
    source: SourceKind = "IMAP",
    provider: Provider = "Other",
    email_address: str | None = None,
    password: str | None = None,
    host: str | None = None,
    port: int | None = None,
    url: str | None = None,
    upload_id: str | None = None,
    authentication: Authentication = "Password",
    act_as: str | None = None,
) -> AccountImport:
    return account_import.start(
        user=frappe.session.user,
        account=account,
        source=source,
        provider=provider,
        email_address=email_address,
        password=password,
        host=host,
        port=port,
        url=url,
        upload_id=upload_id,
        authentication=authentication,
        act_as=act_as,
    )


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
@refusals_as_bad_request
def begin_account_import_sign_in(
    account: str,
    source: SourceKind = "IMAP",
    provider: Provider = "Other",
    email_address: str | None = None,
    host: str | None = None,
    port: int | None = None,
    url: str | None = None,
    authorization_url: str | None = None,
    token_url: str | None = None,
    client_id: str | None = None,
    client_secret: str | None = None,
    scope: str | None = None,
) -> SignIn:
    return account_import.sign_in(
        user=frappe.session.user,
        account=account,
        source=source,
        provider=provider,
        email_address=email_address,
        host=host,
        port=port,
        url=url,
        authorization_url=authorization_url,
        token_url=token_url,
        client_id=client_id,
        client_secret=client_secret,
        scope=scope,
    )


@frappe.whitelist(methods=["GET"])
def finish_account_import_sign_in(
    state: str | None = None, code: str | None = None, error: str | None = None
) -> None:
    """Where a provider sends the browser back, in the window the sign-in opened in: starts the
    import the sign-in was begun for, and says how it went on a page of its own. The window the
    person imports from follows the import as it follows any other."""

    user = frappe.session.user
    try:
        if error or not code:
            account_import.abandon_sign_in(user=user, state=state)
            return show_sign_in_page(_("You did not finish signing in. Close this window to try again."))
        account_import.finish_sign_in(user=user, state=state, code=code)
    except frappe.ValidationError as refusal:
        frappe.clear_last_message()
        return show_sign_in_page(escape_html(str(refusal)))
    except oauth.Refused:
        return show_sign_in_page(
            _("Your provider did not let Suite sign in. Close this window and try again.")
        )
    except oauth.Unreachable:
        return show_sign_in_page(
            _("Suite could not reach your provider. Close this window and try again in a moment.")
        )
    frappe.db.commit()
    show_sign_in_page(_("Your import has started. You can close this window."), started=True)


def show_sign_in_page(message: str, *, started: bool = False) -> None:
    frappe.respond_as_web_page(
        _("Import started") if started else _("The import did not start"),
        message,
        success=started,
        http_status_code=None if started else 400,
        indicator_color="green" if started else "red",
        primary_action="/mail/imports-exports?tab=import",
        primary_label=_("View imports"),
    )


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
@refusals_as_bad_request
def resume_account_import(name: str, password: str | None = None) -> AccountImport:
    return account_import.resume(user=frappe.session.user, name=name, password=password)


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def cancel_account_import(name: str) -> AccountImport:
    return account_import.cancel(user=frappe.session.user, name=name)


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
@refusals_as_bad_request
def open_account_import_upload(filename: str, size: int) -> Upload:
    return account_import.open_upload(frappe.session.user, filename=filename, size=size)


@frappe.whitelist(methods=["PUT"])
@dynamic_rate_limit()
@refusals_as_bad_request
def upload_account_import_chunk(upload_id: str, offset: int | None = None) -> Upload:
    """Writes one chunk of an upload, read without buffering more than one chunk may hold.

    The body of this PUT is left unread by the framework, so it is read here, one byte past the
    limit, and a chunk over the limit refused. A chunk that does not say where it goes is refused.
    """

    if offset is None:
        frappe.throw(_("The upload was interrupted. Upload the file again."))
    request = frappe.local.request
    chunk = request.__dict__.get("_cached_data")
    if chunk is None:
        chunk = request.stream.read(MAX_CHUNK_BYTES + 1)
    if len(chunk) > MAX_CHUNK_BYTES:
        frappe.throw(_("Send the file in smaller parts."))
    return account_import.receive_upload(frappe.session.user, upload_id=upload_id, offset=offset, chunk=chunk)


READ_REFUSALS = (BadRequest,)
REFUSALS = (BadRequest, frappe.PermissionError, frappe.DoesNotExistError)
LIMITED_REFUSALS = (*REFUSALS, frappe.RateLimitExceededError)
ROUTES = (
    Route(
        "GET",
        "account-imports",
        "get_account_imports",
        kind="query",
        public_name="accountImports.list",
        query=AccountInput,
        output=AccountImports,
        errors=READ_REFUSALS,
    ),
    Route(
        "GET",
        "account-imports/history",
        "get_account_import_history",
        kind="query",
        public_name="accountImports.history",
        query=HistoryInput,
        output=AccountImportPage,
        page={"offset": "start", "rows": "items", "total": "total"},
        errors=READ_REFUSALS,
    ),
    Route(
        "POST",
        "account-imports",
        "start_account_import",
        kind="mutation",
        public_name="accountImports.start",
        body=StartInput,
        output=AccountImport,
        errors=LIMITED_REFUSALS,
    ),
    Route(
        "POST",
        "account-imports/sign-in",
        "begin_account_import_sign_in",
        kind="mutation",
        public_name="accountImports.signIn",
        body=SignInInput,
        output=SignIn,
        errors=LIMITED_REFUSALS,
    ),
    Route(
        "POST",
        "account-imports/uploads",
        "open_account_import_upload",
        kind="mutation",
        public_name="accountImports.uploads.create",
        body=OpenUploadInput,
        output=Upload,
        errors=LIMITED_REFUSALS,
    ),
    Route(
        "PUT",
        "account-imports/uploads/{upload_id}/chunk",
        "upload_account_import_chunk",
        kind="mutation",
        public_name="accountImports.uploads.chunk",
        query=ChunkInput,
        output=Upload,
        stream=True,
        errors=LIMITED_REFUSALS,
    ),
    Route(
        "POST",
        "account-imports/{name}/resume",
        "resume_account_import",
        kind="mutation",
        public_name="accountImports.resume",
        body=ResumeInput,
        output=AccountImport,
        errors=LIMITED_REFUSALS,
    ),
    Route(
        "POST",
        "account-imports/{name}/cancel",
        "cancel_account_import",
        kind="mutation",
        public_name="accountImports.cancel",
        body=Empty,
        output=AccountImport,
        errors=REFUSALS,
    ),
)
