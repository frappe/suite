"""Safe extraction of an uploaded archive into an import's own directory.

An upload is somebody else's bytes. Only plain files and folders come out of it, and never more
of them, nor more bytes, than the limits here allow. What the archive says about itself is
bounded before it is read: the headers of a tar, and the central directory of a zip.
"""

import errno
import gzip
import math
import os
import shutil
import stat
import tarfile
import time
import zipfile
import zlib
from collections import deque
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from pathlib import PurePosixPath
from typing import IO, BinaryIO

MAX_ENTRIES = 500_000
MAX_BYTES = 10 * 1024**3
HEADER_BYTES_PER_ENTRY = 2 * 1024
MAX_MEMBER_HEADER_BYTES = 64 * 1024
MAX_GLOBAL_HEADERS = 16
MAX_GLOBAL_HEADER_BYTES = 4 * 1024
MAX_ZIP_DIRECTORY_BYTES = 16 * 1024**2
MAX_NAME_BYTES = 255
MAX_PATH_BYTES = 1024
MAX_DEPTH = 64
MAX_PADDING_BYTES = 1024**2
FREE_DISK_MARGIN = 2 * 1024**3
FREE_FILES_MARGIN = 100_000
EXTRACTION_FACTOR = 4
CHUNK = 1024 * 1024
WATCH_EVERY = 5
EXTRACTED = "files"
UNREADABLE = (
    zipfile.BadZipFile,
    tarfile.TarError,
    gzip.BadGzipFile,
    zlib.error,
    EOFError,
    RuntimeError,
    NotImplementedError,
    FileExistsError,
    IsADirectoryError,
    NotADirectoryError,
)
FULL = (errno.ENOSPC, errno.EDQUOT)
UNWRITABLE = (errno.ENAMETOOLONG, errno.EMLINK, errno.EILSEQ, errno.EFBIG)
WINDOWS = 0


@dataclass(frozen=True)
class HardLink:
    """A tar member that is another name for a file the archive held before it, as tar stores a
    Maildir whose copies are hard links."""

    target: str


Entry = tuple[str, IO[bytes] | HardLink | None]


class UploadRefusedError(Exception):
    """The upload is not an archive Suite will extract. Trying it again ends the same way."""


class NoRoomError(Exception):
    """The disk has too little free space for this. Trying again later may succeed."""


def has_room(path: str, needed: int) -> bool:
    """Whether ``needed`` more bytes, and a file, fit on the disk holding ``path`` and still leave
    the margin the site needs to keep running."""

    return shutil.disk_usage(path).free - needed >= FREE_DISK_MARGIN and get_files_room(path) >= 1


def get_files_room(path: str) -> float:
    """How many more files and folders the disk holding ``path`` can make past its margin: no
    limit on a file system that does not count them."""

    usage = os.statvfs(path)
    return usage.f_favail - FREE_FILES_MARGIN if usage.f_files else math.inf


def extract(
    upload: str,
    directory: str,
    *,
    watch: Callable[[], None] | None = None,
    deadline: float = math.inf,
) -> str:
    """Extracts ``upload`` under ``directory`` and answers where its files are.

    A tree that was extracted in full is used as it is, so an import that is tried again does
    not extract twice; one that was cut short is extracted afresh. ``watch`` is called every few
    seconds for as long as the extraction runs, and stops it by raising. Raises ``TimeoutError``
    once ``time.monotonic()`` passes ``deadline``.

    Refuses to start when the extracted files, and the archive Vandelay builds from them, may not
    fit on the disk: an archive is taken to grow to ``EXTRACTION_FACTOR`` times its size in all.
    An archive that extracts to more than half the room left, which the archive needs the other
    half of, stops with ``NoRoomError``. Whatever stops an extraction, what it wrote is deleted.
    """

    tree = os.path.join(directory, EXTRACTED)
    if os.path.isdir(tree):
        return tree
    partial = f"{tree}.partial"
    shutil.rmtree(partial, ignore_errors=True)
    if not has_room(directory, os.path.getsize(upload) * EXTRACTION_FACTOR):
        raise NoRoomError("the disk has too little free space to extract the upload")
    os.makedirs(partial)
    try:
        unpack(upload, partial, Limits(partial, watch, deadline))
    except BaseException:
        shutil.rmtree(partial, ignore_errors=True)
        raise
    os.rename(partial, tree)
    return tree


def unpack(upload: str, tree: str, limits: Limits) -> None:
    """Writes what ``upload`` holds under ``tree``. A fault of the archive's own, including one
    the file system finds in it, is ``UploadRefusedError``; a full disk is ``NoRoomError``."""

    try:
        if upload.lower().endswith(".zip"):
            with open_zip(upload) as archive:
                keep(read_zip(archive), tree, limits)
        else:
            with gzip.open(upload) as stream:
                budget = HeaderBudget(stream)
                with tarfile.open(fileobj=budget, mode="r:") as archive:
                    keep(read_tar(archive, budget), tree, limits)
                budget.require_end()
    except UNREADABLE as error:
        raise UploadRefusedError(f"the upload could not be read as an archive: {error}") from error
    except OSError as error:
        if error.errno in FULL:
            raise NoRoomError(f"the disk filled up while extracting the upload: {error}") from error
        if error.errno in UNWRITABLE:
            raise UploadRefusedError(f"the upload holds what no file system keeps: {error}") from error
        raise


