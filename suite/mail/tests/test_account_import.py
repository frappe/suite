# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Importing mail, calendars, contacts and filters from elsewhere. The rows are real; Vandelay,
the program that moves them, is a stand-in that answers as the real one does."""

import contextlib
import io
import itertools
import json
import os
import socket
import sqlite3
import stat
import subprocess
import zipfile
from base64 import urlsafe_b64encode
from hashlib import sha256
from unittest import mock
from urllib.parse import parse_qsl, urlsplit

import frappe
import jwt
import requests
from frappe.tests import IntegrationTestCase, UnitTestCase
from frappe.utils import add_days, add_to_date, background_jobs, now_datetime
from frappe.utils.password import set_encrypted_password
from redis.exceptions import ConnectionError as RedisConnectionError
from rq.job import JobStatus

from suite.mail import account_import, jmap
from suite.mail.account_import import (
    archives,
    disk,
    holdings,
    lifecycle,
    oauth,
    sources,
    states,
    transfer,
    uploads,
    vandelay,
)
from suite.suite_core import suite_email
from suite.tests.utils import ensure_user

DOCTYPE = "Account Import"
ACCOUNT = "account-import-test-account"
OWNER = "account-import-owner@example.test"
OTHER = "account-import-other@example.test"
SUITE_LOGIN = "owner@mail.example.test"
SUITE_PASSWORD = "suite-app-password"
ARCHIVE_TABLES = """
    CREATE TABLE IF NOT EXISTS mailboxes (id INTEGER PRIMARY KEY, role TEXT);
    CREATE TABLE IF NOT EXISTS emails (
        id INTEGER PRIMARY KEY, mailbox_ids TEXT NOT NULL, keywords TEXT NOT NULL DEFAULT '[]'
    );
"""
PUBLIC = [(2, 1, 6, "", ("142.250.0.1", 993))]
SIGN_IN_REFUSED = (
    "error: connection failed: the server refused the sign-in as me@gmail.com: Invalid credentials"
)
NOT_REACHED = "error: connection failed: transport error: failed to lookup address information"
CLIENT_ROW = "Account Import OAuth Client"
SERVICE_ACCOUNT_KEY = json.dumps(
    {"type": "service_account", "client_email": "importer@example.iam.test", "private_key": "a key"}
)
GOOGLE_KEY_LENGTH = 2409
OWN_CLIENT = {
    "authorization_url": "https://id.example.com/authorize",
    "token_url": "https://id.example.com/token",
    "client_id": "own-client",
    "client_secret": "own-secret",
    "scope": "mail offline_access",
}


def finished(
    status: int = 0,
    *,
    created: int = 4,
    matched: int = 1,
    failed: int = 0,
    output: str = "printed by vandelay",
    **others: tuple[int, int, int],
) -> vandelay.Run:
    """A step that ended, having printed ``output``. ``others`` are further rows of its table, as
    created, matched, failed."""

    counts = {
        "Mailboxes": {"Created": 2, "Matched": 5, "Failed": 0},
        "Emails": {"Created": created, "Fetched": created, "Matched": matched, "Failed": failed},
    }
    for type, (made, matching, failing) in others.items():
        row = {"Created": made, "Fetched": made, "Matched": matching, "Failed": failing}
        counts[type.replace("_", " ")] = row
    return vandelay.Run(status, counts if status in (0, 5) else {}, output)


def without_mail(**others: tuple[int, int, int]) -> vandelay.Run:
    """A step that moved no mail, only ``others``."""

    run = finished(**others)
    mail = ("Mailboxes", "Emails")
    return vandelay.Run(0, {type: row for type, row in run.counts.items() if type not in mail}, "")


def answered(status: int = 200, **body: object) -> mock.Mock:
    """What a provider's token address answers."""

    return mock.Mock(status_code=status, ok=status < 400, json=mock.Mock(return_value=body))


def signed_in_as(address: str) -> str:
    """An ID token that says ``address`` signed in."""

    return jwt.encode({"email": address}, "a provider's own key", algorithm="HS256")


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


def free(bytes_left: int) -> mock._patch:
    """The site's disk with ``bytes_left`` free past the margin Suite keeps."""

    usage = mock.Mock(free=disk.FREE_DISK_MARGIN + bytes_left)
    return mock.patch.object(disk.shutil, "disk_usage", return_value=usage)


