"""The zip writer behind Drive downloads: members in, one private File Blob out."""

import io
import re
import tempfile
import zipfile
from contextlib import closing
from typing import IO
from urllib.parse import urlparse

import frappe
from frappe import _
from frappe.storage.blob import put_blob
from frappe.storage.driver import get_driver
from frappe.utils import get_url

from suite.drive._core import content
from suite.drive._core.errors import DriveConflict
from suite.drive._core.nodes import node_url
from suite.drive._core.principals import Principals

MAX_DOWNLOAD_BYTES = 4 * 1024 * 1024 * 1024


def write_zip(principals: Principals, members: list[frappe._dict]) -> tuple[str, int]:
    """Write the members into one stored zip and return its private File Blob and size.

    Members come each ancestor before its descendants. A member whose folder is
    not in the zip sits at its top. A document goes in as its app's default
    export. It goes in as an Internet shortcut that opens it when its app has
    no default export, or when that export is refused as a conflict, such as a
    readable copy that is not ready. A zip over `MAX_DOWNLOAD_BYTES` is refused.
    """
    declared = sum(int(row.size or 0) for row in members if row.kind == "file")
    if declared > MAX_DOWNLOAD_BYTES:
        raise _too_large()
    blobs = _file_blobs(members)
    paths: dict[str, str] = {}
    taken: set[str] = set()
    written = 0
    with tempfile.SpooledTemporaryFile(max_size=16 * 1024 * 1024, mode="w+b") as target:
        with zipfile.ZipFile(target, "w", zipfile.ZIP_STORED, allowZip64=True) as archive:
            for row in members:
                parent = paths.get(row.parent_node)
                folder = f"{parent}/" if parent else ""
                if row.kind == "folder":
                    paths[row.name] = _free(folder + segment(row.title), taken)
                    archive.writestr(paths[row.name] + "/", b"")
                elif row.kind == "file":
                    path = _free(folder + segment(row.title), taken)
                    written = _write(archive, path, _file_stream(row, blobs), written)
                elif row.kind == "document":
                    stream, filename = _document(principals, row)
                    written = _write(archive, _free(folder + segment(filename), taken), stream, written)
                elif row.kind == "link":
                    written = _write(
                        archive,
                        _free(f"{folder}{segment(row.title)}.url", taken),
                        _shortcut(row.url),
                        written,
                    )
        size = target.tell()
        target.seek(0)
        blob = put_blob(target, is_private=True, filename="download.zip")
    return blob.name, size


def _document(principals: Principals, row: frappe._dict) -> tuple[IO[bytes] | content.GuardedStream, str]:
    """A document's default export and file name, or a shortcut to it when there is none."""
    if content.spec_for(row.content_doctype).default_export is not None:
        try:
            stream, _mime, filename = content.export_document(principals, row.name)
        except DriveConflict:
            pass
        else:
            return stream, filename
    return _shortcut(get_url(node_url(row.name, kind=row.kind))), f"{row.title}.url"


def _shortcut(url: str | None) -> IO[bytes]:
    cleaned = (url or "").replace("\r", "").replace("\n", "").strip()
    try:
        parsed = urlparse(cleaned)
        safe_url = cleaned if parsed.scheme.lower() in ("http", "https") and parsed.hostname else ""
    except ValueError:
        safe_url = ""
    return io.BytesIO(f"[InternetShortcut]\nURL={safe_url}\n".encode())


def _file_blobs(members: list[frappe._dict]) -> dict[str, frappe._dict]:
    names = tuple({row.blob for row in members if row.kind == "file" and row.blob})
    if not names:
        return {}
    found = frappe.get_all(
        "File Blob",
        filters={"name": ["in", names]},
        fields=["name", "key", "driver", "is_private", "status"],
    )
    return {blob.name: blob for blob in found}


def _file_stream(row: frappe._dict, blobs: dict[str, frappe._dict]) -> IO[bytes]:
    if not row.blob and int(row.size or 0) == 0:
        return io.BytesIO()
    blob = blobs.get(row.blob)
    if not blob or blob.status != "Ready" or not blob.is_private:
        raise DriveConflict(_("The bytes of {0} are unavailable").format(row.title))
    return get_driver(blob.driver).read(blob.key, is_private=True)


def _write(
    archive: zipfile.ZipFile, path: str, stream: IO[bytes] | content.GuardedStream, written: int
) -> int:
    with closing(stream), archive.open(path, "w", force_zip64=True) as destination:
        while block := stream.read(1024 * 1024):
            written += len(block)
            if written > MAX_DOWNLOAD_BYTES:
                raise _too_large()
            destination.write(block)
    return written


def _too_large() -> DriveConflict:
    """The refusal for a download over the cap. It names the cap, so the user knows what fits."""
    limit = f"{MAX_DOWNLOAD_BYTES // (1024 * 1024 * 1024)} GB"
    return DriveConflict(
        _(
            "This download is larger than {0}, the most Drive can put in one zip. Download fewer items at a time."
        ).format(limit)
    )


def _free(path: str, taken: set[str]) -> str:
    """Return `path`, or `name (2).ext` and so on when the zip already holds it."""
    head, slash, name = path.rpartition("/")
    stem, dot, extension = name.rpartition(".") if "." in name.lstrip(".") else (name, "", "")
    candidate, number = path, 1
    while candidate.casefold() in taken:
        number += 1
        candidate = f"{head}{slash}{stem} ({number}){dot}{extension}"
    taken.add(candidate.casefold())
    return candidate


def segment(title: str) -> str:
    """A title as one safe zip path segment."""
    cleaned = re.sub(r"[\\/\x00-\x1f\x7f]", "_", (title or "download").strip())
    return "download" if cleaned in ("", ".", "..") else cleaned
