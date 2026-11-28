# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""The message cache and the change sync keep to what the server holds under load and failure
(wayfinder/mail-large-conversations, stage 8)."""

from contextlib import ExitStack
from unittest import mock

import frappe
from frappe.tests import UnitTestCase

from suite.mail import classification
from suite.mail.doctype.mail_message import mail_message
from suite.mail.store import Entity, get_data_store
from suite.mail.tests.fake_mail_server import ACCOUNT, FakeEmail, FakeMailServer
from suite.mail.tests.test_large_conversations import clear_store
from suite.mail.utils.user import get_sync_state, update_sync_state


class CacheGuards(UnitTestCase):
    def setUp(self) -> None:
        self.server = FakeMailServer()
        self.server.add(
            FakeEmail(
                id="m1", thread_id="T1", received_at="2026-08-01T00:00:00Z", mailbox_ids={"inbox": True}
            ),
            as_change=False,
        )
        clear_store()
        self.addCleanup(clear_store)
        self.addCleanup(frappe.cache.delete_value, mail_message._epoch_key(ACCOUNT))
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(self.server.patched())
        stack.enter_context(mock.patch.object(classification, "is_enabled", return_value=False))

    def held(self, id: str) -> dict | None:
        return get_data_store(ACCOUNT).get(Entity.EMAIL, id)

    def test_a_read_begun_before_the_cache_was_emptied_does_not_refill_it(self):
        began = mail_message._now()
        frappe.cache.set_value(mail_message._epoch_key(ACCOUNT), began + 1)

        with mock.patch.object(mail_message, "_now", side_effect=[began, began + 2, began + 2]):
            mail_message.get_messages(ACCOUNT, ["m1"])

        self.assertIsNone(self.held("m1"))

    def test_a_read_that_took_longer_than_changes_are_remembered_caches_nothing(self):
        began = mail_message._now()
        late = began + mail_message._WRITTEN_KEEP

        with mock.patch.object(mail_message, "_now", side_effect=[began, late, late]):
            (message,) = mail_message.get_messages(ACCOUNT, ["m1"])

        self.assertEqual(message["id"], "m1")
        self.assertIsNone(self.held("m1"))

    def test_a_message_too_large_to_cache_is_served_uncached(self):
        big = "x" * (26 * 1024 * 1024)
        self.server.emails["m1"].html = lambda: big
        self.server.add(
            FakeEmail(
                id="m2", thread_id="T2", received_at="2026-08-01T00:00:00Z", mailbox_ids={"inbox": True}
            ),
            as_change=False,
        )

        with mock.patch.object(mail_message, "log_mail_error") as logged:
            messages = mail_message.get_messages(ACCOUNT, ["m1", "m2"])

        self.assertEqual([message["id"] for message in messages], ["m1", "m2"])
        self.assertIsNone(self.held("m1"))
        self.assertIsNotNone(self.held("m2"))
        logged.assert_called()

    def test_mail_whose_indexing_failed_stays_cached_and_is_indexed_later(self):
        index = mock.Mock()
        index.index_addresses.side_effect = [RuntimeError("busy"), None]
        with (
            mock.patch.object(mail_message, "get_email_address_index", return_value=index),
            mock.patch.object(mail_message, "enqueue_job") as enqueued,
            mock.patch.object(mail_message, "log_mail_error"),
        ):
            mail_message.get_messages(ACCOUNT, ["m1"])
            self.assertIsNotNone(self.held("m1"))
            enqueued.assert_called_once()

            mail_message.index_owed(ACCOUNT)

        self.assertEqual(index.index_addresses.call_count, 2)
        self.assertEqual(get_data_store(ACCOUNT).scan(Entity.INDEX_OWED), {})

    def test_a_category_that_cannot_be_written_is_given_up_on_after_three_reads(self):
        frappe.cache.delete(frappe.cache.make_key(f"mail:classify-tries:{ACCOUNT}:m1"))
        with (
            mock.patch.object(classification, "is_enabled", return_value=True),
            mock.patch.object(classification, "classify_emails", return_value={"m1"}),
        ):
            for _ in range(3):
                mail_message.get_messages(ACCOUNT, ["m1"])
                cached = self.held("m1")

        self.assertEqual(cached["classified"], 1)


class SyncState(UnitTestCase):
    account = "sync-state-account"

    def setUp(self) -> None:
        get_data_store(self.account).delete_all(Entity.STATE)
        self.addCleanup(get_data_store(self.account).delete_all, Entity.STATE)

    def test_a_fetch_never_takes_the_state_back_past_one_that_moved_on(self):
        update_sync_state(self.account, "email", "s1")
        # Two fetches read from s1; the first moves the state on to s3.
        self.assertTrue(update_sync_state(self.account, "email", "s3", since="s1"))

        self.assertFalse(update_sync_state(self.account, "email", "s2", since="s1"))
        self.assertEqual(get_sync_state(self.account, "email"), "s3")

    def test_one_lock_covers_every_user_of_an_account(self):
        self.assertEqual(
            mail_message._fetch_changes_lock("a@example.test", "shared"),
            mail_message._fetch_changes_lock("b@example.test", "shared"),
        )
