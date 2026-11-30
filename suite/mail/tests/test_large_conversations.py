# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Lists and conversations hold to the same cost however long a conversation is
(wayfinder/mail-large-conversations, stages 1 and 2), against a fake server holding one conversation
of thousands of messages, one unread flood and two dozen small ones."""

import json
from contextlib import ExitStack
from unittest import mock

from frappe.tests import UnitTestCase

from suite.mail import classification, conversations, kept_queries
from suite.mail.api import mail as mail_api
from suite.mail.kept_threads import SHORT_CATCH_UP
from suite.mail.store import Entity, get_data_store
from suite.mail.tests.fake_mail_server import (
    ACCOUNT,
    USER,
    WRITERS,
    FakeEmail,
    FakeMailAccounts,
    FakeMailServer,
    build_large_fixture,
    minutes_after,
)


def clear_store() -> None:
    store = get_data_store(ACCOUNT)
    for entity in (
        Entity.EMAIL,
        Entity.EMAIL_PREVIEW,
        Entity.EMAIL_REACTION,
        Entity.EMAIL_ACCESS,
        Entity.EVICTED_EMAIL,
        Entity.KEPT_THREAD,
    ):
        store.delete_all(entity)


class FixtureTestCase(UnitTestCase):
    size = 3000

    def setUp(self) -> None:
        self.server = FakeMailServer()
        self.fixture = build_large_fixture(self.server, size=self.size)
        clear_store()
        self.addCleanup(clear_store)
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(self.server.patched())
        stack.enter_context(mock.patch.object(classification, "is_enabled", return_value=False))
        self.enqueued = stack.enter_context(mock.patch.object(classification, "enqueue_job"))

    def rows(self, limit: int = 50, mailbox: str = "inbox", **kwargs) -> list[dict]:
        return mail_api.get_threads(ACCOUNT, mailbox, limit=limit, **kwargs)["rows"]

    def requests_for(self, read) -> int:
        self.server.reset_counts()
        read()
        return self.server.request_count


class ListReads(FixtureTestCase):
    def test_a_page_of_ordinary_conversations_read_again_asks_no_query_and_reads_no_thread(self):
        # Its conversations, their messages, and the rows' snippets.
        self.assertEqual(self.requests_for(lambda: self.rows(limit=20)), 3)

        self.assertEqual(self.requests_for(lambda: self.rows(limit=20)), 2)
        # Stalwart sorts the folder for a query, and Thread/get costs with the size of the account
        # (implementation.md §Stage 4).
        self.assertEqual(self.server.calls("Email/query"), [])
        self.assertEqual(self.server.calls("Thread/get"), [])

    def test_a_list_read_after_its_mail_changed_asks_its_query_again(self):
        before = [row["thread_id"] for row in self.rows(limit=20)]
        self.server.add(
            FakeEmail(
                id="new",
                thread_id="N",
                received_at="2027-01-01T00:00:00Z",
                mailbox_ids={"inbox": True},
                subject="Just in",
                text="Hello",
            )
        )

        after = [row["thread_id"] for row in self.rows(limit=20)]

        self.assertEqual(after, ["N", *before[:19]])

    def test_a_page_holding_the_long_conversation_takes_at_most_six_requests(self):
        # Its conversations, their messages, whether its three small replies are reactions (their
        # previews, then the structure of those opening with emoji), and the rows' snippets.
        self.assertLessEqual(self.requests_for(lambda: self.rows(limit=26)), 6)
        self.assertLessEqual(self.requests_for(lambda: self.rows(limit=26)), 2)

    def test_a_list_carries_no_message_body(self):
        page = mail_api.get_threads(ACCOUNT, "inbox", limit=26)

        self.assertNotIn("html_body", json.dumps(page))
        self.assertFalse(any("messages" in row for row in page["rows"]))

    def test_a_row_is_described_without_reading_a_body_and_names_its_attachments(self):
        latest = self.server.emails["s232"]
        latest.attachments = [{"name": "plan.pdf", "type": "application/pdf"}]
        latest.html = "<p>Notes  for the <b>launch</b></p>"
        self.server.reset_counts()

        row = next(row for row in self.rows(limit=26) if row["thread_id"] == "S23")

        self.assertEqual(row["preview"], "Notes for the launch")
        self.assertEqual([attachment["filename"] for attachment in row["attachments"]], ["plan.pdf"])
        gets = self.server.calls("Email/get")
        self.assertFalse(any(get.get("fetchAllBodyValues") for get in gets), "a body read in full")
        # A message's structure costs Stalwart 24 ms to read: of the snippets, only the one with
        # attachments is read so.
        read_whole = [get["ids"] for get in gets if get.get("properties") == ["id", "attachments"]]
        self.assertEqual(read_whole, [["s232"]])

    def test_a_row_takes_the_snippet_read_from_its_body_once_it_is_kept(self):
        latest = self.server.emails["s232"]
        latest.html = "<h1>Product update</h1><p>We shipped three things</p>"
        # Stalwart's own preview runs an HTML message's blocks together.
        latest.preview = "Product updateWe shipped three things"

        first = next(row for row in self.rows(limit=26) if row["thread_id"] == "S23")
        (job,) = [
            c for c in conversations.enqueue_job.call_args_list if c.args[0] is conversations.keep_snippets
        ]
        conversations.keep_snippets(ACCOUNT, job.kwargs["ids"])
        kept = next(row for row in self.rows(limit=26) if row["thread_id"] == "S23")

        self.assertEqual(first["preview"], "Product updateWe shipped three things")
        self.assertEqual(kept["preview"], "Product update We shipped three things")

    def test_a_row_stays_small_however_long_its_conversation(self):
        row = next(row for row in self.rows() if row["thread_id"] == self.fixture.huge)

        self.assertLess(len(json.dumps(row)), 3 * 1024)

    def test_a_row_describes_its_conversation(self):
        row = next(row for row in self.rows() if row["thread_id"] == self.fixture.huge)

        # Subject from the opening message, sender and snippet from the newest written one.
        self.assertEqual(row["subject"], "Release planning")
        newest = self.server.emails[self.fixture.huge_latest]
        self.assertEqual(row["from_email"], newest.sender[1])
        self.assertIn(f"Message {self.fixture.huge_size - 1} of", newest.text)
        self.assertTrue(row["preview"])
        # Dated by the newest message in the folder, starred by its starred middle message, unread by
        # its newest.
        self.assertEqual(row["received_at"], newest.received_at)
        self.assertEqual(row["flagged"], 1)
        self.assertEqual(row["seen"], 0)

    def test_reactions_fold_onto_their_message_and_are_never_counted(self):
        row = next(row for row in self.rows() if row["thread_id"] == self.fixture.huge)

        # Every message written, and the draft; none of the reactions.
        self.assertEqual(row["message_count"], self.fixture.huge_size + 1)

    def test_a_row_names_people_in_the_order_they_first_wrote(self):
        row = next(row for row in self.rows() if row["thread_id"] == self.fixture.huge)

        # The fixture's opener writes first, then each reply goes round the other three in turn, and
        # the reader's draft comes last.
        self.assertEqual(
            [p["email"] for p in row["participants"]], [WRITERS[0], WRITERS[2], WRITERS[3], WRITERS[1], USER]
        )
        self.assertEqual(row["participant_count"], 5)

    def test_rows_keep_the_querys_order_whatever_order_threads_are_read_in(self):
        thread_get = self.server.server.handlers["Thread/get"]

        def reversed_threads(arguments, server):
            answer = thread_get(arguments, server)
            return {**answer, "list": list(reversed(answer["list"]))}

        self.server.server.handle("Thread/get", reversed_threads)
        listed = [row["thread_id"] for row in self.rows(limit=5)]

        self.assertEqual(listed, [f"S{n:02d}" for n in (23, 22, 21, 20, 19)])

    def test_has_more_goes_by_the_query_not_the_rows_read(self):
        page = mail_api.get_threads(ACCOUNT, "inbox", limit=26)
        self.assertFalse(page["has_more"])
        self.assertTrue(mail_api.get_threads(ACCOUNT, "inbox", limit=25)["has_more"])

    def test_a_warm_list_read_writes_nothing_to_the_server(self):
        with mock.patch.object(classification, "is_enabled", return_value=True):
            self.rows(limit=26)
            self.server.reset_counts()
            self.rows(limit=26)

        self.assertEqual(self.server.calls("Email/set"), [])

    def test_inbox_mail_without_a_category_waits_for_the_background_pass(self):
        with mock.patch.object(classification, "is_enabled", return_value=True):
            self.rows(limit=20)

        self.enqueued.assert_called()
        owed = {
            id.decode() if isinstance(id, bytes) else id
            for id in classification.frappe.cache.smembers(classification._owed_key(ACCOUNT))
        }
        self.assertTrue({"s000", "s231"} <= owed)

    def test_a_draft_saved_again_during_the_read_is_listed_as_saved(self):
        skeletons = self.server.server.handlers["Email/get"]
        replaced = []

        def save_during_read(arguments, server):
            # The first skeleton read finds the draft gone: saved again, under a new id.
            if arguments.get("properties") == conversations.SKELETON_PROPERTIES and not replaced:
                replaced.append(True)
                old = self.server.emails.pop(self.fixture.draft)
                old.id = "hdraft2"
                self.server.add(old)
            return skeletons(arguments, server)

        self.server.server.handle("Email/get", save_during_read)
        row = next(row for row in self.rows() if row["thread_id"] == self.fixture.huge)

        self.assertIn("hdraft2", row["draft_ids"])


class KeptConversations(FixtureTestCase):
    """A conversation is kept between reads, and brought up to date by what changed since."""

    def huge_row(self) -> dict:
        return next(row for row in self.rows(limit=26) if row["thread_id"] == self.fixture.huge)

    def bytes_for(self, read) -> int:
        self.server.reset_counts()
        read()
        return self.server.bytes_sent

    def change(self, email_id: str, **fields) -> None:
        email = self.server.emails[email_id]
        for name, value in fields.items():
            setattr(email, name, value)
        self.server._bump("updated", email_id)

    def test_a_list_read_again_reads_none_of_the_long_conversations_messages(self):
        first = self.bytes_for(self.huge_row)
        again = self.bytes_for(self.huge_row)

        # Its 3,000 skeletons the first time, under 50 bytes a message after.
        self.assertGreater(first, self.fixture.huge_size * 100)
        self.assertLess(again, self.fixture.huge_size * 50)

    def test_mail_arriving_in_a_kept_conversation_is_counted(self):
        before = self.huge_row()["message_count"]
        newest = self.server.emails[self.fixture.huge_latest]
        self.server.add(
            FakeEmail(
                id="Hnew",
                thread_id=self.fixture.huge,
                received_at=minutes_after(newest.received_at, 1),
                mailbox_ids={"inbox": True},
                sender=(None, "late@example.test"),
                text="One more",
            )
        )

        row = self.huge_row()
        self.assertEqual(row["message_count"], before + 1)
        self.assertEqual(row["from_email"], "late@example.test")

    def test_mail_deleted_from_a_kept_conversation_leaves_it(self):
        before = self.huge_row()["message_count"]
        self.server._set({"destroy": [self.fixture.huge_first]}, None)

        self.assertEqual(self.huge_row()["message_count"], before - 1)

    def test_mail_read_elsewhere_is_read_in_a_kept_conversation(self):
        self.assertEqual(self.huge_row()["seen"], 0)
        newest = self.server.emails[self.fixture.huge_latest]
        self.change(newest.id, keywords={**newest.keywords, "$seen": True})

        self.assertEqual(self.huge_row()["seen"], 1)

    def test_a_conversation_that_changed_too_much_to_catch_up_is_read_again_whole(self):
        self.huge_row()
        thread = self.server.thread(self.fixture.huge)
        # More changes than the server tells at once.
        for email in thread[: self.server.max_objects_in_get + 1]:
            self.change(email.id, keywords={**email.keywords, "$seen": True})
        newest = self.server.emails[self.fixture.huge_latest]
        self.change(newest.id, keywords={**newest.keywords, "$seen": True})

        self.assertEqual(self.huge_row()["seen"], 1)

    def test_a_conversation_read_again_on_a_later_day_is_dated_by_it(self):
        mail_api.open_conversation(ACCOUNT, "S03", view="inbox")
        store = get_data_store(ACCOUNT)
        store.set_many(
            Entity.KEPT_THREAD, {"S03": {**store.get(Entity.KEPT_THREAD, "S03"), "read_on": "2000-01-01"}}
        )

        mail_api.open_conversation(ACCOUNT, "S03", view="inbox")

        self.assertGreater(store.get(Entity.KEPT_THREAD, "S03")["read_on"], "2000-01-01")

    def test_a_short_conversation_too_far_behind_is_read_again_whole(self):
        mail_api.open_conversation(ACCOUNT, "S03", view="inbox")
        for email in self.server.thread(self.fixture.huge)[: SHORT_CATCH_UP + 1]:
            self.change(email.id, keywords={**email.keywords, "$flagged": True})
        self.change("s030", keywords={})
        self.server.reset_counts()

        opened = mail_api.open_conversation(ACCOUNT, "S03", view="inbox")

        self.assertEqual(next(entry for entry in opened["index"] if entry["id"] == "s030")["seen"], 0)
        self.assertEqual(len(self.server.calls("Thread/get")), 1)
        # Not the changes to the long conversation, which a short one costs more to catch up on.
        self.assertLess(self.server.bytes_sent, SHORT_CATCH_UP * 500)

    def test_opening_a_kept_conversation_shows_what_changed_since(self):
        self.huge_row()
        self.server._set({"destroy": [self.fixture.huge_first]}, None)

        opened = mail_api.open_conversation(ACCOUNT, self.fixture.huge, view="inbox")
        self.assertNotIn(self.fixture.huge_first, [message["id"] for message in opened["index"]])


class ActingOnManyConversations(UnitTestCase):
    """More conversations than the server reads in one call: 25, ten at a time."""

    def setUp(self) -> None:
        self.server = FakeMailServer(max_objects_in_get=10)
        for n in range(25):
            for i in range(2):
                self.server.add(
                    FakeEmail(
                        id=f"m{n:02d}{i}",
                        thread_id=f"T{n:02d}",
                        received_at=minutes_after("2026-03-01T00:00:00Z", n * 10 + i),
                        mailbox_ids={"inbox": True},
                        text="Hello",
                    ),
                    as_change=False,
                )
        clear_store()
        self.addCleanup(clear_store)

    def read(self) -> list[dict]:
        with self.server.patched():
            return conversations.read_threads(ACCOUNT, [f"T{n:02d}" for n in range(25)])

    def test_every_one_is_reached(self):
        self.assertEqual(len(self.read()), 50)

    def test_every_one_missing_mail_on_its_first_read_is_read_again(self):
        skeletons = self.server.server.handlers["Email/get"]
        threads = self.server.server.handlers["Thread/get"]
        thread_reads = []

        def count_thread_reads(arguments, server):
            thread_reads.append(arguments["ids"])
            return threads(arguments, server)

        def lose_replies(arguments, server):
            # Every conversation's reply is gone from the first read, three Thread/gets of ten, and
            # back by the read again.
            answer = skeletons(arguments, server)
            if len(thread_reads) <= 3 and "list" in answer:
                answer["list"] = [email for email in answer["list"] if not email["id"].endswith("1")]
            return answer

        self.server.server.handle("Thread/get", count_thread_reads)
        self.server.server.handle("Email/get", lose_replies)

        self.assertEqual(len(self.read()), 50)


class SearchRows(FixtureTestCase):
    def test_a_search_row_reads_as_the_message_it_found(self):
        # Found in the first of S03's messages; its newest is unread.
        self.server.emails["s032"].keywords = {}
        self.server.emails["s030"].keywords = {"$seen": True, "$flagged": True}
        self.server.emails["s030"].text = "The quarterly numbers"

        (row,) = [
            row
            for row in mail_api.search_threads(ACCOUNT, {"text": "quarterly"}, 0, 20)[0]
            if row["thread_id"] == "S03"
        ]

        self.assertEqual(row["match_id"], "s030")
        self.assertEqual((row["seen"], row["flagged"]), (1, 1))

    def test_a_search_row_offers_what_archiving_the_message_it_found_would_do(self):
        # Found in a message already archived, its conversation's other mail still in the Inbox.
        self.server.emails["s030"].text = "The quarterly numbers"
        self.server.emails["s030"].mailbox_ids = {"archive": True}

        (row,) = [
            row
            for row in mail_api.search_threads(ACCOUNT, {"text": "quarterly"}, 0, 20)[0]
            if row["thread_id"] == "S03"
        ]

        self.assertEqual((row["can_archive"], row["can_unarchive"]), (0, 1))


class ListCostScales(UnitTestCase):
    def bytes_for(self, size: int) -> int:
        server = FakeMailServer()
        build_large_fixture(server, size=size)
        clear_store()
        with server.patched(), mock.patch.object(classification, "is_enabled", return_value=False):
            mail_api.get_threads(ACCOUNT, "inbox", limit=26)
            server.reset_counts()
            mail_api.get_threads(ACCOUNT, "inbox", limit=26)
        clear_store()
        return server.bytes_sent

    def test_only_skeletons_grow_the_bytes_read_as_a_conversation_doubles(self):
        smaller, larger = self.bytes_for(3000), self.bytes_for(6000)

        # Stalwart's skeletons run to about 440 B (implementation.md); the fake's JSON is looser.
        self.assertLess((larger - smaller) / 3000, 500)
        # Not one 25 KB body among them.
        self.assertLess(larger, 6000 * 500)


class OpeningConversations(FixtureTestCase):
    def open(self, thread_id: str, **kwargs) -> dict:
        return mail_api.open_conversation(ACCOUNT, thread_id, view=kwargs.pop("view", "inbox"), **kwargs)

    def test_opening_an_ordinary_conversation_takes_two_requests_then_one_reading_no_thread(self):
        self.assertLessEqual(self.requests_for(lambda: self.open("S03")), 2)
        self.assertEqual(self.requests_for(lambda: self.open("S03")), 1)
        self.assertEqual(self.server.calls("Thread/get"), [])

    def test_opening_the_long_conversation_takes_five_requests_and_less_than_a_megabyte(self):
        # Its messages, whether its three small replies are reactions (their previews, then the
        # structure of those opening with emoji), and the content it opens on.
        self.assertLessEqual(self.requests_for(lambda: self.open(self.fixture.huge)), 5)
        self.assertLess(len(json.dumps(self.open(self.fixture.huge))), 1024 * 1024)

    def test_the_long_conversation_opens_on_its_ends_and_folds_its_middle(self):
        opened = self.open(self.fixture.huge)
        shown = [message["id"] for message in opened["messages"]]

        self.assertEqual(shown[0], self.fixture.huge_first)
        self.assertIn(self.fixture.huge_latest, shown)
        self.assertIn(self.fixture.draft, shown)
        self.assertLess(len(shown), 10)
        # The index has every message the view shows, reactions folded onto theirs.
        self.assertEqual(len(opened["index"]), self.fixture.huge_size + 1)
        self.assertEqual(opened["subject"], "Release planning")

    def test_an_unread_flood_opens_on_its_first_and_newest_twenty(self):
        opened = self.open(self.fixture.flood)
        shown = [message["id"] for message in opened["messages"]]

        self.assertEqual(shown, ["f000", *(f"f{i:03d}" for i in range(180, 200))])
        self.assertEqual(len(opened["index"]) - len(shown), 179)

    def test_up_to_thirty_unread_messages_all_stay_open(self):
        for i in range(30):
            self.server.add(
                FakeEmail(
                    id=f"t{i:02d}",
                    thread_id="T",
                    received_at=minutes_after("2026-04-01T00:00:00Z", i),
                    mailbox_ids={"inbox": True},
                    html=f"<p>{i}</p>",
                )
            )

        self.assertEqual(len(self.open("T")["messages"]), 30)

    def test_a_search_keeps_its_match_open_in_a_flood(self):
        opened = self.open(self.fixture.flood, view="search", match="f050")

        self.assertIn("f050", [message["id"] for message in opened["messages"]])

    def test_a_conversation_shows_nothing_from_a_view_that_holds_none_of_it(self):
        self.assertEqual(self.open("S03", view="trash")["index"], [])

    def test_read_again_while_open_it_sends_its_index_without_the_content(self):
        again = mail_api.open_conversation(ACCOUNT, "S03", view="inbox", contents=False)

        self.assertEqual([entry["id"] for entry in again["index"]], ["s030", "s031", "s032"])
        self.assertEqual(again["messages"], [])

    def test_the_index_carries_what_changes_and_the_content_what_never_does(self):
        opened = self.open("S03")

        self.assertEqual(
            opened["index"][0]["mailbox_ids"], ["inbox"], "an entry names its folders, for actions"
        )
        self.assertNotIn("html_body", opened["index"][0])
        self.assertNotIn("seen", opened["messages"][0])
        self.assertIn("Small message 3.0", opened["messages"][0]["html_body"])


class ReadingMessages(FixtureTestCase):
    def test_a_second_read_of_the_same_messages_asks_the_server_nothing(self):
        mail_api.read_messages(ACCOUNT, ["s030", "s031"])

        self.assertEqual(self.requests_for(lambda: mail_api.read_messages(ACCOUNT, ["s030", "s031"])), 0)

    def test_ids_the_account_does_not_hold_come_back_as_nothing(self):
        read = mail_api.read_messages(ACCOUNT, ["s030", "someone-elses-message"])

        self.assertEqual([message["id"] for message in read], ["s030"])

    def test_a_long_body_is_clipped_unless_the_whole_is_asked_for(self):
        (clipped,) = mail_api.read_messages(ACCOUNT, [self.fixture.big])
        (whole,) = mail_api.read_messages(ACCOUNT, [self.fixture.big], full=True)

        self.assertEqual(clipped["clipped"], 1)
        self.assertLess(len(clipped["html_body"].encode()), conversations.CLIP_BYTES + 100)
        self.assertTrue(clipped["html_body"].endswith("</div>"), "every element left open is closed")
        self.assertEqual(whole["clipped"], 0)
        self.assertGreater(len(whole["html_body"].encode()), 300 * 1024 - 100)

    def test_a_long_draft_is_never_clipped(self):
        # It opens in the composer, which saves and sends what it is given.
        self.server.emails[self.fixture.big].keywords["$draft"] = True

        (draft,) = mail_api.read_messages(ACCOUNT, [self.fixture.big])

        self.assertEqual(draft["clipped"], 0)
        self.assertGreater(len(draft["html_body"].encode()), 300 * 1024 - 100)

    def test_more_than_fifty_messages_at_once_are_refused(self):
        with self.assertRaises(mail_api.frappe.ValidationError):
            mail_api.read_messages(ACCOUNT, [f"f{i:03d}" for i in range(51)])


class FoldRule(UnitTestCase):
    """`open_ids` is the rule `utils/threadFolding.ts` runs in the browser."""

    @staticmethod
    def entries(*flags: str) -> list[dict]:
        return [
            {"id": str(i), "seen": int("s" in flag), "draft": int("d" in flag)}
            for i, flag in enumerate(flags)
        ]

    def test_seen_mail_folds_between_the_first_and_the_newest_two_once_there_are_four(self):
        self.assertEqual(conversations.open_ids(self.entries("s", "s", "s", "u")), ["0", "1", "2", "3"])
        self.assertEqual(conversations.open_ids(self.entries("s", "s", "s", "s", "s", "u")), ["0", "4", "5"])

    def test_a_copy_read_elsewhere_counts_its_message_read(self):
        entries = self.entries("s", "u", "s", "s", "s", "u")
        entries[1]["duplicates"] = [{"id": "1b", "seen": 1}]

        self.assertEqual(conversations.open_ids(entries), ["0", "4", "5"])

    def test_drafts_never_fold_and_are_not_the_newest_message(self):
        self.assertEqual(
            conversations.open_ids(self.entries("s", "s", "s", "s", "s", "s", "d")), ["0", "4", "5", "6"]
        )


def small_conversations(
    server: FakeMailServer, count: int, *, base: str = "2026-05-01T00:00:00Z"
) -> list[str]:
    """`count` one-message conversations in the Inbox, `C00` the oldest; their thread ids, newest first."""

    for n in range(count):
        server.add(
            FakeEmail(
                id=f"c{n:02d}",
                thread_id=f"C{n:02d}",
                received_at=minutes_after(base, n),
                mailbox_ids={"inbox": True},
                keywords={"$seen": True},
                subject=f"Conversation {n}",
            ),
            as_change=False,
        )
    return [f"C{n:02d}" for n in reversed(range(count))]


class Placement(UnitTestCase):
    """Pages follow on from the row before them, so the list holds still as mail arrives."""

    def setUp(self) -> None:
        self.server = FakeMailServer()
        self.threads = small_conversations(self.server, 12)
        clear_store()
        self.addCleanup(clear_store)
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(self.server.patched())
        stack.enter_context(mock.patch.object(classification, "is_enabled", return_value=False))

    def page(self, cursor: str | None = None, limit: int = 5) -> dict:
        return mail_api.get_threads(ACCOUNT, "inbox", limit=limit, cursor=cursor)

    def arrive(self, id: str, thread_id: str, minutes: int, **keywords: bool) -> None:
        self.server.add(
            FakeEmail(
                id=id,
                thread_id=thread_id,
                received_at=minutes_after("2026-05-01T00:00:00Z", minutes),
                mailbox_ids={"inbox": True},
                keywords=keywords,
                subject="Re: news",
            )
        )

    def test_mail_arriving_between_pages_repeats_and_skips_no_row(self):
        first = self.page()
        self.arrive("n1", "NEW1", 100)
        self.arrive("n2", "NEW2", 101)
        second = self.page(first["next_cursor"])
        third = self.page(second["next_cursor"])

        listed = [row["thread_id"] for page in (first, second, third) for row in page["rows"]]
        self.assertEqual(listed, self.threads)
        self.assertIsNone(third["next_cursor"])
        self.assertFalse(third["has_more"])

    def test_a_conversation_gaining_a_message_heads_the_list_under_a_pinned_one(self):
        self.server.emails["c05"].keywords["pinned"] = True
        self.arrive("c02b", "C02", 200)

        listed = [row["thread_id"] for row in self.page()["rows"]]

        self.assertEqual(listed[:2], ["C05", "C02"])

    def test_a_page_asked_from_a_message_no_longer_leading_its_conversation_says_the_list_moved(self):
        first = self.page()
        last = first["rows"][-1]["thread_id"]
        # A reply puts the conversation at the top, led by the reply: the page's cursor, its old
        # leading message, no longer stands for it in the list.
        self.arrive("reply", last, 300)

        with self.assertRaises(conversations.ListMoved):
            self.page(first["next_cursor"])

    def test_a_removed_conversation_leaves_the_first_window(self):
        self.server.emails.pop("c11")

        self.assertNotIn("C11", [row["thread_id"] for row in self.page()["rows"]])


class MergedPlacement(UnitTestCase):
    """All Inboxes pages each account on from where it stood (B3)."""

    def setUp(self) -> None:
        self.servers = {"one": FakeMailServer(), "two": FakeMailServer()}
        # Interleaved in time: one's at even minutes, two's at odd ones.
        for name, server in self.servers.items():
            offset = 0 if name == "one" else 1
            for n in range(6):
                server.add(
                    FakeEmail(
                        id=f"{name}{n}",
                        thread_id=f"{name.upper()}{n}",
                        received_at=minutes_after("2026-05-01T00:00:00Z", n * 2 + offset),
                        mailbox_ids={"inbox": True},
                        keywords={"$seen": True},
                        subject=f"{name} {n}",
                    ),
                    as_change=False,
                )
        # A reaction in one's Inbox to mail of its own in Sent: its row is never shown, and must
        # not cost the merged list the row after it.
        one = self.servers["one"]
        one.add(
            FakeEmail(
                id="target",
                thread_id="R",
                received_at=minutes_after("2026-05-01T00:00:00Z", 4),
                mailbox_ids={"sent": True},
                keywords={"$seen": True},
            ),
            as_change=False,
        )
        one.add(
            FakeEmail(
                id="reaction",
                thread_id="R",
                received_at=minutes_after("2026-05-01T00:00:00Z", 7)[:-3] + "30Z",
                mailbox_ids={"inbox": True},
                keywords={"$seen": True},
                in_reply_to="<target@example.test>",
                text="👍",
                text_disposition="reaction",
            ),
            as_change=False,
        )
        clear_store()
        self.addCleanup(clear_store)
        for name in self.servers:
            kept_queries.forget(name)
            self.addCleanup(kept_queries.forget, name)
        stack = ExitStack()
        self.addCleanup(stack.close)
        from suite.mail.doctype.mail_message import mail_message
        from suite.mail.jmap import account_view

        # One session holding both accounts, as the reader's own client does.
        client = FakeMailAccounts(self.servers).client()

        def client_for(account, *args, **kwargs):
            return account_view(client, account)

        for module in (mail_message, conversations, mail_api):
            stack.enter_context(mock.patch.object(module, "get_account_client", side_effect=client_for))
            if hasattr(module, "get_cached_mailboxes"):
                stack.enter_context(
                    mock.patch.object(
                        module, "get_cached_mailboxes", return_value=self.servers["one"].mailboxes
                    )
                )
            if hasattr(module, "get_user_for_jmap_account"):
                stack.enter_context(mock.patch.object(module, "get_user_for_jmap_account", return_value="u"))
        stack.enter_context(
            mock.patch.object(
                mail_api,
                "get_user_jmap_accounts",
                return_value=[{"name": "one", "_name": "One"}, {"name": "two", "_name": "Two"}],
            )
        )
        stack.enter_context(mock.patch.object(mail_api, "get_account_emails", return_value=[]))
        stack.enter_context(mock.patch.object(mail_message, "get_account_emails", return_value=[]))
        stack.enter_context(mock.patch.object(classification, "is_enabled", return_value=False))

    def test_pages_of_the_merged_inbox_follow_on_without_repeats_or_gaps(self):
        listed, cursor = [], None
        for _ in range(10):
            page = mail_api.get_unified_threads("inbox", limit=4, cursor=cursor)
            listed += [row["thread_id"] for row in page["rows"]]
            cursor = page["next_cursor"]
            if not page["has_more"]:
                break

        expected = [f"{name}{n}" for n in reversed(range(6)) for name in ("TWO", "ONE")]
        self.assertEqual(listed, expected)
        self.assertIsNone(cursor)

    def test_a_row_placed_by_one_date_and_dated_by_another_is_listed_once(self):
        # One's Inbox lists LATE first, by a reaction at 11:30, but the row is dated by the mail it
        # reacts to, at 00:30 (B11).
        one = self.servers["one"]
        for id, minutes, extra in (
            ("late", 0, {}),
            (
                "late-react",
                11,
                {"in_reply_to": "<late@example.test>", "text": "👍", "text_disposition": "reaction"},
            ),
        ):
            one.add(
                FakeEmail(
                    id=id,
                    thread_id="LATE",
                    received_at=minutes_after("2026-05-01T00:00:00Z", minutes)[:-3] + "30Z",
                    mailbox_ids={"inbox": True},
                    keywords={"$seen": True},
                    **extra,
                ),
                as_change=False,
            )

        listed, cursor = [], None
        for _ in range(10):
            page = mail_api.get_unified_threads("inbox", limit=4, cursor=cursor)
            listed += [row["thread_id"] for row in page["rows"]]
            cursor = page["next_cursor"]
            if not page["has_more"]:
                break

        # Where one's Inbox placed it, at 11:30, every row once, neither account's rows held back.
        expected = ["LATE", *(f"{name}{n}" for n in reversed(range(6)) for name in ("TWO", "ONE"))]
        self.assertEqual(listed, expected)

    def test_a_cursor_the_list_did_not_give_out_is_refused(self):
        with self.assertRaises(mail_api.frappe.ValidationError):
            mail_api.get_unified_threads("inbox", limit=4, cursor='{"one|inbox": 3}')


class DraftLedRows(UnitTestCase):
    def setUp(self) -> None:
        self.server = FakeMailServer()
        clear_store()
        self.addCleanup(clear_store)
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(self.server.patched())
        stack.enter_context(mock.patch.object(classification, "is_enabled", return_value=False))

    def test_a_row_led_by_a_reply_draft_says_what_it_reads_as_once_the_draft_is_discarded(self):
        at = "2026-06-01T00:00:00Z"
        self.server.add(
            FakeEmail(
                id="q",
                thread_id="D",
                received_at=at,
                mailbox_ids={"inbox": True},
                keywords={"$seen": True},
                sender=("Pat", "pat@example.test"),
                html="<p>The question</p>",
            ),
            as_change=False,
        )
        self.server.add(
            FakeEmail(
                id="d",
                thread_id="D",
                received_at=minutes_after(at, 5),
                mailbox_ids={"drafts": True},
                keywords={"$draft": True, "$seen": True},
                sender=("Reader", USER),
                html="<p>My reply</p>",
            ),
            as_change=False,
        )

        (row,) = mail_api.get_threads(ACCOUNT, "inbox", limit=20)["rows"]

        self.assertEqual((row["draft"], row["draft_ids"]), (1, ["d"]))
        self.assertEqual(row["before_draft"]["from_email"], "pat@example.test")
        self.assertIn("The question", row["before_draft"]["preview"])
