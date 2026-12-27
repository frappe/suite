"""The content layer's routes: /api/suite/content/{node}/..., where the node's Drive type picks the app.

Bodies and answers are binary frames, so these handlers answer with their own
responses instead of the JSON envelope. Every request names the user the
tab expects, and that is checked before Drive is asked, so an expired sign-in
answers `signed_out` rather than a permission verdict. Guests are heard for
the same reason, but only to read: guest editing waits for stage G.
"""

import gzip
import json
import zlib
from collections.abc import Callable

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit
from werkzeug.wrappers import Response

from suite import content, drive
from suite.composition.http import Route
from suite.content import editors, stage

ROUTES = (
    Route(
        "GET",
        "{node}/document",
        "document_get",
        allow_guest=True,
        errors=(drive.DriveNotFound, drive.DriveForbidden, drive.DriveLocked),
        stream=True,
        kind="query",
        public_name="content.open",
    ),
    Route(
        "GET",
        "{node}/updates",
        "updates_get",
        allow_guest=True,
        errors=(drive.DriveNotFound, drive.DriveForbidden, drive.DriveLocked),
        stream=True,
        kind="query",
        public_name="content.pull",
    ),
    Route(
        "POST",
        "{node}/updates",
        "updates_post",
        allow_guest=True,
        errors=(drive.DriveNotFound, drive.DriveForbidden, drive.DriveLocked),
        output=dict[str, int | str],
        stream=True,
        kind="mutation",
        public_name="content.push",
    ),
    Route(
        "PUT",
        "{node}/stage/{stage_id}/{piece_index}",
        "stage_put",
        allow_guest=True,
        errors=(drive.DriveNotFound, drive.DriveForbidden, drive.DriveLocked),
        output=dict[str, int | str],
        stream=True,
        kind="mutation",
        public_name="content.stage",
    ),
    Route(
        "POST",
        "{node}/sessions",
        "sessions_post",
        allow_guest=True,
        errors=(drive.DriveNotFound, drive.DriveForbidden, drive.DriveLocked),
        output=dict[str, int | str],
        stream=True,
        kind="mutation",
        public_name="content.startSession",
    ),
    Route(
        "POST",
        "{node}/suspect",
        "suspect_post",
        allow_guest=True,
        errors=(drive.DriveNotFound, drive.DriveForbidden, drive.DriveLocked),
        output=dict[str, int | str],
        stream=True,
        kind="mutation",
        public_name="content.reportSuspect",
    ),
    Route(
        "POST",
        "{node}/html",
        "html_post",
        allow_guest=True,
        errors=(drive.DriveNotFound, drive.DriveForbidden, drive.DriveLocked),
        output=dict[str, int | str],
        stream=True,
        kind="mutation",
        public_name="content.submitRender",
    ),
    Route(
        "POST",
        "{node}/restore",
        "restore_post",
        allow_guest=True,
        errors=(drive.DriveNotFound, drive.DriveForbidden, drive.DriveLocked),
        output=dict[str, int | str],
        stream=True,
        kind="mutation",
        public_name="content.beginRestore",
    ),
    Route(
        "POST",
        "{node}/restore/cancel",
        "restore_cancel_post",
        allow_guest=True,
        errors=(drive.DriveNotFound, drive.DriveForbidden, drive.DriveLocked),
        output=dict[str, int | str],
        stream=True,
        kind="mutation",
        public_name="content.cancelRestore",
    ),
)

EXPECTED_USER_HEADER = "X-Expected-User"
COLLAB_SID_HEADER = "X-Collab-Sid"
COMPRESS_MIN_BYTES = 256
FAST_COMPRESS_THRESHOLD = 256 * 1024
COMPRESS_LEVEL = 5
FAST_COMPRESS_LEVEL = 1
MAX_REQUEST_BODY_BYTES = stage.PIECE_MAX + stage.HEADER_MAX + stage.LENGTH_PREFIX_BYTES

READS_A_MINUTE = 300
PUSHES_A_MINUTE = 600
WRITES_A_MINUTE = 120
SUSPECTS_A_MINUTE = 60
read_limit = rate_limit(limit=READS_A_MINUTE, seconds=60, ip_based=False, user_based=True)
push_limit = rate_limit(limit=PUSHES_A_MINUTE, seconds=60, ip_based=False, user_based=True)
write_limit = rate_limit(limit=WRITES_A_MINUTE, seconds=60, ip_based=False, user_based=True)
suspect_limit = rate_limit(limit=SUSPECTS_A_MINUTE, seconds=60, ip_based=False, user_based=True)

