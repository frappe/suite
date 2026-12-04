"""The route that downloads a saved copy of a sheet on the new sync."""

import frappe
from werkzeug.wrappers import Response

from suite import drive
from suite.composition.http import Route
from suite.content import Refusal
from suite.content.http.routes import json_response
from suite.sheets.http.sync_routes import DRIVE_ERRORS, REV, authorized_doc
from suite.sheets.sync import copies

COPY_ROUTES = (
    Route(
        "GET",
        "{node}/sync/copy/{rev}/{file}",
        "sync_copy_get",
        allow_guest=True,
        errors=DRIVE_ERRORS,
        stream=True,
        kind="query",
        public_name="sync.copyFile",
    ),
)


@frappe.whitelist(allow_guest=True, methods=["GET"])
def sync_copy_get(node: str, rev: str, file: str) -> Response:
    """Answer one gzipped JSON file of the saved copy at `rev`."""
    try:
        doc = authorized_doc(node, drive.READ)
        if not REV.fullmatch(rev) or not REV.fullmatch(file):
            raise Refusal(400, "malformed")

        packed = copies.load_file(doc.id, int(rev), int(file))
        if packed is None:
            raise Refusal(404, "not_found")

        response = Response(packed, mimetype="application/json")
        response.content_encoding = "gzip"
        return response
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)
