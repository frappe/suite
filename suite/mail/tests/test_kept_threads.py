# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from datetime import UTC, datetime, timedelta
from unittest import mock

from frappe.tests import UnitTestCase

from suite.mail import kept_threads
from suite.mail.kept_queries import is_keepable
from suite.mail.kept_threads import (
    KEPT_FOR_DAYS,
    LONG,
    SHORT_CATCH_UP,
    Kept,
    brought_up,
    catch_up_limit,
    held,
    keep,
    let_go_of_unread,
)
from suite.mail.store import Entity, get_data_store

ACCOUNT = "kept-threads-test"


def skeleton(id: str, thread_id: str = "T", **fields) -> dict:
    return {"id": id, "threadId": thread_id, "keywords": {}, **fields}


def conversation(size: int, state: str = "s1") -> Kept:
    return Kept(state=state, emails=[skeleton(f"m{n}") for n in range(size)])


class Keeping(UnitTestCase):
    def setUp(self) -> None:
        self.enterContext(mock.patch.object(kept_threads, "reader_holds_account", return_value=True))
        self.addCleanup(get_data_store(ACCOUNT).delete_all, Entity.KEPT_THREAD)

    def test_a_conversation_of_one_message_is_kept(self):
        keep(ACCOUNT, {"T": conversation(1)})

        self.assertEqual(held(ACCOUNT, ["T"])["T"]["state"], "s1")

    def test_a_kept_conversation_left_without_mail_is_let_go(self):
        keep(ACCOUNT, {"T": conversation(1)})
        keep(ACCOUNT, {"T": conversation(0, state="s2")})

        self.assertEqual(held(ACCOUNT, ["T"]), {})


class LettingGo(UnitTestCase):
    def setUp(self) -> None:
        self.enterContext(mock.patch.object(kept_threads, "reader_holds_account", return_value=True))
        self.addCleanup(get_data_store(ACCOUNT).delete_all, Entity.KEPT_THREAD)

    def read_days_ago(self, thread_id: str, days: int | None) -> None:
        kept = dict(conversation(1))
        if days is not None:
            kept["read_on"] = (datetime.now(UTC).date() - timedelta(days=days)).isoformat()
        get_data_store(ACCOUNT).set_many(Entity.KEPT_THREAD, {thread_id: kept})

    def test_a_conversation_unread_for_a_month_is_let_go_and_one_read_lately_stays(self):
        self.read_days_ago("old", KEPT_FOR_DAYS + 1)
        self.read_days_ago("lately", KEPT_FOR_DAYS - 1)
        self.read_days_ago("undated", None)

        self.assertEqual(let_go_of_unread(ACCOUNT), 2)
        self.assertEqual(list(held(ACCOUNT, ["old", "lately", "undated"])), ["lately"])

    def test_a_conversation_kept_is_read_today(self):
        keep(ACCOUNT, {"T": conversation(1)})

        self.assertEqual(let_go_of_unread(ACCOUNT), 0)


class CatchingUp(UnitTestCase):
    def test_short_conversations_catch_up_on_fewer_changes(self):
        self.assertEqual(catch_up_limit([conversation(3), conversation(1)], 500), SHORT_CATCH_UP)

    def test_a_long_conversation_among_them_catches_up_on_all_the_server_tells(self):
        self.assertEqual(catch_up_limit([conversation(3), conversation(LONG)], 500), 500)


class BringingUp(UnitTestCase):
    def test_mail_destroyed_since_leaves_and_mail_created_since_joins(self):
        kept = {"T": Kept(state="s1", emails=[skeleton("a"), skeleton("b")])}

        brought = brought_up(kept, destroyed=["a"], changed=[skeleton("c")], state="s5")

        self.assertEqual([email["id"] for email in brought["T"]["emails"]], ["b", "c"])
        self.assertEqual(brought["T"]["state"], "s5")

    def test_mail_updated_since_takes_its_new_keywords(self):
        kept = {"T": Kept(state="s1", emails=[skeleton("a")])}

        brought = brought_up(kept, [], [skeleton("a", keywords={"$seen": True})], "s2")

        self.assertEqual(brought["T"]["emails"][0]["keywords"], {"$seen": True})

    def test_mail_of_another_conversation_stays_out(self):
        kept = {"T": Kept(state="s1", emails=[skeleton("a")])}

        brought = brought_up(kept, [], [skeleton("x", thread_id="U")], "s2")

        self.assertEqual([email["id"] for email in brought["T"]["emails"]], ["a"])

    def test_a_change_applied_twice_changes_nothing_more(self):
        kept = {"T": Kept(state="s1", emails=[skeleton("a"), skeleton("b")])}
        once = brought_up(kept, ["a"], [skeleton("c")], "s3")

        self.assertEqual(brought_up(once, ["a"], [skeleton("c")], "s3"), once)


class KeptQueries(UnitTestCase):
    def test_a_folders_list_is_kept_by_the_email_state(self):
        self.assertTrue(
            is_keepable({"operator": "AND", "conditions": [{"inMailbox": "a"}, {"notKeyword": "$seen"}]})
        )

    def test_a_search_of_the_mails_words_never_is(self):
        self.assertFalse(
            is_keepable({"operator": "AND", "conditions": [{"inMailbox": "a"}, {"text": "invoice"}]})
        )
        self.assertFalse(is_keepable({"from": "ana@example.test"}))
