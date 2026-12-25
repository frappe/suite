# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""``extract_compressed_file`` refuses a bad import archive before it writes anything."""

import io
import os
import tarfile
import tempfile
import zipfile
from pathlib import Path
from unittest import mock

import frappe
from frappe.tests import UnitTestCase

from suite.utils import file


def regular_file(name: str, content: bytes = b"x") -> tuple[tarfile.TarInfo, bytes]:
    member = tarfile.TarInfo(name)
    member.size = len(content)
    return member, content


def hard_link(name: str, target: str) -> tuple[tarfile.TarInfo, bytes]:
    member = tarfile.TarInfo(name)
    member.type = tarfile.LNKTYPE
    member.linkname = target
    return member, b""


def negative_size_folder() -> tuple[tarfile.TarInfo, bytes]:
    member = tarfile.TarInfo("folder")
    member.type = tarfile.DIRTYPE
    member.pax_headers = {"size": str(-(10**15))}
    return member, b""


def sparse_file(size: int) -> tuple[tarfile.TarInfo, bytes]:
    sparse_map = f"1\n0\n{size}\n".encode().ljust(512, b"\0")
    member = tarfile.TarInfo("sparse.bin")
    member.size = len(sparse_map) + size
    member.pax_headers = {"GNU.sparse.major": "1", "GNU.sparse.minor": "0", "GNU.sparse.realsize": "0"}
    return member, sparse_map + b"\0" * size


def long_sparse_map() -> tuple[tarfile.TarInfo, bytes]:
    member, _ = sparse_file(0)
    sparse_map = b"10000\n" + b"0\n0\n" * 10_000
    member.size = len(sparse_map)
    return member, sparse_map


def long_header() -> tuple[tarfile.TarInfo, bytes]:
    member, content = regular_file("a.eml")
    member.pax_headers = {"comment": "x" * 20_000}
    return member, content


def header_records(count: int) -> tuple[tarfile.TarInfo, bytes]:
    member, content = regular_file("b.eml")
    member.pax_headers = {f"key{index}": "" for index in range(count)}
    return member, content


def symlink() -> tuple[tarfile.TarInfo, bytes]:
    member = tarfile.TarInfo("link")
    member.type = tarfile.SYMTYPE
    member.linkname = "target.txt"
    return member, b""


