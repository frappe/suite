# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Vandelay, the program an import runs: fetched as pinned, run with the password out of sight,
and followed by what it logs. A stand-in program answers in its place."""

import hashlib
import io
import os
import shutil
import subprocess
import tarfile
import tempfile
from unittest import mock

import frappe
import requests
from frappe.tests import UnitTestCase

from suite.mail import provider_import
from suite.mail.provider_import import archives, sources, vandelay

PROGRAM = b"#!/bin/sh\nexit 0\n"
STAND_IN = """#!/bin/sh
printf '%s\\n' "$@" > "$0.command"
printf '%s\\n' "$VANDELAY_PASSWORD" > "$0.password"
cat "$0.logged" >&2
cat "$0.printed"
{then}
"""
READ_LOG = """IMAP UID SEARCH ALL -> OK UID SEARCH completed. (15 ms)
Folder "INBOX": 1,004 new, 0 vanished, 0 present
IMAP UID FETCH 1:* (UID) -> OK UID FETCH completed. (2 ms)
IMAP UID FETCH 101:356,400 (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[]) -> OK UID FETCH completed. (103 ms)
IMAP UID FETCH 500:509 (UID FLAGS INTERNALDATE RFC822.SIZE BODY.PEEK[]) -> NO UID FETCH failed. (9 ms)
warning: one message was answered without its content
"""
WRITE_LOG = """Exporting emails
JMAP POST https://mail.example.test/jmap/ -> 200 (6 ms)
JMAP POST https://mail.example.test/jmap/upload/a1/ -> 200 (4 ms)
JMAP POST https://mail.example.test/jmap/upload/a1/ -> 429 (4 ms)
JMAP POST https://mail.example.test/jmap/upload/a1/ -> 200 (5 ms)
"""
EXPORTED = """
Exported from /srv/archive.sqlite

  Type       Created  Matched  Updated  Destroyed  Failed
  Mailboxes        2        5        0          0       0
  Emails       1,204        3        0          0       0
  Total        1,206        8        0          0       0
