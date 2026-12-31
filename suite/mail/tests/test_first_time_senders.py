# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from contextlib import ExitStack
from unittest import mock

import frappe
from frappe.tests import UnitTestCase

from suite.mail import first_time_senders
from suite.mail.api.mail import get_first_time_sender_mail
from suite.mail.jmap import account_view
from suite.mail.tests.fake_mail_server import ACCOUNT, USER, FakeEmail, FakeMailServer, minutes_after
from suite.mail.tests.test_large_conversations import clear_store

AT = "2026-12-30T10:00:00Z"
STRANGER = "notifications@mail.example.net"


class TestFirstTimeSenders(UnitTestCase):
    def setUp(self) -> None:
        self.server = FakeMailServer()
        clear_store()
        self.addCleanup(clear_store)
        self.stack = ExitStack()
        self.addCleanup(self.stack.close)
        self.stack.enter_context(self.server.patched())
        for name, value in {
            "get_account_client": mock.Mock(return_value=account_view(self.server.client(), ACCOUNT)),
            "get_user_for_jmap_account": mock.Mock(return_value=USER),
            "get_mailbox_id_by_role": lambda account, role: role,
            "get_account_emails": mock.Mock(return_value=[USER]),
        }.items():
            self.stack.enter_context(mock.patch.object(first_time_senders, name, value))

    def add(
        self, id: str, minute: int, sender: str = STRANGER, *, box: str = "inbox", thread: str = "", to=USER
    ) -> str:
        self.server.add(
            FakeEmail(
                id=id,
                thread_id=thread or f"t-{id}",
                received_at=minutes_after(AT, minute),
                mailbox_ids={box: True},
                sender=(None, sender),
                to=[(None, to)],
            )
        )
        return id

    def test_a_sender_is_known_by_earlier_mail_or_by_being_written_to(self):
        before = {
            "nothing": (lambda: None, True),
            "an earlier conversation": (lambda: self.add("old", 1), False),
            "a later conversation": (lambda: self.add("later", 90), True),
            "earlier mail in Junk": (lambda: self.add("spam", 1, box="junk"), True),
            "an earlier message of the same conversation": (
                lambda: self.add("first", 1, thread="t-new"),
                True,
            ),
            "earlier mail from an address that contains it": (
                lambda: self.add("near", 1, f"other-{STRANGER}"),
                True,
            ),
            "mail you sent them": (
                lambda: self.add("sent", 90, USER, box="sent", to=STRANGER.upper()),
                False,
            ),
        }
        for what, (happens, first_time) in before.items():
            with self.subTest(what):
                self.server.emails.clear()
                happens()
                self.add("new", 60)
                self.assertEqual(get_first_time_sender_mail(ACCOUNT, ["new"]), ["new"] if first_time else [])

    def test_your_own_mail_is_never_from_a_first_time_sender(self):
        self.assertEqual(get_first_time_sender_mail(ACCOUNT, [self.add("mine", 1, USER.upper())]), [])

    def test_an_account_of_someone_else_is_not_read(self):
        self.add("new", 1)
        with mock.patch.object(
            first_time_senders, "get_user_for_jmap_account", side_effect=frappe.PermissionError
        ):
            with self.assertRaises(frappe.PermissionError):
                get_first_time_sender_mail(ACCOUNT, ["new"])
        self.assertEqual(self.server.request_count, 0)
