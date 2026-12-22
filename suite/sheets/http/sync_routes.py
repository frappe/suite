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
    push_limit,
    read_limit,
    write_limit,
)
from suite.sheets.content import APP
from suite.sheets.sync import converts, copies, fast_copies, followups, imports, reads, rows, saves, versions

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
    Route(
        "POST",
        "{node}/sync/versions/{seq}",
        "sync_version_post",
        allow_guest=True,
        errors=DRIVE_ERRORS,
        output=dict[str, int | str | None],
        stream=True,
        kind="mutation",
        public_name="sync.prepareVersion",
    ),
    Route(
        "POST",
        "{node}/sync/versions/{source}/{seq}",
        "sync_copied_version_post",
        allow_guest=True,
        errors=DRIVE_ERRORS,
        output=dict[str, bool],
        stream=True,
        kind="mutation",
        public_name="sync.startFromVersion",
    ),
    Route(
        "GET",
        "{node}/sync/import-notes",
        "sync_import_notes_get",
        allow_guest=True,
        errors=DRIVE_ERRORS,
        stream=True,
        kind="query",
        public_name="sync.importNotes",
    ),
    Route(
        "GET",
        "{node}/sync/preview",
        "sync_preview_get",
        allow_guest=True,
        errors=DRIVE_ERRORS,
        stream=True,
        kind="query",
        public_name="sync.preview",
    ),
)


@frappe.whitelist(allow_guest=True, methods=["GET"])
@read_limit
def sync_get(node: str) -> Response:
    """Answer what a tab needs to open the sheet, and whether this user can edit it."""
    try:
        check_access(node, drive.READ)
        doc = rows.find_doc(node)
        if doc is None:
            if imports.is_waiting(node):
                state = imports.waiting_state(node)
            else:
                state = "unmoved" if converts.is_given_up(node) else "old"
            return json_response(200, {"state": state})

        can_write = frappe.session.user != "Guest" and can_access(node, drive.EDIT)
        return Response(reads.opened(doc, can_write=can_write), mimetype="application/json")
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


@frappe.whitelist(allow_guest=True, methods=["GET"])
@read_limit
def sync_import_notes_get(node: str) -> Response:
    """Answer what the import changed or left out, until the sheet is first edited, or null."""
    try:
        doc = authorized_doc(node, drive.READ)
        return json_response(200, {"notes": imports.notes_of(doc)})
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


@frappe.whitelist(allow_guest=True, methods=["GET"])
@read_limit
def sync_preview_get(node: str) -> Response:
    """Answer the first rows of each tab of a sheet that is still being prepared, or null once it isn't."""
    try:
        check_access(node, drive.READ)
        return json_response(200, {"preview": imports.preview_of(node)})
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


@frappe.whitelist(allow_guest=True, methods=["GET"])
@read_limit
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
@push_limit
def sync_changes_post(node: str) -> Response:
    """Save a push, sent as JSON or gzipped JSON with the type `application/octet-stream`."""
    try:
        doc = authorized_doc(node, drive.EDIT)
        push = saves.read_push(frappe.request.get_data())
        saved = saves.push_changes(doc.id, push, frappe.session.user, drive.agent_for_request())
        if any("rev" in answer for answer in saved["answers"]):
            followups.touch(node)

        return json_response(200, saved)
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


@frappe.whitelist(allow_guest=True, methods=["POST"])
@write_limit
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
@read_limit
def sync_copy_get(node: str, rev: str, file: str) -> Response:
    """Answer one gzipped file of the saved copy at `rev`: a numbered one is JSON, and `fast` is its fast file."""
    try:
        doc = authorized_doc(node, drive.READ)
        is_fast = file == "fast"
        if not REV.fullmatch(rev) or not (is_fast or REV.fullmatch(file)):
            raise Refusal(400, "malformed")

        if is_fast:
            packed = fast_copies.load(doc.id, int(rev))
        else:
            packed = copies.load_file(doc.id, int(rev), int(file))

        if packed is None:
            raise Refusal(404, "not_found")

        mimetype = "application/octet-stream" if is_fast else "application/json"
        response = Response(packed, mimetype=mimetype)
        response.content_encoding = "gzip"
        return response
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


@frappe.whitelist(allow_guest=True, methods=["POST"])
@write_limit
def sync_version_post(node: str, seq: str) -> Response:
    """Answer the rev to load version `seq` by and the label to keep the sheet under first; a null rev: ask again."""
    try:
        authorized_doc(node, drive.EDIT)
        return json_response(200, versions.prepared(node, version_number(seq)))
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


@frappe.whitelist(allow_guest=True, methods=["POST"])
@write_limit
def sync_copied_version_post(node: str, source: str, seq: str) -> Response:
    """Put version `seq` of the sheet `source` in its new copy `node`."""
    try:
        authorized_doc(node, drive.EDIT)
        authorized_doc(source, drive.READ)
        versions.start_from_version(node, source, version_number(seq))
        return json_response(200, {"started": True})
    except Refusal as refusal:
        return json_response(refusal.status, refusal.body)


def version_number(seq: str) -> int:
    """Read a version's number from the address."""
    if not REV.fullmatch(seq):
        raise Refusal(400, "malformed")

    return int(seq)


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
