# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Actions name conversations, and the server reaches their messages (wayfinder/mail-large-conversations,
stage 4): each test reads what every message of the conversation holds afterwards, folders and
keywords, against the rules of suite/mail/CONTEXT.md and suite.mail.filing."""

from contextlib import ExitStack
from unittest import mock

from frappe.tests import UnitTestCase
from frappe.utils import now_datetime

from suite.mail import classification, conversation_actions
from suite.mail.api import mail as mail_api
from suite.mail.tests.fake_mail_server import (
    ACCOUNT,
    USER,
    FakeEmail,
    FakeMailServer,
    build_large_fixture,
    minutes_after,
)
from suite.mail.tests.test_large_conversations import clear_store
from suite.mail.utils.dt import to_utc_z

AT = "2026-06-01T00:00:00Z"


class ActionTestCase(UnitTestCase):
    def setUp(self) -> None:
        self.server = FakeMailServer()
        self.server.mailboxes.append(
            {"id": "receipts", "name": "Receipts", "role": None, "totalThreads": 0, "isSubscribed": True}
        )
        clear_store()
        self.addCleanup(clear_store)
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(self.server.patched())
        stack.enter_context(mock.patch.object(classification, "is_enabled", return_value=False))

    def conversation(self) -> None:
        """Ana writes, you reply (a copy in Sent, the copy delivered to you in the Inbox), Ana answers
        and that is unread; a reply of yours waits in Drafts. Ana's first message is starred."""

        def add(id: str, minutes: int, boxes: dict, keywords: dict, sender=("Ana", "ana@example.test"), **kw):
            self.server.add(
                FakeEmail(
                    id=id,
                    thread_id="X",
                    received_at=minutes_after(AT, minutes),
                    mailbox_ids=boxes,
                    keywords=keywords,
                    sender=sender,
                    **kw,
                ),
                as_change=False,
            )

        add("ana1", 0, {"inbox": True}, {"$seen": True, "$flagged": True})
        add("mine", 1, {"sent": True}, {"$seen": True}, sender=("Me", USER), message_id="<mine@example.test>")
        add(
            "mine-in",
            1,
            {"inbox": True},
            {"$seen": True},
            sender=("Me", USER),
            message_id="<mine@example.test>",
        )
        add("ana2", 2, {"inbox": True}, {})
        add("draft", 3, {"drafts": True}, {"$draft": True, "$seen": True}, sender=("Me", USER))

    def act(self, action: str, view: str = "inbox", **kwargs) -> dict:
        return mail_api.act_on_conversations(ACCOUNT, view, ["X"], action, **kwargs)

    def folders(self, id: str) -> set[str]:
        return {box for box, held in self.server.emails[id].mailbox_ids.items() if held}

    def keywords(self, id: str) -> set[str]:
        return {keyword for keyword, held in self.server.emails[id].keywords.items() if held}

    def with_jmap_account(self) -> None:
        """Snoozes keep their time in a row of the account's."""

        self.addCleanup(mail_api.frappe.db.rollback)
        if not mail_api.frappe.db.exists("JMAP Account", ACCOUNT):
            mail_api.frappe.get_doc({"doctype": "JMAP Account", "name": ACCOUNT}).db_insert()

    def state(self) -> dict:
        return {id: (self.folders(id), self.keywords(id)) for id in self.server.emails}