class TestAccountImport(IntegrationTestCase):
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
        self.mail_server = mock.Mock()
        self.mail_server.capabilities.limits.max_concurrent_upload = 40
        self.patch(jmap, "get_jmap_client", return_value=self.mail_server)
        self.enqueue = self.patch(transfer, "enqueue")
        self.jobs: dict[str, JobStatus] = {}
        self.patch(background_jobs, "get_job", side_effect=self.get_job)
        self.patch(vandelay, "get_binary", return_value="/usr/local/bin/vandelay")
        self.patch(vandelay.platform, "system", return_value="Linux")
        self.patch(vandelay.platform, "machine", return_value="x86_64")
        self.resolves = self.patch(sources, "get_public_addresses", return_value=PUBLIC)
        self.told = self.patch(frappe, "publish_realtime")
        self.token_address = self.patch(oauth, "post", return_value=answered(access_token="an-access-token"))
        self.emailed = self.patch(suite_email, "enqueue")
        for cache in (
            "suite.mail.jmap.invalidate_jmap_mailboxes_cache",
            "suite.mail.utils.user.clear_sync_state",
        ):
            patcher = mock.patch(cache)
            patcher.start()
            self.addCleanup(patcher.stop)

    def emailed_about(self) -> list[tuple[str, str, bool]]:
        """Who was emailed about an import, and whether it said the import completed."""

        return [
            (call.args[1], call.args[2]["action"], call.args[2]["succeeded"])
            for call in self.emailed.call_args_list
            if call.args[0] == "data-exchange"
        ]

    def patch(self, owner: object, name: str, **kwargs) -> mock.Mock:
        patcher = mock.patch.object(owner, name, **kwargs)
        self.addCleanup(patcher.stop)
        return patcher.start()

    def remove_what_was_made(self) -> None:
        uploaded = {"attached_to_doctype": DOCTYPE, "owner": ["in", (OWNER, OTHER)]}
        on_disk = [uploads.get_path(file) for file in frappe.get_all("File", uploaded, pluck="name")]
        frappe.db.rollback()
        for name in frappe.get_all(DOCTYPE, {"account": ACCOUNT}, pluck="name"):
            frappe.delete_doc(DOCTYPE, name, force=True, ignore_permissions=True)
        for file in frappe.get_all("File", uploaded, pluck="name"):
            uploads.discard(file)
        for path in on_disk:
            if os.path.exists(path):
                os.remove(path)
        for doctype in ("User Account", "JMAP Account"):
            frappe.db.delete(doctype, {"name": ACCOUNT})
        frappe.db.set_value("User Settings", self.settings, "username", None)
        frappe.db.delete("__Auth", {"doctype": "User Settings", "name": self.settings})
        frappe.db.commit()

    def get_job(self, job_id: str) -> mock.Mock | None:
        """The job RQ holds under ``job_id``: ``self.jobs`` has its status by its import's name."""

        name = job_id.removeprefix("account_import::")
        if name not in self.jobs:
            return None

        def cancel() -> None:
            self.jobs[name] = JobStatus.CANCELED

        return mock.Mock(get_status=lambda refresh=True: self.jobs[name], cancel=cancel)

    def keep_an_archive(self, source, password, archive, *, threads, timeout, watch) -> vandelay.Run:
        """Leaves an archive as Vandelay does: a draft and a sent message, each in its folder."""

        with contextlib.closing(sqlite3.connect(archive)) as kept, kept:
            kept.executescript(ARCHIVE_TABLES)
            kept.executemany("INSERT OR IGNORE INTO mailboxes VALUES (?, ?)", [(1, "drafts"), (2, "sent")])
            kept.executemany(
                "INSERT OR IGNORE INTO emails VALUES (?, ?, ?)",
                [(1, "[1]", '["$seen"]'), (2, "[2]", '["$seen"]')],
            )
        return finished()

    def start_one_that_fails(self) -> str:
        """An import whose write failed."""

        self.write.return_value = finished(3)
        name = self.start()
        account_import.run(name)
        self.enqueue.reset_mock()
        return name

    def start(self, **overrides) -> str:
        source = {"provider": "Gmail", "email_address": "me@gmail.com", "password": "gmail-app-password"}
        return account_import.start(user=OWNER, account=ACCOUNT, **{**source, **overrides})["name"]

    def row(self, name: str) -> dict:
        return next(row for row in account_import.get_imports(OWNER, ACCOUNT)["rows"] if row["name"] == name)

    def password(self, name: str) -> str | None:
        return frappe.get_doc(DOCTYPE, name).get_password("password", raise_exception=False)

    def hold_clients(self, *providers: str) -> None:
        """Gives the site an OAuth client at each of ``providers``, as Mail Settings keeps them."""

        self.addCleanup(self.drop_clients)
        for provider in providers:
            row = frappe.new_doc(CLIENT_ROW)
            row.update({"parent": "Mail Settings", "parenttype": "Mail Settings"})
            row.update({"parentfield": "account_import_oauth_clients", "provider": provider})
            row.update({"name": frappe.generate_hash(), "client_id": f"{provider}-client"})
            row.db_insert()
            set_encrypted_password(CLIENT_ROW, row.name, f"{provider}-secret", "client_secret")
        frappe.clear_document_cache("Mail Settings")

    def drop_clients(self) -> None:
        for name in frappe.get_all(CLIENT_ROW, pluck="name"):
            frappe.db.delete("__Auth", {"doctype": CLIENT_ROW, "name": name})
        frappe.db.delete(CLIENT_ROW)
        frappe.clear_document_cache("Mail Settings")
        frappe.db.commit()

    def begin_sign_in(self, **overrides) -> dict[str, str]:
        """What the sign-in page is asked, with the address it is at as ``at``."""

        asked = {"user": OWNER, "account": ACCOUNT, "provider": "Gmail", **overrides}
        link = account_import.sign_in(**asked)["authorize_url"]
        return {"at": link.partition("?")[0], **dict(parse_qsl(urlsplit(link).query))}

    def upload(self, entries: dict[str, bytes], *, owner: str = OWNER, name: str = "mail.zip") -> str:
        """The id of an upload ``owner`` finished: an archive of ``entries`` like no other."""

        content = zipped({**entries, "made-for": frappe.generate_hash().encode()})
        upload_id = account_import.open_upload(owner, filename=name, size=len(content))["upload_id"]
        account_import.receive_upload(owner, upload_id=upload_id, offset=0, chunk=content)
        return upload_id

    def is_kept(self, upload_id: str) -> bool:
        return bool(frappe.db.exists("File", upload_id))

    def desk_file(self, entries: dict[str, bytes], *, owner: str) -> str:
        """The address of a private file ``owner`` attached from the desk."""

        content = zipped({**entries, "made-for": frappe.generate_hash().encode()})
        file = frappe.get_doc(
            {"doctype": "File", "file_name": "mail.zip", "is_private": 1, "content": content}
        )
        file.insert(ignore_permissions=True)
        frappe.db.set_value("File", file.name, "owner", owner)
        self.addCleanup(frappe.delete_doc, "File", file.name, force=True, ignore_missing=True)
        return file.file_url

    def test_a_completed_import_reports_what_was_copied_and_forgets_the_source(self) -> None:
        name = self.start()
        self.assertEqual(self.row(name)["status"], "Queued")
        self.assertEqual(frappe.db.get_value(DOCTYPE, name, "title"), "me@gmail.com (IMAP)")
        self.enqueue.assert_called_once_with(name)

        account_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["failure"], row["is_upload"]), ("Completed", "", False))
        self.assertEqual(row["results"], [result("Mailboxes", 2, 5, 0), result("Emails", 4, 1, 0)])
        source, password, _archive = self.read.call_args.args
        self.assertEqual(
            (source.address, source.login, password),
            ("imaps://imap.gmail.com:993", "me@gmail.com", "gmail-app-password"),
        )
        self.assertEqual(self.write.call_args.kwargs["objects"], "mailbox,email")
        target, password, _archive = self.write.call_args.args
        self.assertEqual((target.login, target.account, password), (SUITE_LOGIN, ACCOUNT, SUITE_PASSWORD))
        self.assertIsNone(self.password(name))
        self.assertFalse(frappe.get_doc(DOCTYPE, name).password)
        self.assertFalse(os.path.exists(holdings.get_directory(name)))

    def test_an_import_reads_and_writes_with_mail_settings_threads_and_writes_no_more_than_allowed(
        self,
    ) -> None:
        kept = frappe.get_cached_doc("Mail Settings")
        self.addCleanup(self.set_threads, kept.account_import_read_threads, kept.account_import_write_threads)
        for reads, writes, allowed, written in ((6, 16, 40, 16), (6, 16, 4, 4), (2, 2, 40, 2)):
            with self.subTest(reads=reads, writes=writes, allowed=allowed):
                self.set_threads(reads, writes)
                self.mail_server.capabilities.limits.max_concurrent_upload = allowed

                account_import.run(self.start())

                self.assertEqual(self.count.call_args.kwargs["threads"], reads)
                self.assertEqual(self.read.call_args.kwargs["threads"], reads)
                self.assertEqual(self.write.call_args.kwargs["threads"], written)

    def set_threads(self, reads: int, writes: int) -> None:
        frappe.db.set_single_value(
            "Mail Settings", {"account_import_read_threads": reads, "account_import_write_threads": writes}
        )
        frappe.clear_document_cache("Mail Settings")
        frappe.local.request_cache.clear()

    def test_the_import_screen_says_what_can_be_imported_and_from_where(self) -> None:
        offered = {
            option["source"]: option for option in account_import.get_imports(OWNER, ACCOUNT)["sources"]
        }

        def ways(kind: str) -> dict[str, list[str]]:
            return {option["provider"]: option["authentications"] for option in offered[kind]["providers"]}

        self.assertEqual(list(offered), ["IMAP", "CalDAV", "CardDAV", "ManageSieve", "Maildir", "Takeout"])
        self.assertEqual(
            ways("IMAP"),
            {"Gmail": ["Password"], "iCloud": ["Password"], "Yahoo": ["Password"]},
        )
        self.assertEqual(list(ways("CalDAV")), ["iCloud", "Yahoo"])
        self.assertEqual(list(ways("CardDAV")), ["iCloud", "Yahoo"])
        own_server = ["Password", "OAuth", "Access Token"]
        self.assertEqual(
            [offered[kind]["authentications"] for kind in ("IMAP", "ManageSieve", "Takeout")],
            [own_server, own_server, []],
        )
        self.assertEqual(
            [offered[kind]["default_port"] for kind in ("IMAP", "ManageSieve", "CalDAV")], [993, 4190, None]
        )
        self.assertEqual(
            [kind for kind, option in offered.items() if option["is_upload"]], ["Maildir", "Takeout"]
        )

        self.hold_clients("Gmail", "Outlook")
        listed = account_import.get_imports(OWNER, ACCOUNT)
        offered = {option["source"]: option for option in listed["sources"]}
        self.assertEqual(ways("IMAP")["Gmail"], ["OAuth", "Password"])
        self.assertEqual((ways("IMAP")["Outlook"], ways("IMAP")["Yahoo"]), (["OAuth"], ["Password"]))
        self.assertEqual(ways("CalDAV")["Gmail"], ["OAuth"])
        self.assertEqual(ways("CardDAV")["Gmail"], ["OAuth"])
        self.assertRegex(
            listed["redirect_uri"],
            r"^https?://[^/]+/api/method/suite\.mail\.http\.account_imports\.finish_account_import_sign_in$",
        )

    def test_a_running_import_says_how_far_it_is_and_when_its_step_should_end(self) -> None:
        name = self.start()
        seen = {}

        def read_two_of_four(source, password, archive, *, threads, timeout, watch) -> vandelay.Run:
            watch(2)
            seen["reading"] = self.row(name)
            return finished(created=4)

        def write_three_of_five(
            target, password, archive, *, objects, threads, timeout, watch
        ) -> vandelay.Run:
            seen["read"] = self.row(name)
            watch(3)
            seen["copying"] = self.row(name)
            return finished(created=5, matched=0)

        self.count.return_value = counted(new=4, present=1)
        self.read.side_effect = read_two_of_four
        self.write.side_effect = write_three_of_five
        self.patch(transfer, "time", monotonic=mock.Mock(side_effect=itertools.count(0, 30).__next__))
        account_import.run(name)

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
        self.count.return_value = finished(vandelay.ExitStatus.CONNECTION, output=SIGN_IN_REFUSED)
        name = self.start()
        account_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["failure"]), ("Failed", "Provider Refused"))
        self.assertEqual((row["retries_left"], row["can_resume"]), (0, True))
        self.assertIsNone(self.password(name))
        self.write.assert_not_called()
        self.read.assert_not_called()

        with self.assertRaisesRegex(frappe.ValidationError, "Enter the app password again"):
            account_import.resume(user=OWNER, name=name)
        set_encrypted_password(DOCTYPE, name, "gmail-app-password", "password")
        frappe.db.set_value(DOCTYPE, name, "password", "*" * 8, update_modified=False)
        self.enqueue.reset_mock()
        account_import.retry()
        self.enqueue.assert_not_called()
        self.assertEqual(self.row(name)["retries_left"], 0)
        account_import.expire()
        self.assertIsNone(self.password(name))
        self.count.return_value = counted()
        account_import.resume(user=OWNER, name=name, password="second-app-password")
        self.assertEqual(self.row(name)["status"], "Queued")
        account_import.run(name)

        self.assertEqual(self.read.call_args.args[1], "second-app-password")
        self.assertEqual(self.row(name)["status"], "Completed")

    def test_each_way_to_sign_in_is_told_to_vandelay_with_its_secret_kept_out_of_the_command(self) -> None:
        own = {"provider": "Other", "email_address": "me@example.com", "host": "mail.example.com"}
        at_own = "--url=imaps://mail.example.com:993"
        cases = (
            (
                {**own, "authentication": "Access Token", "password": "a-pasted-token"},
                ["import", "imap", at_own, "--auth-bearer", "--auth-user=me@example.com"],
                ("VANDELAY_TOKEN", "a-pasted-token"),
            ),
            (
                {
                    **own,
                    "source": "CalDAV",
                    "url": "https://dav.example.com/me/",
                    "authentication": "Access Token",
                    "password": "a-pasted-token",
                },
                ["import", "caldav", "--url=https://dav.example.com/me/", "--auth-bearer"],
                ("VANDELAY_TOKEN", "a-pasted-token"),
            ),
            (
                {**own, "email_address": "master", "act_as": " me@example.com ", "password": "its-password"},
                ["import", "imap", at_own, "--auth-basic=master", "--auth-as=me@example.com"],
                ("VANDELAY_PASSWORD", "its-password"),
            ),
        )
        for started, arguments, travels in cases:
            with self.subTest(arguments=arguments):
                name = self.start(**started)
                account_import.run(name)

                source, secret, _archive = self.read.call_args.args
                self.assertEqual((source.arguments, (source.secret_variable, secret)), (arguments, travels))
                self.assertEqual(self.row(name)["status"], "Completed")

    def test_a_way_to_sign_in_a_server_does_not_take_or_with_nothing_to_sign_in_with_is_refused(
        self,
    ) -> None:
        own = {"provider": "Other", "host": "mail.example.com"}
        refused = (
            ({"authentication": "Access Token"}, "Choose how to sign in"),
            ({"provider": "iCloud", "authentication": "OAuth"}, "Choose how to sign in"),
            ({"authentication": "OAuth"}, "Signing in with Gmail is not set up on this site"),
            ({"act_as": "someone@gmail.com"}, "Only a password at a mail or filter server of your own"),
            ({**own, "authentication": "Access Token", "act_as": "someone"}, "Only a password"),
            ({**own, "act_as": "some one"}, "Enter the email address or user name of the mailbox"),
            ({**own, "authentication": "Access Token", "password": ""}, "Enter an access token"),
            ({**own, "authentication": "OAuth", "password": ""}, "Sign in to the account"),
            ({**own, "authentication": "OAuth"}, "Enter the client ID"),
        )
        for started, why in refused:
            with self.subTest(started=started), self.assertRaisesRegex(frappe.ValidationError, why):
                self.start(**started)
        self.assertFalse(frappe.db.exists(DOCTYPE, {"account": ACCOUNT}))

    def test_a_refused_token_is_entered_again_as_a_password_is(self) -> None:
        self.count.return_value = finished(vandelay.ExitStatus.CONNECTION, output=SIGN_IN_REFUSED)
        name = self.start(provider="Other", host="mail.example.com", authentication="Access Token")
        account_import.run(name)

        row = self.row(name)
        self.assertEqual((row["failure"], row["can_resume"]), ("Provider Refused", True))
        self.assertIsNone(self.password(name))
        with self.assertRaisesRegex(frappe.ValidationError, "Enter an access token again"):
            account_import.resume(user=OWNER, name=name)
        self.count.return_value = counted()
        account_import.resume(user=OWNER, name=name, password="a-second-token")
        account_import.run(name)

        self.assertEqual(self.read.call_args.args[1], "a-second-token")
        self.assertEqual(self.row(name)["status"], "Completed")

    def test_only_a_system_manager_imports_with_a_service_account_key_and_only_from_the_desk(self) -> None:
        key = {"authentication": "Service Account", "password": SERVICE_ACCOUNT_KEY}
        on_desk = {"doctype": DOCTYPE, "user": OWNER, "account": ACCOUNT, "provider": "Gmail"}
        on_desk.update({"email_address": "me@gmail.com", **key})
        with self.assertRaisesRegex(frappe.PermissionError, "from the desk"):
            self.start(**key)
        self.assertGreater(
            frappe.get_meta(DOCTYPE).get_field("password").length,
            GOOGLE_KEY_LENGTH,
            "the desk clips a pasted key at the field's length",
        )
        manager = "account-import-manager@example.test"
        ensure_user(manager)
        frappe.get_doc("User", manager).add_roles("System Manager")
        self.addCleanup(frappe.set_user, frappe.session.user)
        frappe.set_user(OTHER)
        with self.assertRaises(frappe.PermissionError):
            frappe.get_doc(on_desk).insert()

        frappe.set_user(manager)
        for not_a_key in ("", "not a key", '{"type": "authorized_user"}'):
            with (
                self.subTest(not_a_key=not_a_key),
                self.assertRaisesRegex(frappe.ValidationError, "Enter the JSON key of a Google service"),
            ):
                frappe.get_doc({**on_desk, "password": not_a_key}).insert()
        self.assertFalse(frappe.db.exists(DOCTYPE, {"account": ACCOUNT}))

        key_files: list[tuple[str, int, str]] = []

        def read_with_a_key(source, secret, archive, **step) -> vandelay.Run:
            with open(source.key_file) as file:
                key_files.append((secret, stat.S_IMODE(os.stat(source.key_file).st_mode), file.read()))
            return self.keep_an_archive(source, secret, archive, **step)

        self.read.side_effect = read_with_a_key
        name = frappe.get_doc(on_desk).insert().name
        account_import.run(name)

        source = self.read.call_args.args[0]
        self.assertEqual(
            source.arguments[2:],
            [
                "--url=imaps://imap.gmail.com:993",
                f"--auth-service-account={source.key_file}",
                "--auth-user=me@gmail.com",
            ],
        )
        self.assertEqual(key_files, [("", 0o600, SERVICE_ACCOUNT_KEY)])
        self.assertEqual(self.count.call_args.args[1], "")
        self.assertFalse(os.path.exists(source.key_file))
        row = self.row(name)
        self.assertEqual((row["authentication"], row["status"]), ("Service Account", "Completed"))

        self.count.return_value = finished(vandelay.ExitStatus.CONNECTION, output=SIGN_IN_REFUSED)
        name = frappe.get_doc(on_desk).insert().name
        account_import.run(name)

        row = self.row(name)
        self.assertEqual((row["failure"], row["can_resume"]), ("Provider Refused", False))
        self.assertIsNone(self.password(name))
        with self.assertRaisesRegex(frappe.ValidationError, "no longer has the service account key"):
            account_import.resume(user=OWNER, name=name, password=SERVICE_ACCOUNT_KEY)

    def test_an_oauth_sign_in_starts_the_import_only_for_who_began_it_and_only_once(self) -> None:
        self.hold_clients("Gmail")
        handed = {"access_token": "an-access-token", "refresh_token": "a-refresh-token", "expires_in": 3599}
        self.token_address.return_value = answered(**handed, id_token=signed_in_as("me@gmail.com"))

        asked = self.begin_sign_in()

        self.assertEqual(asked["at"], "https://accounts.google.com/o/oauth2/v2/auth")
        self.assertEqual(
            (asked["client_id"], asked["scope"], asked["redirect_uri"], asked["response_type"]),
            ("Gmail-client", "https://mail.google.com/ openid email", oauth.get_redirect_uri(), "code"),
        )
        self.assertEqual((asked["access_type"], asked["code_challenge_method"]), ("offline", "S256"))
        self.assertNotIn("Gmail-secret", asked.values())
        self.assertNotIn("login_hint", asked)

        with self.assertRaisesRegex(frappe.ValidationError, "was not started here"):
            account_import.finish_sign_in(user=OTHER, state=asked["state"], code="a-code")
        with self.assertRaisesRegex(frappe.ValidationError, "was not started here"):
            account_import.finish_sign_in(user=OWNER, state=asked["state"], code="a-code")
        self.token_address.assert_not_called()

        asked = self.begin_sign_in()
        row = account_import.finish_sign_in(user=OWNER, state=asked["state"], code="a-code")

        self.assertEqual(
            (row["authentication"], row["provider"], row["email_address"], row["status"]),
            ("OAuth", "Gmail", "me@gmail.com", "Queued"),
        )
        self.assertEqual(self.password(row["name"]), "a-refresh-token")
        self.told.assert_any_call(
            "account_import_updated", {"name": row["name"], "status": "Queued"}, user=OWNER, after_commit=True
        )
        address, sent = self.token_address.call_args.args
        self.assertEqual(address, "https://oauth2.googleapis.com/token")
        self.assertEqual(
            (
                sent["grant_type"],
                sent["code"],
                sent["client_id"],
                sent["client_secret"],
                sent["redirect_uri"],
            ),
            ("authorization_code", "a-code", "Gmail-client", "Gmail-secret", oauth.get_redirect_uri()),
        )
        challenge = urlsafe_b64encode(sha256(sent["code_verifier"].encode()).digest()).decode().rstrip("=")
        self.assertEqual(challenge, asked["code_challenge"])
        with self.assertRaisesRegex(frappe.ValidationError, "was not started here"):
            account_import.finish_sign_in(user=OWNER, state=asked["state"], code="a-code")

        account_import.cancel(user=OWNER, name=row["name"])
        for handed_back, why in (
            ({**handed, "refresh_token": ""}, "no refresh token"),
            (handed, "did not say who signed in"),
        ):
            with self.subTest(why=why):
                self.token_address.return_value = answered(**handed_back)
                asked = self.begin_sign_in()
                with self.assertRaisesRegex(oauth.Refused, why):
                    account_import.finish_sign_in(user=OWNER, state=asked["state"], code="a-code")
        self.assertEqual(
            frappe.db.count(DOCTYPE, {"account": ACCOUNT}), 1, "a refused sign-in starts no import"
        )

    def test_an_oauth_client_of_ones_own_is_checked_kept_with_the_import_and_forgotten_with_it(
        self,
    ) -> None:
        own = {"provider": "Other", "host": "mail.example.com", "email_address": "me@example.com"}
        refused = (
            ({"token_url": "http://id.example.com/token"}, "Enter the token URL, starting with https://"),
            ({"authorization_url": "id.example.com"}, "Enter the authorization URL"),
            ({"client_id": " "}, "Enter the client ID"),
            ({"scope": 'mail "all"'}, "Enter the scopes with a space between them"),
            ({"email_address": ""}, "Enter the email address or user name"),
            ({"source": "Takeout"}, "An uploaded archive needs no sign-in"),
        )
        for wrong, why in refused:
            with self.subTest(wrong=wrong), self.assertRaisesRegex(frappe.ValidationError, why):
                self.begin_sign_in(**{**own, **OWN_CLIENT, **wrong})
        with (
            mock.patch.object(sources, "get_public_addresses", side_effect=sources.PrivateAddressError),
            self.assertRaisesRegex(frappe.ValidationError, "not a server Suite can reach"),
        ):
            self.begin_sign_in(**own, **OWN_CLIENT)

        asked = self.begin_sign_in(**own, **{**OWN_CLIENT, "scope": " mail   offline_access "})

        self.assertEqual(
            (asked["at"], asked["client_id"], asked["scope"], asked["login_hint"]),
            ("https://id.example.com/authorize", "own-client", "mail offline_access", "me@example.com"),
        )
        kept = frappe.cache.get_value(oauth.get_state_key(asked["state"]))
        self.assertNotIn("own-secret", json.dumps(kept))
        self.token_address.return_value = answered(access_token="first", refresh_token="a-refresh-token")
        name = account_import.finish_sign_in(user=OWNER, state=asked["state"], code="a-code")["name"]

        address, sent = self.token_address.call_args.args
        self.assertEqual((address, sent["client_secret"]), ("https://id.example.com/token", "own-secret"))
        doc = frappe.get_doc(DOCTYPE, name)
        self.assertEqual(
            (doc.email_address, doc.token_url, doc.client_id, doc.scope),
            ("me@example.com", "https://id.example.com/token", "own-client", "mail offline_access"),
        )
        self.assertEqual(doc.get_password("client_secret"), "own-secret")

        self.token_address.return_value = answered(access_token="a-new-access-token")
        account_import.run(name)

        address, sent = self.token_address.call_args.args
        self.assertEqual(
            (address, sent),
            (
                "https://id.example.com/token",
                {
                    "grant_type": "refresh_token",
                    "refresh_token": "a-refresh-token",
                    "client_id": "own-client",
                    "client_secret": "own-secret",
                },
            ),
        )
        self.assertEqual(self.read.call_args.args[1], "a-new-access-token")
        self.assertEqual(self.row(name)["status"], "Completed")
        doc.reload()
        self.assertEqual(
            (
                self.password(name),
                doc.get_password("client_secret", raise_exception=False),
                doc.client_secret,
            ),
            (None, None, None),
        )

    def test_an_oauth_import_signs_in_anew_for_each_step_and_again_when_its_token_runs_out(self) -> None:
        self.hold_clients("Gmail")
        name = self.start(authentication="OAuth", password="a-refresh-token")
        self.token_address.side_effect = [
            answered(access_token="token-to-count", expires_in=3600),
            answered(access_token="token-that-runs-out", expires_in=3600),
            answered(access_token="token-to-carry-on", refresh_token="a-newer-refresh-token"),
        ]
        refused = finished(vandelay.ExitStatus.CONNECTION, output=SIGN_IN_REFUSED)
        reads = iter([refused, finished()])
        self.write.return_value = finished(3)

        with mock.patch.object(transfer.time, "monotonic", return_value=1000.0) as clock:

            def read_for_an_hour(*args, **kwargs) -> vandelay.Run:
                clock.return_value += 60 * 60
                return next(reads)

            self.read.side_effect = read_for_an_hour
            account_import.run(name)

        signed_in_with = [call.args[1] for call in (*self.count.call_args_list, *self.read.call_args_list)]
        self.assertEqual(signed_in_with, ["token-to-count", "token-that-runs-out", "token-to-carry-on"])
        source = self.read.call_args.args[0]
        self.assertEqual(
            (source.arguments[2:], source.secret_variable),
            (
                ["--url=imaps://imap.gmail.com:993", "--auth-bearer", "--auth-user=me@gmail.com"],
                "VANDELAY_TOKEN",
            ),
        )
        self.assertEqual(
            [call.args[1]["refresh_token"] for call in self.token_address.call_args_list],
            ["a-refresh-token"] * 3,
        )
        self.assertEqual(self.row(name)["failure"], "Unexpected")
        self.assertEqual(self.password(name), "a-newer-refresh-token")

        self.token_address.side_effect = None
        self.token_address.return_value = answered(access_token="a-live-token", expires_in=300)
        self.read.reset_mock()
        self.read.side_effect = [refused, refused]
        account_import.resume(user=OWNER, name=name)
        account_import.run(name)

        row = self.row(name)
        self.assertEqual(
            (row["failure"], row["retries_left"], row["can_resume"]), ("Provider Refused", 0, False)
        )
        self.assertEqual(
            self.read.call_count, 1, "a token refused as it is first used is not asked for again"
        )
        self.assertIsNone(self.password(name))
        with self.assertRaisesRegex(frappe.ValidationError, "no longer signed in there"):
            account_import.resume(user=OWNER, name=name, password="a-password")

    def test_a_sign_in_the_provider_took_back_fails_for_good_and_one_it_could_not_be_asked_of_is_retried(
        self,
    ) -> None:
        self.hold_clients("Gmail")
        took_back = answered(400, error="invalid_grant", error_description="Token has been revoked.")
        cases = (
            (took_back, "Provider Refused", 0, None, "invalid_grant Token has been revoked."),
            (answered(503), "Unreachable", 3, "a-refresh-token", "answered 503"),
            (
                requests.ConnectionError("a-refresh-token"),
                "Unreachable",
                3,
                "a-refresh-token",
                "ConnectionError",
            ),
        )
        for answer, failure, retries_left, kept, logged in cases:
            with self.subTest(logged=logged):
                self.token_address.side_effect = [answer]
                name = self.start(authentication="OAuth", password="a-refresh-token")
                account_import.run(name)

                row = self.row(name)
                self.assertEqual((row["failure"], row["retries_left"]), (failure, retries_left))
                self.assertEqual(self.password(name), kept)
                log = frappe.db.get_value(DOCTYPE, name, "log")
                self.assertIn(logged, log)
                self.assertNotIn("a-refresh-token", log)
                self.count.assert_not_called()
                frappe.delete_doc(DOCTYPE, name, force=True, ignore_permissions=True)

        own = {"provider": "Other", "host": "mail.example.com", "email_address": "me@example.com"}
        name = self.start(**own, authentication="OAuth", password="a-refresh-token", oauth_client=OWN_CLIENT)

        def resolve_all_but_the_token_address(host: str, port: int) -> list[tuple]:
            if host == "id.example.com":
                raise sources.LookupFailedError(host)
            return PUBLIC

        self.resolves.side_effect = resolve_all_but_the_token_address
        self.token_address.side_effect = [requests.exceptions.ProxyError("no such name")]
        account_import.run(name)
        self.resolves.side_effect = None
        row = self.row(name)
        self.assertEqual(
            (row["failure"], row["retries_left"], self.password(name)),
            ("Unreachable", 3, "a-refresh-token"),
            "a token address whose name does not resolve for a moment is asked again",
        )
        frappe.delete_doc(DOCTYPE, name, force=True, ignore_permissions=True)

        name = self.start(authentication="OAuth", password="a-refresh-token")
        self.drop_clients()
        account_import.run(name)
        self.assertEqual(self.row(name)["failure"], "Provider Refused")
        self.assertIn("not set up on this site", frappe.db.get_value(DOCTYPE, name, "log"))

    def test_a_message_gone_from_the_source_before_it_is_read_leaves_the_counts_agreeing(self) -> None:
        name = self.start()
        seen = {}

        def read_three_of_four(source, password, archive, *, threads, timeout, watch) -> vandelay.Run:
            watch(3)
            seen["reading"] = self.row(name)
            return finished(created=3)

        def write_the_archive(target, password, archive, *, objects, threads, timeout, watch) -> vandelay.Run:
            seen["read"] = self.row(name)
            return finished(created=4)

        self.count.return_value = counted(new=4, present=1)
        self.read.side_effect = read_three_of_four
        self.write.side_effect = write_the_archive
        account_import.run(name)

        self.assertEqual((seen["reading"]["messages_found"], seen["reading"]["progress"]), (5, 40))
        self.assertEqual((seen["read"]["messages_found"], seen["read"]["messages_read"]), (4, 4))
        self.assertGreaterEqual(seen["read"]["progress"], seen["reading"]["progress"])
        done = self.row(name)
        self.assertEqual(done["status"], "Completed")
        self.assertEqual((done["messages_found"], done["messages_read"], done["messages_written"]), (4, 4, 4))

    def test_an_import_queued_again_shows_nothing_of_the_last_runs_failure(self) -> None:
        def failure(name: str) -> tuple:
            return frappe.db.get_value(DOCTYPE, name, ["status", "failure", "log"])

        retried = self.start_one_that_fails()
        self.assertEqual(failure(retried), ("Failed", "Unexpected", "printed by vandelay"))
        account_import.retry()
        self.assertEqual(failure(retried), ("Queued", "", ""))
        account_import.cancel(user=OWNER, name=retried)
        self.assertEqual(failure(retried), ("Cancelled", "", ""))

        resumed = self.start_one_that_fails()
        account_import.resume(user=OWNER, name=resumed)
        self.assertEqual(failure(resumed), ("Queued", "", ""))

    def test_imports_go_with_their_account_or_person_and_a_running_one_stops(self) -> None:
        running = self.start()
        directory = holdings.get_directory(running)

        def deleted_as_it_reads(source, password, archive, *, threads, timeout, watch) -> vandelay.Run:
            self.keep_an_archive(source, password, archive, threads=threads, timeout=timeout, watch=watch)
            account_import.forget_account(ACCOUNT)
            frappe.db.commit()
            watch(1)
            return finished()

        self.read.side_effect = deleted_as_it_reads
        account_import.run(running)

        self.assertFalse(frappe.db.exists(DOCTYPE, running))
        self.write.assert_not_called()
        self.assertFalse(os.path.exists(directory))
        self.assertFalse(frappe.db.exists("__Auth", {"doctype": DOCTYPE, "name": running}))

        self.read.side_effect = self.keep_an_archive
        self.write.return_value = finished(vandelay.ExitStatus.PARTIAL, failed=1)
        failed = self.start()
        account_import.run(failed)
        self.assertTrue(frappe.db.exists("Account Import Result", {"parent": failed}))
        account_import.forget_user(OWNER)

        self.assertFalse(frappe.db.exists(DOCTYPE, failed))
        self.assertFalse(frappe.db.exists("Account Import Result", {"parent": failed}))
        self.assertFalse(frappe.db.exists("__Auth", {"doctype": DOCTYPE, "name": failed}))
        self.assertFalse(os.path.exists(holdings.get_directory(failed)))

    def test_nobody_reads_an_imports_app_password_back(self) -> None:
        name = self.start()
        get_password = frappe.get_attr(frappe.override_whitelisted_method("frappe.client.get_password"))

        with self.assertRaises(frappe.PermissionError):
            get_password(DOCTYPE, name, "password")
        self.assertEqual(get_password("User Settings", self.settings, "app_password"), SUITE_PASSWORD)
        self.assertEqual(self.password(name), "gmail-app-password")

    def test_an_import_that_did_not_finish_says_why_and_keeps_its_source(self) -> None:
        unreachable = finished(vandelay.ExitStatus.CONNECTION, output=NOT_REACHED)
        cases = (
            (
                "Incomplete",
                self.write,
                {"return_value": finished(vandelay.ExitStatus.PARTIAL, created=7, failed=2)},
                [result("Mailboxes", 2, 5, 0), result("Emails", 7, 1, 2)],
            ),
            ("Unexpected", self.write, {"return_value": finished(3)}, []),
            ("Timed Out", self.write, {"side_effect": subprocess.TimeoutExpired("vandelay", 1)}, []),
            ("Unexpected", self.write, {"side_effect": vandelay.SummaryMissingError("")}, []),
            ("Unreachable", self.count, {"return_value": unreachable}, []),
            ("Unreachable", self.resolves, {"side_effect": sources.LookupFailedError("imap.gmail.com")}, []),
        )
        defaults = {self.write: finished(), self.count: counted(), self.resolves: PUBLIC}
        for failure, step, outcome, results in cases:
            with self.subTest(failure=failure, outcome=outcome):
                for each, answer in defaults.items():
                    each.configure_mock(return_value=answer, side_effect=None)
                step.configure_mock(**outcome)
                name = self.start()
                account_import.run(name)

                row = self.row(name)
                self.assertEqual((row["status"], row["failure"]), ("Failed", failure))
                self.assertEqual((row["results"], row["retries_left"]), (results, 3))
                self.assertTrue(os.path.exists(holdings.get_directory(name)))
                self.assertEqual(frappe.get_doc(DOCTYPE, name).get_password("password"), "gmail-app-password")

    def test_an_import_is_only_its_owners(self) -> None:
        with self.assertRaises(frappe.PermissionError):
            account_import.start(
                user=OTHER, account=ACCOUNT, provider="Gmail", email_address="me@gmail.com", password="p"
            )
        name = self.start()
        account_import.run(name)

        self.assertEqual(account_import.get_imports(OTHER, ACCOUNT)["rows"], [])
        with self.assertRaises(frappe.DoesNotExistError):
            account_import.cancel(user=OTHER, name=name)
        with self.assertRaises(frappe.DoesNotExistError):
            account_import.resume(user=OTHER, name=name, password="p")

    def test_history_pages_through_only_the_persons_own_imports_into_any_account(self) -> None:
        from suite.mail.http import account_imports as api

        def kept(name: str, user: str, source: str, status: str, age: int, account: str = ACCOUNT) -> None:
            fields = {"doctype": DOCTYPE, "name": name, "user": user, "account": account}
            row = frappe.get_doc({**fields, "source": source, "status": status, "provider": "Other"})
            row.creation = add_days(now_datetime(), -age)
            row.db_insert()

        kept("history-1", OWNER, "IMAP", "Completed", 5)
        kept("history-2", OWNER, "CalDAV", "Failed", 4, account="account-import-second-account")
        kept("history-3", OWNER, "IMAP", "Failed", 3)
        kept("history-4", OTHER, "IMAP", "Completed", 2)
        kept("history-5", OWNER, "CardDAV", "Completed", 1)

        def names(user: str = OWNER, **asked) -> tuple[list[str], int]:
            page = account_import.get_history(user, **asked)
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
        self.assertEqual([row["name"] for row in api.get_account_import_history()["items"]], ["history-4"])

    def test_only_a_system_manager_cancels_or_retries_an_import_from_the_desk(self) -> None:
        name = self.start_one_that_fails()
        frappe.db.set_value(DOCTYPE, name, {"retries": 3, "max_retries": 3})
        manager = "account-import-manager@example.test"
        ensure_user(manager)
        frappe.get_doc("User", manager).add_roles("System Manager")
        self.addCleanup(frappe.set_user, frappe.session.user)

        frappe.set_user(OWNER)
        with self.assertRaises(frappe.PermissionError):
            frappe.get_doc(DOCTYPE, name).retry_import()

        frappe.set_user(manager)
        frappe.get_doc(DOCTYPE, name).retry_import()
        self.assertEqual(frappe.db.get_value(DOCTYPE, name, ["status", "retries"]), ("Queued", 0))
        self.enqueue.assert_called_once_with(name)

        frappe.set_user(OWNER)
        with self.assertRaises(frappe.PermissionError):
            frappe.get_doc(DOCTYPE, name).cancel_import()
        frappe.set_user(manager)
        frappe.get_doc(DOCTYPE, name).cancel_import()
        self.assertEqual(frappe.db.get_value(DOCTYPE, name, "status"), "Cancelled")

    def test_a_system_manager_starts_an_import_for_someone_else_from_the_desk(self) -> None:
        source = {"doctype": DOCTYPE, "provider": "Gmail", "email_address": "me@gmail.com"}
        source.update({"user": OWNER, "account": ACCOUNT, "password": "gmail-app-password"})
        manager = "account-import-manager@example.test"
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
        account_import.run(doc.name)
        self.assertEqual(self.row(doc.name)["status"], "Completed")
        self.assertEqual(self.read.call_args.args[1], "gmail-app-password")
        self.assertTrue(frappe.has_permission(DOCTYPE, "write"))
        self.assertTrue(frappe.has_permission(DOCTYPE, "write", doc=frappe.new_doc(DOCTYPE)))
        self.assertFalse(frappe.has_permission(DOCTYPE, "write", doc=doc.name))

        file_url = self.desk_file({"Takeout/c.vcf": b"BEGIN:VCARD"}, owner=manager)
        takeout = {"doctype": DOCTYPE, "user": OWNER, "account": ACCOUNT, "source": "Takeout"}
        doc = frappe.get_doc({**takeout, "file": file_url}).insert()
        account_import.run(doc.name)
        self.assertEqual(self.read.call_args.args[0].arguments[:2], ["import", "takeout"])
        kept = frappe.get_all("File", {"file_url": file_url})
        self.assertEqual((self.row(doc.name)["status"], kept), ("Completed", []))

    def test_an_account_takes_one_import_at_a_time(self) -> None:
        failed = self.start_one_that_fails()
        name = self.start()
        self.jobs[name] = JobStatus.QUEUED
        with self.assertRaisesRegex(frappe.ValidationError, "under way"):
            self.start()
        with self.assertRaisesRegex(frappe.ValidationError, "under way"):
            account_import.resume(user=OWNER, name=failed, password="gmail-app-password")
        self.assertEqual(self.row(failed)["status"], "Failed")

        account_import.cancel(user=OWNER, name=name)
        account_import.resume(user=OWNER, name=failed, password="gmail-app-password")
        self.assertEqual(self.row(failed)["status"], "Queued")

    def test_a_new_import_waits_until_the_one_just_cancelled_has_stopped(self) -> None:
        running = self.start()
        states.move(running, ("Queued",), status="In Progress")
        self.jobs[running] = JobStatus.STARTED
        account_import.cancel(user=OWNER, name=running)

        with self.assertRaisesRegex(frappe.ValidationError, "still stopping"):
            self.start()
        self.jobs[running] = JobStatus.FINISHED
        self.assertEqual(self.row(self.start())["status"], "Queued")

    def test_a_queued_import_that_is_cancelled_leaves_the_queue_and_frees_its_account_at_once(self) -> None:
        queued = self.start()
        self.jobs[queued] = JobStatus.QUEUED

        account_import.cancel(user=OWNER, name=queued)

        self.assertEqual(self.jobs[queued], JobStatus.CANCELED)
        self.jobs[queued] = JobStatus.QUEUED
        self.assertEqual(self.row(self.start())["status"], "Queued")

    def test_a_failed_import_is_tried_again_until_its_retries_run_out(self) -> None:
        name = self.start_one_that_fails()
        self.assertEqual(self.row(name)["retries_left"], 3)

        for left in (2, 1, 0):
            account_import.retry()
            self.assertEqual(self.row(name)["status"], "Queued")
            self.enqueue.assert_called_once_with(name)
            self.enqueue.reset_mock()
            account_import.run(name)
            row = self.row(name)
            self.assertEqual((row["status"], row["retries_left"]), ("Failed", left))

            self.assertEqual(os.path.exists(holdings.get_directory(name)), bool(left))

        account_import.retry()
        self.assertEqual(self.row(name)["status"], "Failed")
        self.enqueue.assert_not_called()
        self.assertIsNone(frappe.get_doc(DOCTYPE, name).get_password("password", raise_exception=False))
        with self.assertRaises(frappe.ValidationError):
            account_import.resume(user=OWNER, name=name)

        account_import.resume(user=OWNER, name=name, password="gmail-app-password")
        account_import.run(name)
        self.assertEqual(self.row(name)["retries_left"], 3)
        self.assertTrue(os.path.exists(holdings.get_directory(name)))

    def test_a_failed_import_whose_job_is_still_held_is_left_for_the_next_retry(self) -> None:
        name = self.start_one_that_fails()
        self.jobs[name] = JobStatus.QUEUED

        account_import.retry()

        self.assertEqual((self.row(name)["status"], self.row(name)["retries_left"]), ("Failed", 3))
        self.enqueue.assert_not_called()
        with self.assertRaises(frappe.ValidationError):
            account_import.resume(user=OWNER, name=name)
        self.jobs[name] = JobStatus.FINISHED
        account_import.retry()
        self.assertEqual(self.row(name)["status"], "Queued")
        self.enqueue.assert_called_once_with(name)

    def test_a_failed_import_whose_source_is_kept_past_a_week_is_not_tried_again(self) -> None:
        name = self.start_one_that_fails()
        frappe.db.set_value(DOCTYPE, name, "modified", add_days(now_datetime(), -8), update_modified=False)

        account_import.retry()

        self.assertEqual((self.row(name)["status"], self.row(name)["retries_left"]), ("Failed", 0))
        self.enqueue.assert_not_called()

    def test_an_import_that_ends_again_keeps_only_what_its_last_run_wrote(self) -> None:
        self.write.return_value = finished(vandelay.ExitStatus.PARTIAL, created=7, failed=2)
        name = self.start()
        account_import.run(name)
        self.assertEqual(len(self.row(name)["results"]), 2)

        self.write.return_value = finished(created=0, matched=9)
        account_import.retry()
        account_import.run(name)

        row = self.row(name)
        self.assertEqual(row["status"], "Completed")
        self.assertEqual(row["results"], [result("Mailboxes", 2, 5, 0), result("Emails", 0, 9, 0)])

    def test_only_the_newest_import_of_an_account_keeps_its_password_and_is_tried_again(self) -> None:
        older = self.start_one_that_fails()
        newer = self.start_one_that_fails()

        account_import.expire()
        self.assertEqual((self.password(older), self.password(newer)), (None, "gmail-app-password"))
        self.assertEqual((self.row(older)["retries_left"], self.row(newer)["retries_left"]), (0, 3))
        account_import.retry()
        self.assertEqual((self.row(older)["status"], self.row(newer)["status"]), ("Failed", "Queued"))

        account_import.run(newer)
        holdings.forget_source(newer)
        self.enqueue.reset_mock()
        account_import.retry()
        self.assertEqual((self.row(newer)["status"], self.row(newer)["retries_left"]), ("Failed", 0))
        self.enqueue.assert_not_called()

    def test_a_failed_import_is_not_tried_again_while_another_import_of_its_account_runs(self) -> None:
        older = self.start_one_that_fails()
        newer = self.start_one_that_fails()
        account_import.resume(user=OWNER, name=older, password="gmail-app-password")

        account_import.retry()

        self.assertEqual((self.row(older)["status"], self.row(newer)["status"]), ("Queued", "Failed"))
        self.assertEqual(self.row(newer)["retries_left"], 3)

    def test_an_import_resumed_as_it_is_cleared_away_keeps_its_password(self) -> None:
        name = self.start_one_that_fails()
        frappe.db.set_value(DOCTYPE, name, "modified", add_days(now_datetime(), -8), update_modified=False)
        listed = lifecycle.get_leftovers

        def resumed_once_listed() -> set[str]:
            leftovers = listed()
            account_import.resume(user=OWNER, name=name)
            return leftovers

        with mock.patch.object(lifecycle, "get_leftovers", side_effect=resumed_once_listed):
            account_import.expire()

        self.assertEqual(self.row(name)["status"], "Queued")
        self.assertEqual(self.password(name), "gmail-app-password")

    def test_a_cancelled_import_stops_its_step_keeps_its_row_and_forgets_the_source(self) -> None:
        name = self.start()

        def cancel_while_reading(source, password, archive, *, threads, timeout, watch) -> vandelay.Run:
            self.keep_an_archive(source, password, archive, threads=threads, timeout=timeout, watch=watch)
            watch(1)
            account_import.cancel(user=OWNER, name=name)
            self.assertEqual(self.password(name), "gmail-app-password")
            watch(2)
            return finished()

        self.read.side_effect = cancel_while_reading
        account_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["stage"], row["messages_read"]), ("Cancelled", "", 1))
        self.write.assert_not_called()
        self.assertFalse(os.path.exists(holdings.get_directory(name)))
        self.assertIsNone(self.password(name))
        account_import.retry()
        self.assertEqual(self.row(name)["status"], "Cancelled")
        for refused in (account_import.cancel, account_import.resume):
            with self.assertRaises(frappe.ValidationError):
                refused(user=OWNER, name=name)

    def test_a_queued_import_that_is_cancelled_forgets_its_source_at_once_and_is_never_run(self) -> None:
        queued = self.start()
        account_import.cancel(user=OWNER, name=queued)
        self.assertIsNone(self.password(queued))

        upload_id = self.upload({"Maildir/cur/1": b"Subject: one\n\n"})
        on_disk = uploads.get_path(upload_id)
        uploaded = self.start(source="Maildir", upload_id=upload_id)
        account_import.cancel(user=OWNER, name=uploaded)
        self.assertFalse(self.is_kept(upload_id))
        self.assertFalse(os.path.exists(on_disk))
        self.assertFalse(self.row(uploaded)["can_resume"])

        self.read.reset_mock()
        for name in (queued, uploaded):
            account_import.run(name)
            self.assertEqual(self.row(name)["status"], "Cancelled")
        self.read.assert_not_called()

    def test_a_cancel_ends_the_import_even_when_the_queue_cannot_be_reached(self) -> None:
        queued = self.start()
        background_jobs.get_job.side_effect = RedisConnectionError("queue unreachable")

        with mock.patch.object(frappe, "log_error") as logged:
            account_import.cancel(user=OWNER, name=queued)

        self.assertEqual(self.row(queued)["status"], "Cancelled")
        logged.assert_called_once()

    def test_a_cancel_in_a_web_request_leaves_deleting_a_large_source_to_a_job(self) -> None:
        upload_id = self.upload({"Maildir/cur/1": b"Subject: one\n\n"})
        self.write.return_value = finished(3)
        name = self.start(source="Maildir", upload_id=upload_id)
        account_import.run(name)
        account_import.retry()
        root = os.path.dirname(holdings.get_directory(name))

        def left() -> list[str]:
            return [entry for entry in os.listdir(root) if entry.startswith(name)]

        with (
            mock.patch.object(frappe, "request", mock.Mock()),
            mock.patch.object(frappe, "enqueue") as enqueue,
        ):
            account_import.cancel(user=OWNER, name=name)

        self.assertEqual(self.row(name)["status"], "Cancelled")
        self.assertEqual(len(left()), 1)
        self.assertNotEqual(left(), [name])
        [deletion] = [job for job in enqueue.call_args_list if "path" in job.kwargs]
        self.assertTrue(deletion.kwargs["enqueue_after_commit"])
        deletion.args[0](path=deletion.kwargs["path"], ignore_errors=True)
        self.assertEqual(left(), [])

    def test_a_cancel_in_a_web_request_ends_the_import_when_the_queue_cannot_take_the_deletion(
        self,
    ) -> None:
        upload_id = self.upload({"Maildir/cur/1": b"Subject: one\n\n"})
        self.write.return_value = finished(3)
        name = self.start(source="Maildir", upload_id=upload_id)
        account_import.run(name)
        account_import.retry()
        root = os.path.dirname(holdings.get_directory(name))

        def left() -> list[str]:
            return [entry for entry in os.listdir(root) if entry.startswith(name)]

        for refusal in (RedisConnectionError("queue unreachable"), frappe.QueueOverloaded("full")):
            with self.subTest(refusal=type(refusal).__name__):
                if not left():
                    os.makedirs(holdings.get_directory(name))
                frappe.db.set_value(DOCTYPE, name, "status", "Queued", update_modified=False)

                def refuse_deletion(*args, refusal=refusal, **kwargs) -> None:
                    if "path" in kwargs:
                        raise refusal

                with (
                    mock.patch.object(frappe, "request", mock.Mock()),
                    mock.patch.object(frappe, "enqueue", side_effect=refuse_deletion),
                    mock.patch.object(frappe, "log_error") as logged,
                ):
                    account_import.cancel(user=OWNER, name=name)

                self.assertEqual(self.row(name)["status"], "Cancelled")
                logged.assert_called()
                self.assertEqual(len(left()), 1)
                self.assertNotEqual(left(), [name])
                frappe.db.commit()
                account_import.expire()
                self.assertEqual(left(), [])

    def test_a_cancel_that_lands_as_the_job_claims_the_import_wins(self) -> None:
        name = self.start()
        claim = states.move

        def cancelled_first(name: str, statuses: tuple, **values: object) -> bool:
            if values.get("status") == "In Progress":
                account_import.cancel(user=OWNER, name=name)
            return claim(name, statuses, **values)

        with mock.patch.object(transfer, "move", side_effect=cancelled_first):
            account_import.run(name)

        self.assertEqual(self.row(name)["status"], "Cancelled")
        self.read.assert_not_called()
        self.assertIsNone(self.password(name))

    def test_an_import_cancelled_as_its_step_fails_stays_cancelled(self) -> None:
        name = self.start()

        def cancel_then_fail(target, password, archive, *, objects, threads, timeout, watch) -> vandelay.Run:
            account_import.cancel(user=OWNER, name=name)
            raise RuntimeError("the step broke as it was stopped")

        self.write.side_effect = cancel_then_fail
        with mock.patch.object(frappe, "log_error"):
            account_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["failure"]), ("Cancelled", ""))
        self.assertIsNone(self.password(name))
        self.assertFalse(os.path.exists(holdings.get_directory(name)))

    def test_a_second_job_of_a_running_import_leaves_it_alone(self) -> None:
        name = self.start()

        def run_again_while_reading(source, password, archive, *, threads, timeout, watch) -> vandelay.Run:
            if self.read.call_count == 1:
                account_import.run(name)
            return self.keep_an_archive(
                source, password, archive, threads=threads, timeout=timeout, watch=watch
            )

        self.read.side_effect = run_again_while_reading
        account_import.run(name)

        self.assertEqual(self.read.call_count, 1)
        self.assertEqual(self.row(name)["status"], "Completed")

    def test_a_server_that_no_longer_resolves_to_the_public_internet_is_not_read_or_resumed(self) -> None:
        name = self.start()
        self.resolves.side_effect = sources.PrivateAddressError("imap.gmail.com")

        account_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["failure"]), ("Failed", "Address Refused"))
        self.assertEqual((row["retries_left"], row["can_resume"]), (0, False))
        self.assertIsNone(self.password(name))
        self.count.assert_not_called()
        self.read.assert_not_called()
        account_import.retry()
        account_import.run(name)
        self.read.assert_not_called()
        self.enqueue.reset_mock()
        with self.assertRaisesRegex(frappe.ValidationError, "Start a new import with a different server"):
            account_import.resume(user=OWNER, name=name, password="gmail-app-password")
        self.assertEqual(self.row(name)["status"], "Failed")
        self.enqueue.assert_not_called()

        self.resolves.side_effect = [PUBLIC, sources.PrivateAddressError("imap.gmail.com")]
        again = self.start()
        account_import.run(again)
        self.count.assert_called_once()
        self.read.assert_not_called()
        self.assertEqual(self.row(again)["failure"], "Address Refused")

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
                account_import.run(name)

                source, password, _archive = self.read.call_args.args
                self.assertEqual((source.arguments, password), (arguments, "app-password"))
                self.assertEqual(self.write.call_args.kwargs["objects"], objects)
                self.assertEqual(self.row(name)["status"], "Completed")
        self.count.assert_not_called()

    def test_a_source_as_long_as_suite_takes_is_kept_whole_and_a_longer_one_is_refused_plainly(self) -> None:
        host = ".".join(("h" * 63, "h" * 63, "h" * 63, "h" * 57 + ".com"))
        url = "https://dav.example.com/" + "c" * 976
        cases = (
            (
                {"source": "ManageSieve", "email_address": "u" * 200, "host": "sieve.example.com"},
                "… (ManageSieve)",
            ),
            ({"source": "ManageSieve", "email_address": "u" * 254, "host": host}, "… (ManageSieve)"),
            ({"source": "CalDAV", "email_address": "me@example.com", "url": url}, "me@example.com (CalDAV)"),
        )
        for started, title_end in cases:
            with self.subTest(source=started["source"], login=len(started["email_address"])):
                name = self.start(provider="Other", **started)

                row = frappe.db.get_value(
                    DOCTYPE, name, ["email_address", "host", "url", "title"], as_dict=True
                )
                self.assertEqual(
                    (row.email_address, row.host or None, row.url or None),
                    (started["email_address"], started.get("host"), started.get("url")),
                )
                self.assertTrue(row.title.endswith(title_end))
                self.assertLessEqual(len(row.title), 140)
                account_import.cancel(user=OWNER, name=name)
        self.assertEqual((len(host), len(url)), (253, 1000))

        refused = (
            ({"email_address": "u" * 255, "host": "sieve.example.com"}, "254 characters or fewer"),
            ({"source": "CalDAV", "email_address": "me@example.com", "url": url + "c"}, "1000 characters"),
        )
        for started, message in refused:
            with self.subTest(message=message), self.assertRaisesRegex(frappe.ValidationError, message):
                self.start(**{"source": "ManageSieve", "provider": "Other", **started})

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

                def read_items(source, password, archive, *, threads, timeout, watch, name=name, read=read):
                    watch(0)
                    seen["reading"] = self.row(name)
                    return without_mail(**read)

                def write_items(
                    target, password, archive, *, objects, threads, timeout, watch, name=name, written=written
                ):
                    watch(0)
                    seen["copying"] = self.row(name)
                    return without_mail(**written)

                self.read.side_effect = read_items
                self.write.side_effect = write_items
                account_import.run(name)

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
        upload_id = self.upload({"export/Maildir/cur/1.host:2,S": b"Subject: one\n\n"}, name="Mail.ZIP")
        on_disk = uploads.get_path(upload_id)
        name = self.start(
            source="Maildir", upload_id=upload_id, provider="Gmail", email_address="", password=""
        )
        self.assertEqual(frappe.db.get_value(DOCTYPE, name, "title"), "Maildir")
        self.assertTrue(self.row(name)["is_upload"])
        seen = {}

        def read_the_folder(source, password, archive, *, threads, timeout, watch) -> vandelay.Run:
            seen["folders"] = sorted(os.listdir(source.path))
            seen["arguments"] = source.arguments
            return self.keep_an_archive(
                source, password, archive, threads=threads, timeout=timeout, watch=watch
            )

        def write_some(target, password, archive, *, objects, threads, timeout, watch) -> vandelay.Run:
            seen["found"] = self.row(name)["messages_found"]
            watch(2)
            seen["copying"] = self.row(name)
            return finished(Calendar_events=(9, 9, 9))

        self.read.side_effect = read_the_folder
        self.write.side_effect = write_some
        account_import.run(name)

        root = os.path.join(holdings.get_directory(name), "files", "export", "Maildir")
        self.assertEqual(seen["arguments"], ["import", "maildir", root])
        self.assertEqual(seen["folders"], ["cur", "new", "tmp"])
        self.count.assert_not_called()
        self.assertEqual(self.write.call_args.kwargs["objects"], "mailbox,email")
        self.assertEqual((seen["found"], seen["copying"]["messages_written"]), (4, 2))
        self.assertEqual(seen["copying"]["progress"], 75)
        row = self.row(name)
        self.assertEqual((row["status"], row["source"]), ("Completed", "Maildir"))
        self.assertEqual(row["results"][:2], [result("Mailboxes", 2, 5, 0), result("Emails", 4, 1, 0)])
        self.assertFalse(os.path.exists(holdings.get_directory(name)))
        self.assertFalse(self.is_kept(upload_id))
        self.assertFalse(os.path.exists(on_disk))
        self.assertEqual(self.emailed_about(), [(OWNER, "Import", True)])

    def test_an_archive_is_uploaded_in_chunks_in_order_and_only_by_its_uploader(self) -> None:
        content = zipped({"Maildir/cur/one.eml": b"Subject: one\r\n\r\none\r\n"})
        half = len(content) // 2
        refused = (
            ("mail.exe", len(content), "Only .zip"),
            ("mail.zip", 0, "mail.zip is empty"),
            ("mail.zip", -1, "mail.zip is empty"),
            ("mail.zip", 5 * 1024**3 + 1, "larger than 5 GB"),
            ("mail\x00.zip", len(content), "without special characters"),
            ("mail\n.zip", len(content), "without special characters"),
        )
        for filename, size, refusal in refused:
            with self.subTest(filename=filename, size=size):
                with self.assertRaisesRegex(frappe.ValidationError, refusal):
                    account_import.open_upload(OWNER, filename=filename, size=size)

        upload_id = account_import.open_upload(OWNER, filename="../mail.zip", size=len(content))["upload_id"]

        def send(offset: int, chunk: bytes, user: str = OWNER) -> int:
            return account_import.receive_upload(user, upload_id=upload_id, offset=offset, chunk=chunk)[
                "received"
            ]

        with self.assertRaises(frappe.DoesNotExistError):
            send(0, content[:half], user=OTHER)
        with self.assertRaises(frappe.ValidationError):
            send(half, content[half:])
        self.assertEqual(send(0, content[:half]), half)
        self.assertEqual(send(0, content[:half]), half)
        with self.assertRaises(frappe.ValidationError):
            send(0, content[: half - 1])
        with self.assertRaisesRegex(frappe.ValidationError, "finish uploading"):
            self.start(source="Maildir", upload_id=upload_id)
        with self.assertRaises(frappe.ValidationError):
            send(half, content[half:] + b"x")
        self.assertEqual(send(half, content[half:]), len(content))

        on_disk = uploads.get_path(upload_id)
        with open(on_disk, "rb") as file:
            self.assertEqual(file.read(), content)
        self.assertEqual(os.path.dirname(on_disk), frappe.get_site_path("private", "files"))
        self.assertTrue(on_disk.endswith("-mail.zip"))

        name = self.start(source="Maildir", upload_id=upload_id)
        with self.assertRaises(frappe.DoesNotExistError):
            send(len(content), b"")
        account_import.run(name)
        self.assertEqual(self.row(name)["status"], "Completed")
        self.assertFalse(os.path.exists(on_disk))

    def test_a_person_holds_one_unused_upload_and_an_unused_one_is_swept_after_a_day(self) -> None:
        earlier = self.upload({"cur/1": b"one"})
        earlier_on_disk = uploads.get_path(earlier)
        others = self.upload({"cur/1": b"one"}, owner=OTHER)
        latest = account_import.open_upload(OWNER, filename="mail.tgz", size=10)["upload_id"]

        self.assertEqual([self.is_kept(upload) for upload in (earlier, others, latest)], [False, True, True])
        self.assertTrue(os.path.exists(earlier_on_disk))
        frappe.db.commit()
        self.assertFalse(os.path.exists(earlier_on_disk))

        frappe.db.set_value("File", others, "creation", add_days(now_datetime(), -2))
        others_on_disk = uploads.get_path(others)
        account_import.expire()
        self.assertEqual([self.is_kept(upload) for upload in (others, latest)], [False, True])
        self.assertFalse(os.path.exists(others_on_disk))

    def test_an_upload_the_disk_has_no_room_for_is_refused(self) -> None:
        with free(99), self.assertRaisesRegex(frappe.ValidationError, "no room"):
            account_import.open_upload(OWNER, filename="mail.zip", size=100)
        upload_id = account_import.open_upload(OWNER, filename="mail.zip", size=100)["upload_id"]
        with free(99), self.assertRaisesRegex(frappe.ValidationError, "no room"):
            account_import.receive_upload(OWNER, upload_id=upload_id, offset=0, chunk=b"x" * 10)
        with free(100):
            received = account_import.receive_upload(OWNER, upload_id=upload_id, offset=0, chunk=b"x" * 10)
        self.assertEqual(received["received"], 10)

    def test_an_upload_the_disk_has_no_room_to_extract_fails_and_is_tried_again_an_hour_later(self) -> None:
        upload_id = self.upload({"Maildir/cur/1": b"Subject: one\n\n"})
        name = self.start(source="Maildir", upload_id=upload_id)

        with free(0):
            account_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["failure"], row["can_resume"]), ("Failed", "No Room", True))
        self.read.assert_not_called()
        self.assertTrue(self.is_kept(upload_id))
        self.enqueue.reset_mock()
        account_import.retry()
        self.assertEqual((self.row(name)["status"], self.row(name)["retries_left"]), ("Failed", 3))
        an_hour_ago = add_to_date(now_datetime(), hours=-1, seconds=-1)
        frappe.db.set_value(DOCTYPE, name, "modified", an_hour_ago, update_modified=False)
        account_import.retry()
        self.assertEqual(self.row(name)["status"], "Queued")
        self.enqueue.assert_called_once_with(name)

    def test_a_step_stops_as_the_disk_fills_and_one_that_failed_on_a_full_disk_waits_for_room(self) -> None:
        stopped = disk.NoRoomError("the disk has too little free space for the import's archive")
        for what, read, room, failure in (
            ("stopped as the disk filled", stopped, free(0), "No Room"),
            ("failed with the disk full", None, free(-1), "No Room"),
            ("failed with room left", None, free(0), "Unexpected"),
        ):
            with self.subTest(what=what):
                self.read.side_effect = read
                self.read.return_value = finished(1)
                name = self.start()
                with room:
                    account_import.run(name)
                row = self.row(name)
                self.assertEqual((row["status"], row["failure"]), ("Failed", failure))
        self.write.assert_not_called()

    def test_a_step_that_ended_as_the_disk_filled_is_not_failed_for_it(self) -> None:
        def fill_the_disk_as_it_ends(source, password, archive, *, threads, timeout, watch) -> vandelay.Run:
            self.keep_an_archive(source, password, archive, threads=threads, timeout=timeout, watch=watch)
            with free(-1):
                watch(4)
            return finished()

        self.read.side_effect = fill_the_disk_as_it_ends
        name = self.start()
        account_import.run(name)

        self.assertEqual(self.row(name)["status"], "Completed")

    def test_a_source_is_deleted_once_its_transaction_ends_and_one_cut_short_is_never_taken_for_whole(
        self,
    ) -> None:
        upload_id = self.upload({"Maildir/cur/1": b"Subject: one\n\n"})
        self.write.return_value = finished(3)
        name = self.start(source="Maildir", upload_id=upload_id)
        account_import.run(name)
        tree = os.path.join(holdings.get_directory(name), "files")
        self.assertTrue(os.path.isdir(tree))

        with (
            mock.patch.object(holdings, "remove_encrypted_password", side_effect=InterruptedError),
            mock.patch.object(holdings.shutil, "rmtree", side_effect=InterruptedError) as rmtree,
            mock.patch.object(frappe, "log_error"),
        ):
            with self.assertRaises(InterruptedError):
                holdings.forget_source(name)
            self.assertFalse(os.path.exists(tree))
            rmtree.assert_not_called()
            frappe.db.rollback()
            rmtree.assert_called_once()

        root = os.path.dirname(holdings.get_directory(name))

        def left() -> list[str]:
            return [entry for entry in os.listdir(root) if entry.startswith(name)]

        aside = left()
        self.assertEqual(len(aside), 1)
        with mock.patch.object(holdings.shutil, "rmtree"):
            account_import.expire()
        self.assertEqual(left(), aside)
        account_import.expire()
        self.assertEqual(left(), [])
        account_import.retry()
        account_import.run(name)
        self.assertEqual(os.listdir(os.path.join(self.read.call_args.args[0].path, "cur")), ["1"])

    def test_an_upload_import_stops_extracting_when_its_time_is_up(self) -> None:
        upload_id = self.upload({"Maildir/cur/1": b"Subject: one\n\n"})
        name = self.start(source="Maildir", upload_id=upload_id)

        with mock.patch.object(transfer, "TIMEOUT", 0):
            account_import.run(name)

        self.assertEqual(self.row(name)["failure"], "Timed Out")
        self.read.assert_not_called()

    def test_a_chunk_sent_twice_at_once_is_written_once(self) -> None:
        content = zipped({"Maildir/cur/1": b"Subject: one\n\n"})
        upload_id = account_import.open_upload(OWNER, filename="mail.zip", size=len(content))["upload_id"]

        with mock.patch.object(uploads.os.path, "getsize", return_value=0):
            for _ in range(2):
                account_import.receive_upload(OWNER, upload_id=upload_id, offset=0, chunk=content)

        with open(uploads.get_path(upload_id), "rb") as file:
            self.assertEqual(file.read(), content)
        self.start(source="Maildir", upload_id=upload_id)

    def test_an_upload_whose_bytes_another_file_shares_leaves_them_when_it_is_deleted(self) -> None:
        upload_id = self.upload({"Maildir/cur/1": b"Subject: one\n\n"})
        on_disk = uploads.get_path(upload_id)
        sharer = frappe.copy_doc(frappe.get_doc("File", upload_id))
        sharer.update({"attached_to_doctype": "User", "attached_to_name": OWNER})
        sharer.db_insert()

        def remove_the_sharer() -> None:
            frappe.db.delete("File", sharer.name)
            frappe.db.commit()
            if os.path.exists(on_disk):
                os.remove(on_disk)

        self.addCleanup(remove_the_sharer)
        name = self.start(source="Maildir", upload_id=upload_id)

        account_import.run(name)

        self.assertEqual(self.row(name)["status"], "Completed")
        self.assertFalse(self.is_kept(upload_id))
        self.assertTrue(os.path.exists(on_disk))

    def test_an_upload_must_be_a_finished_archive_of_the_persons_own(self) -> None:
        entries = {"cur/1": b"Subject: one\n\n"}
        someone_elses = self.upload(entries, owner=OTHER)
        taken = self.upload(entries)
        frappe.db.set_value("File", taken, {"attached_to_doctype": "User", "attached_to_name": OWNER})
        for upload_id in (None, "never-uploaded", someone_elses, taken):
            with self.subTest(upload=upload_id), self.assertRaises(frappe.ValidationError):
                self.start(source="Takeout", upload_id=upload_id)
        self.assertTrue(self.is_kept(someone_elses))
        frappe.db.set_value("File", taken, {"attached_to_doctype": DOCTYPE, "attached_to_name": None})
        self.start(source="Takeout", upload_id=taken)

    def test_an_upload_that_is_refused_fails_for_good_and_is_deleted(self) -> None:
        upload_id = self.upload({"Takeout/../../outside.mbox": b"From a@example.com\n"})
        name = self.start(source="Takeout", upload_id=upload_id)
        account_import.run(name)

        row = self.row(name)
        self.assertEqual(
            (row["status"], row["failure"], row["can_resume"]), ("Failed", "File Refused", False)
        )
        self.read.assert_not_called()
        self.assertFalse(self.is_kept(upload_id))
        self.assertFalse(os.path.exists(holdings.get_directory(name)))
        self.enqueue.reset_mock()
        account_import.retry()
        self.enqueue.assert_not_called()
        with self.assertRaises(frappe.ValidationError) as refusal:
            account_import.resume(user=OWNER, name=name, password="never-asked-for")
        self.assertNotIn("password", str(refusal.exception))

    def test_an_upload_whose_bytes_are_gone_fails_as_a_refused_file(self) -> None:
        upload_id = self.upload({"Maildir/cur/1": b"Subject: one\n\n"})
        name = self.start(source="Maildir", upload_id=upload_id)
        os.remove(uploads.get_path(upload_id))

        account_import.run(name)

        row = self.row(name)
        self.assertEqual((row["status"], row["failure"]), ("Failed", "File Refused"))
        self.read.assert_not_called()

    def test_a_failed_upload_import_is_tried_again_from_its_upload_until_that_is_deleted(self) -> None:
        upload_id = self.upload({"Takeout/Mail/All mail.mbox": b"From a@example.com\n"})
        self.write.return_value = finished(3)
        name = self.start(source="Takeout", upload_id=upload_id)
        frappe.db.set_value(DOCTYPE, name, "max_retries", 1)
        account_import.run(name)

        self.assertEqual((self.row(name)["can_resume"], self.is_kept(upload_id)), (True, True))
        self.assertEqual(self.emailed_about(), [])
        account_import.retry()
        self.assertEqual(self.row(name)["status"], "Queued")
        account_import.run(name)

        tree = os.path.join(holdings.get_directory(name, create=False), "files")
        self.assertEqual([call.args[0].path for call in self.read.call_args_list], [tree, tree])
        row = self.row(name)
        self.assertEqual((row["status"], row["retries_left"], row["can_resume"]), ("Failed", 0, False))
        self.assertEqual(self.emailed_about(), [(OWNER, "Import", False)])
        self.assertFalse(self.is_kept(upload_id))
        self.assertFalse(os.path.exists(tree))
        with self.assertRaises(frappe.ValidationError):
            account_import.resume(user=OWNER, name=name)

    def test_a_takeout_keeps_its_drafts_and_adds_its_filters_turned_off_without_taking_a_name(
        self,
    ) -> None:
        from suite.mail.doctype.sieve_script import sieve_script

        held = [
            {"_name": "Sort", "content": "sort the old way", "active": 1},
            {"_name": "Mine", "content": "already here", "active": 0},
        ]

        def add(account, name, content, active=False) -> str:
            if content == "not sieve":
                frappe.throw("Invalid script")
            held.append({"_name": name, "content": content, "active": int(active)})
            return name

        self.patch(sieve_script, "_query_sieve_scripts", side_effect=lambda account, limit: {"ids": [0]})
        self.patch(sieve_script.SieveScript, "_get_sieve_scripts", side_effect=lambda *a, **k: list(held))
        self.patch(sieve_script.SieveScript, "_add_sieve_script", side_effect=add)
        written = {}

        def write_the_archive(target, password, archive, **kwargs) -> vandelay.Run:
            with contextlib.closing(sqlite3.connect(archive)) as kept:
                written.update(
                    {
                        id: json.loads(keywords)
                        for id, keywords in kept.execute("SELECT id, keywords FROM emails")
                    }
                )
            return finished()

        self.write.side_effect = write_the_archive
        upload_id = self.upload(
            {
                "Takeout/Mail/All mail Including Spam and Trash.mbox": b"From a@example.com\n",
                "Takeout/Filters/Sort.sieve": b"sort the new way",
                "Takeout/Filters/frappe_mail_automation.sieve": b"automation of the old account",
                "Takeout/Filters/Copy.sieve": b"already here",
                "Takeout/Filters/Broken.sieve": b"not sieve",
                "Takeout/Notes/stray.sieve": b"not a filter",
            }
        )
        name = self.start(source="Takeout", upload_id=upload_id)

        account_import.run(name)

        self.assertEqual(
            held[2:],
            [
                {"_name": "Sort (imported)", "content": "sort the new way", "active": 0},
                {
                    "_name": "frappe_mail_automation (imported)",
                    "content": "automation of the old account",
                    "active": 0,
                },
            ],
        )
        self.assertEqual(written, {1: ["$seen", "$draft"], 2: ["$seen"]})
        row = self.row(name)
        self.assertEqual(row["results"][-1], result("Sieve scripts", 2, 1, 1))
        self.assertEqual(row["failure"], "Incomplete")
        self.assertIn("Broken: Invalid script", frappe.db.get_value(DOCTYPE, name, "log"))

    def test_a_machine_vandelay_has_no_build_for_refuses_to_start(self) -> None:
        for system, machine, available in (("Linux", "aarch64", True), ("Linux", "riscv64", False)):
            with self.subTest(machine=machine):
                vandelay.platform.system.return_value = system
                vandelay.platform.machine.return_value = machine
                self.assertEqual(account_import.get_imports(OWNER, ACCOUNT)["is_available"], available)
        with self.assertRaisesRegex(frappe.ValidationError, "not available"):
            self.start()

    def test_a_dead_job_is_failed_and_a_source_nobody_will_read_again_is_forgotten(self) -> None:
        def claimed_by_a_job_that_died(**overrides) -> str:
            name = self.start(**overrides)
            states.move(name, ("Queued",), status="In Progress")
            return name

        self.write.return_value = finished(3)
        abandoned = self.start()
        account_import.run(abandoned)
        frappe.db.set_value(
            DOCTYPE, abandoned, "modified", add_days(now_datetime(), -8), update_modified=False
        )
        cancelled = claimed_by_a_job_that_died()
        account_import.cancel(user=OWNER, name=cancelled)
        upload_id = self.upload({"Maildir/cur/1": b"Subject: one\n\n"})
        cancelled_upload = claimed_by_a_job_that_died(source="Maildir", upload_id=upload_id)
        account_import.cancel(user=OWNER, name=cancelled_upload)
        waiting = self.start_one_that_fails()
        stalled = self.start()
        a_day_ago = add_days(now_datetime(), -1)
        frappe.db.set_value(
            DOCTYPE, stalled, {"modified": a_day_ago, "creation": a_day_ago}, update_modified=False
        )
        deleted = holdings.get_directory("an-import-that-was-deleted", create=True)
        self.assertEqual(self.password(cancelled), "gmail-app-password")
        self.assertTrue(self.is_kept(upload_id))

        account_import.expire()

        for name in (abandoned, cancelled, cancelled_upload):
            self.assertIsNone(self.password(name), name)
            self.assertFalse(os.path.exists(holdings.get_directory(name)), name)
        self.assertFalse(self.is_kept(upload_id))
        self.assertFalse(os.path.exists(deleted))
        self.assertEqual(self.password(waiting), "gmail-app-password")
        self.assertTrue(os.path.exists(holdings.get_directory(waiting)))
        row = self.row(stalled)
        self.assertEqual((row["status"], row["failure"]), ("Failed", "Timed Out"))
        with self.assertRaises(frappe.ValidationError):
            account_import.resume(user=OWNER, name=abandoned)

    def test_one_import_that_cannot_be_cleared_away_does_not_hold_up_the_rest(self) -> None:
        first, second = self.start_one_that_fails(), self.start_one_that_fails()
        for name in (first, second):
            frappe.db.set_value(
                DOCTYPE, name, "modified", add_days(now_datetime(), -8), update_modified=False
            )
        frappe.db.commit()
        forget = holdings.forget_source

        def broken_for_the_first(name: str) -> None:
            forget(name)
            if name == first:
                raise OSError("the disk refused")

        with (
            mock.patch.object(holdings, "forget_source", side_effect=broken_for_the_first),
            mock.patch.object(frappe, "log_error") as logged,
        ):
            account_import.expire()

        self.assertEqual(self.password(first), "gmail-app-password")
        self.assertIsNone(self.password(second))
        logged.assert_called_once()


