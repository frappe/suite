# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Importing mail from another provider. The rows are real; Vandelay, the program that moves the
mail, is a stand-in that answers as the real one does."""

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
from frappe.tests import IntegrationTestCase, UnitTestCase
from frappe.utils import add_days, now_datetime
from frappe.utils.password import set_encrypted_password

from suite.mail import provider_import
from suite.mail.provider_import import sources, transfer, vandelay
from suite.tests.utils import ensure_user

DOCTYPE = "Mail Provider Import"
ACCOUNT = "provider-import-test-account"
OWNER = "provider-import-owner@example.test"
OTHER = "provider-import-other@example.test"
SUITE_LOGIN = "owner@mail.example.test"
SUITE_PASSWORD = "suite-app-password"
PROGRAM = b"#!/bin/sh\nexit 0\n"
EXPORTED = """
Exported from /srv/archive.sqlite

  Type       Created  Matched  Updated  Destroyed  Failed
  Mailboxes        2        5        0          0       0
  Emails       1,204        3        0          0       0
  Total        1,206        8        0          0       0
"""


def finished(status: int = 0, *, created: int = 4, matched: int = 1, failed: int = 0) -> vandelay.Run:
    counts = {
        "Mailboxes": {"Created": 2, "Matched": 5, "Failed": 0},
        "Emails": {"Created": created, "Matched": matched, "Failed": failed},
    }
    return vandelay.Run(status, counts if status in (0, 5) else {}, "printed by vandelay")


class TestProviderImport(IntegrationTestCase):
    def setUp(self) -> None:
        for user in (OWNER, OTHER):
            ensure_user(user)
        frappe.get_doc({"doctype": "JMAP Account", "name": ACCOUNT}).db_insert()
        self.settings = frappe.db.get_value("User Settings", {"user": OWNER})
        frappe.db.set_value("User Settings", self.settings, "username", SUITE_LOGIN)
        set_encrypted_password("User Settings", self.settings, SUITE_PASSWORD, "app_password")
        frappe.get_doc(
            {
                "doctype": "User Account",
                "name": ACCOUNT,
                "user": OWNER,
                "account": ACCOUNT,
                "user_settings": self.settings,
            }
        ).db_insert()
        self.addCleanup(self.remove_what_was_made)

        self.read = self.patch(vandelay, "read", side_effect=self.keep_an_archive)
        self.write = self.patch(vandelay, "write", return_value=finished())
        self.enqueue = self.patch(transfer, "enqueue")
        self.patch(vandelay, "get_binary", return_value="/usr/local/bin/vandelay")
        self.patch(sources, "is_public_host", return_value=True)
        self.patch(frappe, "publish_realtime")
        for cache in (
            "suite.mail.jmap.invalidate_jmap_mailboxes_cache",
            "suite.mail.utils.user.clear_sync_state",
        ):
            patcher = mock.patch(cache)
            patcher.start()
            self.addCleanup(patcher.stop)

    def patch(self, owner: object, name: str, **kwargs) -> mock.Mock:
        patcher = mock.patch.object(owner, name, **kwargs)
        self.addCleanup(patcher.stop)
        return patcher.start()

    def remove_what_was_made(self) -> None:
        frappe.db.rollback()
        for name in frappe.get_all(DOCTYPE, {"account": ACCOUNT}, pluck="name"):
            frappe.delete_doc(DOCTYPE, name, force=True, ignore_permissions=True)
        for doctype in ("User Account", "JMAP Account"):
            frappe.db.delete(doctype, {"name": ACCOUNT})
        frappe.db.set_value("User Settings", self.settings, "username", None)
        frappe.db.delete("__Auth", {"doctype": "User Settings", "name": self.settings})
        frappe.db.commit()

    def keep_an_archive(self, source, password, archive, *, timeout) -> vandelay.Run:
        with open(archive, "w") as file:
            file.write("archive")
        return finished()

    def start(self, **overrides) -> str:
        source = {"provider": "Gmail", "email_address": "me@gmail.com", "password": "gmail-app-password"}
        return provider_import.start(user=OWNER, account=ACCOUNT, **{**source, **overrides})["name"]

    def row(self, name: str) -> dict:
        return next(row for row in provider_import.get_imports(OWNER, ACCOUNT) if row["name"] == name)

    def test_a_completed_import_reports_what_was_copied_and_forgets_the_source(self) -> None:
        name = self.start()
        self.assertEqual(self.row(name)["status"], "Queued")
        self.enqueue.assert_called_once_with(name)

        provider_import.run(name)

        row = self.row(name)
        self.assertEqual(
            (row["status"], row["failure"], row["folders_created"], row["messages_copied"]),
            ("Completed", "", 2, 4),
        )
        self.assertEqual((row["messages_skipped"], row["messages_failed"]), (1, 0))
        source, password, _archive = self.read.call_args.args
        self.assertEqual(
            (source.url, source.login, password),
            ("imaps://imap.gmail.com:993", "me@gmail.com", "gmail-app-password"),
        )
        target, password, _archive = self.write.call_args.args
        self.assertEqual((target.login, target.account, password), (SUITE_LOGIN, ACCOUNT, SUITE_PASSWORD))
        doc = frappe.get_doc(DOCTYPE, name)
        self.assertIsNone(doc.get_password("password", raise_exception=False))
        self.assertFalse(os.path.exists(transfer.get_directory(name)))

    def test_a_refused_sign_in_fails_and_resumes_with_a_new_password(self) -> None:
        self.read.side_effect = None
        self.read.return_value = finished(vandelay.ExitStatus.CONNECTION)
        name = self.start()
        provider_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["failure"]), ("Failed", "Provider Refused"))
        self.write.assert_not_called()

        self.read.return_value = finished()
        provider_import.resume(user=OWNER, name=name, password="second-app-password")
        self.assertEqual(self.row(name)["status"], "Queued")
        provider_import.run(name)

        self.assertEqual(self.read.call_args.args[1], "second-app-password")
        self.assertEqual(self.row(name)["status"], "Completed")

    def test_an_import_that_did_not_finish_says_why_and_keeps_its_source(self) -> None:
        cases = (
            (
                "Incomplete",
                {"return_value": finished(vandelay.ExitStatus.PARTIAL, created=7, failed=2)},
                7,
                2,
            ),
            ("Unexpected", {"return_value": finished(3)}, 0, 0),
            ("Timed Out", {"side_effect": subprocess.TimeoutExpired("vandelay", 1)}, 0, 0),
            ("Unexpected", {"side_effect": vandelay.SummaryMissingError("")}, 0, 0),
        )
        for failure, written, copied, failed in cases:
            with self.subTest(failure=failure, written=written):
                self.write.configure_mock(**{"return_value": None, "side_effect": None, **written})
                name = self.start()
                provider_import.run(name)

                row = self.row(name)
                self.assertEqual((row["status"], row["failure"]), ("Failed", failure))
                self.assertEqual((row["messages_copied"], row["messages_failed"]), (copied, failed))
                self.assertTrue(os.path.exists(transfer.get_directory(name)))
                self.assertEqual(frappe.get_doc(DOCTYPE, name).get_password("password"), "gmail-app-password")
                provider_import.discard(user=OWNER, name=name)
                self.assertFalse(os.path.exists(transfer.get_directory(name)))

    def test_an_import_is_only_its_owners(self) -> None:
        with self.assertRaises(frappe.PermissionError):
            provider_import.start(
                user=OTHER, account=ACCOUNT, provider="Gmail", email_address="me@gmail.com", password="p"
            )
        name = self.start()
        provider_import.run(name)

        self.assertEqual(provider_import.get_imports(OTHER, ACCOUNT), [])
        with self.assertRaises(frappe.DoesNotExistError):
            provider_import.discard(user=OTHER, name=name)
        with self.assertRaises(frappe.DoesNotExistError):
            provider_import.resume(user=OTHER, name=name, password="p")

    def test_an_account_takes_one_import_at_a_time_and_a_running_one_stays(self) -> None:
        name = self.start()
        with self.assertRaises(frappe.ValidationError):
            self.start()
        with self.assertRaises(frappe.ValidationError):
            provider_import.discard(user=OWNER, name=name)
        with self.assertRaises(frappe.ValidationError):
            provider_import.resume(user=OWNER, name=name)

    def test_a_machine_vandelay_has_no_build_for_refuses_to_start(self) -> None:
        self.assertTrue(provider_import.is_available())
        self.patch(vandelay.platform, "machine", return_value="riscv64")
        self.assertFalse(provider_import.is_available())
        with self.assertRaises(frappe.ValidationError):
            self.start()

    def test_a_dead_job_is_failed_and_an_abandoned_source_is_forgotten(self) -> None:
        self.write.return_value = finished(3)
        abandoned = self.start()
        provider_import.run(abandoned)
        frappe.db.set_value(
            DOCTYPE, abandoned, "modified", add_days(now_datetime(), -8), update_modified=False
        )
        stalled = self.start()
        frappe.db.set_value(DOCTYPE, stalled, "modified", add_days(now_datetime(), -1), update_modified=False)

        provider_import.expire()

        row = self.row(stalled)
        self.assertEqual((row["status"], row["failure"]), ("Failed", "Timed Out"))
        self.assertFalse(os.path.exists(transfer.get_directory(abandoned)))
        doc = frappe.get_doc(DOCTYPE, abandoned)
        self.assertIsNone(doc.get_password("password", raise_exception=False))
        with self.assertRaises(frappe.ValidationError):
            provider_import.resume(user=OWNER, name=abandoned)


class TestProviderImportSource(UnitTestCase):
    def answers(self, *addresses: str):
        return mock.patch.object(
            sources.socket,
            "getaddrinfo",
            return_value=[(2, 1, 6, "", (address, 993)) for address in addresses],
        )

    def test_a_named_provider_keeps_its_own_server(self) -> None:
        source = sources.get_source("Gmail", " Me@Gmail.com ", host="10.0.0.5", port=25)
        self.assertEqual((source.url, source.login), ("imaps://imap.gmail.com:993", "Me@Gmail.com"))

    def test_another_server_must_be_on_the_public_internet(self) -> None:
        with self.answers("8.8.8.8"):
            self.assertEqual(
                sources.get_source("Other", "me@example.com", "IMAP.example.com").url,
                "imaps://imap.example.com:993",
            )
        for addresses in (("10.0.0.5",), ("127.0.0.1",), ("8.8.8.8", "192.168.1.9"), ("169.254.169.254",)):
            with self.subTest(addresses=addresses), self.answers(*addresses):
                with self.assertRaises(frappe.ValidationError):
                    sources.get_source("Other", "me@example.com", "imap.example.com")

    def test_a_malformed_source_is_refused(self) -> None:
        cases = (
            ("Fastmail", "me@example.com", None, None),
            ("Gmail", "not an address", None, None),
            ("Other", "me@example.com", "", None),
            ("Other", "me@example.com", "--allow-cleartext", None),
            ("Other", "me@example.com", "imap.example.com", 70000),
        )
        for provider, email_address, host, port in cases:
            with self.subTest(provider=provider, email_address=email_address, host=host, port=port):
                with self.answers("8.8.8.8"), self.assertRaises(frappe.ValidationError):
                    sources.get_source(provider, email_address, host, port)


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
        printed = subprocess.CompletedProcess([], 0, stdout=EXPORTED, stderr="")
        source = sources.Source("imap.example.com", 993, "me@example.com")
        with (
            mock.patch.object(vandelay, "get_binary", return_value="/usr/local/bin/vandelay"),
            mock.patch.object(vandelay.subprocess, "run", return_value=printed) as run,
        ):
            vandelay.read(source, "app-password", "/srv/archive.sqlite", timeout=60)

        command = run.call_args.args[0]
        self.assertEqual(
            command[:5],
            [
                "/usr/local/bin/vandelay",
                "import",
                "imap",
                "--url=imaps://imap.example.com:993",
                "--auth-basic=me@example.com",
            ],
        )
        self.assertEqual(command[-1], "/srv/archive.sqlite")
        self.assertNotIn("app-password", " ".join(command))
        self.assertEqual(run.call_args.kwargs["env"]["VANDELAY_PASSWORD"], "app-password")

    def test_a_run_that_prints_no_counts_is_not_taken_for_a_success(self) -> None:
        silent = subprocess.CompletedProcess([], 0, stdout="", stderr="")
        target = vandelay.Target("https://mail.example.test", "me@example.test", "a1", True)
        with (
            mock.patch.object(vandelay, "get_binary", return_value="/usr/local/bin/vandelay"),
            mock.patch.object(vandelay.subprocess, "run", return_value=silent),
            self.assertRaises(vandelay.SummaryMissingError),
        ):
            vandelay.write(target, "app-password", "/srv/archive.sqlite", timeout=60)