DRIVE_REFUSALS = (
    (drive.DriveNotFound, 404, "not_found"),
    (drive.DriveForbidden, 403, "forbidden"),
    (drive.DriveLinkExpired, 403, "link_expired"),
    (drive.DriveLocked, 401, "locked"),
)


@frappe.whitelist(allow_guest=True, methods=["GET"])
@read_limit
def document_get(node: str) -> Response:
    """Answer the document as it stands, and whether this user can edit it."""

    def answer() -> bytes | content.Gzipped:
        app = authorize_node(node, drive.READ, frappe.get_request_header(EXPECTED_USER_HEADER))
        can_write = frappe.session.user != "Guest" and can_access(node, drive.EDIT)
        accepts_gzip = frappe.request.accept_encodings["gzip"] > 0
        sid = frappe.get_request_header(COLLAB_SID_HEADER)
        return content.open_document(app, node, can_write=can_write, accepts_gzip=accepts_gzip, sid=sid)

    response = respond_or_refuse(answer)
    response.vary.add("Accept-Encoding")
    return response


@frappe.whitelist(allow_guest=True, methods=["GET"])
@read_limit
def updates_get(node: str, since_rev: str | None = None, q_epoch: str | None = None) -> Response:
    """Answer the rows after `since_rev`."""
    return respond_or_refuse(
        lambda: content.pull_rows(authorized(node, drive.READ), node, since_rev, q_epoch),
        compress=True,
    )


@frappe.whitelist(allow_guest=True, methods=["POST"])
@push_limit
def updates_post(node: str) -> Response:
    """Push the tab's rows, once the user its push names may edit the node."""

    def authorize(expected_user: object) -> str:
        return authorize_node(node, drive.EDIT, expected_user)

    return respond_or_refuse(
        lambda: content.push_rows(node, request_bytes(MAX_REQUEST_BODY_BYTES), authorize)
    )


@frappe.whitelist(allow_guest=True, methods=["PUT"])
@push_limit
def stage_put(node: str, stage_id: str, piece_index: str) -> Response:
    """Stage one piece of a change too big for one push."""
    return respond_or_refuse(
        lambda: content.stage_piece(
            authorized(node, drive.EDIT),
            node,
            stage_id,
            piece_index,
            request_bytes(MAX_REQUEST_BODY_BYTES),
        )
    )


@frappe.whitelist(allow_guest=True, methods=["POST"])
@write_limit
def sessions_post(node: str) -> Response:
    """Start or resume the tab's writing session."""
    return respond_or_refuse(lambda: content.start_session(authorized(node, drive.EDIT), node, json_body()))


@frappe.whitelist(allow_guest=True, methods=["POST"])
@suspect_limit
def suspect_post(node: str) -> Response:
    """Report a row the tab couldn't apply."""

    def report() -> tuple[int, dict]:
        app = authorized(node, drive.READ)
        if frappe.session.user == "Guest":
            return 200, {"verdict": "clean", "judged": 0}
        return content.report_suspect(app, node, json_body())

    return respond_or_refuse(report)


@frappe.whitelist(allow_guest=True, methods=["POST"])
@write_limit
def html_post(node: str) -> Response:
    """Take the tab's render of the document as its readable copy."""
    return respond_or_refuse(lambda: content.submit_render(authorized(node, drive.EDIT), node, json_body()))


@frappe.whitelist(allow_guest=True, methods=["POST"])
@write_limit
def restore_post(node: str) -> Response:
    """Begin restoring the document to a version."""
    return respond_or_refuse(lambda: content.begin_restore(authorized(node, drive.EDIT), node, json_body()))


@frappe.whitelist(allow_guest=True, methods=["POST"])
@write_limit
def restore_cancel_post(node: str) -> Response:
    """Cancel the restore in progress."""
    return respond_or_refuse(lambda: content.cancel_restore(authorized(node, drive.EDIT), node, json_body()))