class ExtractCompressedFile(UnitTestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.tmp = tmp.name

    def archive_path(self, name: str) -> str:
        return os.path.join(tempfile.mkdtemp(dir=self.tmp), name)

    def exported(self, extension: str, members: dict[str, bytes]) -> str:
        source = Path(tempfile.mkdtemp(dir=self.tmp))
        for name, content in members.items():
            Path(source, name).parent.mkdir(parents=True, exist_ok=True)
            Path(source, name).write_bytes(content)

        archive = self.archive_path(f"export{extension}")
        file.compress_directory(str(source), archive)
        return archive

    def zip_with(self, *members: tuple[str, bytes]) -> str:
        archive = self.archive_path("hand.zip")
        with zipfile.ZipFile(archive, "w") as zip_file:
            for name, content in members:
                zip_file.writestr(name, content)

        return archive

    def tar_with(self, *entries: tuple[tarfile.TarInfo, bytes], pax_headers: dict | None = None) -> str:
        archive = self.archive_path("hand.tgz")
        with tarfile.open(archive, "w:gz", format=tarfile.PAX_FORMAT, pax_headers=pax_headers) as tar_file:
            for member, content in entries:
                tar_file.addfile(member, io.BytesIO(content))

        return archive

    def extract(self, archive: str) -> str:
        destination = f"{archive}.out"
        file.extract_compressed_file(archive, destination)
        return destination

    def assert_refused(self, archive: str, message: str) -> None:
        with self.assertRaisesRegex(frappe.ValidationError, message):
            self.extract(archive)

        self.assertEqual(os.listdir(f"{archive}.out"), [])

    def assert_read_refused(self, earlier_read: int, refused_read: int) -> None:
        stream = io.BytesIO(bytes(4096))
        reader = file.TarHeaderReader(stream)
        reader.read(earlier_read)
        with self.assertRaisesRegex(frappe.ValidationError, "too large"):
            reader.read(refused_read)

        self.assertEqual(stream.tell(), earlier_read)

    @mock.patch.object(file, "MAX_ARCHIVE_ENTRIES", 3)
    @mock.patch.object(file, "UNPACKED_SIZE_FLOOR", 100_000)
    @mock.patch.object(file, "MAX_TAR_LONG_HEADER_BYTES", 10_000)
    @mock.patch.object(file, "MAX_TAR_HEADER_RECORDS", 10)
    @mock.patch.object(file, "MAX_TAR_MEMBER_HEADER_BYTES", 30_000)
    def test_a_bad_archive_is_refused_before_anything_is_written(self):
        too_large = {"inbox.mbox": b"\0" * 1_000_000}
        four_files = {f"{index}.eml": b"Subject: hi\n\nhello\n" for index in range(4)}
        cases = [
            ("too large zip", self.exported(".zip", too_large), "too large"),
            ("too large tgz", self.exported(".tgz", too_large), "too large"),
            ("too many files zip", self.exported(".zip", four_files), "too many files or folders"),
            ("too many files tgz", self.exported(".tgz", four_files), "too many files or folders"),
            ("too deep zip", self.zip_with(("a/b/c/d.eml", b"x")), "too many files or folders"),
            ("too deep tgz", self.tar_with(regular_file("a/b/c/d.eml")), "too many files or folders"),
            ("outside zip", self.zip_with(("../x", b"x")), "Unsafe file path"),
            ("outside tgz", self.tar_with(regular_file("../x")), "Unsafe file path"),
            ("negative size tar", self.tar_with(negative_size_folder()), "unsupported entry"),
            ("sparse tar", self.tar_with(sparse_file(1_000_000)), "unsupported entry"),
            ("long sparse map", self.tar_with(long_sparse_map()), "too large"),
            ("symlink tar", self.tar_with(symlink()), "unsupported entry"),
            ("long tar header", self.tar_with(long_header()), "too large"),
            ("many tar header records", self.tar_with(header_records(11)), "too large"),
            (
                "global tar header",
                self.tar_with(regular_file("a"), pax_headers={f"key{index}": "" for index in range(11)}),
                "too large",
            ),
            ("hard link to a missing file", self.tar_with(hard_link("a", "missing")), "unsupported entry"),
        ]
        for label, archive, message in cases:
            with self.subTest(label):
                self.assert_refused(archive, message)

    @mock.patch.object(file, "MAX_TAR_HEADER_BYTES", 1024)
    @mock.patch.object(file, "MAX_TAR_LONG_HEADER_BYTES", 600)
    def test_a_tar_header_read_past_its_budget_is_refused_before_reading(self):
        for label, earlier_read, refused_read in (("long header", 0, 700), ("all headers", 512, 600)):
            with self.subTest(label):
                self.assert_read_refused(earlier_read, refused_read)

    @mock.patch.object(file, "UNPACKED_SIZE_FLOOR", 100_000)
    def test_a_tar_hard_link_is_extracted_and_counts_its_file_size(self):
        message = b"Subject: hi\n\nhello\n"
        destination = self.extract(
            self.tar_with(regular_file("INBOX/1", message), hard_link("Archive/1", "INBOX/1"))
        )
        self.assertEqual(Path(destination, "Archive", "1").read_bytes(), message)

        links = [hard_link(f"link{index}", "big") for index in range(300)]
        self.assert_refused(self.tar_with(regular_file("big", os.urandom(10_000)), *links), "too large")

    def test_a_zip_with_repeated_names_writes_each_entry_once(self):
        with self.assertWarns(UserWarning):
            archive = self.zip_with(*[("x", content) for content in (b"", b"", b"", b"last")])

        open_member = zipfile.ZipFile.open
        with mock.patch.object(zipfile.ZipFile, "open", autospec=True, side_effect=open_member) as opened:
            destination = self.extract(archive)

        self.assertEqual(sum(call.args[1].file_size for call in opened.call_args_list), len(b"last"))
        self.assertEqual(Path(destination, "x").read_bytes(), b"last")

    @mock.patch.object(file, "MAX_TAR_MEMBER_HEADER_BYTES", 2048)
    def test_a_normal_archive_is_extracted(self):
        members = {
            "emails.json": b'[{"blobId": "a.eml"}]',
            "a.eml": b"Subject: hi\n\n" + b"hello\n" * 200_000,
        }
        for extension in (".zip", ".tgz"):
            with self.subTest(extension):
                destination = self.extract(self.exported(extension, members))
                extracted = {name: Path(destination, name).read_bytes() for name in members}
                self.assertEqual(extracted, members)