class TestAccountImportSource(UnitTestCase):
    def answers(self, *addresses: str):
        return mock.patch.object(
            sources.socket,
            "getaddrinfo",
            return_value=[(2, 1, 6, "", (address, 993)) for address in addresses],
        )

    def test_every_named_provider_that_offers_oauth_has_somewhere_to_sign_in(self) -> None:
        for kind, presets in sources.PRESETS.items():
            for provider, preset in presets.items():
                with self.subTest(kind=kind, provider=provider):
                    scopes = oauth.ISSUERS[provider].scopes if provider in oauth.ISSUERS else {}
                    self.assertEqual("OAuth" in preset.authentications, kind in scopes)

    def test_a_named_provider_keeps_its_own_server(self) -> None:
        source = sources.get_source("IMAP", "Gmail", " Me@Gmail.com ", host="10.0.0.5", port=25)
        self.assertEqual((source.address, source.login), ("imaps://imap.gmail.com:993", "Me@Gmail.com"))

    def test_another_server_must_be_on_the_public_internet(self) -> None:
        with self.answers("8.8.8.8"):
            self.assertEqual(
                sources.get_source("IMAP", "Other", "me@example.com", "IMAP.example.com").address,
                "imaps://imap.example.com:993",
            )
        with self.answers("::ffff:8.8.8.8"):
            sources.get_source("IMAP", "Other", "me@example.com", "imap.example.com")
        refused = (
            ("10.0.0.5",),
            ("127.0.0.1",),
            ("8.8.8.8", "192.168.1.9"),
            ("169.254.169.254",),
            ("64:ff9b::808:808",),
            ("64:ff9b::7f00:1",),
            ("64:ff9b:1::808:808",),
            ("::ffff:127.0.0.1",),
            ("2002:7f00:1::1",),
            ("2001:0:4136:e378:8000:63bf:80ff:fffe",),
        )
        for addresses in refused:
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

    def test_google_calendars_and_contacts_are_read_with_a_token_alone(self) -> None:
        cases = (
            ("CalDAV", "https://apidata.googleusercontent.com/caldav/v2/"),
            ("CardDAV", "https://www.googleapis.com/.well-known/carddav"),
        )
        for kind, address in cases:
            with self.subTest(kind=kind):
                source = sources.get_source(kind, "Gmail", "me@gmail.com", authentication="OAuth")
                self.assertEqual(source.arguments[2:], [f"--url={address}", "--auth-bearer"])
                with self.assertRaisesRegex(frappe.ValidationError, "Choose how to sign in"):
                    sources.get_source(kind, "Gmail", "me@gmail.com")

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

    def test_a_name_that_does_not_resolve_is_told_from_one_that_resolves_off_the_public_internet(
        self,
    ) -> None:
        imap = sources.Source("IMAP", "me", "imap.example.com", 993)
        unresolved = socket.gaierror(socket.EAI_AGAIN, "Temporary failure in name resolution")
        with mock.patch.object(sources.socket, "getaddrinfo", side_effect=unresolved):
            with self.assertRaises(sources.LookupFailedError):
                sources.require_public(imap)
        with self.answers("8.8.8.8", "10.0.0.5"), self.assertRaises(sources.PrivateAddressError):
            sources.require_public(sources.Source("CalDAV", "me", url="https://dav.example.com/"))
        with self.answers("8.8.8.8"):
            sources.require_public(imap)
        with self.assertRaises(sources.LookupFailedError):
            sources.get_public_addresses("a" * 64 + ".example.com", 993)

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
        )
        for provider, email_address, host, port in cases:
            with self.subTest(provider=provider, email_address=email_address, host=host, port=port):
                with self.answers("8.8.8.8"), self.assertRaises(frappe.ValidationError):
                    sources.get_source("IMAP", provider, email_address, host, port)
        for port in (70000, -1):
            with self.subTest(port=port), self.answers("8.8.8.8"):
                with self.assertRaisesRegex(frappe.ValidationError, "Enter a port from 1 to 65535"):
                    sources.get_source("IMAP", "Other", "me@example.com", "imap.example.com", port)