@frappe.whitelist(allow_guest=True, methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"])
@read_limit
def unknown() -> None:
    """Answer an address no route names as not found."""
    raise frappe.DoesNotExistError(_("That content address does not exist"))


def authorized(node: str, role: int) -> str:
    """Return the node's app, once the tab's sign-in and its access to the node are checked."""
    return authorize_node(node, role, frappe.get_request_header(EXPECTED_USER_HEADER))


def json_body() -> dict:
    """Read the request's JSON object; empty when the body is missing, unreadable or not an object."""
    try:
        body = json.loads(frappe.request.get_data() or b"{}")
    except ValueError:
        return {}

    if not isinstance(body, dict):
        return {}

    return body


def authorize_node(node: str, role: int, expected_user: object) -> str:
    """Check the user, an edit sign-in, then Drive's access, which answers the node's type, and return its app."""
    require_expected_user(expected_user)
    if role == drive.EDIT and frappe.session.user == "Guest":
        raise content.Refusal(401, "signed_out")

    spec = editors.for_type(check_drive_access(node, role))
    if spec is None:
        raise content.Refusal(404, "not_found")

    return spec.app


def refusal_for(error: drive.DriveError) -> content.Refusal | None:
    """Return the refusal a tab gets for Drive's `error`, or None when it has none."""
    for kind, status, reason in DRIVE_REFUSALS:
        if isinstance(error, kind):
            return content.Refusal(status, reason)

    return None


def check_drive_access(node: str, role: int) -> str | None:
    """Refuse the request unless Drive lets this user take `role` on the node; answer its content doctype."""
    try:
        return drive.check(node, role)
    except drive.DriveError as error:
        refusal = refusal_for(error)
        if refusal is None:
            raise

        raise refusal from None


def can_access(node: str, role: int) -> bool:
    """Whether Drive lets this user take `role` on the node."""
    try:
        check_drive_access(node, role)
    except (content.Refusal, drive.DriveError):
        return False

    return True


def require_expected_user(expected_user: object) -> None:
    """Refuse a tab whose user isn't the one signed in: signed out, or changed."""
    if expected_user == frappe.session.user:
        return

    if frappe.session.user == "Guest":
        raise content.Refusal(401, "signed_out")

    raise content.Refusal(409, "user_changed")


def request_bytes(max_bytes: int) -> bytes:
    """Read the request body, inflating gzip with strict EOF and byte bounds when `Content-Encoding: gzip`."""
    raw = frappe.request.get_data()
    encoding = (frappe.get_request_header("Content-Encoding") or "").strip().lower()
    if not encoding or encoding == "identity":
        return raw

    if encoding != "gzip":
        raise content.Refusal(415, "unsupported_encoding")

    decompressor = zlib.decompressobj(wbits=16 + zlib.MAX_WBITS)
    try:
        data = decompressor.decompress(raw, max_bytes + 1)
    except zlib.error:
        raise content.Refusal(400, "malformed") from None

    if len(data) > max_bytes or decompressor.unconsumed_tail:
        raise content.Refusal(413, "too_large")

    if not decompressor.eof or decompressor.unused_data:
        raise content.Refusal(400, "malformed")

    return data


def binary_response(reply: bytes) -> Response:
    """Return a binary collab frame, gzip-compressed when the caller accepts gzip and it shrinks."""
    headers = {"Vary": "Accept-Encoding"}
    body = reply
    if len(reply) >= COMPRESS_MIN_BYTES and frappe.request.accept_encodings["gzip"] > 0:
        level = FAST_COMPRESS_LEVEL if len(reply) > FAST_COMPRESS_THRESHOLD else COMPRESS_LEVEL
        compressed = gzip.compress(reply, compresslevel=level)
        if len(compressed) < len(reply):
            body = compressed
            headers["Content-Encoding"] = "gzip"

    return Response(body, status=200, mimetype="application/octet-stream", headers=headers)


def respond_or_refuse(
    answer: Callable[[], bytes | content.Gzipped | tuple[int, dict]], *, compress: bool = False
) -> Response:
    """`answer`'s frame, or its status and JSON body, as the response; a refusal as its own."""
    try:
        reply = answer()
    except content.Refusal as refusal:
        return json_response(refusal.status, refusal.body)

    if isinstance(reply, content.Gzipped):
        response = Response(reply.body, status=200, mimetype="application/octet-stream")
        response.content_encoding = "gzip"
        return response

    if isinstance(reply, bytes):
        if compress:
            return binary_response(reply)
        return Response(reply, status=200, mimetype="application/octet-stream")

    status, body = reply
    return json_response(status, body)


def json_response(status: int, body: dict) -> Response:
    """Answer `body` as JSON with `status`."""
    text = json.dumps(body)
    return Response(text, status=status, mimetype="application/json")
