"""The routes of Sheets' new sync: /api/suite/sheets/{node}/sync...

A push and its answer can be large, so these handlers read and answer the raw JSON themselves, as the content layer's
do, and they check access the same way: the tab names the user it expects, then Drive says what that user may do. A
sheet on today's system answers `old`, which its own routes handle.
"""

import re

import frappe
from werkzeug.wrappers import Response

from suite import drive
from suite.composition.http import Route
from suite.content import Refusal
from suite.content.http.routes import (
    EXPECTED_USER_HEADER,
    authorize_node,
    can_access,
    json_body,
    json_response,
)
from suite.sheets.content import APP
from suite.sheets.sync import copies, reads, rows, saves

SID = re.compile(r"[0-9a-f]{32}")
REV = re.compile(r"[0-9]{1,15}")
DRIVE_ERRORS = (drive.DriveNotFound, drive.DriveForbidden, drive.DriveLocked)

SYNC_ROUTES = (
    Route(
        "GET",
        "{node}/sync",
        "sync_get",
        allow_guest=True,
        errors=DRIVE_ERRORS,
        stream=True,
        kind="query",
        public_name="sync.open",
    ),
    Route(
        "GET",
        "{node}/sync/changes",
        "sync_changes_get",
        allow_guest=True,
        errors=DRIVE_ERRORS,
        stream=True,
        kind="query",
        public_name="sync.pull",
    ),
    Route(
        "POST",
        "{node}/sync/changes",
        "sync_changes_post",
        allow_guest=True,
        errors=DRIVE_ERRORS,
        output=dict[str, object],
        stream=True,
        kind="mutation",
        public_name="sync.push",
    ),
    Route(
        "POST",
        "{node}/sync/session",
        "sync_session_post",
        allow_guest=True,
        errors=DRIVE_ERRORS,
        output=dict[str, int],
        stream=True,
        kind="mutation",
        public_name="sync.startSession",
    ),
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
def sync_get(node: str) -> Response:
    """Answer what a tab needs to open the sheet, and whether this user can edit it."""
    try:
        check_access(node, drive.READ)
        doc = rows.find_doc(node)
        if doc is None:
            return json_response(200, {"state": "old"})

        can_write = frappe.session.user != "Guest" and can_access(node, drive.EDIT)
        return Response(reads.opened(doc, can_write=can_write), mimetype="application/json")
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


@frappe.whitelist(allow_guest=True, methods=["GET"])
def sync_changes_get(node: str, after: str | None = None) -> Response:
    """Answer the changes after the rev `after`."""
    try:
        doc = authorized_doc(node, drive.READ)
        if after is None or not REV.fullmatch(after):
            raise Refusal(400, "malformed")

        return Response(reads.changes_after(doc, int(after)), mimetype="application/json")
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


@frappe.whitelist(allow_guest=True, methods=["POST"])
def sync_changes_post(node: str) -> Response:
    """Save a push, sent as JSON or gzipped JSON with the type `application/octet-stream`."""
    try:
        doc = authorized_doc(node, drive.EDIT)
        push = saves.read_push(frappe.request.get_data())
        return json_response(200, saves.push_changes(doc.id, push, frappe.session.user))
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


@frappe.whitelist(allow_guest=True, methods=["POST"])
def sync_session_post(node: str) -> Response:
    """Answer the browser number of the tab's session; a session keeps its number."""
    try:
        doc = authorized_doc(node, drive.EDIT)
        sid = json_body().get("sid")
        if not isinstance(sid, str) or not SID.fullmatch(sid):
            raise Refusal(400, "malformed")

        return json_response(200, {"browser": saves.start_session(doc.id, sid, frappe.session.user)})
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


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


def authorized_doc(node: str, role: int) -> frappe._dict:
    """Answer the sheet's control row once the tab's user may take `role` on it, or refuse one on today's system."""
    check_access(node, role)
    doc = rows.find_doc(node)
    if doc is None:
        raise Refusal(409, "old")

    return doc


def check_access(node: str, role: int) -> None:
    """Refuse unless the node is a sheet on which the tab's user may take `role`."""
    if authorize_node(node, role, frappe.get_request_header(EXPECTED_USER_HEADER)) != APP:
        raise Refusal(404, "not_found")
