# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Importing mail, calendars, contacts and filters from elsewhere. The rows are real; Vandelay,
the program that moves them, is a stand-in that answers as the real one does."""

import glob
import hashlib
import io
import itertools
import os
import shutil
import subprocess
import tarfile
import tempfile
import uuid
import zipfile
from unittest import mock

import frappe
import requests
from frappe.tests import IntegrationTestCase, UnitTestCase
from frappe.utils import add_days, now_datetime
from frappe.utils.password import set_encrypted_password

from suite.mail import provider_import
from suite.mail.provider_import import sources, transfer, uploads, vandelay
from suite.tests.utils import ensure_user

DOCTYPE = "Provider Import"
ACCOUNT = "provider-import-test-account"
OWNER = "provider-import-owner@example.test"
OTHER = "provider-import-other@example.test"
SUITE_LOGIN = "owner@mail.example.test"
SUITE_PASSWORD = "suite-app-password"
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


def finished(
    status: int = 0, *, created: int = 4, matched: int = 1, failed: int = 0, **others: tuple[int, int, int]
) -> vandelay.Run:
    """A step that ended. ``others`` are further rows of its table, as created, matched, failed."""

    counts = {
        "Mailboxes": {"Created": 2, "Matched": 5, "Failed": 0},
        "Emails": {"Created": created, "Fetched": created, "Matched": matched, "Failed": failed},
    }
    for type, (made, matching, failing) in others.items():
        row = {"Created": made, "Fetched": made, "Matched": matching, "Failed": failing}
        counts[type.replace("_", " ")] = row
    return vandelay.Run(status, counts if status in (0, 5) else {}, "printed by vandelay")


def without_mail(**others: tuple[int, int, int]) -> vandelay.Run:
    """A step that moved no mail, only ``others``."""

    run = finished(**others)
    mail = ("Mailboxes", "Emails")
    return vandelay.Run(0, {type: row for type, row in run.counts.items() if type not in mail}, "")


def result(type: str, copied: int, skipped: int, failed: int) -> dict:
    return {"type": type, "copied": copied, "skipped": skipped, "failed": failed}


def zipped(entries: dict[str, bytes]) -> bytes:
    packed = io.BytesIO()
    with zipfile.ZipFile(packed, "w") as archive:
        for name, content in entries.items():
            archive.writestr(name, content)
    return packed.getvalue()


def counted(*, new: int = 4, present: int = 0) -> vandelay.Run:
    return vandelay.Run(0, {"Emails": {"New": new, "Vanished": 0, "Present": present}}, "")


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

        self.count = self.patch(vandelay, "count", return_value=counted())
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

    def keep_an_archive(self, source, password, archive, *, timeout, watch) -> vandelay.Run:
        with open(archive, "w") as file:
            file.write("archive")
        return finished()

    def start_one_that_fails(self) -> str:
        """An import whose write failed."""

        self.write.return_value = finished(3)
        name = self.start()
        provider_import.run(name)
        self.enqueue.reset_mock()
        return name

    def start(self, **overrides) -> str:
        source = {"provider": "Gmail", "email_address": "me@gmail.com", "password": "gmail-app-password"}
        return provider_import.start(user=OWNER, account=ACCOUNT, **{**source, **overrides})["name"]

    def row(self, name: str) -> dict:
        return next(row for row in provider_import.get_imports(OWNER, ACCOUNT) if row["name"] == name)

    def upload(self, entries: dict[str, bytes], *, owner: str = OWNER, name: str = "mail.zip") -> str:
        """A private file ``owner`` uploaded: an archive of ``entries`` like no other."""

        content = zipped({**entries, "made-for": frappe.generate_hash().encode()})
        file = frappe.get_doc({"doctype": "File", "file_name": name, "is_private": 1, "content": content})
        file.insert(ignore_permissions=True)
        frappe.db.set_value("File", file.name, "owner", owner)
        self.addCleanup(frappe.delete_doc, "File", file.name, force=True, ignore_missing=True)
        return file.file_url

    def uploaded(self, file_url: str) -> list[str]:
        return frappe.get_all("File", {"file_url": file_url}, pluck="name")

    def test_a_completed_import_reports_what_was_copied_and_forgets_the_source(self) -> None:
        name = self.start()
        self.assertEqual(uuid.UUID(name).version, 7)
        self.assertEqual(self.row(name)["status"], "Queued")
        self.enqueue.assert_called_once_with(name)

        provider_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["failure"]), ("Completed", ""))
        self.assertEqual(row["results"], [result("Mailboxes", 2, 5, 0), result("Emails", 4, 1, 0)])
        source, password, _archive = self.read.call_args.args
        self.assertEqual(
            (source.address, source.login, password),
            ("imaps://imap.gmail.com:993", "me@gmail.com", "gmail-app-password"),
        )
        self.assertEqual(self.write.call_args.kwargs["objects"], "mailbox,email")
        target, password, _archive = self.write.call_args.args
        self.assertEqual((target.login, target.account, password), (SUITE_LOGIN, ACCOUNT, SUITE_PASSWORD))
        doc = frappe.get_doc(DOCTYPE, name)
        self.assertIsNone(doc.get_password("password", raise_exception=False))
        self.assertFalse(doc.password)
        self.assertFalse(os.path.exists(transfer.get_directory(name)))

    def test_a_running_import_says_how_far_it_is_and_when_its_step_should_end(self) -> None:
        name = self.start()
        seen = {}

        def read_two_of_four(source, password, archive, *, timeout, watch) -> vandelay.Run:
            watch(2)
            seen["reading"] = self.row(name)
            return finished(created=4)

        def write_three_of_five(target, password, archive, *, objects, timeout, watch) -> vandelay.Run:
            seen["read"] = self.row(name)
            watch(3)
            seen["copying"] = self.row(name)
            return finished(created=5, matched=0)

        self.count.return_value = counted(new=4, present=1)
        self.read.side_effect = read_two_of_four
        self.write.side_effect = write_three_of_five
        self.patch(transfer, "time", monotonic=mock.Mock(side_effect=itertools.count(0, 30).__next__))
        provider_import.run(name)

        def progress(row: dict) -> tuple:
            return row["stage"], row["messages_found"], row["messages_read"], row["messages_written"]

        self.assertEqual(progress(seen["reading"]), ("Reading", 5, 3, 0))
        self.assertEqual(seen["reading"]["progress"], 30)
        self.assertIn(seen["reading"]["seconds_left"], (29, 30))
        self.assertEqual(progress(seen["read"]), ("Copying", 5, 5, 0))
        self.assertEqual((seen["read"]["progress"], seen["read"]["seconds_left"]), (50, None))
        self.assertEqual(progress(seen["copying"]), ("Copying", 5, 5, 3))
        self.assertEqual(seen["copying"]["progress"], 80)
        self.assertIn(seen["copying"]["seconds_left"], (19, 20))
        done = self.row(name)
        self.assertEqual(progress(done), ("", 5, 5, 5))
        self.assertEqual((done["status"], done["progress"], done["seconds_left"]), ("Completed", 100, None))

    def test_a_refused_sign_in_fails_and_resumes_with_a_new_password(self) -> None:
        self.count.return_value = finished(vandelay.ExitStatus.CONNECTION)
        name = self.start()
        provider_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["failure"]), ("Failed", "Provider Refused"))
        self.write.assert_not_called()

        self.read.assert_not_called()
        self.count.return_value = counted()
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
                [result("Mailboxes", 2, 5, 0), result("Emails", 7, 1, 2)],
            ),
            ("Unexpected", {"return_value": finished(3)}, []),
            ("Timed Out", {"side_effect": subprocess.TimeoutExpired("vandelay", 1)}, []),
            ("Unexpected", {"side_effect": vandelay.SummaryMissingError("")}, []),
        )
        for failure, written, results in cases:
            with self.subTest(failure=failure, written=written):
                self.write.configure_mock(**{"return_value": None, "side_effect": None, **written})
                name = self.start()
                provider_import.run(name)

                row = self.row(name)
                self.assertEqual((row["status"], row["failure"]), ("Failed", failure))
                self.assertEqual(row["results"], results)
                self.assertTrue(os.path.exists(transfer.get_directory(name)))
                self.assertEqual(frappe.get_doc(DOCTYPE, name).get_password("password"), "gmail-app-password")

    def test_an_import_is_only_its_owners(self) -> None:
        with self.assertRaises(frappe.PermissionError):
            provider_import.start(
                user=OTHER, account=ACCOUNT, provider="Gmail", email_address="me@gmail.com", password="p"
            )
        name = self.start()
        provider_import.run(name)

        self.assertEqual(provider_import.get_imports(OTHER, ACCOUNT), [])
        with self.assertRaises(frappe.DoesNotExistError):
            provider_import.cancel(user=OTHER, name=name)
        with self.assertRaises(frappe.DoesNotExistError):
            provider_import.resume(user=OTHER, name=name, password="p")

    def test_history_pages_through_only_the_persons_own_imports_into_any_account(self) -> None:
        from suite.mail.api import provider_imports as api

        def kept(name: str, user: str, source: str, status: str, age: int, account: str = ACCOUNT) -> None:
            fields = {"doctype": DOCTYPE, "name": name, "user": user, "account": account}
            row = frappe.get_doc({**fields, "source": source, "status": status, "provider": "Other"})
            row.creation = add_days(now_datetime(), -age)
            row.db_insert()

        kept("history-1", OWNER, "IMAP", "Completed", 5)
        kept("history-2", OWNER, "CalDAV", "Failed", 4, account="provider-import-second-account")
        kept("history-3", OWNER, "IMAP", "Failed", 3)
        kept("history-4", OTHER, "IMAP", "Completed", 2)
        kept("history-5", OWNER, "CardDAV", "Completed", 1)

        def names(user: str = OWNER, **asked) -> tuple[list[str], int]:
            page = provider_import.get_history(user, **asked)
            return [row["name"] for row in page["items"]], page["total"]

        self.assertEqual(names(), (["history-5", "history-3", "history-2", "history-1"], 4))
        self.assertEqual(names(OTHER), (["history-4"], 1))
        self.assertEqual(names(status="Failed"), (["history-3", "history-2"], 2))
        self.assertEqual(names(source="IMAP"), (["history-3", "history-1"], 2))
        self.assertEqual(names(status="Completed", source="IMAP"), (["history-1"], 1))
        self.assertEqual(names(start=1, page_length=2), (["history-3", "history-2"], 4))
        self.assertEqual(names(start=3, page_length=2), (["history-1"], 4))

        self.addCleanup(frappe.set_user, frappe.session.user)
        frappe.set_user(OTHER)
        self.assertEqual([row["name"] for row in api.get_provider_import_history()["items"]], ["history-4"])

    def test_a_system_manager_starts_an_import_for_someone_else_from_the_desk(self) -> None:
        source = {"doctype": DOCTYPE, "provider": "Gmail", "email_address": "me@gmail.com"}
        source.update({"user": OWNER, "account": ACCOUNT, "password": "gmail-app-password"})
        manager = "provider-import-manager@example.test"
        ensure_user(manager)
        frappe.get_doc("User", manager).add_roles("System Manager")
        self.addCleanup(frappe.set_user, frappe.session.user)

        frappe.set_user(OTHER)
        with self.assertRaises(frappe.PermissionError):
            frappe.get_doc(source).insert()

        frappe.set_user(manager)
        with self.assertRaises(frappe.PermissionError):
            frappe.get_doc({**source, "user": OTHER}).insert()
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({**source, "password": ""}).insert()
        doc = frappe.get_doc({**source, "status": "Completed", "retries": 3}).insert()

        self.enqueue.assert_called_once_with(doc.name)
        row = self.row(doc.name)
        self.assertEqual((row["status"], row["retries_left"], row["account"]), ("Queued", 0, ACCOUNT))
        provider_import.run(doc.name)
        self.assertEqual(self.row(doc.name)["status"], "Completed")
        self.assertEqual(self.read.call_args.args[1], "gmail-app-password")
        self.assertTrue(frappe.has_permission(DOCTYPE, "write"))
        self.assertTrue(frappe.has_permission(DOCTYPE, "write", doc=frappe.new_doc(DOCTYPE)))
        self.assertFalse(frappe.has_permission(DOCTYPE, "write", doc=doc.name))

        file_url = self.upload({"Takeout/c.vcf": b"BEGIN:VCARD"}, owner=manager)
        takeout = {"doctype": DOCTYPE, "user": OWNER, "account": ACCOUNT, "source": "Takeout"}
        doc = frappe.get_doc({**takeout, "file": file_url}).insert()
        provider_import.run(doc.name)
        self.assertEqual(self.read.call_args.args[0].arguments[:2], ["import", "takeout"])
        self.assertEqual((self.row(doc.name)["status"], self.uploaded(file_url)), ("Completed", []))

    def test_an_account_takes_one_import_at_a_time(self) -> None:
        name = self.start()
        with self.assertRaises(frappe.ValidationError):
            self.start()
        with self.assertRaises(frappe.ValidationError):
            provider_import.resume(user=OWNER, name=name)

    def test_a_failed_import_is_tried_again_until_its_retries_run_out(self) -> None:
        name = self.start_one_that_fails()
        self.assertEqual(self.row(name)["retries_left"], 3)

        for left in (2, 1, 0):
            provider_import.retry()
            self.assertEqual(self.row(name)["status"], "Queued")
            self.enqueue.assert_called_once_with(name)
            self.enqueue.reset_mock()
            provider_import.run(name)
            row = self.row(name)
            self.assertEqual((row["status"], row["retries_left"]), ("Failed", left))

            self.assertEqual(os.path.exists(transfer.get_directory(name)), bool(left))

        provider_import.retry()
        self.assertEqual(self.row(name)["status"], "Failed")
        self.enqueue.assert_not_called()
        self.assertIsNone(frappe.get_doc(DOCTYPE, name).get_password("password", raise_exception=False))
        with self.assertRaises(frappe.ValidationError):
            provider_import.resume(user=OWNER, name=name)

        provider_import.resume(user=OWNER, name=name, password="gmail-app-password")
        provider_import.run(name)
        self.assertEqual(self.row(name)["retries_left"], 3)
        self.assertTrue(os.path.exists(transfer.get_directory(name)))

    def test_an_import_that_ends_again_keeps_only_what_its_last_run_wrote(self) -> None:
        self.write.return_value = finished(vandelay.ExitStatus.PARTIAL, created=7, failed=2)
        name = self.start()
        provider_import.run(name)
        self.assertEqual(len(self.row(name)["results"]), 2)

        self.write.return_value = finished(created=0, matched=9)
        provider_import.retry()
        provider_import.run(name)

        row = self.row(name)
        self.assertEqual(row["status"], "Completed")
        self.assertEqual(row["results"], [result("Mailboxes", 2, 5, 0), result("Emails", 0, 9, 0)])

    def test_only_the_newest_import_of_an_account_with_its_password_kept_is_tried_again(self) -> None:
        older = self.start_one_that_fails()
        newer = self.start_one_that_fails()

        provider_import.retry()
        self.assertEqual((self.row(older)["status"], self.row(newer)["status"]), ("Failed", "Queued"))

        provider_import.run(newer)
        transfer.forget_source(newer)
        self.enqueue.reset_mock()
        provider_import.retry()
        self.assertEqual(self.row(newer)["status"], "Failed")
        self.enqueue.assert_not_called()

    def test_a_cancelled_import_stops_its_step_keeps_its_row_and_forgets_the_source(self) -> None:
        name = self.start()

        def cancel_while_reading(source, password, archive, *, timeout, watch) -> vandelay.Run:
            self.keep_an_archive(source, password, archive, timeout=timeout, watch=watch)
            watch(1)
            provider_import.cancel(user=OWNER, name=name)
            watch(2)
            return finished()

        self.read.side_effect = cancel_while_reading
        provider_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["stage"], row["messages_read"]), ("Cancelled", "", 1))
        self.write.assert_not_called()
        self.assertFalse(os.path.exists(transfer.get_directory(name)))
        self.assertIsNone(frappe.get_doc(DOCTYPE, name).get_password("password", raise_exception=False))
        provider_import.retry()
        self.assertEqual(self.row(name)["status"], "Cancelled")
        for refused in (provider_import.cancel, provider_import.resume):
            with self.assertRaises(frappe.ValidationError):
                refused(user=OWNER, name=name)

        again = self.start()
        provider_import.cancel(user=OWNER, name=again)
        self.read.reset_mock()
        provider_import.run(again)
        self.assertEqual(self.row(again)["status"], "Cancelled")
        self.read.assert_not_called()

    def test_each_server_is_read_at_its_own_address_and_written_as_its_own_items(self) -> None:
        dav = {"email_address": "me@icloud.com", "password": "app-password"}
        cases = (
            (
                {"source": "CalDAV", "provider": "iCloud", **dav},
                ["import", "caldav", "--url=https://caldav.icloud.com", "--auth-basic=me@icloud.com"],
                "calendar,calendarevent",
            ),
            (
                {"source": "CardDAV", "provider": "Other", **dav, "url": "https://dav.example.com/me/"},
                ["import", "carddav", "--url=https://dav.example.com/me/", "--auth-basic=me@icloud.com"],
                "addressbook,contactcard",
            ),
            (
                {"source": "ManageSieve", "provider": "Gmail", **dav, "host": "Sieve.Example.com"},
                [
                    "import",
                    "managesieve",
                    "--url=sieve://sieve.example.com:4190",
                    "--auth-basic=me@icloud.com",
                ],
                "sievescript",
            ),
        )
        for started, arguments, objects in cases:
            with self.subTest(source=started["source"]):
                name = self.start(**started)
                provider_import.run(name)

                source, password, _archive = self.read.call_args.args
                self.assertEqual((source.arguments, password), (arguments, "app-password"))
                self.assertEqual(self.write.call_args.kwargs["objects"], objects)
                self.assertEqual(self.row(name)["status"], "Completed")
        self.count.assert_not_called()

    def test_an_import_without_mail_is_halfway_once_read_and_reports_each_kind_of_item(self) -> None:
        cases = (
            (
                {"source": "CalDAV", "provider": "iCloud", "email_address": "me@icloud.com"},
                {"Calendar_events": (40, 0, 1)},
                {"Calendars": (1, 1, 0), "Calendar_events": (37, 2, 0)},
                [result("Calendars", 1, 1, 0), result("Calendar events", 37, 2, 1)],
            ),
            (
                {"source": "CardDAV", "provider": "Yahoo", "email_address": "me@yahoo.com"},
                {"Contact_cards": (80, 0, 1)},
                {"Address_books": (1, 0, 0), "Contact_cards": (77, 3, 2)},
                [result("Address books", 1, 0, 0), result("Contact cards", 77, 3, 3)],
            ),
        )
        for started, read, written, results in cases:
            with self.subTest(source=started["source"]):
                name = self.start(**started)
                seen = {}

                def read_items(source, password, archive, *, timeout, watch, name=name, read=read):
                    watch(0)
                    seen["reading"] = self.row(name)
                    return without_mail(**read)

                def write_items(
                    target, password, archive, *, objects, timeout, watch, name=name, written=written
                ):
                    watch(0)
                    seen["copying"] = self.row(name)
                    return without_mail(**written)

                self.read.side_effect = read_items
                self.write.side_effect = write_items
                provider_import.run(name)

                def progress(row: dict) -> tuple:
                    return row["stage"], row["progress"], row["messages_found"], row["seconds_left"]

                self.assertEqual(progress(seen["reading"]), ("Reading", 0, 0, None))
                self.assertEqual(progress(seen["copying"]), ("Copying", 50, 0, None))
                row = self.row(name)
                self.assertEqual((row["status"], row["progress"]), ("Completed", 100))
                messages = (row["messages_found"], row["messages_read"], row["messages_written"])
                self.assertEqual(messages, (0, 0, 0))
                self.assertEqual(row["results"], results)

    def test_an_uploaded_maildir_is_extracted_and_read_and_deleted_as_its_import_ends(self) -> None:
        file_url = self.upload({"export/Maildir/cur/1.host:2,S": b"Subject: one\n\n"}, name="Mail.ZIP")
        on_disk = frappe.get_doc("File", self.uploaded(file_url)[0]).get_full_path()
        name = self.start(source="Maildir", file=file_url, provider="Gmail", email_address="", password="")
        seen = {}

        def read_the_folder(source, password, archive, *, timeout, watch) -> vandelay.Run:
            seen["folders"] = sorted(os.listdir(source.path))
            seen["arguments"] = source.arguments
            return self.keep_an_archive(source, password, archive, timeout=timeout, watch=watch)

        def write_some(target, password, archive, *, objects, timeout, watch) -> vandelay.Run:
            seen["found"] = self.row(name)["messages_found"]
            watch(2)
            seen["copying"] = self.row(name)
            return finished(Calendar_events=(9, 9, 9))

        self.read.side_effect = read_the_folder
        self.write.side_effect = write_some
        provider_import.run(name)

        root = os.path.join(transfer.get_directory(name), "files", "export", "Maildir")
        self.assertEqual(seen["arguments"], ["import", "maildir", root])
        self.assertEqual(seen["folders"], ["cur", "new", "tmp"])
        self.count.assert_not_called()
        self.assertEqual(self.write.call_args.kwargs["objects"], "mailbox,email")
        self.assertEqual((seen["found"], seen["copying"]["messages_written"]), (4, 2))
        self.assertEqual(seen["copying"]["progress"], 75)
        row = self.row(name)
        self.assertEqual((row["status"], row["source"]), ("Completed", "Maildir"))
        self.assertEqual(row["results"][:2], [result("Mailboxes", 2, 5, 0), result("Emails", 4, 1, 0)])
        self.assertFalse(os.path.exists(transfer.get_directory(name)))
        self.assertEqual(self.uploaded(file_url), [])
        self.assertFalse(os.path.exists(on_disk))

    def test_an_archive_is_uploaded_in_parts_past_the_attachment_limit_and_swept_if_unused(self) -> None:
        packed = io.BytesIO()
        with zipfile.ZipFile(packed, "w") as archive:
            archive.writestr("Maildir/cur/one.eml", b"Subject: one\r\n\r\none\r\n")
        content = packed.getvalue()
        half = len(content) // 2
        self.addCleanup(frappe.set_user, frappe.session.user)
        frappe.set_user(OWNER)

        for refused in (
            {"filename": "mail.exe", "part": content, "offset": 0, "size": len(content)},
            {"filename": "mail.zip", "part": b"x", "offset": 0, "size": uploads.MAX_UPLOAD_BYTES + 1},
            {"filename": "mail.zip", "part": content, "offset": 0, "size": half},
            {"filename": "mail.zip", "part": content[half:], "offset": half, "size": len(content)},
        ):
            with self.subTest(refused=refused["filename"], size=refused["size"]):
                with self.assertRaises(frappe.ValidationError):
                    uploads.receive(**refused)

        self.assertGreater(uploads.MAX_UPLOAD_BYTES, 25 * 1024 * 1024)
        self.assertIsNone(uploads.receive("mail.zip", content[:half], offset=0, size=len(content)))
        uploaded = uploads.receive("../mail.zip", content[half:], offset=half, size=len(content))
        on_disk = frappe.get_doc("File", uploaded.name).get_full_path()
        with open(on_disk, "rb") as file:
            self.assertEqual(file.read(), content)
        self.assertEqual(os.path.dirname(on_disk), frappe.get_site_path("private", "files"))

        frappe.set_user("Administrator")
        name = self.start(source="Maildir", file=uploaded.file_url)
        provider_import.run(name)
        self.assertEqual(self.row(name)["status"], "Completed")
        self.assertFalse(os.path.exists(on_disk))

        frappe.set_user(OWNER)
        unused = uploads.receive("mail.zip", content, offset=0, size=len(content))
        fresh = uploads.receive("new.zip", content, offset=0, size=len(content))
        uploads.receive("cut.zip", content[:half], offset=0, size=len(content))
        frappe.set_user("Administrator")
        part = next(
            os.path.join(frappe.get_site_path("private", "files"), entry)
            for entry in os.listdir(frappe.get_site_path("private", "files"))
            if entry.startswith(uploads.PARTIAL)
        )
        self.addCleanup(uploads.discard, fresh.name)
        self.addCleanup(
            lambda: [os.remove(left) for left in glob.glob(f"{os.path.dirname(part)}/{uploads.PARTIAL}*")]
        )
        frappe.db.set_value("File", unused.name, "creation", add_days(now_datetime(), -2))
        os.utime(part, (0, 0))
        unused_on_disk = frappe.get_doc("File", unused.name).get_full_path()

        provider_import.expire()
        frappe.db.commit()

        self.assertFalse(frappe.db.exists("File", unused.name))
        self.assertFalse(os.path.exists(unused_on_disk))
        self.assertFalse(os.path.exists(part))
        self.assertTrue(frappe.db.exists("File", fresh.name))

    def test_an_upload_must_be_an_archive_of_the_persons_own(self) -> None:
        entries = {"cur/1": b"Subject: one\n\n"}
        someone_elses = self.upload(entries, owner=OTHER)
        taken = self.upload(entries)
        frappe.db.set_value(
            "File", self.uploaded(taken), {"attached_to_doctype": "User", "attached_to_name": OWNER}
        )
        refused = (
            None,
            "/private/files/never-uploaded.zip",
            self.upload(entries, name="mail.eml"),
            someone_elses,
            taken,
        )
        for file_url in refused:
            with self.subTest(file=file_url), self.assertRaises(frappe.ValidationError):
                self.start(source="Takeout", file=file_url)
        self.assertEqual(len(self.uploaded(someone_elses)), 1)

    def test_an_upload_that_is_refused_fails_for_good_and_is_deleted(self) -> None:
        file_url = self.upload({"Takeout/../../outside.mbox": b"From a@example.com\n"})
        name = self.start(source="Takeout", file=file_url)
        provider_import.run(name)

        row = self.row(name)
        self.assertEqual(
            (row["status"], row["failure"], row["can_resume"]), ("Failed", "File Refused", False)
        )
        self.read.assert_not_called()
        self.assertEqual(self.uploaded(file_url), [])
        self.assertFalse(os.path.exists(transfer.get_directory(name)))
        self.enqueue.reset_mock()
        provider_import.retry()
        self.enqueue.assert_not_called()
        with self.assertRaises(frappe.ValidationError) as refusal:
            provider_import.resume(user=OWNER, name=name, password="never-asked-for")
        self.assertNotIn("password", str(refusal.exception))

    def test_a_failed_upload_import_is_tried_again_from_its_upload_until_that_is_deleted(self) -> None:
        file_url = self.upload({"Takeout/Mail/All mail.mbox": b"From a@example.com\n"})
        self.write.return_value = finished(3)
        name = self.start(source="Takeout", file=file_url)
        frappe.db.set_value(DOCTYPE, name, "max_retries", 1)
        provider_import.run(name)

        self.assertEqual((self.row(name)["can_resume"], len(self.uploaded(file_url))), (True, 1))
        provider_import.retry()
        self.assertEqual(self.row(name)["status"], "Queued")
        provider_import.run(name)

        tree = os.path.join(transfer.get_directory(name, create=False), "files")
        self.assertEqual([call.args[0].path for call in self.read.call_args_list], [tree, tree])
        row = self.row(name)
        self.assertEqual((row["status"], row["retries_left"], row["can_resume"]), ("Failed", 0, False))
        self.assertEqual(self.uploaded(file_url), [])
        self.assertFalse(os.path.exists(tree))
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
        self.write.return_value = finished()
        completed = self.start()
        provider_import.run(completed)
        cancelled = self.start()
        provider_import.cancel(user=OWNER, name=cancelled)
        waiting = self.start_one_that_fails()
        for name in (completed, cancelled, "an-import-that-was-deleted"):
            os.makedirs(transfer.get_directory(name), exist_ok=True)
        stalled = self.start()
        for name in (cancelled, stalled):
            frappe.db.set_value(
                DOCTYPE, name, "modified", add_days(now_datetime(), -1), update_modified=False
            )

        provider_import.expire()

        for name in (completed, cancelled, "an-import-that-was-deleted"):
            self.assertFalse(os.path.exists(transfer.get_directory(name)), name)
        self.assertTrue(os.path.exists(transfer.get_directory(waiting)))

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
        source = sources.get_source("IMAP", "Gmail", " Me@Gmail.com ", host="10.0.0.5", port=25)
        self.assertEqual((source.address, source.login), ("imaps://imap.gmail.com:993", "Me@Gmail.com"))

    def test_another_server_must_be_on_the_public_internet(self) -> None:
        with self.answers("8.8.8.8"):
            self.assertEqual(
                sources.get_source("IMAP", "Other", "me@example.com", "IMAP.example.com").address,
                "imaps://imap.example.com:993",
            )
        for addresses in (("10.0.0.5",), ("127.0.0.1",), ("8.8.8.8", "192.168.1.9"), ("169.254.169.254",)):
            with self.subTest(addresses=addresses), self.answers(*addresses):
                with self.assertRaises(frappe.ValidationError):
                    sources.get_source("IMAP", "Other", "me@example.com", "imap.example.com")

    def test_calendars_contacts_and_filters_each_have_their_own_server(self) -> None:
        cases = (
            ("CalDAV", "iCloud", {}, "https://caldav.icloud.com"),
            ("CalDAV", "Yahoo", {}, "https://caldav.calendar.yahoo.com"),
            ("CardDAV", "iCloud", {}, "https://contacts.icloud.com"),
            ("CardDAV", "Yahoo", {"url": "https://10.0.0.5"}, "https://carddav.address.yahoo.com"),
            (
                "CalDAV",
                "Other",
                {"url": " https://Dav.example.com:8443/cal/me "},
                "https://Dav.example.com:8443/cal/me",
            ),
            ("ManageSieve", "Other", {"host": "mail.example.com"}, "sieve://mail.example.com:4190"),
            (
                "ManageSieve",
                "Other",
                {"host": "mail.example.com", "port": 2000},
                "sieve://mail.example.com:2000",
            ),
        )
        for kind, provider, server, address in cases:
            with self.subTest(kind=kind, provider=provider, server=server), self.answers("8.8.8.8"):
                source = sources.get_source(kind, provider, "me@example.com", **server)
                self.assertEqual(source.address, address)
                self.assertNotIn("--allow-cleartext", source.arguments)

    def test_a_calendar_or_contacts_address_must_be_https_on_the_public_internet(self) -> None:
        refused = (
            "",
            "http://dav.example.com/",
            "dav.example.com",
            "https://me:secret@dav.example.com/",
            "https://dav.example.com/cal?as=admin",
            "https://dav.example.com/cal#me",
            "https://dav.example.com/ --allow-cleartext",
            "https://--allow-cleartext/",
            "https://[::1]/",
            "https://dav.example.com:99999/",
        )
        for url in refused:
            with self.subTest(url=url), self.answers("8.8.8.8"), self.assertRaises(frappe.ValidationError):
                sources.get_source("CalDAV", "Other", "me@example.com", url=url)
        with self.answers("192.168.1.9") as resolve, self.assertRaises(frappe.ValidationError):
            sources.get_source("CardDAV", "Other", "me@example.com", url="https://dav.example.com:8443/")
        self.assertEqual(resolve.call_args.args[:2], ("dav.example.com", 8443))

    def test_a_server_of_ones_own_takes_a_user_name_and_a_named_one_an_email_address(self) -> None:
        with self.answers("8.8.8.8"):
            source = sources.get_source("ManageSieve", "Other", " leo ", "mail.example.com")
        self.assertEqual(source.login, "leo")
        for provider, login in (("iCloud", "leo"), ("Other", "leo smith"), ("Other", "")):
            with self.subTest(provider=provider, login=login), self.answers("8.8.8.8"):
                with self.assertRaises(frappe.ValidationError):
                    sources.get_source("CalDAV", provider, login, url="https://dav.example.com/")

    def test_a_malformed_source_is_refused(self) -> None:
        with self.assertRaises(frappe.ValidationError):
            sources.get_source("POP3", "Gmail", "me@example.com")
        with self.assertRaises(frappe.ValidationError):
            sources.get_source("CalDAV", "Gmail", "me@gmail.com")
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
                    sources.get_source("IMAP", provider, email_address, host, port)


class TestUploads(UnitTestCase):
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

    def tar(self, *members: tarfile.TarInfo, content: bytes = b"") -> str:
        path = os.path.join(self.directory, "upload.tar.gz")
        with tarfile.open(path, "w:gz") as archive:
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

    def test_an_archive_of_plain_files_is_extracted_inside_the_imports_directory(self) -> None:
        for upload in (
            self.zip({"Takeout/Mail/All mail.mbox": b"mail", "Takeout/Contacts/": b""}),
            self.tar(self.member("Takeout", tarfile.DIRTYPE), self.member("Takeout/c.vcf"), content=b"card"),
        ):
            with self.subTest(upload=upload):
                tree = uploads.extract(upload, tempfile.mkdtemp(dir=self.inside))
                self.assertEqual(os.path.basename(tree), "files")
                self.assertEqual(os.listdir(tree), ["Takeout"])
        self.assertEqual(len(self.extracted()), 2)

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
            with self.subTest(what=what), self.assertRaises(uploads.UploadRefusedError):
                uploads.extract(upload(), tempfile.mkdtemp(dir=self.inside))
        self.assertEqual(self.extracted(), ["secret"])

    def test_an_archive_with_too_many_files_or_too_many_bytes_is_refused(self) -> None:
        five = self.zip({f"cur/{number}": b"x" * 10 for number in range(5)})
        for limit, least in (("MAX_ENTRIES", 5), ("MAX_BYTES", 50)):
            with self.subTest(limit=limit):
                with mock.patch.object(uploads, limit, least):
                    uploads.extract(five, tempfile.mkdtemp(dir=self.inside))
                with mock.patch.object(uploads, limit, least - 1):
                    with self.assertRaises(uploads.UploadRefusedError):
                        uploads.extract(five, tempfile.mkdtemp(dir=self.inside))

    def test_an_extraction_is_watched_and_one_cut_short_is_done_again_but_a_whole_one_kept(self) -> None:
        upload = self.zip({"cur/1": b"one", "cur/2": b"two"})
        watch = mock.Mock(side_effect=[None, InterruptedError])
        with mock.patch.object(uploads, "WATCH_EVERY", 0), self.assertRaises(InterruptedError):
            uploads.extract(upload, self.inside, watch=watch)
        self.assertEqual(self.extracted(), ["import/files.partial/cur/1", "import/files.partial/cur/2"])

        tree = uploads.extract(upload, self.inside)
        self.assertEqual(self.extracted(), ["import/files/cur/1", "import/files/cur/2"])

        os.remove(upload)
        os.remove(os.path.join(tree, "cur", "2"))
        self.assertEqual(uploads.extract(upload, self.inside), tree)
        self.assertEqual(self.extracted(), ["import/files/cur/1"])

    def test_the_maildir_is_the_shallowest_folder_that_holds_cur(self) -> None:
        folders = ("a/deeper/Maildir/cur", "b/Maildir/cur", "b/Maildir/.Sent/cur", "c/cur.d", "d/e/f/cur")
        for folder in folders:
            os.makedirs(os.path.join(self.inside, folder))
        with open(os.path.join(self.inside, "cur"), "w") as file:
            file.write("a file, not a folder")

        root = uploads.find_maildir(self.inside)

        self.assertEqual(root, os.path.join(self.inside, "b", "Maildir"))
        self.assertEqual(sorted(os.listdir(root)), [".Sent", "cur", "new", "tmp"])
        with self.assertRaises(uploads.UploadRefusedError):
            uploads.find_maildir(os.path.join(self.inside, "c"))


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

    def stand_in(self, *, printed: str, logged: str = "", then: str = "exit 0") -> str:
        """A program in Vandelay's place: it notes how it was run, then logs and prints as told."""

        directory = tempfile.mkdtemp(prefix="vandelay-stand-in-")
        self.addCleanup(shutil.rmtree, directory, ignore_errors=True)
        program = os.path.join(directory, "vandelay")
        for suffix, text in ((".printed", printed), (".logged", logged)):
            with open(program + suffix, "w") as file:
                file.write(text)
        with open(program, "w") as file:
            file.write(STAND_IN.format(then=then))
        os.chmod(program, 0o755)
        patcher = mock.patch.object(vandelay, "get_binary", return_value=program)
        patcher.start()
        self.addCleanup(patcher.stop)
        return program
