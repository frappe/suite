# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Exporting an account into a zip to download. The rows are real; Vandelay, the program that reads
the account, is a stand-in that leaves an archive as the real one does."""

import io
import os
import shutil
import sqlite3
import uuid
import zipfile
from unittest import mock

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, add_to_date, now_datetime
from frappe.utils.password import set_encrypted_password

from suite.mail import account_export, jmap
from suite.mail.account_export import job, retries
from suite.mail.account_import import vandelay
from suite.mail.patches import replace_exchange_exports
from suite.tests.utils import ensure_user

DOCTYPE = "Account Export"
ACCOUNT = "account-export-test-account"
OWNER = "account-export-owner@example.test"
OTHER = "account-export-other@example.test"
SUITE_LOGIN = "owner@mail.example.test"
ARCHIVE_TABLES = """
    CREATE TABLE blobs (id INTEGER PRIMARY KEY, hash BLOB NOT NULL UNIQUE, data BLOB NOT NULL);
    CREATE TABLE mailboxes (id INTEGER PRIMARY KEY, name TEXT NOT NULL, parent_id INTEGER, role TEXT);
    CREATE TABLE emails (
        id INTEGER PRIMARY KEY, blob_id INTEGER NOT NULL, received_at TEXT NOT NULL,
        mailbox_ids TEXT NOT NULL, keywords TEXT NOT NULL DEFAULT '[]'
    );
    CREATE TABLE calendars (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE calendar_events (
        id INTEGER PRIMARY KEY, calendar_ids TEXT NOT NULL, data TEXT NOT NULL,
        data_type TEXT NOT NULL DEFAULT 'Event'
    );
    CREATE TABLE address_books (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
    CREATE TABLE contact_cards (
        id INTEGER PRIMARY KEY, uid TEXT NOT NULL UNIQUE, address_book_ids TEXT NOT NULL, data TEXT NOT NULL
    );
    CREATE TABLE sieve_scripts (id INTEGER PRIMARY KEY, name TEXT, is_active INTEGER, blob_id INTEGER);
"""
READ = b"From: ann@example.test\r\nSubject: Read\r\n\r\nFrom the start\r\n"
UNREAD = b"From: bob@example.test\r\nSubject: Unread\r\n\r\nHello\r\n"
SENT = b"From: owner@example.test\r\nSubject: Sent\r\n\r\nDone"
EVENT = (
    '{"@type": "Event", "uid": "standup@example.test", "title": "Standup", '
    '"start": "2026-12-05T10:00:00", "timeZone": "Asia/Kolkata", "duration": "PT30M"}'
)
CARD = '{"@type": "Card", "name": {"full": "Ada Lovelace"}, "emails": {"e": {"address": "ada@example.test"}}}'


def leave_archive(path: str) -> None:
    """An archive as Vandelay leaves one: the Inbox, a Sent folder of another name, a folder with
    a subfolder, folders named with a slash, as a Gmail flag, category and role, a calendar, an
    address book and a filter."""

    with sqlite3.connect(path) as archive:
        archive.executescript(ARCHIVE_TABLES)
        archive.executemany(
            "INSERT INTO blobs VALUES (?, ?, ?)",
            [(1, b"1", READ), (2, b"2", UNREAD), (3, b"3", b'require "fileinto";\n'), (4, b"4", SENT)],
        )
        archive.executemany(
            "INSERT INTO mailboxes VALUES (?, ?, ?, ?)",
            [
                (1, "Inbox", None, "inbox"),
                (2, "Work, Ops", None, None),
                (3, "Q4", 2, None),
                (4, "../up", None, None),
                (5, "Sent Items", None, "sent"),
                (6, "Important", None, None),
                (7, "Category Updates", None, None),
                (8, "Archive", None, None),
            ],
        )
        archive.executemany(
            "INSERT INTO emails VALUES (?, ?, ?, ?, ?)",
            [
                (1, 1, "2026-12-01T10:00:00Z", "[1, 3]", '["$seen", "$flagged"]'),
                (2, 2, "2026-12-02T10:00:00Z", "[4, 7, 8]", "[]"),
                (3, 4, "2026-12-03T10:00:00Z", "[5, 6]", '["$seen", "$important"]'),
            ],
        )
        archive.execute("INSERT INTO calendars VALUES (1, 'Team')")
        archive.execute("INSERT INTO calendar_events VALUES (1, '[1]', ?, 'Event')", (EVENT,))
        archive.execute("INSERT INTO address_books VALUES (1, 'Friends')")
        archive.execute("INSERT INTO contact_cards VALUES (1, 'ada@example.test', '[1]', ?)", (CARD,))
        archive.execute("INSERT INTO sieve_scripts VALUES (1, 'Sort', 1, 3)")


def read_into(target, password, archive, **kwargs) -> vandelay.Run:
    leave_archive(archive)
    counts = {"Emails": {"Fetched": 2, "Failed": 0}, "Contact cards": {"Fetched": 1, "Failed": 1}}
    return vandelay.Run(0, counts, "")


class TestAccountExport(IntegrationTestCase):
    def setUp(self) -> None:
        for user in (OWNER, OTHER):
            ensure_user(user)
        frappe.get_doc({"doctype": "JMAP Account", "name": ACCOUNT, "_name": SUITE_LOGIN}).db_insert()
        self.settings = settings = frappe.db.get_value("User Settings", {"user": OWNER})
        frappe.db.set_value("User Settings", settings, "username", SUITE_LOGIN)
        set_encrypted_password("User Settings", settings, "suite-app-password", "app_password")
        frappe.get_doc(
            {
                "doctype": "User Account",
                "name": ACCOUNT,
                "user": OWNER,
                "account": ACCOUNT,
                "user_settings": settings,
            }
        ).db_insert()
        self.addCleanup(self.remove_what_was_made)
        self.count = self.patch(
            vandelay, "count_account", return_value=vandelay.Run(0, {"Emails": {"New": 2}}, "")
        )
        self.read = self.patch(vandelay, "read_account", side_effect=read_into)
        self.patch(vandelay, "is_supported", return_value=True)
        self.mail_server = mock.Mock()
        self.mail_server.capabilities.limits.max_concurrent_requests = 50
        self.patch(jmap, "get_jmap_client", return_value=self.mail_server)
        self.enqueue = self.patch(job, "enqueue")
        self.notify = self.patch(job, "notify")
        self.patch(frappe, "publish_realtime")

    def patch(self, owner: object, name: str, **kwargs) -> mock.Mock:
        patcher = mock.patch.object(owner, name, **kwargs)
        self.addCleanup(patcher.stop)
        return patcher.start()

    def remove_what_was_made(self) -> None:
        frappe.db.rollback()
        account_export.forget_account(ACCOUNT)
        for doctype in ("User Account", "JMAP Account"):
            frappe.db.delete(doctype, {"name": ACCOUNT})
        frappe.db.set_value("User Settings", self.settings, "username", None)
        frappe.db.delete("__Auth", {"doctype": "User Settings", "name": self.settings})
        frappe.db.commit()

    def export(self, contents=("Mail", "Calendars", "Contacts", "Filters")) -> dict:
        started = account_export.start(user=OWNER, account=ACCOUNT, contents=list(contents))
        account_export.run(started["name"])
        return account_export.get_history(OWNER)["items"][0]

    def unpack(self, name: str) -> zipfile.ZipFile:
        path, _filename = account_export.get_download(OWNER, name)
        return zipfile.ZipFile(frappe.get_site_path("private", path))

    def test_an_export_packs_the_account_into_a_zip_to_download(self) -> None:
        exported = self.export()

        self.assertEqual(exported["status"], "Completed")
        self.assertEqual(uuid.UUID(exported["name"]).version, 7)
        self.assertEqual(exported["progress"], 100)
        self.assertTrue(exported["is_downloadable"])
        counts = {key: exported[key] for key in ("messages", "events", "contacts", "filters", "items_failed")}
        self.assertEqual(counts, {"messages": 3, "events": 1, "contacts": 1, "filters": 1, "items_failed": 1})
        package = self.unpack(exported["name"])
        self.assertEqual(
            sorted(package.namelist()),
            [
                "Takeout/Calendar/Team.ics",
                "Takeout/Contacts/Friends/Friends.vcf",
                "Takeout/Filters/Sort.sieve",
                "Takeout/Mail/All mail Including Spam and Trash.mbox",
            ],
        )
        calendar = package.read("Takeout/Calendar/Team.ics")
        self.assertIn(b"X-WR-CALNAME:Team", calendar)
        self.assertIn(b"SUMMARY:Standup", calendar)
        self.assertIn(b"BEGIN:VTIMEZONE", calendar)
        self.assertIn(b"FN:Ada Lovelace", package.read("Takeout/Contacts/Friends/Friends.vcf"))
        self.assertEqual(package.read("Takeout/Filters/Sort.sieve"), b'require "fileinto";\n')
        self.assertEqual(os.listdir(job.get_directory(exported["name"])), ["export.zip"])
        filename = account_export.get_download(OWNER, exported["name"])[1]
        self.assertEqual(filename, f"{SUITE_LOGIN} {now_datetime():%Y-%m-%d}.zip")

    def test_each_message_is_written_once_naming_its_folders_and_flags_as_gmail_labels(self) -> None:
        exported = self.export(contents=["Mail"])

        mbox = self.unpack(exported["name"]).read("Takeout/Mail/All mail Including Spam and Trash.mbox")
        self.assertEqual(
            mbox,
            b"From MAILER-DAEMON Tue Dec  1 10:00:00 2026\n"
            b"X-Gmail-Labels: Inbox,Work_ Ops/Q4,Opened,Starred\n"
            b"From: ann@example.test\nSubject: Read\n\n>From the start\n\n"
            b"From MAILER-DAEMON Wed Dec  2 10:00:00 2026\n"
            b"X-Gmail-Labels: .._up,Category Updates_,Archive_,Unread\n"
            b"From: bob@example.test\nSubject: Unread\n\nHello\n\n"
            b"From MAILER-DAEMON Thu Dec  3 10:00:00 2026\n"
            b"X-Gmail-Labels: Sent,Important_,Opened,Important\n"
            b"From: owner@example.test\nSubject: Sent\n\nDone\n\n",
        )

    def test_only_what_was_chosen_is_read_and_packed(self) -> None:
        exported = self.export(contents=["Contacts"])

        self.count.assert_not_called()
        self.assertEqual(self.read.call_args.kwargs["objects"], "addressbook,contactcard")
        self.assertEqual(exported["contents"], ["Contacts"])

    def test_an_export_reads_with_mail_settings_threads_and_no_more_than_the_server_allows(self) -> None:
        kept = frappe.db.get_single_value("Mail Settings", "account_export_read_threads")
        self.addCleanup(self.set_threads, kept)
        for threads, allowed, read in ((16, 50, 16), (16, 4, 4), (2, 50, 2)):
            with self.subTest(threads=threads, allowed=allowed):
                self.set_threads(threads)
                self.mail_server.capabilities.limits.max_concurrent_requests = allowed

                self.export()

                self.assertEqual(self.count.call_args.kwargs["threads"], read)
                self.assertEqual(self.read.call_args.kwargs["threads"], read)

    def set_threads(self, threads: int) -> None:
        frappe.db.set_single_value("Mail Settings", "account_export_read_threads", threads)
        frappe.clear_document_cache("Mail Settings")
        frappe.local.request_cache.clear()

    def test_a_system_manager_starts_an_export_from_the_desk_as_the_person_would(self) -> None:
        inserted = frappe.get_doc(
            {"doctype": DOCTYPE, "user": OWNER, "account": ACCOUNT, "include_mail": 1, "include_contacts": 1}
            | {"include_calendars": 0, "include_filters": 0}
        ).insert()

        self.assertEqual(uuid.UUID(inserted.name).version, 7)
        self.assertEqual(inserted.status, "Queued")
        self.assertEqual(
            frappe.db.get_value(DOCTYPE, inserted.name, "title"), f"{SUITE_LOGIN} (Mail, Contacts)"
        )
        self.assertEqual(self.enqueue.call_args.args, (inserted.name,))
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc({"doctype": DOCTYPE, "user": OWNER, "account": ACCOUNT}).insert()
        with self.assertRaises(frappe.PermissionError):
            frappe.get_doc({"doctype": DOCTYPE, "user": OTHER, "account": ACCOUNT}).insert()

    def test_only_a_system_manager_downloads_an_export_from_the_desk(self) -> None:
        from werkzeug.test import EnvironBuilder

        from suite.mail.doctype.account_export.account_export import download

        name = self.export()["name"]
        manager = "account-export-manager@example.test"
        ensure_user(manager)
        frappe.get_doc("User", manager).add_roles("System Manager")
        self.addCleanup(frappe.set_user, frappe.session.user)
        request = mock.patch.object(frappe.local, "request", EnvironBuilder().get_request(), create=True)
        request.start()
        self.addCleanup(request.stop)

        frappe.set_user(OWNER)
        with self.assertRaises(frappe.PermissionError):
            download(name)

        frappe.set_user(manager)
        administrators = frappe.new_doc(DOCTYPE)
        administrators.update({"name": "administrators-export", "user": "Administrator", "account": ACCOUNT})
        administrators.update({"status": "Completed", "expires_at": add_days(now_datetime(), 1)})
        administrators.db_insert()
        with self.assertRaises(frappe.PermissionError):
            download(administrators.name)
        response = download(name)
        response.direct_passthrough = False
        self.assertIn(f"{SUITE_LOGIN} {now_datetime():%Y-%m-%d}.zip", response.headers["Content-Disposition"])
        self.assertIn(
            "Takeout/Filters/Sort.sieve", zipfile.ZipFile(io.BytesIO(response.get_data())).namelist()
        )

    def test_only_a_system_manager_cancels_or_retries_an_export_from_the_desk(self) -> None:
        self.read.side_effect = None
        self.read.return_value = vandelay.Run(1, {}, "error: the account could not be read")
        name = self.export(contents=["Mail"])["name"]
        frappe.db.set_value(DOCTYPE, name, {"retries": 3, "max_retries": 3})
        manager = "account-export-manager@example.test"
        ensure_user(manager)
        frappe.get_doc("User", manager).add_roles("System Manager")
        self.addCleanup(frappe.set_user, frappe.session.user)

        frappe.set_user(OWNER)
        with self.assertRaises(frappe.PermissionError):
            frappe.get_doc(DOCTYPE, name).retry_export()

        frappe.set_user(manager)
        frappe.get_doc(DOCTYPE, name).retry_export()
        self.assertEqual(frappe.db.get_value(DOCTYPE, name, ["status", "retries"]), ("Queued", 0))
        self.assertEqual(self.enqueue.call_args.args, (name,))
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc(DOCTYPE, name).retry_export()

        frappe.set_user(OWNER)
        with self.assertRaises(frappe.PermissionError):
            frappe.get_doc(DOCTYPE, name).cancel_export()
        frappe.set_user(manager)
        frappe.get_doc(DOCTYPE, name).cancel_export()
        self.assertEqual(frappe.db.get_value(DOCTYPE, name, "status"), "Cancelled")

    def test_an_export_is_refused_for_an_account_that_is_not_ones_own(self) -> None:
        with self.assertRaises(frappe.PermissionError):
            account_export.start(user=OTHER, account=ACCOUNT, contents=["Mail"])

    def test_an_export_is_refused_while_another_of_the_account_is_under_way_or_with_nothing_chosen(
        self,
    ) -> None:
        account_export.start(user=OWNER, account=ACCOUNT, contents=["Mail"])

        for contents in (["Mail"], []):
            with self.subTest(contents=contents), self.assertRaises(frappe.ValidationError):
                account_export.start(user=OWNER, account=ACCOUNT, contents=contents)

    def test_someone_elses_export_cannot_be_downloaded_or_cancelled(self) -> None:
        exported = self.export()

        with self.assertRaises(frappe.DoesNotExistError):
            account_export.get_download(OTHER, exported["name"])
        with self.assertRaises(frappe.DoesNotExistError):
            account_export.cancel(user=OTHER, name=exported["name"])
        self.assertEqual(account_export.get_history(OTHER)["total"], 0)

    def test_an_export_cancelled_while_it_reads_stops_the_read_and_keeps_nothing(self) -> None:
        stopped = []

        def cancelled_meanwhile(target, password, archive, *, watch, **kwargs) -> vandelay.Run:
            run = read_into(target, password, archive)
            account_export.cancel(user=OWNER, name=frappe.db.get_value(DOCTYPE, {"account": ACCOUNT}))
            try:
                watch(1)
            except job.Cancelled:
                stopped.append("read")
                raise
            return run

        self.read.side_effect = cancelled_meanwhile
        exported = self.export()

        self.assertEqual(stopped, ["read"])
        self.assertEqual(exported["status"], "Cancelled")
        self.assertFalse(os.path.exists(job.get_directory(exported["name"])))

    def test_an_export_failing_its_last_try_keeps_nothing_and_tells_the_person(self) -> None:
        self.read.side_effect = None
        self.read.return_value = vandelay.Run(1, {}, "error: the account could not be read")
        name = account_export.start(user=OWNER, account=ACCOUNT, contents=["Mail"])["name"]
        frappe.db.set_value(DOCTYPE, name, {"retries": 3, "max_retries": 3})

        account_export.run(name)

        exported = account_export.get_history(OWNER)["items"][0]
        self.assertEqual((exported["status"], exported["failure"]), ("Failed", "Unexpected"))
        self.assertEqual(exported["retries_left"], 0)
        self.assertEqual(frappe.db.get_value(DOCTYPE, name, "log"), "error: the account could not be read")
        self.assertFalse(os.path.exists(job.get_directory(name)))
        self.assertEqual(self.notify.call_args.kwargs, {"succeeded": False})

    def test_a_failed_export_keeps_its_archive_and_is_tried_again_from_where_it_stopped(self) -> None:
        def read_part_then_fail(target, password, archive, **kwargs) -> vandelay.Run:
            leave_archive(archive)
            return vandelay.Run(1, {}, "error: the connection dropped")

        def read_the_rest(target, password, archive, **kwargs) -> vandelay.Run:
            self.assertTrue(os.path.exists(archive))
            return vandelay.Run(0, {"Emails": {"Fetched": 0, "Failed": 0}}, "")

        self.read.side_effect = read_part_then_fail
        failed = self.export(contents=["Mail"])

        self.assertEqual((failed["status"], failed["retries_left"]), ("Failed", 3))
        self.assertTrue(os.path.exists(os.path.join(job.get_directory(failed["name"]), "archive.sqlite")))
        self.notify.assert_not_called()

        retries.retry()

        self.assertEqual(frappe.db.get_value(DOCTYPE, failed["name"], ["status", "retries"]), ("Queued", 1))
        self.assertEqual(self.enqueue.call_args.args, (failed["name"],))

        self.count.return_value = vandelay.Run(0, {"Emails": {"New": 0, "Present": 2}}, "")
        self.read.side_effect = read_the_rest
        account_export.run(failed["name"])

        exported = account_export.get_history(OWNER)["items"][0]
        self.assertEqual(exported["status"], "Completed")
        self.assertEqual(
            (exported["messages_found"], exported["messages_read"], exported["messages"]), (2, 2, 3)
        )

    def test_a_failed_export_waits_out_a_full_disk_and_gives_way_to_a_newer_one(self) -> None:
        self.read.side_effect = None
        self.read.return_value = vandelay.Run(1, {}, "error: the account could not be read")
        failed = self.export(contents=["Mail"])
        frappe.db.set_value(DOCTYPE, failed["name"], "failure", "No Room")

        retries.retry()
        self.assertEqual(frappe.db.get_value(DOCTYPE, failed["name"], "status"), "Failed")

        an_hour_ago = add_to_date(now_datetime(), seconds=-(retries.ROOM_WAIT + 60))
        frappe.db.set_value(DOCTYPE, failed["name"], "modified", an_hour_ago, update_modified=False)
        self.read.side_effect = read_into
        newer = self.export(contents=["Mail"])
        retries.retry()
        account_export.expire()

        self.assertEqual(frappe.db.get_value(DOCTYPE, failed["name"], ["status", "retries"]), ("Failed", 0))
        self.assertEqual(account_export.get_history(OWNER)["items"][1]["retries_left"], 0)
        self.assertFalse(os.path.exists(job.get_directory(failed["name"])))
        self.assertTrue(os.path.exists(job.get_package(newer["name"])))

    def test_a_zip_past_its_days_and_an_export_whose_job_died_are_cleared_away(self) -> None:
        kept, expired = self.export(), self.export()
        frappe.db.set_value(DOCTYPE, expired["name"], "expires_at", add_days(now_datetime(), -1))
        stalled = account_export.start(user=OWNER, account=ACCOUNT, contents=["Mail"])
        long_ago = add_to_date(now_datetime(), seconds=-(job.TIMEOUT + 3 * job.JOB_GRACE))
        frappe.db.set_value(DOCTYPE, stalled["name"], "modified", long_ago, update_modified=False)

        account_export.expire()

        self.assertTrue(os.path.exists(job.get_package(kept["name"])))
        self.assertFalse(os.path.exists(job.get_directory(expired["name"])))
        with self.assertRaises(frappe.DoesNotExistError):
            account_export.get_download(OWNER, expired["name"])
        self.assertEqual(
            frappe.db.get_value(DOCTYPE, stalled["name"], ["status", "failure"]), ("Failed", "Timed Out")
        )

    def test_an_account_takes_its_exports_with_it(self) -> None:
        exported = self.export()

        account_export.forget_account(ACCOUNT)

        self.assertFalse(frappe.db.exists(DOCTYPE, exported["name"]))
        self.assertFalse(os.path.exists(job.get_directory(exported["name"])))


class TestReplaceExchangeExports(IntegrationTestCase):
    def setUp(self) -> None:
        self.addCleanup(frappe.db.rollback)

    def test_an_existing_site_loses_the_exchange_downloads_and_limits_and_gains_the_export_limit(
        self,
    ) -> None:
        file = frappe.new_doc("File")
        file.update(
            {
                "name": frappe.generate_hash(),
                "file_name": "old-export.zip",
                "file_url": "/private/files/old-export.zip",
                "is_private": 1,
                "attached_to_doctype": "Mail Exchange",
                "attached_to_name": "old-export",
            }
        )
        file.db_insert()
        working = frappe.get_site_path("mail-exchange", "export", "left-behind")
        os.makedirs(working, exist_ok=True)
        self.addCleanup(shutil.rmtree, frappe.get_site_path("mail-exchange"), ignore_errors=True)
        old = "suite.mail.api.account.create_mail_export"
        limit = frappe.new_doc("Rate Limit")
        limit.update({"name": frappe.generate_hash(), "method_path": old, "limit": 10, "seconds": 3600})
        limit.db_insert()
        new = "suite.mail.http.account_exports.start_account_export"
        frappe.db.delete("Rate Limit", {"method_path": new})

        replace_exchange_exports.execute()
        replace_exchange_exports.execute()

        self.assertFalse(frappe.db.exists("File", file.name))
        self.assertFalse(os.path.exists(frappe.get_site_path("mail-exchange")))
        self.assertFalse(frappe.db.exists("Rate Limit", {"method_path": old}))
        limits = frappe.get_all("Rate Limit", {"method_path": new}, ["limit", "seconds", "ip_based"])
        self.assertEqual([tuple(row.values()) for row in limits], [(10, 3600, 0)])