def open_zip(upload: str) -> zipfile.ZipFile:
    """The zip at ``upload``, refused when its central directory is larger than Suite reads:
    opening a zip reads all of it into memory."""

    with open(upload, "rb") as file:
        end = zipfile._EndRecData(file)
    if not end:
        raise zipfile.BadZipFile("no end of central directory")
    if end[zipfile._ECD_ENTRIES_TOTAL] > MAX_ENTRIES:
        raise UploadRefusedError(f"the upload holds more than {MAX_ENTRIES} files")
    if end[zipfile._ECD_SIZE] > MAX_ZIP_DIRECTORY_BYTES:
        raise UploadRefusedError("the upload's list of files is larger than Suite reads")
    return zipfile.ZipFile(upload)


class HeaderBudget:
    """The stream of a tar, read with a cap on what its headers take.

    A header names its member, and a long name or extended header can be as long as its author
    likes: tarfile reads one whole into memory. Reads made while ``counting`` are headers; the
    content of a member is read with counting off. All the headers together may take
    ``HEADER_BYTES_PER_ENTRY`` for each entry Suite extracts: a long name or a pax header costs a
    member about 1.5 KiB.
    """

    def __init__(self, stream: BinaryIO) -> None:
        self.stream = stream
        self.counting = True
        self.total = 0
        self.member = 0
        self.last = b""

    def read(self, size: int = -1) -> bytes:
        if not self.counting:
            return self.stream.read(size)
        self.total += size
        self.member += size
        too_long = self.member > MAX_MEMBER_HEADER_BYTES or self.total > MAX_ENTRIES * HEADER_BYTES_PER_ENTRY
        if size < 0 or too_long:
            raise UploadRefusedError("the upload has a header longer than Suite reads")
        self.last = self.stream.read(size)
        return self.last

    def require_end(self) -> None:
        """Refuses an archive whose members stopped anywhere but at its end marker, or that holds
        more than padding after it. tarfile ends quietly at a damaged header, and reading on to
        the end of the stream has gzip check what it decompressed."""

        self.counting = False
        rest = self.last + self.stream.read(MAX_PADDING_BYTES + 1)
        if len(rest) > MAX_PADDING_BYTES or rest.strip(b"\0"):
            raise UploadRefusedError("the upload is damaged or holds more after its end")

    def seek(self, offset: int, whence: int = os.SEEK_SET) -> int:
        return self.stream.seek(offset, whence)

    def tell(self) -> int:
        return self.stream.tell()


def read_zip(archive: zipfile.ZipFile) -> Iterator[Entry]:
    """Each member of ``archive`` in turn. A zip made on Windows, as PowerShell's
    ``Compress-Archive`` makes one, may separate folders with ``\\``."""

    for member in archive.infolist():
        kind = stat.S_IFMT(member.external_attr >> 16)
        name = member.filename
        if member.create_system == WINDOWS:
            name = name.replace("\\", "/")
        if name.endswith("/"):
            yield name, None
        elif kind in (0, stat.S_IFREG):
            with archive.open(member) as content:
                yield name, content
        else:
            raise UploadRefusedError(f"{member.filename!r} is a link or a special file")


def read_tar(archive: tarfile.TarFile, budget: HeaderBudget) -> Iterator[Entry]:
    """Each member of ``archive`` in turn. tarfile keeps every member it has read, so they are
    let go as they are read.

    tarfile merges every global extended header into one set and applies all of it to each
    member after, so that set is held to a few short entries.
    """

    while (member := archive.next()) is not None:
        archive.members.clear()
        budget.member = 0
        globals_size = sum(len(key) + len(value) for key, value in archive.pax_headers.items())
        if len(archive.pax_headers) > MAX_GLOBAL_HEADERS or globals_size > MAX_GLOBAL_HEADER_BYTES:
            raise UploadRefusedError("the upload has more global headers than Suite reads")
        if member.isdir():
            yield member.name, None
        elif member.isfile() and not member.issparse():
            budget.counting = False
            yield member.name, archive.extractfile(member)
            budget.counting = True
        elif member.islnk():
            yield member.name, HardLink(member.linkname)
        else:
            raise UploadRefusedError(f"{member.name!r} is a link or a special file")


