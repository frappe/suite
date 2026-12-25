import gzip
import os
import tarfile
import zipfile
from collections.abc import Iterable, Iterator
from pathlib import PurePosixPath
from typing import BinaryIO

import frappe
from frappe import _
from frappe.core.doctype.file.utils import find_file_by_url

MAX_ARCHIVE_ENTRIES = 100_000
MAX_UNPACK_RATIO = 100
UNPACKED_SIZE_FLOOR = 100 * 1024 * 1024
MAX_TAR_HEADER_BYTES = 256 * 1024 * 1024
MAX_TAR_LONG_HEADER_BYTES = 1024 * 1024
MAX_TAR_MEMBER_HEADER_BYTES = 64 * 1024
MAX_TAR_HEADER_RECORDS = 1_000_000


def require_readable_file(file_url: str) -> None:
    """Refuse a file URL the session user cannot read, answering the same when no such file exists."""

    if not find_file_by_url(file_url):
        frappe.throw(_("You do not have permission to read this file."), frappe.PermissionError)


def extract_compressed_file(file_path: str, destination: str) -> None:
    """Extract a .zip, .tar.gz, or .tgz archive safely."""

    if not os.path.exists(file_path):
        frappe.throw(_("File not found: {0}").format(file_path))

    if not os.path.exists(destination):
        os.makedirs(destination, exist_ok=True)

    max_unpacked_size = max(UNPACKED_SIZE_FLOOR, MAX_UNPACK_RATIO * os.path.getsize(file_path))
    if file_path.endswith(".zip"):
        with zipfile.ZipFile(file_path, "r") as archive:
            infolist = archive.infolist()
            members = ((member.filename, member.file_size) for member in infolist)
            check_archive_members(members, destination, max_unpacked_size)
            archive.extractall(destination, members=infolist)

    elif file_path.endswith((".tar.gz", ".tgz")):
        with (
            gzip.open(file_path) as stream,
            tarfile.open(fileobj=TarHeaderReader(stream), mode="r:") as archive,
        ):
            check_archive_members(read_tar_members(archive), destination, max_unpacked_size)

        with tarfile.open(file_path, "r:gz") as archive:
            archive.extractall(destination)

    else:
        frappe.throw(_("Unsupported file format: {0}").format(file_path))


class TarHeaderReader:
    """Read a tar stream while listing its members, which reads only headers, within the header budgets."""

    def __init__(self, stream: BinaryIO) -> None:
        self.stream = stream
        self.header_bytes = 0
        self.long_header_bytes = 0
        self.member_header_bytes = 0

    def read(self, size: int) -> bytes:
        """Read ``size`` bytes, refusing the archive before a read that passes a header budget."""

        self.header_bytes += size
        self.member_header_bytes += size
        if size > tarfile.BLOCKSIZE:
            self.long_header_bytes += size

        if (
            self.header_bytes > MAX_TAR_HEADER_BYTES
            or self.long_header_bytes > MAX_TAR_LONG_HEADER_BYTES
            or self.member_header_bytes > MAX_TAR_MEMBER_HEADER_BYTES
        ):
            frappe.throw(_("The archive is too large once unpacked."))

        return self.stream.read(size)

    def seek(self, offset: int, whence: int = os.SEEK_SET) -> int:
        """Move within the stream without counting against the budgets."""

        return self.stream.seek(offset, whence)

    def tell(self) -> int:
        """Return the stream position."""

        return self.stream.tell()


def read_tar_members(archive: tarfile.TarFile) -> Iterator[tuple[str, int]]:
    """Yield each tar member's name and size, refusing anything but a plain file, folder or hard link to an earlier file."""

    file_sizes: dict[str, int] = {}
    header_records = 0
    for member in archive:
        header_records += len(member.pax_headers)
        if header_records > MAX_TAR_HEADER_RECORDS:
            frappe.throw(_("The archive is too large once unpacked."))

        if member.islnk() and os.path.normpath(member.linkname) in file_sizes:
            size = file_sizes[os.path.normpath(member.linkname)]
        elif (member.isreg() or member.isdir()) and not member.issparse() and member.size >= 0:
            size = member.size
        else:
            frappe.throw(_("The archive has an unsupported entry: {0}").format(member.name))

        if not member.isdir():
            file_sizes[os.path.normpath(member.name)] = size

        archive.fileobj.member_header_bytes = 0
        yield member.name, size


def check_archive_members(
    members: Iterable[tuple[str, int]], destination: str, max_unpacked_size: int
) -> None:
    """Refuse a member outside destination, too many files and folders, or too large a total."""

    base_path = os.path.abspath(destination)
    entries = 0
    unpacked_size = 0
    for name, size in members:
        target_path = os.path.abspath(os.path.join(destination, name))
        if os.path.commonpath([base_path]) != os.path.commonpath([base_path, target_path]):
            frappe.throw(_("Unsafe file path detected: {0}").format(name))

        entries += len(PurePosixPath(name).parts) or 1
        if entries > MAX_ARCHIVE_ENTRIES:
            frappe.throw(_("The archive has too many files or folders."))

        unpacked_size += size
        if unpacked_size > max_unpacked_size:
            frappe.throw(_("The archive is too large once unpacked."))


def compress_directory(source_dir: str, output_path: str) -> None:
    """Compress a directory into .zip, .tgz, or .tar.gz format based on output file extension."""

    if output_path.endswith(".zip"):
        with zipfile.ZipFile(output_path, "w", compression=zipfile.ZIP_DEFLATED) as zip_file:
            for root, _dirs, files in os.walk(source_dir):
                for file in files:
                    file_path = os.path.join(root, file)
                    relative_path = os.path.relpath(file_path, source_dir)
                    zip_file.write(file_path, relative_path)

    elif output_path.endswith(".tgz") or output_path.endswith(".tar.gz"):
        with tarfile.open(output_path, "w:gz") as tar_file:
            tar_file.add(source_dir, arcname=".")

    else:
        frappe.throw(_("Unsupported output file format. Supported formats are .zip, .tgz, and .tar.gz."))
