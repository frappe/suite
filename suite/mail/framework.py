"""Frappe adapters for Mail: request-scoped resources, and a framework method Mail narrows."""

import frappe
from frappe import _


def close_mail_clients() -> None:
    """Close Mail HTTP pools after a request or background job finishes."""
    clients = getattr(frappe.local, "mail_http_clients", [])
    frappe.local.mail_http_clients = []
    for client in clients:
        client.close()


@frappe.whitelist(methods=["GET", "POST"])
def get_password(doctype: str, name: str | int, fieldname: str) -> str | None:
    """Frappe's ``get_password``, except that it never answers a provider import's app password.

    The import's job reads that password in server code; nobody reads it back over HTTP.
    """

    from frappe import client

    if doctype == "Provider Import":
        frappe.throw(_("The app password of an import cannot be read back."), frappe.PermissionError)
    return client.get_password(doctype, name, fieldname)