class Limits:
    """What an extraction may still write, and until when.

    It makes no more than ``MAX_ENTRIES`` files and folders and writes no more than ``MAX_BYTES``,
    nor more than half the room the disk has past its margin: as the disk stood when it began,
    and again every few seconds, as other work fills it too.
    """

    def __init__(self, tree: str, watch: Callable[[], None] | None, deadline: float) -> None:
        self.tree = tree
        self.watch = watch
        self.deadline = deadline
        self.room = (shutil.disk_usage(tree).free - FREE_DISK_MARGIN) // 2
        self.files_room = get_files_room(tree) // 2
        self.written = 0
        self.made = 0
        self.watched = time.monotonic()

    def take(self, size: int) -> None:
        """Counts ``size`` more bytes about to be written."""

        self.written += size
        if self.written > MAX_BYTES:
            raise UploadRefusedError(f"the upload extracts to more than {MAX_BYTES} bytes")
        if self.written > self.room:
            raise NoRoomError("the disk has too little free space to extract the upload")

    def make(self, count: int) -> None:
        """Counts ``count`` more files or folders about to be made."""

        self.made += count
        if self.made > MAX_ENTRIES:
            raise UploadRefusedError(f"the upload holds more than {MAX_ENTRIES} files and folders")
        if self.made > self.files_room:
            raise NoRoomError("the disk can make too few more files to extract the upload")

    def tick(self) -> None:
        """Called for each entry and each chunk written: stops at the deadline, and hands over to
        ``watch`` and looks at the disk again every few seconds."""

        if time.monotonic() >= self.deadline:
            raise TimeoutError("the import ran out of time while extracting the upload")
        if time.monotonic() - self.watched < WATCH_EVERY:
            return
        if self.watch:
            self.watch()
        if not has_room(self.tree, 0):
            raise NoRoomError("the disk has too little free space to extract the upload")
        self.watched = time.monotonic()


def keep(entries: Iterator[Entry], tree: str, limits: Limits) -> None:
    """Writes each entry under ``tree``, stopping at the first that is unsafe or one too many.

    A hard link is written as a copy of the file it names, which must be one already written
    under ``tree``.
    """

    for name, content in entries:
        limits.tick()
        path = os.path.join(tree, *_parts(name))
        make_folders(path if content is None else os.path.dirname(path), limits)
        if content is None:
            continue
        limits.make(1)
        if isinstance(content, HardLink):
            with open(get_linked(tree, content, path), "rb") as linked:
                write(path, linked, limits)
        else:
            write(path, content, limits)


def get_linked(tree: str, link: HardLink, path: str) -> str:
    """The file under ``tree`` that ``link``, to be written at ``path``, is another name for."""

    linked = os.path.join(tree, *_parts(link.target))
    if linked == path or not os.path.isfile(linked) or os.path.islink(linked):
        raise UploadRefusedError(f"{link.target!r} is not a file the upload holds before its link")
    return linked


def write(path: str, content: IO[bytes], limits: Limits) -> None:
    with open(path, "wb") as file:
        while chunk := content.read(CHUNK):
            limits.take(len(chunk))
            file.write(chunk)
            limits.tick()


def make_folders(folder: str, limits: Limits) -> None:
    """Makes ``folder`` and the folders above it that are missing, each counted first."""

    missing, above = 0, folder
    while not os.path.isdir(above):
        missing += 1
        above = os.path.dirname(above)
    limits.make(missing)
    os.makedirs(folder, exist_ok=True)


def _parts(name: str) -> tuple[str, ...]:
    """The folders and file ``name`` names, refused when they could lead out of the tree.

    The top folder itself, as ``.`` or ``./`` in an archive made with ``tar czf mail.tgz .``,
    names no parts: as a folder it is the tree, and as a file it cannot be written. A name a file
    system would not keep, or nested deeper or longer than a mail export needs, is refused. A
    name that is not UTF-8, from an older system, is kept as the bytes it is.
    """

    parts = PurePosixPath(name).parts
    try:
        encoded = [os.fsencode(part) for part in parts]
    except UnicodeEncodeError as error:
        raise UploadRefusedError(f"{name!r} is not a path inside the upload") from error
    unsafe = name.startswith("/") or "\\" in name or "\x00" in name or ".." in parts
    unsafe = unsafe or len(parts) > MAX_DEPTH or sum(len(part) + 1 for part in encoded) > MAX_PATH_BYTES
    unsafe = unsafe or any(len(part) > MAX_NAME_BYTES for part in encoded)
    if unsafe:
        raise UploadRefusedError(f"{name!r} is not a path inside the upload")
    return parts


def find_maildir(tree: str, *, deadline: float = math.inf) -> str:
    """The Maildir in ``tree``: its shallowest folder that holds ``cur``, made complete. Raises
    ``TimeoutError`` once ``time.monotonic()`` passes ``deadline``."""

    folders = deque([tree])
    while folders:
        if time.monotonic() >= deadline:
            raise TimeoutError("the import ran out of time while looking for the Maildir")
        folder = folders.popleft()
        with os.scandir(folder) as found:
            inside = sorted(entry.name for entry in found if entry.is_dir(follow_symlinks=False))
        if "cur" in inside:
            for missing in ("new", "tmp"):
                os.makedirs(os.path.join(folder, missing), exist_ok=True)
            return folder
        folders.extend(os.path.join(folder, name) for name in inside)
    raise UploadRefusedError("the upload holds no Maildir: no folder in it has a cur folder")
