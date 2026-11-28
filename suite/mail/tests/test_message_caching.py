# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""``_cache_messages``'s contract with the address index: a message is indexed when the cache first
takes it, and only stays cached if that indexing got through — so a failure costs a re-fetch rather
than leaving the people on that message out of suggestions for good. Recipients of mail the account
sent are dated, so suggestions can lead with the people it writes to."""

import shutil
import tempfile
import unittest
from unittest import mock

from suite.mail.doctype.mail_message import mail_message
from suite.mail.store import Entity
from suite.store.data_store import DataStore


class CacheMessages(unittest.TestCase):
    """``_cache_messages`` — index what the cache had never held; what could not be indexed stays
    cached and is owed to a pass in the background (B22)."""

    def cache(self, messages, new_ids=None, index_error=None, owing_error=None):
        """Cache `messages`; returns the store, index, error log, rebuild and queue, all mocked."""

        store = mock.Mock()
        owed: dict = {}

        def set_many(entity, items):
            if entity == Entity.INDEX_OWED:
                if owing_error:
                    raise owing_error
                owed.update(items)
                return set(items)
            # Whatever the store reports as new is what the batch is judged by.
            return set(messages) if new_ids is None else new_ids

        store.set_many.side_effect = set_many
        store.get_many.return_value = {}
        store.owed = owed

        index = mock.Mock()
        index.index_addresses.side_effect = index_error

        with (
            mock.patch.object(mail_message, "get_data_store", return_value=store),
            mock.patch.object(mail_message, "get_email_address_index", return_value=index),
            mock.patch.object(mail_message, "get_account_emails", return_value=["me@example.com"]),
            mock.patch.object(mail_message, "log_mail_error") as log_error,
            mock.patch.object(mail_message, "rebuild_email_address_index") as rebuild,
            mock.patch.object(mail_message, "enqueue_job") as enqueue,
        ):
            mail_message._cache_messages("account", messages)

        return store, index, log_error, rebuild, enqueue

    def message(self, id, email):
        return {"id": id, "from_name": "Jane Doe", "from_email": email, "recipients": []}

    def test_a_new_message_has_its_addresses_indexed(self):
        message = self.message("m1", "jane@example.com")
        _store, index, _log, _rebuild, _enqueue = self.cache({"m1": message})

        addresses = index.index_addresses.call_args.args[0]
        self.assertEqual(addresses, [{"name": "Jane Doe", "email": "jane@example.com"}])

    def test_a_message_the_cache_already_held_is_not_indexed_again(self):
        # The re-cache a flag change causes: harmless to index again, but a needless index write.
        _store, index, _log, _rebuild, _enqueue = self.cache(
            {"m1": self.message("m1", "jane@example.com")}, new_ids=set()
        )

        index.index_addresses.assert_not_called()

    def test_only_the_new_messages_of_a_mixed_batch_are_indexed(self):
        messages = {
            "m1": self.message("m1", "jane@example.com"),
            "m2": self.message("m2", "john@example.com"),
        }
        _store, index, _log, _rebuild, _enqueue = self.cache(messages, new_ids={"m2"})

        addresses = index.index_addresses.call_args.args[0]
        self.assertEqual([address["email"] for address in addresses], ["john@example.com"])

    def test_a_message_that_failed_to_index_stays_cached_and_is_owed_its_indexing(self):
        # Dropped instead, every read under the same contention fetched it again and failed again.
        store, _index, log_error, _rebuild, enqueue = self.cache(
            {"m1": self.message("m1", "jane@example.com")}, index_error=RuntimeError("index is down")
        )

        store.delete_many.assert_not_called()
        self.assertEqual(store.owed, {"m1": True})
        enqueue.assert_called_once()
        log_error.assert_called_once()

    def test_only_the_messages_that_went_unindexed_are_owed(self):
        messages = {
            "m1": self.message("m1", "jane@example.com"),
            "m2": self.message("m2", "john@example.com"),
        }
        store, _index, _log, _rebuild, _enqueue = self.cache(
            messages, new_ids={"m2"}, index_error=RuntimeError("boom")
        )

        self.assertEqual(store.owed, {"m2": True})

    def test_indexing_failure_never_reaches_the_caller(self):
        # Caching is the caller's business; a search index that is down is not their problem.
        _store, _index, log_error, _rebuild, _enqueue = self.cache(
            {"m1": self.message("m1", "jane@example.com")}, index_error=RuntimeError("boom")
        )

        log_error.assert_called_once()

    def test_indexing_that_cannot_even_be_owed_hands_the_account_to_a_rebuild(self):
        # Nothing else would index the message again: it stays cached, and is never new again.
        _store, _index, log_error, rebuild, _enqueue = self.cache(
            {"m1": self.message("m1", "jane@example.com")},
            index_error=RuntimeError("boom"),
            owing_error=RuntimeError("store is down"),
        )

        rebuild.assert_called_once_with("account")
        self.assertEqual(log_error.call_count, 2)

    def test_indexing_owed_needs_no_rebuild(self):
        _store, _index, _log, rebuild, _enqueue = self.cache(
            {"m1": self.message("m1", "jane@example.com")}, index_error=RuntimeError("boom")
        )

        rebuild.assert_not_called()


class MessageAddresses(unittest.TestCase):
    """``_message_addresses`` — sender and recipients, with recipients dated on mail the account sent."""

    def message(self, sender, draft=0):
        return {
            "from_name": "Sender",
            "from_email": sender,
            "sent_at": "2026-10-20T10:00:00Z",
            "draft": draft,
            "recipients": [
                {"type": "To", "display_name": "Jane Doe", "email": "jane@example.com"},
                {"type": "Cc", "display_name": None, "email": "john@example.com"},
            ],
        }

    def addresses(self, message):
        return mail_message._message_addresses([message], {"me@example.com"})

    def test_recipients_of_sent_mail_carry_when_it_was_sent(self):
        sent_at = 1792490400  # 2026-10-20T10:00:00Z
        self.assertEqual(
            self.addresses(self.message("Me@Example.com")),
            [
                {"name": "Sender", "email": "Me@Example.com"},
                {"name": "Jane Doe", "email": "jane@example.com", "last_sent_at": sent_at},
                {"name": None, "email": "john@example.com", "last_sent_at": sent_at},
            ],
        )

    def test_received_mail_is_undated(self):
        self.assertEqual(
            self.addresses(self.message("someone@example.com")),
            [
                {"name": "Sender", "email": "someone@example.com"},
                {"name": "Jane Doe", "email": "jane@example.com"},
                {"name": None, "email": "john@example.com"},
            ],
        )

    def test_a_draft_was_never_sent(self):
        addresses = self.addresses(self.message("me@example.com", draft=1))
        self.assertFalse(any("last_sent_at" in address for address in addresses))


class IndexingOwedAgainstAConcurrentUpdate(unittest.TestCase):
    """What a failed indexing leaves when another request re-cached the message while it ran.

    Against a real store, with the competing write landing inside the failing index call — the
    window it would really land in.
    """

    def setUp(self):
        self.path = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, self.path, ignore_errors=True)
        self.store = DataStore(base_path=self.path, namespace=("test", "message-caching"))

    def cache_with_a_competing_write_during_indexing(self, message, competing):
        """Cache `message`; while indexing runs (and fails), another request caches `competing`."""

        def index_addresses(_addresses):
            self.store.set_many(Entity.EMAIL, items={"m1": competing})
            raise RuntimeError("index is down")

        self.index = mock.Mock()
        self.index.index_addresses.side_effect = index_addresses

        with (
            mock.patch.object(mail_message, "get_data_store", return_value=self.store),
            mock.patch.object(mail_message, "get_email_address_index", return_value=self.index),
            mock.patch.object(mail_message, "get_account_emails", return_value=["me@example.com"]),
            mock.patch.object(mail_message, "log_mail_error"),
            mock.patch.object(mail_message, "enqueue_job"),
        ):
            mail_message._cache_messages("account", {"m1": message})

    def test_the_newer_copy_stays_and_its_indexing_is_done_later(self):
        message = {"id": "m1", "from_name": "Jane Doe", "from_email": "jane@example.com"}
        self.cache_with_a_competing_write_during_indexing(message, {**message, "seen": 1})

        self.assertEqual(self.store.get(Entity.EMAIL, "m1")["seen"], 1)
        self.index.index_addresses.side_effect = None
        with (
            mock.patch.object(mail_message, "get_data_store", return_value=self.store),
            mock.patch.object(mail_message, "get_email_address_index", return_value=self.index),
            mock.patch.object(mail_message, "get_account_emails", return_value=["me@example.com"]),
        ):
            mail_message.index_owed("account")

        addresses = self.index.index_addresses.call_args.args[0]
        self.assertEqual([address["email"] for address in addresses], ["jane@example.com"])
        self.assertEqual(self.store.scan(Entity.INDEX_OWED), {})


if __name__ == "__main__":
    unittest.main()
