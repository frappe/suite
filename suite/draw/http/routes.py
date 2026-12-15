"""Typed reads of an old scene. Creation and titles belong to Drive; edits go through the content layer."""

import frappe
from frappe.rate_limiter import rate_limit

from suite import draw
from suite.composition.http import Route

READS_A_MINUTE = 300
read_limit = rate_limit(limit=READS_A_MINUTE, seconds=60, ip_based=False, user_based=True)


@frappe.whitelist(allow_guest=True, methods=["GET"])
@read_limit
def document(node: str) -> draw.DrawingBody:
    return draw.get_drawing(node)


@frappe.whitelist(allow_guest=True, methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"])
@read_limit
def unknown(**kwargs):
    raise draw.DrawingNotFound("Not found")


ROUTES = (
    Route(
        "GET",
        "documents/{node}",
        "document",
        output=draw.DrawingBody,
        kind="query",
        public_name="documents.get",
        errors=(draw.DrawingNotFound, frappe.PermissionError),
        allow_guest=True,
    ),
)
