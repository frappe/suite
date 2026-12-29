import mimetypes
import os

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit
from frappe.storage.serve import find_blob, stream_blob
from frappe.storage.url import PRIVATE_PREFIX, PUBLIC_PREFIX
from frappe.utils import get_files_path
from werkzeug.exceptions import Forbidden, NotFound
from werkzeug.utils import send_file
from werkzeug.wrappers import Response

from suite import drive

MEDIA_TYPES = ("image/", "video/", "audio/")


def _media_path_parts(src: str) -> tuple[bool, list[str]]:
    """Split a stored media URL into its privacy and path segments, refusing anything else."""
    if src.startswith(PRIVATE_PREFIX):
        is_private, rest = True, src[len(PRIVATE_PREFIX) :]
    elif src.startswith(PUBLIC_PREFIX):
        is_private, rest = False, src[len(PUBLIC_PREFIX) :]
    else:
        raise NotFound

    parts = rest.split("/")
    if any(part in ("", ".", "..") for part in parts):
        raise NotFound
    return is_private, parts


def get_file_metadata(src: str) -> tuple[str, str]:
    """
    Returns the file path and MIME type.
    """
    try:
        is_private, parts = _media_path_parts(src)
    except NotFound:
        raise NotFound from None

    root = os.path.realpath(get_files_path(is_private=is_private))
    file_path = os.path.realpath(os.path.join(root, *parts))
    if not file_path.startswith(root + os.sep) or not os.path.isfile(file_path):
        raise NotFound

    return file_path, mimetypes.guess_type(file_path)[0] or "application/octet-stream"


def get_media_response(src: str) -> Response:
    """Streams the file, honouring the Range header (206 / 416) as a browser expects.

    A type that could run script on the site's origin, such as HTML or SVG, is sent as a download.
    An `<img>` still draws an SVG sent that way."""
    if not isinstance(src, str):
        raise NotFound
    try:
        _media_path_parts(src)
    except NotFound:
        raise NotFound from None

    if blob := find_blob(src, is_private=src.startswith(PRIVATE_PREFIX)):
        response = stream_blob(*blob)
    else:
        file_path, mimetype = get_file_metadata(src)
        response = send_file(
            file_path,
            environ=frappe.local.request.environ,
            conditional=True,
            mimetype=mimetype,
            as_attachment=mimetype == "image/svg+xml" or not mimetype.startswith(MEDIA_TYPES),
        )
    response.headers["Accept-Ranges"] = "bytes"
    response.headers["X-Content-Type-Options"] = "nosniff"
    return response


def get_reference_presentations(name: str) -> set[str]:
    """Presentations a composite shows; its media is attached to those, not to it."""
    return set(
        frappe.get_all(
            "Reference Presentation",
            filters={"parent": name, "parenttype": "Presentation"},
            pluck="presentation",
            order_by=None,
        )
    )


def get_attached_presentations(src: str, names: set[str]) -> set[str]:
    """Which of `names` hold `src`, deduped: one url collects a File row per upload."""
    if not names:
        return set()

    rows = _files_at_exact_url(
        [src],
        ["attached_to_name", "file_type"],
        attached_to_doctype="Presentation",
        attached_to_name=("in", list(names)),
    )
    return {row.attached_to_name for row in rows if row.file_type != "Link"}


def is_template_media(src: str) -> bool:
    """Whether the caller can read a legacy template that holds `src`.

    A deck built before Drive kept the template's file urls instead of holding
    its own File rows. The template still decides who may see those bytes, so
    another readable deck never unlocks a template the caller cannot read.
    """
    rows = _files_at_exact_url([src], ["attached_to_name", "file_type"], attached_to_doctype="Presentation")
    holders = {row.attached_to_name for row in rows if row.file_type != "Link"}
    if not holders:
        return False

    templates = frappe.get_all(
        "Presentation",
        filters={"name": ("in", list(holders)), "is_template": 1},
        pluck="name",
        order_by=None,
    )
    for name in templates:
        try:
            if frappe.has_permission("Presentation", "read", name):
                return True
        except drive.DriveError:
            continue
    return False


def validate_media_file(src: str, presentation: str | None = None) -> None:
    if not isinstance(src, str):
        raise NotFound
    try:
        _media_path_parts(src)
    except NotFound:
        raise Forbidden(_("You don't have permission to access this file")) from None

    if presentation:
        shown = {presentation} | get_reference_presentations(presentation)
        for name in get_attached_presentations(src, shown):
            if frappe.has_permission("Presentation", "read", name):
                return

        if frappe.has_permission("Presentation", "read", presentation) and is_template_media(src):
            return

    if frappe.session.user != "Guest" and not _files_at_exact_url([src], ["name"]):
        raise NotFound

    raise Forbidden(_("You don't have permission to access this file"))


@frappe.whitelist(allow_guest=True, methods=["GET"])
@rate_limit(limit=300, seconds=60, user_based=True)
def get_media_file(src: str, public: str | None = None, presentation: str | None = None) -> Response:
    """
    Fetches permitted video file and returns a response.

    `presentation` is the presentation the media is being viewed in, and is required:
    a file url on its own does not identify who may see it.

    `public` is deprecated and ignored; access is determined server-side.
    """
    validate_media_file(src, presentation)

    return get_media_response(src)


def _files_at_exact_url(urls, fields: list[str], **filters) -> list[frappe._dict]:
    rows = frappe.get_all(
        "File",
        filters={"file_url": ("in", list(urls)), **filters},
        fields=["file_url", *fields],
        order_by=None,
    )
    return [row for row in rows if row.file_url in urls]
