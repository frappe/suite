"""Pictures and videos a deck shows, stored as Drive media nodes below the deck (§10.7).

The body names each one by its node id, so Drive signs its URL for anyone who
can read the deck, a link holder included (§6.8). `suite/slides/api/file.py`
still serves the media older decks name by `/private/files/` URL.
"""

import codecs
import re
from io import BytesIO
from typing import IO

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit
from frappe.storage.blob import SNIFF_BYTES, sniff_mime
from PIL import Image, ImageOps
from werkzeug.datastructures import FileStorage

from suite import drive
from suite.slides import drive as slides_drive

MEDIA_TYPES = ("image/", "video/")
WEBP_SOURCE_TYPES = ("image/png", "image/jpeg")
WEBP_SOURCE_FORMATS = ("PNG", "JPEG", "MPO")
WEBP_SOURCE_MODES = ("1", "L", "LA", "P", "RGB", "RGBA")
MAX_WEBP_SOURCE_PIXELS = 64_000_000
JPEG_START_OF_SCAN = 0xDA
JPEG_END_OF_IMAGE = b"\xff\xd9"
SVG = "image/svg+xml"
DOCTYPE = b"<!doctype"
SVG_PROLOGUE = {b"<?xml": b"?>", b"<!--": b"-->", DOCTYPE: b">"}
SVG_ROOT = re.compile(rb"<svg[\s/>]", re.I)
SPACE = re.compile(rb"\s*")
UPLOADS_A_MINUTE = 300
upload_limit = rate_limit(limit=UPLOADS_A_MINUTE, seconds=60, ip_based=False, user_based=True)


@frappe.whitelist(methods=["POST"])
@upload_limit
def add(docname: str, file: str | None = None) -> dict:
    """Store one uploaded file below the deck `docname` and answer its node id.

    Drive's UPLOAD check on the deck node is the only authorization. The
    answer's `file_url` carries the node id because that is the field the
    editor's uploader reads; the body stores it as the element's `src`.
    `file` names a private File the caller uploaded first, in place of a
    request body.
    """
    node = slides_drive.node_of(docname)
    if file:
        with drive.taken_file(file, into=node) as upload:
            return store_media(node, upload)

    return store_media(node, frappe.request.files.get("file"))


def store_media(node: str, upload: FileStorage | None) -> dict:
    """Store one picture or video below the deck `node`; a still PNG or JPEG as WebP."""
    if not upload or not upload.filename:
        frappe.throw(_("Choose a file to upload"), frappe.ValidationError)

    sniffed = media_type(upload)
    if not (upload.mimetype.startswith(MEDIA_TYPES) and sniffed.startswith(MEDIA_TYPES)):
        frappe.throw(_("A slide can show only pictures and videos"), frappe.ValidationError)
    file_name, stream = upload.filename, upload.stream
    if sniffed in WEBP_SOURCE_TYPES:
        file_name, stream = as_webp(file_name, stream)
    media = drive.store_file(node, file_name, stream)
    return {"file_url": media, "file_name": file_name}


def media_type(upload: FileStorage) -> str:
    """Answer the type of the upload's bytes, an SVG Frappe's sniff misses after a BOM or prologue included."""
    sniffed = sniff_mime(upload.stream)
    named_svg = upload.mimetype == SVG and upload.filename.lower().endswith(".svg")
    if sniffed != "application/octet-stream" or not named_svg:
        return sniffed

    head = upload.stream.read(SNIFF_BYTES).removeprefix(codecs.BOM_UTF8)
    upload.stream.seek(0)
    return SVG if is_svg(head) else sniffed


def is_svg(head: bytes) -> bool:
    """Answer whether `head` reaches an SVG's root past whitespace, an XML declaration, comments and a DOCTYPE."""
    at: int | None = 0
    while at is not None:
        at = SPACE.match(head, at).end()
        if SVG_ROOT.match(head, at):
            return True

        at = past_prologue(head, at)

    return False


def past_prologue(head: bytes, at: int) -> int | None:
    """Answer where the prologue piece starting at `at` ends; None when none starts there or it never ends."""
    for start, end in SVG_PROLOGUE.items():
        if head[at : at + len(start)].lower() != start:
            continue

        found = head.find(end, at + len(start))
        subset = head.find(b"[", at, found)
        if start == DOCTYPE and found >= 0 and subset >= 0:
            end = b"]>"
            found = head.find(end, subset)

        if found < 0:
            return None

        return found + len(end)

    return None


def as_webp(file_name: str, stream: IO[bytes]) -> tuple[str, IO[bytes]]:
    """Re-encode a still PNG or JPEG as WebP, upright. Anything else is kept as uploaded."""
    original = stream.read()
    try:
        webp = _encode_webp(original)
    except Exception:
        webp = None
    if webp is None:
        return file_name, BytesIO(original)
    return f"{file_name.rsplit('.', 1)[0]}.webp", BytesIO(webp)


def _encode_webp(picture: bytes) -> bytes | None:
    """Answer `picture` as WebP, or None when it should stay as uploaded."""
    with Image.open(BytesIO(picture)) as image:
        width, height = image.size
        animated = getattr(image, "is_animated", False) and image.format != "MPO"
        if (
            image.format not in WEBP_SOURCE_FORMATS
            or animated
            or image.mode not in WEBP_SOURCE_MODES
            or (image.mode == "RGB" and "transparency" in image.info)
            or width * height > MAX_WEBP_SOURCE_PIXELS
            or not _is_whole(picture, image.format)
        ):
            return None
        output = BytesIO()
        ImageOps.exif_transpose(image).save(output, format="WEBP", icc_profile=image.info.get("icc_profile"))
    return output.getvalue()


def _is_whole(picture: bytes, image_format: str) -> bool:
    """Answer whether the file is complete, so a decode has no missing pixels to fill in.

    `frappe.utils.image` turns on Pillow's process-wide `LOAD_TRUNCATED_IMAGES`, and
    then a decode pads damage instead of raising. Workers are threaded, so turning
    it off around a decode would race with other requests. This looks at the file
    itself, which gives the same answer whatever the flag says.
    """
    if image_format != "PNG":
        return _jpeg_has_an_end(picture)
    with Image.open(BytesIO(picture)) as image:
        image.verify()
    return True


def _jpeg_has_an_end(picture: bytes) -> bool:
    """Skip the header segments, which can hold a whole thumbnail, then look for the end marker."""
    position = 2
    while position + 4 <= len(picture) and picture[position] == 0xFF:
        if picture[position + 1] == JPEG_START_OF_SCAN:
            return JPEG_END_OF_IMAGE in picture[position:]
        position += 2 + int.from_bytes(picture[position + 2 : position + 4])
    return False
