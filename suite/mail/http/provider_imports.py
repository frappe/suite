"""Routes for a person's imports of their mail, calendars, contacts and filters from elsewhere."""

from typing import NotRequired, TypedDict

import frappe
from frappe import _

from suite.composition.http import BadRequest, Route, refusals_as_bad_request
from suite.mail import provider_import
from suite.mail.http.shapes import AccountInput, Empty
from suite.mail.provider_import import (
    Provider,
    ProviderImport,
    ProviderImportPage,
    ProviderImports,
    SourceKind,
    Status,
    Upload,
)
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
def get_provider_imports(account: str) -> ProviderImports:
    return provider_import.get_imports(frappe.session.user, account)


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def get_provider_import_history(
    status: Status | None = None,
    source: SourceKind | None = None,
    start: int = 0,
    page_length: int = 100,
) -> ProviderImportPage:
    return provider_import.get_history(
        frappe.session.user, status=status, source=source, start=start, page_length=page_length
    )


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
@refusals_as_bad_request
def start_provider_import(
    account: str,
    source: SourceKind = "IMAP",
    provider: Provider = "Other",
    email_address: str | None = None,
    password: str | None = None,
    host: str | None = None,
    port: int | None = None,
    url: str | None = None,
    upload_id: str | None = None,
) -> ProviderImport:
    return provider_import.start(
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
    )


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
@refusals_as_bad_request
def resume_provider_import(name: str, password: str | None = None) -> ProviderImport:
    return provider_import.resume(user=frappe.session.user, name=name, password=password)


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def cancel_provider_import(name: str) -> ProviderImport:
    return provider_import.cancel(user=frappe.session.user, name=name)


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
@refusals_as_bad_request
def open_provider_import_upload(filename: str, size: int) -> Upload:
    return provider_import.open_upload(frappe.session.user, filename=filename, size=size)


@frappe.whitelist(methods=["PUT"])
@dynamic_rate_limit()
@refusals_as_bad_request
def upload_provider_import_chunk(upload_id: str, offset: int | None = None) -> Upload:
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
    return provider_import.receive_upload(
        frappe.session.user, upload_id=upload_id, offset=offset, chunk=chunk
    )


READ_REFUSALS = (BadRequest,)
REFUSALS = (BadRequest, frappe.PermissionError, frappe.DoesNotExistError)
LIMITED_REFUSALS = (*REFUSALS, frappe.RateLimitExceededError)
ROUTES = (
    Route(
        "GET",
        "provider-imports",
        "get_provider_imports",
        kind="query",
        public_name="providerImports.list",
        query=AccountInput,
        output=ProviderImports,
        errors=READ_REFUSALS,
    ),
    Route(
        "GET",
        "provider-imports/history",
        "get_provider_import_history",
        kind="query",
        public_name="providerImports.history",
        query=HistoryInput,
        output=ProviderImportPage,
        page={"offset": "start", "rows": "items", "total": "total"},
        errors=READ_REFUSALS,
    ),
    Route(
        "POST",
        "provider-imports",
        "start_provider_import",
        kind="mutation",
        public_name="providerImports.start",
        body=StartInput,
        output=ProviderImport,
        errors=LIMITED_REFUSALS,
    ),
    Route(
        "POST",
        "provider-imports/uploads",
        "open_provider_import_upload",
        kind="mutation",
        public_name="providerImports.uploads.create",
        body=OpenUploadInput,
        output=Upload,
        errors=LIMITED_REFUSALS,
    ),
    Route(
        "PUT",
        "provider-imports/uploads/{upload_id}/chunk",
        "upload_provider_import_chunk",
        kind="mutation",
        public_name="providerImports.uploads.chunk",
        query=ChunkInput,
        output=Upload,
        stream=True,
        errors=LIMITED_REFUSALS,
    ),
    Route(
        "POST",
        "provider-imports/{name}/resume",
        "resume_provider_import",
        kind="mutation",
        public_name="providerImports.resume",
        body=ResumeInput,
        output=ProviderImport,
        errors=LIMITED_REFUSALS,
    ),
    Route(
        "POST",
        "provider-imports/{name}/cancel",
        "cancel_provider_import",
        kind="mutation",
        public_name="providerImports.cancel",
        body=Empty,
        output=ProviderImport,
        errors=REFUSALS,
    ),
)