class ConversationActions(ActionTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.conversation()

    def test_reading_marks_every_copy_of_every_message_read(self):
        self.act("read")
        self.assertTrue(all("$seen" in self.keywords(id) for id in self.server.emails))

    def test_marking_unread_marks_every_copy_unread_but_your_own(self):
        self.act("unread")

        unread = {id for id in self.server.emails if "$seen" not in self.keywords(id)}
        self.assertEqual(
            unread, {"ana1", "ana2", "draft"}, "your own mail stays read, the copy delivered to you too"
        )

    def test_marked_unread_its_row_is_unread_though_the_newest_in_the_folder_is_your_own(self):
        self.server.emails["ana2"].mailbox_ids = {"archive": True}

        self.act("unread")

        (row,) = mail_api.get_threads(ACCOUNT, "inbox", limit=20)["rows"]
        self.assertEqual(row["seen"], 0)

    def test_starring_marks_the_message_the_row_stands_for_alone(self):
        self.act("star")

        starred = {id for id in self.server.emails if "$flagged" in self.keywords(id)}
        self.assertEqual(starred, {"ana1", "ana2"}, "ana1 was starred already; the row is ana2")

    def test_starring_skips_a_reaction_for_the_message_written(self):
        self.server.add(
            FakeEmail(
                id="react",
                thread_id="X",
                received_at=minutes_after(AT, 4),
                mailbox_ids={"inbox": True},
                sender=("Ana", "ana@example.test"),
                text="👍",
                text_disposition="reaction",
                in_reply_to="<mine@example.test>",
            ),
            as_change=False,
        )

        self.act("star")

        self.assertIn("$flagged", self.keywords("ana2"))
        self.assertNotIn("$flagged", self.keywords("react"))

    def test_acting_in_the_inbox_leaves_the_mail_thrown_away_where_it_is(self):
        self.server.emails["ana1"].mailbox_ids = {"trash": True}
        self.server.emails["ana2"].keywords = {"$junk": True}

        self.act("archive")
        self.act("unread")

        self.assertEqual(self.folders("ana1"), {"trash"}, "a deleted reply stays deleted")
        self.assertIn("$seen", self.keywords("ana1"))
        self.assertIn("$junk", self.keywords("ana2"), "a junked reply stays junk")
        self.assertIn("archive", self.folders("mine-in"))

    def test_acting_in_junk_reaches_only_its_own_mail(self):
        self.server.emails["ana2"].mailbox_ids = {"junk": True}
        self.server.emails["ana2"].keywords = {"$junk": True}

        acted = self.act("trash", view="junk")

        self.assertEqual(acted["ids"], ["ana2"])
        self.assertEqual(self.folders("ana1"), {"inbox"})

    def test_unstarring_clears_every_star_in_the_conversation(self):
        self.act("unstar")
        self.assertFalse(any("$flagged" in self.keywords(id) for id in self.server.emails))

    def test_archiving_takes_the_conversation_out_of_the_inbox_and_keeps_sent_and_drafts(self):
        self.act("archive")

        self.assertFalse(any("inbox" in self.folders(id) for id in self.server.emails))
        self.assertIn("archive", self.folders("ana1"))
        self.assertIn("archive", self.folders("ana2"))
        self.assertIn("sent", self.folders("mine"))
        self.assertEqual(self.folders("draft"), {"drafts"})

    def test_moving_to_trash_leaves_none_of_its_received_mail_elsewhere(self):
        self.act("trash")

        for id in ("ana1", "ana2", "mine-in"):
            self.assertEqual(self.folders(id), {"trash"}, id)

    def test_deleting_forever_reaches_only_the_mail_in_the_folder_it_is_done_from(self):
        self.server.emails["ana1"].mailbox_ids = {"trash": True}

        acted = self.act("delete", view="trash")

        self.assertEqual(acted["ids"], ["ana1"])
        self.assertEqual(set(self.server.emails), {"mine", "mine-in", "ana2", "draft"})

    def test_a_folder_is_added_to_every_copy_but_drafts_and_taken_off_those_in_it(self):
        self.act("add_to_folder", mailbox="receipts")
        self.assertEqual(
            {id for id in self.server.emails if "receipts" in self.folders(id)},
            {"ana1", "mine", "mine-in", "ana2"},
        )

        self.server.emails["mine"].mailbox_ids.pop("receipts")
        acted = self.act("remove_from_folder", mailbox="receipts")

        self.assertNotIn("mine", acted["ids"])
        self.assertFalse(any("receipts" in self.folders(id) for id in self.server.emails))

    def test_your_own_sent_mail_is_never_added_to_the_archive(self):
        acted = self.act("add_to_folder", view="receipts", mailbox="archive")

        self.assertNotIn("mine", acted["ids"])
        self.assertIn("ana1", acted["ids"])

    def test_removing_from_a_folder_never_leaves_a_message_in_none(self):
        acted = self.act("remove_from_folder", mailbox="inbox")

        self.assertEqual(acted["ids"], [])
        self.assertEqual(self.folders("ana1"), {"inbox"})

    def test_discarding_reaches_only_the_drafts(self):
        acted = self.act("discard", view="drafts")

        self.assertEqual(acted["ids"], ["draft"])
        self.assertNotIn("draft", self.server.emails)

    def test_undo_puts_every_message_back_exactly(self):
        before = self.state()

        acted = self.act("archive")
        self.assertNotEqual(self.state(), before)
        mail_api.undo_conversation_action(acted["undo"])

        self.assertEqual(self.state(), before)

    def test_an_undo_is_taken_once(self):
        acted = self.act("read")
        mail_api.undo_conversation_action(acted["undo"])

        with self.assertRaises(mail_api.frappe.ValidationError):
            mail_api.undo_conversation_action(acted["undo"])

    def test_a_search_acts_on_the_messages_it_found_not_on_their_conversation(self):
        acted = self.act("trash", view="search", ids=["ana2"])

        self.assertEqual(acted["ids"], ["ana2"])
        self.assertEqual(self.folders("ana2"), {"trash"})
        self.assertEqual(self.folders("ana1"), {"inbox"})

    def test_a_search_names_the_messages_it_acts_on(self):
        with self.assertRaises(mail_api.frappe.ValidationError):
            self.act("read", view="search")

    def test_not_junk_accepts_the_senders_of_the_mail_you_received_and_undo_takes_it_back(self):
        for id in ("ana1", "ana2"):
            self.server.emails[id].mailbox_ids = {"junk": True}
            self.server.emails[id].keywords["$junk"] = True
        with mock.patch.object(mail_api, "_screen_email_addresses") as screen:
            acted = self.act("not_junk", view="junk", screen_action="Accepted")
            self.assertEqual(screen.call_args.args[1:], (["ana@example.test"],))
            self.assertEqual(screen.call_args.kwargs, {"action": "Accepted"})

            mail_api.undo_conversation_action(acted["undo"])
            self.assertEqual(screen.call_args.args[1:], (["ana@example.test"],))
            self.assertEqual(screen.call_args.kwargs, {"action": "Spam"})
        self.assertEqual(self.folders("ana2"), {"junk"})

    def test_undoing_an_unsnooze_has_the_conversation_wait_again_until_its_time(self):
        until = minutes_after(now_utc_z(), 24 * 60)
        self.with_jmap_account()
        self.act("snooze", until=until)
        self.assertIn("snoozed", self.folders("ana2"))

        acted = self.act("unsnooze", view="snoozed")
        self.assertNotIn("snoozed", self.folders("ana2"))
        mail_api.undo_conversation_action(acted["undo"])

        self.assertIn("snoozed", self.folders("ana2"))
        self.assertEqual(snoozed_until(), {"X": until})


def now_utc_z() -> str:
    return to_utc_z(now_datetime())


def snoozed_until() -> dict[str, str]:
    rows = mail_api.frappe.get_all(
        "Mail Reminder", filters={"account": ACCOUNT, "kind": "Snooze"}, fields=["thread_id", "due_at"]
    )
    return {row.thread_id: to_utc_z(row.due_at) for row in rows}


def in_another_request(call) -> None:
    """Run `call` as another request would: what this one has read from the cache stays as read."""

    local = dict(mail_api.frappe.local.cache)
    call()
    mail_api.frappe.local.cache.clear()
    mail_api.frappe.local.cache.update(local)


class LongConversationActions(ActionTestCase):
    """Past `BACKGROUND_OVER` messages an action runs as a job; here the job runs as it is queued,
    unless a test holds it to run it itself."""

    def setUp(self) -> None:
        super().setUp()
        self.queued: list[dict] = []
        self.hold = False

        def enqueue(method, **kwargs):
            kwargs = {key: value for key, value in kwargs.items() if key not in ("queue", "timeout")}
            if self.hold:
                self.queued.append(kwargs)
            else:
                method(**kwargs)

        patcher = mock.patch.object(conversation_actions, "enqueue_job", side_effect=enqueue)
        patcher.start()
        self.addCleanup(patcher.stop)
        self.addCleanup(mail_api.frappe.cache.delete_keys, f"mail:acting:{ACCOUNT}:")
        self.addCleanup(mail_api.frappe.cache.delete_value, f"mail:acting-account:{ACCOUNT}")

    def test_marking_a_long_conversation_unread_and_undoing_it_restores_every_message(self):
        fixture = build_large_fixture(self.server, size=3000)
        before = self.state()

        acted = mail_api.act_on_conversations(ACCOUNT, "inbox", [fixture.huge], "unread")
        self.assertTrue(acted["running"])
        self.assertEqual(len(acted["ids"]), fixture.huge_size + len(fixture.reactions) + 1)
        self.assertFalse(any("$seen" in self.keywords(id) for id in acted["ids"]))
        self.assertEqual(mail_api.get_conversation_action_progress(acted["undo"])["state"], "done")

        mail_api.undo_conversation_action(acted["undo"])
        self.assertEqual(self.state(), before)
        self.assertEqual(mail_api.get_conversation_action_progress(acted["undo"])["state"], "undone")

    def test_starring_a_long_conversation_and_undoing_it_restores_every_message(self):
        fixture = build_large_fixture(self.server, size=3000)
        before = self.state()

        acted = mail_api.act_on_conversations(ACCOUNT, "inbox", [fixture.huge], "star")
        self.assertIn("$flagged", self.keywords(fixture.huge_latest))
        mail_api.undo_conversation_action(acted["undo"])

        self.assertEqual(self.state(), before)

    def test_pinning_and_snoozing_a_long_conversation_run_as_jobs_that_undo_puts_back(self):
        fixture = build_large_fixture(self.server, size=1000)
        self.with_jmap_account()
        before = self.state()

        for action, kwargs in (
            ("pin", {"mailbox": "inbox"}),
            ("snooze", {"until": minutes_after(now_utc_z(), 24 * 60)}),
        ):
            with self.subTest(action):
                acted = mail_api.act_on_conversations(ACCOUNT, "inbox", [fixture.huge], action, **kwargs)
                self.assertTrue(acted["running"])
                self.assertNotEqual(self.state(), before)
                mail_api.undo_conversation_action(acted["undo"])
                self.assertEqual(self.state(), before)

    def test_undoing_a_long_unsnooze_has_the_conversation_wait_again_until_its_time(self):
        fixture = build_large_fixture(self.server, size=1000)
        self.with_jmap_account()
        until = minutes_after(now_utc_z(), 24 * 60)
        mail_api.act_on_conversations(ACCOUNT, "inbox", [fixture.huge], "snooze", until=until)

        acted = mail_api.act_on_conversations(ACCOUNT, "snoozed", [fixture.huge], "unsnooze")
        self.assertTrue(acted["running"])
        self.assertNotIn("snoozed", self.folders(fixture.huge_latest))
        mail_api.undo_conversation_action(acted["undo"])

        self.assertIn("snoozed", self.folders(fixture.huge_latest))
        self.assertEqual(snoozed_until(), {fixture.huge: until})

    def test_undo_while_the_action_runs_stops_it_and_puts_back_what_it_changed(self):
        fixture = build_large_fixture(self.server, size=1000)
        before = self.state()
        self.hold = True
        acted = mail_api.act_on_conversations(ACCOUNT, "inbox", [fixture.huge], "trash")
        apply = conversation_actions.apply
        chunks = []

        def undo_after_the_first_chunk(*args, **kwargs):
            chunks.append(args)
            if len(chunks) == 2:
                in_another_request(lambda: mail_api.undo_conversation_action(acted["undo"]))
            return apply(*args, **kwargs)

        with mock.patch.object(conversation_actions, "apply", side_effect=undo_after_the_first_chunk):
            conversation_actions.run(**self.queued.pop())

        self.assertLess(len(chunks), len(acted["ids"]) // conversation_actions.CHUNK)
        self.assertEqual(self.state(), before)
        self.assertEqual(mail_api.get_conversation_action_progress(acted["undo"])["state"], "undone")

    def test_an_action_refused_part_way_puts_back_what_it_changed(self):
        fixture = build_large_fixture(self.server, size=1000)
        before = self.state()
        self.hold = True
        acted = mail_api.act_on_conversations(ACCOUNT, "inbox", [fixture.huge], "archive")
        apply = conversation_actions.apply
        chunks = []

        def refuse_the_third_chunk(*args, **kwargs):
            chunks.append(args)
            if len(chunks) == 3:
                apply(*args, **kwargs)
                raise mail_api.frappe.ValidationError("refused")
            return apply(*args, **kwargs)

        with (
            mock.patch.object(conversation_actions, "apply", side_effect=refuse_the_third_chunk),
            mock.patch.object(mail_api.frappe, "log_error"),
        ):
            conversation_actions.run(**self.queued.pop())

        self.assertEqual(self.state(), before)
        self.assertEqual(mail_api.get_conversation_action_progress(acted["undo"])["state"], "failed")

    def test_a_conversation_being_changed_is_marked_on_its_row_and_refuses_another_action(self):
        fixture = build_large_fixture(self.server, size=1000)
        self.hold = True
        mail_api.act_on_conversations(ACCOUNT, "inbox", [fixture.huge], "trash")
        rows = [{"thread_id": fixture.huge}, {"thread_id": "other"}]

        conversation_actions.mark_acting(ACCOUNT, rows)
        self.assertEqual(rows[0]["acting"]["action"], "trash")
        self.assertIsNone(rows[1]["acting"])
        with self.assertRaises(mail_api.frappe.ValidationError):
            mail_api.act_on_conversations(ACCOUNT, "inbox", [fixture.huge], "read")
        with self.assertRaises(mail_api.frappe.ValidationError):
            mail_api.set_flagged(ACCOUNT, [fixture.huge_latest], True)

        conversation_actions.run(**self.queued.pop())
        conversation_actions.mark_acting(ACCOUNT, rows)
        self.assertIsNone(rows[0]["acting"])
        mail_api.set_flagged(ACCOUNT, [fixture.huge_latest], True)
        self.hold = False
        mail_api.act_on_conversations(ACCOUNT, "trash", [fixture.huge], "read")
