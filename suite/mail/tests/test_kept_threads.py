# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.tests import UnitTestCase

from suite.mail.kept_threads import LONG, Kept, brought_up, held, keep
from suite.mail.store import Entity, get_data_store

ACCOUNT = "kept-threads-test"


def skeleton(id: str, thread_id: str = "T", **fields) -> dict:
    return {"id": id, "threadId": thread_id, "keywords": {}, **fields}


def conversation(size: int, state: str = "s1") -> Kept:
    return Kept(state=state, emails=[skeleton(f"m{n}") for n in range(size)])


class Keeping(UnitTestCase):
    def setUp(self) -> None:
        self.addCleanup(get_data_store(ACCOUNT).delete_all, Entity.KEPT_THREAD)

    def test_only_a_long_conversation_is_kept(self):
        keep(ACCOUNT, {"T": conversation(LONG), "S": conversation(LONG - 1)})

        self.assertEqual(list(held(ACCOUNT, ["T", "S"])), ["T"])

    def test_a_kept_conversation_that_grew_short_is_let_go(self):
        keep(ACCOUNT, {"T": conversation(LONG)})
        keep(ACCOUNT, {"T": conversation(LONG - 1, state="s2")})

        self.assertEqual(held(ACCOUNT, ["T"]), {})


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