"""


class TestVandelayInstall(UnitTestCase):
    BUILD = "vandelay-test-build"

    def setUp(self) -> None:
        self.directory = tempfile.mkdtemp(prefix="vandelay-install-test-")
        self.addCleanup(shutil.rmtree, self.directory, ignore_errors=True)
        release = io.BytesIO()
        with tarfile.open(fileobj=release, mode="w:gz") as archive:
            member = tarfile.TarInfo(f"{self.BUILD}/vandelay")
            member.size = len(PROGRAM)
            archive.addfile(member, io.BytesIO(PROGRAM))
        self.release = release.getvalue()
        machine = (vandelay.platform.system(), vandelay.platform.machine())
        self.builds = {machine: (self.BUILD, hashlib.sha256(self.release).hexdigest())}
        self.get = self.patch(vandelay.requests, "get", return_value=mock.Mock(content=self.release))
        self.patch(vandelay, "get_directory", return_value=self.directory)

    def patch(self, owner: object, name: str, **kwargs) -> mock.Mock:
        patcher = mock.patch.object(owner, name, **kwargs)
        self.addCleanup(patcher.stop)
        return patcher.start()

    def test_a_missing_vandelay_is_fetched_once_and_replaces_an_older_release(self) -> None:
        self.patch(vandelay, "BUILDS", new=self.builds)
        older = os.path.join(self.directory, "vandelay-1.0.0")
        with open(older, "w") as file:
            file.write("older")

        binary = vandelay.get_binary()
        vandelay.get_binary()

        with open(binary, "rb") as file:
            self.assertEqual(file.read(), PROGRAM)
        self.assertTrue(os.access(binary, os.X_OK))
        self.assertEqual(os.listdir(self.directory), [f"vandelay-{vandelay.VERSION}"])
        self.assertEqual(self.get.call_count, 1)
        self.assertIn(f"/v{vandelay.VERSION}/{self.BUILD}.tar.gz", self.get.call_args.args[0])

    def test_a_download_that_is_not_the_pinned_release_is_never_kept(self) -> None:
        tampered = {machine: (build, "0" * 64) for machine, (build, _checksum) in self.builds.items()}
        self.patch(vandelay, "BUILDS", new=tampered)

        with self.assertRaises(vandelay.ChecksumMismatchError):
            vandelay.get_binary()
        with self.assertRaises(vandelay.ChecksumMismatchError):
            provider_import.fetch_tool()
        self.assertEqual(os.listdir(self.directory), [])

    def test_install_carries_on_when_the_release_cannot_be_reached(self) -> None:
        self.get.side_effect = requests.ConnectionError("offline")
        log_error = self.patch(frappe, "log_error")

        provider_import.fetch_tool()

        log_error.assert_called_once()
        self.assertEqual(os.listdir(self.directory), [])


class TestVandelay(UnitTestCase):
    def test_counts_are_read_from_the_table_vandelay_prints(self) -> None:
        counts = vandelay.parse_counts(EXPORTED)
        self.assertEqual(
            counts["Emails"], {"Created": 1204, "Matched": 3, "Updated": 0, "Destroyed": 0, "Failed": 0}
        )
        self.assertEqual(counts["Mailboxes"]["Created"], 2)

    def test_the_password_travels_in_the_environment_not_the_command(self) -> None:
        program = self.stand_in(printed=EXPORTED)
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)

        vandelay.read(source, "app-password", "/srv/archive.sqlite", timeout=60)

        with open(f"{program}.command") as file:
            command = file.read().splitlines()
        self.assertEqual(
            command[:4],
            ["import", "imap", "--url=imaps://imap.example.com:993", "--auth-basic=me@example.com"],
        )
        self.assertEqual(command[-1], "/srv/archive.sqlite")
        self.assertNotIn("app-password", command)
        with open(f"{program}.password") as file:
            self.assertEqual(file.read().strip(), "app-password")

    def test_an_extracted_upload_is_read_from_its_folder_with_no_sign_in(self) -> None:
        for kind in ("Maildir", "Takeout"):
            with self.subTest(kind=kind):
                program = self.stand_in(printed=EXPORTED)
                vandelay.read(sources.Source(kind, path="/srv/files"), "", "/srv/archive.sqlite", timeout=60)

                with open(f"{program}.command") as file:
                    command = file.read().splitlines()
                self.assertEqual(command[:3], ["import", kind.lower(), "/srv/files"])
                self.assertEqual(command[-1], "/srv/archive.sqlite")
                self.assertFalse([argument for argument in command if argument.startswith("--auth")])

    def test_only_the_items_a_source_brings_are_written(self) -> None:
        program = self.stand_in(printed=EXPORTED)
        target = vandelay.Target("https://mail.example.test", "me@example.test", "a1", True)
        takeout = sources.Source("Takeout", path="/srv/files")

        vandelay.write(target, "app-password", "/srv/archive.sqlite", objects=takeout.objects, timeout=60)

        with open(f"{program}.command") as file:
            self.assertIn(
                "--objects=mailbox,email,calendar,calendarevent,addressbook,contactcard",
                file.read().splitlines(),
            )

    def test_a_run_that_prints_no_counts_is_not_taken_for_a_success(self) -> None:
        self.stand_in(printed="")
        target = vandelay.Target("https://mail.example.test", "me@example.test", "a1", True)

        with self.assertRaises(vandelay.SummaryMissingError):
            vandelay.write(target, "app-password", "/srv/archive.sqlite", objects="mailbox,email", timeout=60)

    def test_a_step_is_followed_by_the_messages_its_log_reports_done(self) -> None:
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)
        target = vandelay.Target("https://mail.example.test", "me@example.test", "a1", True)
        heard = {"read": [], "written": []}

        self.stand_in(printed=EXPORTED, logged=READ_LOG)
        read = vandelay.read(
            source, "app-password", "/srv/archive.sqlite", timeout=60, watch=heard["read"].append
        )
        self.stand_in(printed=EXPORTED, logged=WRITE_LOG)
        vandelay.write(
            target,
            "app-password",
            "/srv/archive.sqlite",
            objects="mailbox,email",
            timeout=60,
            watch=heard["written"].append,
        )

        self.assertEqual(heard, {"read": [257], "written": [2]})
        self.assertIn('Folder "INBOX": 1,004 new', read.output)
        self.assertIn("warning: one message was answered without its content", read.output)
        self.assertNotIn("UID FETCH", read.output)

    def test_a_step_that_outlasts_its_time_is_stopped(self) -> None:
        self.stand_in(printed=EXPORTED, then="exec sleep 30")
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)

        with self.assertRaises(subprocess.TimeoutExpired):
            vandelay.read(source, "app-password", "/srv/archive.sqlite", timeout=0.2)

    def test_a_step_that_logs_nothing_is_still_watched_and_stopped_when_told(self) -> None:
        self.stand_in(printed=EXPORTED, then="exec sleep 30")
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)
        watch = mock.Mock(side_effect=[None, InterruptedError])
        watching = mock.patch.object(vandelay, "WATCH_EVERY", 0.05)
        watching.start()
        self.addCleanup(watching.stop)

        with self.assertRaises(InterruptedError):
            vandelay.count(source, "app-password", "/srv/archive.sqlite", timeout=2, watch=watch)
        self.assertEqual(watch.call_args_list, [mock.call(0), mock.call(0)])

    def test_a_step_is_stopped_once_the_disk_holding_its_archive_fills(self) -> None:
        self.stand_in(printed=EXPORTED, then="exec sleep 30")
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)
        archive = os.path.join(tempfile.mkdtemp(prefix="vandelay-archive-"), "archive.sqlite")
        self.addCleanup(shutil.rmtree, os.path.dirname(archive), ignore_errors=True)
        full = mock.Mock(free=archives.FREE_DISK_MARGIN - 1)
        watching = mock.patch.object(vandelay, "WATCH_EVERY", 0.05)
        watching.start()
        self.addCleanup(watching.stop)

        with (
            mock.patch.object(archives.shutil, "disk_usage", return_value=full),
            self.assertRaises(archives.NoRoomError),
        ):
            vandelay.read(source, "app-password", archive, timeout=2)

    def test_a_log_line_that_cannot_be_counted_or_read_is_passed_over(self) -> None:
        logged = (
            b"IMAP UID FETCH 1:3 (UID BODY.PEEK[]) -> OK UID FETCH completed. (3 ms)\n"
            b"IMAP UID FETCH 4:* (UID BODY.PEEK[]) -> OK UID FETCH completed. (3 ms)\n"
            b"warning: a folder named \xff\xfe could not be read\n"
            b"IMAP UID FETCH 9,12:13 (UID BODY.PEEK[]) -> OK UID FETCH completed. (3 ms)\n"
        )
        self.stand_in(printed=EXPORTED, logged=logged)
        source = sources.Source("IMAP", "me@example.com", "imap.example.com", 993)
        heard = []

        read = vandelay.read(source, "app-password", "/srv/archive.sqlite", timeout=10, watch=heard.append)

        self.assertEqual((read.status, heard), (0, [6]))
        self.assertIn("a folder named \ufffd\ufffd could not be read", read.output)

    def stand_in(self, *, printed: str, logged: str | bytes = "", then: str = "exit 0") -> str:
        """A program in Vandelay's place: it notes how it was run, then logs and prints as told."""

        directory = tempfile.mkdtemp(prefix="vandelay-stand-in-")
        self.addCleanup(shutil.rmtree, directory, ignore_errors=True)
        program = os.path.join(directory, "vandelay")
        for suffix, text in ((".printed", printed), (".logged", logged)):
            with open(program + suffix, "wb") as file:
                file.write(text if isinstance(text, bytes) else text.encode())
        with open(program, "w") as file:
            file.write(STAND_IN.format(then=then))
        os.chmod(program, 0o755)
        patcher = mock.patch.object(vandelay, "get_binary", return_value=program)
        patcher.start()
        self.addCleanup(patcher.stop)
        return program
