# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Fixes to the list and message reads found by the large-conversations audit
(wayfinder/mail-large-conversations, stage 7), each against the behaviour it restores."""

from contextlib import ExitStack
from unittest import mock

import frappe
from frappe.tests import UnitTestCase

from suite.mail import classification
from suite.mail.api import mail as mail_api
from suite.mail.doctype.mail_message import mail_message
from suite.mail.store import Entity, get_data_store
from suite.mail.tests.fake_mail_server import ACCOUNT, FakeEmail, FakeMailServer, minutes_after
from suite.mail.tests.test_large_conversations import clear_store, small_conversations


class FixtureCase(UnitTestCase):
    def setUp(self) -> None:
        self.server = FakeMailServer()
        self.threads = small_conversations(self.server, 6)
        clear_store()
        self.addCleanup(clear_store)
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.stack.enter_context(self.server.patched())
        self.stack.enter_context(mock.patch.object(classification, "is_enabled", return_value=False))


class PageSizes(FixtureCase):
    def test_a_page_size_out_of_range_is_refused(self):
        for limit in (0, -1, mail_api.ALL_INBOX_MAX_LIMIT + 1):
            with self.subTest(limit=limit), self.assertRaises(frappe.ValidationError):
                mail_api.get_threads(ACCOUNT, "inbox", limit=limit)
            with self.subTest(limit=limit), self.assertRaises(frappe.ValidationError):
                mail_api.search_mails(ACCOUNT, {"text": "Conversation"}, limit=limit)


class Ownership(FixtureCase):
    def test_a_list_read_by_someone_who_does_not_own_the_account_reads_no_mail(self):
        def owner_only(account, allow_system_manager=True, raise_exception=False, **_):
            if not allow_system_manager:
                frappe.throw("not theirs", frappe.PermissionError)
            return "admin@example.test"

        with mock.patch.object(mail_api, "get_user_for_jmap_account", side_effect=owner_only):
            with self.assertRaises(frappe.PermissionError):
                mail_api.get_threads(ACCOUNT, "inbox", limit=5)
        self.assertEqual(self.server.request_count, 0)


class SearchTotals(FixtureCase):
    def test_a_match_deleted_as_it_is_read_is_left_out_of_the_total(self):
        thread_get = self.server.server.handlers["Thread/get"]

        def delete_one(arguments, server):
            self.server.emails.pop("c05", None)
            return thread_get(arguments, server)

        self.server.server.handle("Thread/get", delete_one)
        page = mail_api.search_mails(ACCOUNT, {"subject": "Conversation"}, limit=10)

        self.assertEqual(len(page["rows"]), 5)
        self.assertEqual(page["total"], 5)


EMAIL = {
    "id": "m1",
    "blobId": "b",
    "threadId": "t",
    "mailboxIds": {"inbox": True},
    "keywords": {},
    "size": 10,
    "receivedAt": "2026-07-01T00:00:00Z",
    "sentAt": None,
    "hasAttachment": True,
    "subject": "Logo",
    "preview": "",
    "from": [{"name": "Ana", "email": "ana@example.test"}],
    "to": None,
    "cc": None,
    "bcc": None,
    "replyTo": None,
    "sender": None,
    "messageId": ["m1@example.test"],
    "inReplyTo": None,
    "references": None,
    "htmlBody": [
        {
            "partId": "1",
            "blobId": "h",
            "size": 1,
            "name": None,
            "type": "text/html",
            "charset": "utf-8",
            "disposition": None,
            "cid": None,
            "language": None,
            "location": None,
        }
    ],
    "textBody": [],
    "bodyValues": {"1": {"value": '<p>See <img src="cid:logo"></p>'}},
    "attachments": [
        {
            "partId": "2",
            "blobId": "img",
            "size": 5,
            "name": "logo.png",
            "type": "image/png",
            "charset": None,
            "disposition": "inline",
            "cid": "logo",
            "language": None,
            "location": None,
        },
        {
            "partId": "3",
            "blobId": "doc",
            "size": 5,
            "name": "a.pdf",
            "type": "application/pdf",
            "charset": None,
            "disposition": "attachment",
            "cid": None,
            "language": None,
            "location": None,
        },
    ],
}


class StableFormatting(UnitTestCase):
    def format(self) -> dict:
        import copy

        return mail_message.format_message("acct", {"inbox": "Inbox"}, copy.deepcopy(EMAIL))

    def test_a_message_formats_the_same_every_time_and_makes_up_no_content_id(self):
        first, second = self.format(), self.format()

        self.assertEqual(first, second)
        self.assertEqual([a["cid"] for a in first["attachments"]], ["logo", None])

    def test_an_inline_image_points_at_its_download(self):
        html = self.format()["html_body"]

        self.assertIn('data-cid="logo"', html)
        self.assertIn("blob_id=img", html)

    def test_an_unnamed_image_in_the_body_is_kept_for_a_reply_or_forward(self):
        part = {"partId": "2", "blobId": "img", "size": 5, "name": None, "type": "image/png"}
        parts = [
            {**part, "blobId": "shown", "disposition": "inline", "cid": "logo"},
            {**part, "blobId": "undeclared", "disposition": None, "cid": "photo"},
            {**part, "blobId": "loose", "disposition": "inline", "cid": None},
            {**part, "blobId": "file", "disposition": "attachment", "cid": "scan"},
            {**part, "blobId": "note", "type": "text/plain", "disposition": "inline", "cid": "note"},
        ]

        kept = mail_api.serialize_attachments(mail_message.format_attachment_parts("acct", parts))

        self.assertEqual(
            [(row["blob_id"], row["disposition"], row["cid"]) for row in kept],
            [("shown", "inline", "logo"), ("undeclared", "inline", "photo")],
        )


class UndatedMail(FixtureCase):
    def test_mail_with_no_date_of_its_own_is_never_cached_as_dated_now(self):
        self.server.add(FakeEmail(id="u1", thread_id="U", received_at="", mailbox_ids={"inbox": True}))
        wire = self.server._email_wire
        self.server._email_wire = lambda email, arguments: {
            **wire(email, arguments),
            "receivedAt": None,
            "sentAt": None,
        }

        mail_message.get_messages(ACCOUNT, ["u1"])

        self.assertIsNone(get_data_store(ACCOUNT).get(Entity.EMAIL, "u1"))

    def test_mail_with_only_a_sent_date_is_dated_by_it(self):
        self.server.add(FakeEmail(id="u2", thread_id="U2", received_at="", mailbox_ids={"inbox": True}))
        wire = self.server._email_wire
        sent = minutes_after("2026-07-01T00:00:00Z", 5)
        self.server._email_wire = lambda email, arguments: {
            **wire(email, arguments),
            "receivedAt": None,
            "sentAt": sent,
        }

        (message,) = mail_message.get_messages(ACCOUNT, ["u2"])

        self.assertEqual(message["received_at"], sent)
        self.assertIsNotNone(get_data_store(ACCOUNT).get(Entity.EMAIL, "u2"))


class MergedListOutage(UnitTestCase):
    def test_an_account_the_server_cannot_answer_for_costs_only_its_rows(self):
        server = FakeMailServer()
        small_conversations(server, 3)
        clear_store()
        self.addCleanup(clear_store)
        accounts = [{"name": ACCOUNT, "_name": "Mine"}, {"name": "broken", "_name": "Broken"}]

        def mailboxes_of(account):
            if account == "broken":
                raise ConnectionError("unreachable")
            return server.mailboxes

        with (
            server.patched(),
            mock.patch.object(classification, "is_enabled", return_value=False),
            mock.patch.object(mail_api, "get_user_jmap_accounts", return_value=accounts),
            mock.patch.object(mail_api, "get_cached_mailboxes", side_effect=mailboxes_of),
            mock.patch.object(mail_api, "log_mail_error") as logged,
        ):
            page = mail_api.get_unified_threads("inbox", limit=10)

        self.assertEqual([row["thread_id"] for row in page["rows"]], ["C02", "C01", "C00"])
        self.assertEqual(page["unavailable_accounts"], ["broken"])
        logged.assert_called()


class MisdatedRows(FixtureCase):
    def test_a_list_read_counts_the_rows_dated_apart_from_where_they_sort(self):
        self.server.add(
            FakeEmail(
                id="c00-junk",
                thread_id="C00",
                received_at=minutes_after("2026-05-01T00:00:00Z", 50),
                mailbox_ids={"inbox": True},
                keywords={"$junk": True},
            )
        )
        with mock.patch.object(mail_api, "count_read") as counted:
            mail_api.get_threads(ACCOUNT, "inbox", limit=6)

        counted.assert_called_once_with(misdated_rows=1)
