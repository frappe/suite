# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""An uploaded archive is extracted safely, or refused, before an import reads it."""

import errno
import gzip
import io
import os
import shutil
import struct
import tarfile
import tempfile
import time
import zipfile
from unittest import mock

from frappe.tests import UnitTestCase

from suite.mail.provider_import import archives


def zipped(entries: dict[str, bytes]) -> bytes:
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w") as archive:
        for name, content in entries.items():
            archive.writestr(name, content)
    return packed.getvalue()


class TestArchives(UnitTestCase):
    def setUp(self) -> None:
        self.directory = tempfile.mkdtemp(prefix="provider-import-upload-test-")
        self.addCleanup(shutil.rmtree, self.directory, ignore_errors=True)
        self.inside = os.path.join(self.directory, "import")
        os.makedirs(self.inside)

    def zip(self, entries: dict[str, bytes]) -> str:
        path = os.path.join(self.directory, "upload.zip")
        with open(path, "wb") as file:
            file.write(zipped(entries))
        return path

    def tar(self, *members: tarfile.TarInfo, content: bytes = b"", format: int = tarfile.PAX_FORMAT) -> str:
        path = os.path.join(self.directory, "upload.tar.gz")
        with tarfile.open(path, "w:gz", format=format) as archive:
            for member in members:
                member.size = len(content) if member.isfile() else 0
                archive.addfile(member, io.BytesIO(content))
        return path

    def member(self, name: str, type: bytes = tarfile.REGTYPE, linkname: str = "") -> tarfile.TarInfo:
        member = tarfile.TarInfo(name)
        member.type, member.linkname = type, linkname
        return member

    def extracted(self) -> list[str]:
        """Every file under the test's directory but the upload, relative to it."""

        return sorted(
            os.path.relpath(os.path.join(folder, name), self.directory)
            for folder, _folders, names in os.walk(self.directory)
            for name in names
            if not name.startswith("upload.")
        )

    def extract(self, upload: str) -> str:
        return archives.extract(upload, tempfile.mkdtemp(dir=self.inside))

    def test_an_archive_of_plain_files_is_extracted_inside_the_imports_directory(self) -> None:
        for upload in (
            self.zip({"Takeout/Mail/All mail.mbox": b"mail", "Takeout/Contacts/": b""}),
            self.tar(self.member("Takeout", tarfile.DIRTYPE), self.member("Takeout/c.vcf"), content=b"card"),
        ):
            with self.subTest(upload=upload):
                tree = self.extract(upload)
                self.assertEqual(os.path.basename(tree), "files")
                self.assertEqual(os.listdir(tree), ["Takeout"])
        self.assertEqual(len(self.extracted()), 2)

    def test_an_archive_made_of_its_top_folder_is_extracted_from_inside_it(self) -> None:
        source = os.path.join(self.directory, "made", "Maildir", "cur")
        os.makedirs(source)
        with open(os.path.join(source, "1.host:2,S"), "wb") as file:
            file.write(b"Subject: one\n\n")
        upload = os.path.join(self.directory, "upload.tgz")
        with tarfile.open(upload, "w:gz") as archive:
            archive.add(os.path.join(self.directory, "made"), arcname=".")
        shutil.rmtree(os.path.join(self.directory, "made"))

        tree = self.extract(upload)

        with open(os.path.join(tree, "Maildir", "cur", "1.host:2,S"), "rb") as file:
            self.assertEqual(file.read(), b"Subject: one\n\n")
        for nameless in (".", "./"):
            with self.subTest(file=nameless), self.assertRaises(archives.UploadRefusedError):
                self.extract(self.tar(self.member(nameless), content=b"x"))

    def test_an_archive_that_reaches_outside_or_holds_links_is_refused(self) -> None:
        with open(os.path.join(self.directory, "secret"), "w") as file:
            file.write("secret")
        link = zipfile.ZipInfo("Takeout/link")
        link.external_attr = 0o120777 << 16
        linked = os.path.join(self.directory, "upload.link.zip")
        with zipfile.ZipFile(linked, "w") as archive:
            archive.writestr(link, "../../secret")
        refused = {
            "a zip entry above the tree": lambda: self.zip({"../../outside.mbox": b"x"}),
            "a zip entry at an absolute path": lambda: self.zip({f"{self.directory}/outside.mbox": b"x"}),
            "a zip entry through a backslash": lambda: self.zip({"..\\outside.mbox": b"x"}),
            "a zip symbolic link": lambda: linked,
            "a zip entry named longer than a file system keeps": lambda: self.zip({"cur/" + "n" * 256: b"x"}),
            "a tar entry above the tree": lambda: self.tar(self.member("a/../../outside.mbox")),
            "a tar entry at an absolute path": lambda: self.tar(
                self.member(f"{self.directory}/outside.mbox")
            ),
            "a tar symbolic link": lambda: self.tar(self.member("link", tarfile.SYMTYPE, "../../secret")),
            "a tar hard link": lambda: self.tar(self.member("link", tarfile.LNKTYPE, "../secret")),
            "a tar device": lambda: self.tar(self.member("device", tarfile.CHRTYPE)),
            "a tar pipe": lambda: self.tar(self.member("pipe", tarfile.FIFOTYPE)),
            "a file that is no archive": lambda: shutil.copy(linked, linked.replace(".zip", ".tgz")),
        }
        for what, upload in refused.items():
            with self.subTest(what=what), self.assertRaises(archives.UploadRefusedError):
                self.extract(upload())
        self.assertEqual(self.extracted(), ["secret"])

    def test_a_hard_link_in_a_tar_is_a_copy_of_the_file_it_names_written_before_it(self) -> None:
        kept = "Maildir/.Archive/cur/1.host:2,S"
        copy = self.member("Maildir/cur/1.host:2,S", tarfile.LNKTYPE, kept)
        folder = self.member("Maildir/.Archive/cur", tarfile.DIRTYPE)
        upload = self.tar(folder, self.member(kept), copy, content=b"Subject: kept twice\n\n")

        tree = self.extract(upload)

        for name in (kept, copy.name):
            with open(os.path.join(tree, name), "rb") as file:
                self.assertEqual(file.read(), b"Subject: kept twice\n\n")
        with mock.patch.object(archives, "MAX_ENTRIES", 5), self.assertRaises(archives.UploadRefusedError):
            self.extract(upload)
        with mock.patch.object(archives, "MAX_BYTES", 41), self.assertRaises(archives.UploadRefusedError):
            self.extract(upload)

        refused = {
            "a file written after it": (
                self.member("cur/copy", tarfile.LNKTYPE, "cur/1"),
                self.member("cur/1"),
            ),
            "a folder": (self.member("cur", tarfile.DIRTYPE), self.member("copy", tarfile.LNKTYPE, "cur")),
            "itself": (self.member("cur/1"), self.member("cur/1", tarfile.LNKTYPE, "cur/1")),
            "a file outside the tree": (
                self.member("cur/1"),
                self.member("copy", tarfile.LNKTYPE, "../secret"),
            ),
        }
        for what, members in refused.items():
            with self.subTest(what=what), self.assertRaises(archives.UploadRefusedError):
                self.extract(self.tar(*members, content=b"x"))

    def test_a_zip_made_on_windows_may_separate_its_folders_with_backslashes(self) -> None:
        def windows_zip(*names: str) -> str:
            path = os.path.join(self.directory, "upload.zip")
            with zipfile.ZipFile(path, "w") as archive:
                for name in names:
                    member = zipfile.ZipInfo(name)
                    member.create_system = archives.WINDOWS
                    archive.writestr(member, b"" if name.endswith("\\") else b"mail")
            return path

        tree = self.extract(windows_zip("Maildir\\cur\\", "Maildir\\new\\", "Maildir\\cur\\1.host,S=4"))

        self.assertEqual(sorted(os.listdir(os.path.join(tree, "Maildir"))), ["cur", "new"])
        with open(os.path.join(tree, "Maildir", "cur", "1.host,S=4"), "rb") as file:
            self.assertEqual(file.read(), b"mail")
        with self.assertRaises(archives.UploadRefusedError):
            self.extract(windows_zip("Maildir\\..\\..\\outside.mbox"))

    def test_an_archive_with_too_many_files_or_too_many_bytes_is_refused(self) -> None:
        five = self.zip({f"cur/{number}": b"x" * 10 for number in range(5)})
        for limit, least in (("MAX_ENTRIES", 6), ("MAX_BYTES", 50)):
            with self.subTest(limit=limit):
                with mock.patch.object(archives, limit, least):
                    self.extract(five)
                with mock.patch.object(archives, limit, least - 1):
                    with self.assertRaises(archives.UploadRefusedError):
                        self.extract(five)

    def test_every_folder_an_archive_makes_counts_as_an_entry_and_is_watched(self) -> None:
        cases = (
            ("folders named by their files", self.zip({"a/b/c/1": b"x"}), 1),
            (
                "folders that are entries",
                self.tar(*(self.member(f"d{n}", tarfile.DIRTYPE) for n in range(4))),
                4,
            ),
        )
        for what, upload, entries in cases:
            with self.subTest(what=what):
                with (
                    mock.patch.object(archives, "MAX_ENTRIES", 3),
                    self.assertRaises(archives.UploadRefusedError),
                ):
                    self.extract(upload)
                watch = mock.Mock()
                with (
                    mock.patch.object(archives, "MAX_ENTRIES", 4),
                    mock.patch.object(archives, "WATCH_EVERY", 0),
                ):
                    archives.extract(upload, tempfile.mkdtemp(dir=self.inside), watch=watch)
                self.assertGreaterEqual(watch.call_count, entries)

    def test_a_name_nested_deeper_or_longer_than_a_mail_export_needs_is_refused(self) -> None:
        deepest = "/".join(["a"] * archives.MAX_DEPTH)
        longest = "/".join(["n" * 200] * 5)
        self.assertEqual(len(longest), 1004)
        self.extract(self.tar(self.member(deepest), self.member(longest), content=b"x"))
        for what, name in (
            ("one folder deeper", deepest + "/a"),
            ("a longer path", longest + "/" + "n" * 20),
        ):
            with self.subTest(what=what), self.assertRaises(archives.UploadRefusedError):
                self.extract(self.tar(self.member(name), content=b"x"))

    def test_a_name_from_an_older_system_that_is_not_utf8_is_extracted_as_its_bytes(self) -> None:
        upload = os.path.join(self.directory, "upload.tgz")
        with tarfile.open(upload, "w:gz", format=tarfile.GNU_FORMAT, encoding="latin-1") as archive:
            member = self.member("Maildir/.Caf\u00e9/cur/1")
            member.size = 5
            archive.addfile(member, io.BytesIO(b"Hello"))

        tree = self.extract(upload)

        self.assertEqual(os.listdir(os.fsencode(os.path.join(tree, "Maildir"))), [b".Caf\xe9"])

    def test_a_fault_the_file_system_finds_refuses_the_upload_or_waits_for_room_and_leaves_nothing(
        self,
    ) -> None:
        upload = self.tar(self.member("cur/1"), content=b"one")
        for code, raised in (
            (errno.ENAMETOOLONG, archives.UploadRefusedError),
            (errno.EMLINK, archives.UploadRefusedError),
            (errno.ENOSPC, archives.NoRoomError),
            (errno.EDQUOT, archives.NoRoomError),
            (errno.EIO, OSError),
        ):
            with (
                self.subTest(error=errno.errorcode[code]),
                mock.patch.object(
                    archives, "open", side_effect=OSError(code, os.strerror(code)), create=True
                ),
                self.assertRaises(raised),
            ):
                self.extract(upload)
            self.assertEqual(
                [folder for folder, _folders, _names in os.walk(self.inside) if "files" in folder], []
            )

    def test_a_damaged_archive_or_one_that_holds_more_after_its_end_is_refused(self) -> None:
        members = []
        for number in range(1, 11):
            member = self.member(f"m/cur/{number}")
            member.size = 1024
            members.append(member)

        def tar_bytes() -> bytearray:
            packed = io.BytesIO()
            with tarfile.open(fileobj=packed, mode="w", format=tarfile.GNU_FORMAT) as archive:
                for member in members:
                    archive.addfile(member, io.BytesIO(member.name.encode().ljust(1024, b".")))
            return bytearray(packed.getvalue())

        whole = tar_bytes()

        def damaged(member: int) -> bytes:
            header = (member - 1) * (512 + 1024)
            broken = whole.copy()
            broken[header : header + 8] = b"\xff" * 8
            return gzip.compress(bytes(broken))

        flipped = bytearray(gzip.compress(bytes(whole), compresslevel=0))
        flipped[flipped.index(b"m/cur/7...")] ^= 0xFF
        stored = zipped({"m/cur/1": b"one", "m/cur/2": b"two"})
        stored_flipped = bytearray(stored)
        stored_flipped[stored.index(b"two")] ^= 0xFF

        def upload(content: bytes, suffix: str = "tgz") -> str:
            path = os.path.join(self.directory, f"upload.{suffix}")
            with open(path, "wb") as file:
                file.write(content)
            return path

        self.assertEqual(len(self.extracted_from(upload(gzip.compress(bytes(whole))))), 10)
        for what, content, suffix in (
            ("a header damaged midway", damaged(6), "tgz"),
            ("its end marker damaged", damaged(11), "tgz"),
            ("a byte of content flipped", bytes(flipped), "tgz"),
            ("a second archive after the first", gzip.compress(bytes(whole + whole)), "tgz"),
            ("more after the end of the gzip", gzip.compress(bytes(whole)) + b"more", "tgz"),
            ("a zip with a byte of content flipped", bytes(stored_flipped), "zip"),
        ):
            with self.subTest(what=what), self.assertRaises(archives.UploadRefusedError):
                self.extract(upload(content, suffix))
        self.assertEqual(len(self.extracted()), 10)

    def extracted_from(self, upload: str) -> list[str]:
        tree = self.extract(upload)
        return [name for _folder, _folders, names in os.walk(tree) for name in names]

    def test_a_tar_header_longer_than_suite_reads_is_refused(self) -> None:
        too_long = 2 * archives.MAX_MEMBER_HEADER_BYTES
        long_header = self.member("cur/1")
        long_header.pax_headers = {"comment": "x" * too_long}
        for what, upload in (
            (
                "a long name",
                lambda: self.tar(self.member("cur/" + "n" * too_long), format=tarfile.GNU_FORMAT),
            ),
            ("a long extended header", lambda: self.tar(long_header)),
        ):
            with self.subTest(what=what), self.assertRaises(archives.UploadRefusedError):
                self.extract(upload())
        self.assertEqual(self.extracted(), [])

    def test_tar_headers_are_counted_across_the_whole_archive(self) -> None:
        members = [self.member(f"cur/{number}") for number in range(20)]
        for member in members:
            member.pax_headers = {"comment": "x" * 3 * 1024}
        upload = self.tar(*members, content=b"x")
        with (
            mock.patch.object(archives, "MAX_ENTRIES", 30),
            self.assertRaisesRegex(archives.UploadRefusedError, "header"),
        ):
            self.extract(upload)
        self.assertEqual(len(os.listdir(os.path.join(self.extract(upload), "cur"))), 20)

    def test_a_tar_of_as_many_long_named_files_as_suite_extracts_is_not_refused_for_its_headers(self) -> None:
        folder = "Maildir/.INBOX.Projects.Clients.Acme"
        name = folder + "/cur/1563201234.M512345P23456Q{}.mail.example.com,S=4521,W=4600:2,RS"
        members = [self.member(name.format(number)) for number in range(97)]
        self.assertGreater(len(members[0].name), tarfile.LENGTH_NAME)
        for format in (tarfile.GNU_FORMAT, tarfile.PAX_FORMAT):
            with self.subTest(format=format), mock.patch.object(archives, "MAX_ENTRIES", 100):
                tree = self.extract(self.tar(*members, content=b"x", format=format))
                self.assertEqual(len(os.listdir(os.path.join(tree, folder, "cur"))), 97)

    def test_a_zip_whose_list_of_files_is_larger_than_suite_reads_is_refused_before_it_is_read(self) -> None:
        upload = self.zip({f"cur/{number}": b"x" for number in range(5)})
        with (
            mock.patch.object(archives, "MAX_ZIP_DIRECTORY_BYTES", 100),
            self.assertRaises(archives.UploadRefusedError),
        ):
            self.extract(upload)

        with open(upload, "r+b") as file:
            file.seek(-22, os.SEEK_END)
            end = bytearray(file.read(22))
            struct.pack_into("<HH", end, 8, 0xFFFE, 0xFFFE)
            file.seek(-22, os.SEEK_END)
            file.write(end)
        with mock.patch.object(archives, "MAX_ENTRIES", 1000), self.assertRaises(archives.UploadRefusedError):
            self.extract(upload)
        self.assertEqual(self.extracted(), [])

    def test_a_zip_whose_list_of_files_could_name_too_many_files_is_refused_whatever_its_count(self) -> None:
        upload = os.path.join(self.directory, "upload.zip")
        smallest_entry = 46
        directory = smallest_entry * (archives.MAX_ENTRIES + 1)
        with open(upload, "wb") as file:
            file.write(struct.pack("<4s4H2LH", b"PK\x05\x06", 0, 0, 1, 1, directory, 0, 0))
        with self.assertRaisesRegex(archives.UploadRefusedError, "list of files"):
            archives.open_zip(upload)

    def test_a_global_header_set_larger_than_suite_reads_is_refused(self) -> None:
        def with_globals(pax_headers: dict[str, str]) -> str:
            path = os.path.join(self.directory, "upload.tar.gz")
            with tarfile.open(path, "w:gz", format=tarfile.PAX_FORMAT, pax_headers=pax_headers) as archive:
                for number in range(3):
                    member = self.member(f"cur/{number}")
                    member.size = 1
                    archive.addfile(member, io.BytesIO(b"x"))
            return path

        self.assertEqual(
            len(os.listdir(os.path.join(self.extract(with_globals({"comment": "a" * 40})), "cur"))), 3
        )
        for what, pax_headers in (
            ("many short entries", {f"k{number}": "" for number in range(archives.MAX_GLOBAL_HEADERS + 1)}),
            ("one long entry", {"comment": "x" * (archives.MAX_GLOBAL_HEADER_BYTES + 1)}),
        ):
            with self.subTest(what=what), self.assertRaises(archives.UploadRefusedError):
                self.extract(with_globals(pax_headers))

    def test_an_archive_that_extracts_past_the_disks_room_stops_there_and_is_deleted(self) -> None:
        upload = os.path.join(self.directory, "upload.zip")
        with zipfile.ZipFile(upload, "w", zipfile.ZIP_DEFLATED) as archive:
            for name in ("cur/1", "cur/2"):
                archive.writestr(name, b"\0" * 1024**2)
        half_too_little = archives.FREE_DISK_MARGIN + 2 * (2 * 1024**2 - 1)
        self.assertLess(
            os.path.getsize(upload) * archives.EXTRACTION_FACTOR, half_too_little - archives.FREE_DISK_MARGIN
        )

        for free, extracts in ((half_too_little, False), (half_too_little + 2, True)):
            with (
                self.subTest(free=free),
                mock.patch.object(archives.shutil, "disk_usage", return_value=mock.Mock(free=free)),
            ):
                if extracts:
                    archives.extract(upload, self.inside)
                else:
                    with self.assertRaises(archives.NoRoomError):
                        archives.extract(upload, self.inside)
                    self.assertEqual(self.extracted(), [])
        self.assertEqual(len(self.extracted()), 2)

    def test_an_extraction_stops_at_its_deadline(self) -> None:
        upload = self.zip({"cur/1": b"one"})
        with self.assertRaises(TimeoutError):
            archives.extract(upload, self.inside, deadline=time.monotonic())
        archives.extract(upload, self.inside, deadline=time.monotonic() + 60)
        self.assertEqual(self.extracted(), ["import/files/cur/1"])

    def test_an_archive_with_more_files_than_half_the_disk_can_still_make_stops_there(self) -> None:
        upload = self.zip({"cur/1": b"one", "cur/2": b"two"})

        statvfs = os.statvfs

        def files_left(left: int, counted: bool = True) -> mock._patch:
            def usage(path: str) -> os.statvfs_result:
                fields = list(statvfs(path))
                fields[5], fields[7] = (10**9 if counted else 0), archives.FREE_FILES_MARGIN + left
                return os.statvfs_result(fields)

            return mock.patch.object(archives.os, "statvfs", side_effect=usage)

        for what, disk, extracts in (
            ("none left", files_left(0), False),
            ("half of five", files_left(5), False),
            ("half of six", files_left(6), True),
            ("not counted", files_left(0, counted=False), True),
        ):
            with self.subTest(what=what), disk:
                self.assertEqual(archives.has_room(self.directory, 0), what != "none left")
                if extracts:
                    self.extract(upload)
                else:
                    with self.assertRaises(archives.NoRoomError):
                        self.extract(upload)
        self.assertEqual(len(self.extracted()), 4)

    def test_an_archive_the_disk_has_no_room_to_extract_is_not_started(self) -> None:
        upload = self.zip({"cur/1": b"one"})
        size = os.path.getsize(upload)
        enough = archives.FREE_DISK_MARGIN + size * archives.EXTRACTION_FACTOR
        for free, extracts in ((enough - 1, False), (enough, True)):
            with self.subTest(free=free):
                usage = mock.Mock(free=free)
                with mock.patch.object(archives.shutil, "disk_usage", return_value=usage):
                    if extracts:
                        self.extract(upload)
                    else:
                        with self.assertRaises(archives.NoRoomError):
                            self.extract(upload)
        self.assertEqual(len(self.extracted()), 1)

    def test_what_a_killed_extraction_left_is_deleted_before_the_disk_is_measured(self) -> None:
        upload = self.zip({"cur/1": b"one"})
        left = os.path.join(self.inside, "files.partial", "cur", "left")
        os.makedirs(os.path.dirname(left))
        with open(left, "wb") as file:
            file.write(b"x" * 1000)
        enough = archives.FREE_DISK_MARGIN + os.path.getsize(upload) * archives.EXTRACTION_FACTOR

        def usage(path: str) -> mock.Mock:
            return mock.Mock(free=enough - (1000 if os.path.exists(left) else 0))

        with mock.patch.object(archives.shutil, "disk_usage", side_effect=usage):
            archives.extract(upload, self.inside)

        self.assertEqual(self.extracted(), ["import/files/cur/1"])

    def test_an_extraction_is_watched_and_one_cut_short_leaves_nothing_but_a_whole_one_is_kept(self) -> None:
        upload = self.zip({"cur/1": b"one", "cur/2": b"two"})
        watch = mock.Mock(side_effect=[None, InterruptedError])
        with mock.patch.object(archives, "WATCH_EVERY", 0), self.assertRaises(InterruptedError):
            archives.extract(upload, self.inside, watch=watch)
        self.assertEqual(self.extracted(), [])

        tree = archives.extract(upload, self.inside)
        self.assertEqual(self.extracted(), ["import/files/cur/1", "import/files/cur/2"])

        os.remove(upload)
        os.remove(os.path.join(tree, "cur", "2"))
        self.assertEqual(archives.extract(upload, self.inside), tree)
        self.assertEqual(self.extracted(), ["import/files/cur/1"])

    def test_the_maildir_is_the_shallowest_folder_that_holds_cur(self) -> None:
        folders = ("a/deeper/Maildir/cur", "b/Maildir/cur", "b/Maildir/.Sent/cur", "c/cur.d", "d/e/f/cur")
        for folder in folders:
            os.makedirs(os.path.join(self.inside, folder))
        with open(os.path.join(self.inside, "cur"), "w") as file:
            file.write("a file, not a folder")

        root = archives.find_maildir(self.inside)

        self.assertEqual(root, os.path.join(self.inside, "b", "Maildir"))
        self.assertEqual(sorted(os.listdir(root)), [".Sent", "cur", "new", "tmp"])
        with self.assertRaises(archives.UploadRefusedError):
            archives.find_maildir(os.path.join(self.inside, "c"))
        with self.assertRaises(TimeoutError):
            archives.find_maildir(self.inside, deadline=time.monotonic())
