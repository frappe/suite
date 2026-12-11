# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Changes made elsewhere patch the cached copy of a message rather than drop it (wayfinder/
mail-large-conversations, stage 6): what changes on a message is only its keywords and folders."""

from contextlib import ExitStack
from unittest import mock

from frappe.tests import UnitTestCase

from suite.mail import classification
from suite.mail.api import mail as mail_api
from suite.mail.doctype.mail_message import mail_message
from suite.mail.store import Entity, get_data_store
from suite.mail.tests.fake_mail_server import ACCOUNT, USER, FakeEmail, FakeMailServer
from suite.mail.tests.test_large_conversations import clear_store


class CachePatching(UnitTestCase):
    def setUp(self) -> None:
        self.server = FakeMailServer()
        for n, boxes in enumerate(({"inbox": True}, {"junk": True})):
            self.server.add(
                FakeEmail(
                    id=f"m{n}",
                    thread_id=f"T{n}",
                    received_at="2026-07-01T00:00:00Z",
                    mailbox_ids=boxes,
                    html=f"<p>message {n}</p>",
                ),
                as_change=False,
            )
        self.state = self.server.state_string
        clear_store()
        self.addCleanup(clear_store)
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(self.server.patched())
        stack.enter_context(mock.patch.object(classification, "is_enabled", return_value=True))
        stack.enter_context(mock.patch.object(mail_message, "update_sync_state"))
        stack.enter_context(mock.patch.object(mail_message.frappe, "publish_realtime"))
        self.sync_state = stack.enter_context(mock.patch.object(mail_message, "get_sync_state"))
        mail_api.read_messages(ACCOUNT, ["m0", "m1"])

    def sync(self) -> None:
        self.sync_state.return_value = self.state
        mail_message.fetch_changes(USER, ACCOUNT, email_state=self.server.state_string)
        self.state = self.server.state_string

    def full_reads(self) -> list[dict]:
        return [
            call for call in self.server.calls("Email/get") if "htmlBody" in (call.get("properties") or [])
        ]

    def test_a_message_read_elsewhere_is_read_from_the_cache_as_read(self):
        self.server._set({"update": {"m0": {"keywords/$seen": True}}}, None)
        self.sync()
        self.server.reset_counts()

        (read,) = mail_api.read_messages(ACCOUNT, ["m0"])
        (cached,) = mail_message.get_messages(ACCOUNT, ["m0"])

        self.assertEqual(self.full_reads(), [])
        self.assertEqual(cached["seen"], 1)
        self.assertEqual(read["id"], "m0")

    def test_mail_moved_from_junk_to_the_inbox_without_a_category_is_classified_again(self):
        self.server._set({"update": {"m1": {"mailboxIds": {"inbox": True}}}}, None)
        self.sync()

        held = get_data_store(ACCOUNT).get(Entity.EMAIL, "m1")
        self.assertEqual([mb["mailbox_id"] for mb in held["mailboxes"]], ["inbox"])
        self.assertNotIn("classified", held)

    def test_a_message_created_and_changed_in_one_run_stays_cached(self):
        self.server.add(
            FakeEmail(
                id="m2", thread_id="T2", received_at="2026-07-02T00:00:00Z", mailbox_ids={"inbox": True}
            )
        )
        self.server._set({"update": {"m2": {"keywords/$flagged": True}}}, None)
        self.sync()

        held = get_data_store(ACCOUNT).get(Entity.EMAIL, "m2")
        self.assertIsNotNone(held)
        self.assertEqual(held["flagged"], 1)

    def test_a_renamed_folder_is_named_anew_on_mail_read_from_the_cache(self):
        self.server.mailboxes[0]["name"] = "Priority"

        (message,) = mail_message.get_messages(ACCOUNT, ["m0"])

        self.assertEqual(message["mailboxes"][0]["mailbox_name"], "Priority")
