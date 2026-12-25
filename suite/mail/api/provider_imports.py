"""A person's imports of their mail, calendars, contacts and filters from elsewhere."""

import frappe

from suite.mail import provider_import
from suite.utils.rate_limiter import dynamic_rate_limit


@frappe.whitelist()
def get_provider_imports(account: str) -> provider_import.ProviderImports:
    return {
        "is_available": provider_import.is_available(),
        "rows": provider_import.get_imports(frappe.session.user, account),
    }


@frappe.whitelist()
def get_provider_import_history(
    status: provider_import.Status | None = None,
    source: provider_import.SourceKind | None = None,
    start: int = 0,
    page_length: int = 100,
) -> provider_import.ProviderImportPage:
    return provider_import.get_history(
        frappe.session.user, status=status, source=source, start=start, page_length=page_length
    )


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def start_provider_import(
    account: str,
    source: provider_import.SourceKind = "IMAP",
    provider: provider_import.Provider = "Other",
    email_address: str | None = None,
    password: str | None = None,
    host: str | None = None,
    port: int | None = None,
    url: str | None = None,
    file: str | None = None,
) -> provider_import.ProviderImport:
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
        file=file,
    )


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def resume_provider_import(name: str, password: str | None = None) -> provider_import.ProviderImport:
    return provider_import.resume(user=frappe.session.user, name=name, password=password)


@frappe.whitelist(methods=["POST"])
def upload_provider_import_file() -> dict | None:
    """Takes one part of an archive to import; answers the uploaded file with the last part."""

    from frappe.utils import cint

    from suite.mail.provider_import import uploads

    file = frappe.request.files["file"]
    return uploads.receive(
        file.filename,
        file.stream.read(),
        offset=cint(frappe.form_dict.chunk_byte_offset),
        size=cint(frappe.form_dict.total_file_size),
    )


@frappe.whitelist(methods=["POST"])
def cancel_provider_import(name: str) -> provider_import.ProviderImport:
    return provider_import.cancel(user=frappe.session.user, name=name)
