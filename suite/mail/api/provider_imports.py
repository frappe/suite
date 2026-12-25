"""A person's imports of their mail from another provider."""

import frappe

from suite.mail import provider_import
from suite.utils.rate_limiter import dynamic_rate_limit


@frappe.whitelist()
def get_provider_imports(account: str) -> provider_import.ProviderImports:
    return {
        "is_available": provider_import.is_available(),
        "rows": provider_import.get_imports(frappe.session.user, account),
    }


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def start_provider_import(
    account: str,
    provider: provider_import.Provider,
    email_address: str,
    password: str,
    host: str | None = None,
    port: int | None = None,
) -> provider_import.ProviderImport:
    return provider_import.start(
        user=frappe.session.user,
        account=account,
        provider=provider,
        email_address=email_address,
        password=password,
        host=host,
        port=port,
    )


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def resume_provider_import(name: str, password: str | None = None) -> provider_import.ProviderImport:
    return provider_import.resume(user=frappe.session.user, name=name, password=password)


@frappe.whitelist(methods=["POST"])
def cancel_provider_import(name: str) -> provider_import.ProviderImport:
    return provider_import.cancel(user=frappe.session.user, name=name)
