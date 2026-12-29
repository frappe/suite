# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""What a list row says of its conversation once it no longer carries the messages: who wrote, how
many messages, whether one sender wrote them all, where the mail is filed and what Archive does."""

import json

from frappe.tests import UnitTestCase

from suite.mail.api.mail import serialize_thread
from suite.mail.row_summary import summary_of

ROLES = {"inbox": "in", "sent": "sent", "archive": "arc", "drafts": "drafts", "trash": "bin", "junk": "spam"}


def message(id: str, sender: str = "ann@example.com", name: str = "Ann", folders=("in",), **fields) -> dict:
    return {
        "name": f"acct|{id}",
        "message_id": f"<{id}@example.com>",
        "id": id,
        "thread_id": "t",
        "from_name": name,
        "from_email": sender,
        "subject": "Plans",
        "html_body": "",
        "text_body": "",
        "preview": "",
        "received_at": f"2026-10-01T10:{int(id[1:]) % 60:02d}:00Z",
        "draft": 0,
        "seen": 1,
        "junk": 0,
        "flagged": 0,
        "mailboxes": [{"mailbox": f, "mailbox_id": f, "mailbox_name": f} for f in folders],
        "recipients": [],
        "reply_to": [],
        "attachments": [],
        **fields,
    }


def summary(*messages: dict) -> dict:
    return summary_of(list(messages), messages[-1], ROLES)


class RowSummary(UnitTestCase):
    def test_names_the_first_writer_then_everyone_by_when_they_last_wrote(self):
        row = summary(
            message("m1", "ann@example.com", "Ann"),
            message("m2", "bob@example.com", "Bob"),
            message("m3", "cy@example.com", "Cy"),
            message("m4", "bob@example.com", "Bob"),
        )

        self.assertEqual(
            [(p["name"], p["first"]) for p in row["participants"]],
            [("Ann", True), ("Cy", False), ("Bob", False)],
        )
        self.assertEqual(row["participant_count"], 3)
        self.assertEqual(row["message_count"], 4)

    def test_marks_the_writers_whose_mail_is_unread(self):
        row = summary(
            message("m1", "ann@example.com", "Ann", seen=0),
            message("m2", "bob@example.com", "Bob"),
            message("m3", "ann@example.com", "Ann"),
        )

        self.assertEqual(
            [(p["name"], p["unread"], p["first"]) for p in row["participants"]],
            [("Bob", False, False), ("Ann", True, True)],
        )

    def test_keeps_apart_the_people_a_relay_sends_through_one_address(self):
        row = summary(
            message("m1", "notify@forum.example", "Ann via Forum"),
            message("m2", "notify@forum.example", "Bob via Forum"),
        )

        self.assertEqual([p["name"] for p in row["participants"]], ["Ann via Forum", "Bob via Forum"])
        self.assertIsNone(row["lone_sender"], "two writers never stack")

    def test_an_unnamed_message_takes_the_name_that_follows_from_its_address(self):
        row = summary(message("m1", "umair@example.com", ""), message("m2", "umair@example.com", "Umair"))

        self.assertEqual(
            row["participants"],
            [{"name": "Umair", "email": "umair@example.com", "unread": False, "first": True}],
        )

    def test_takes_one_name_written_two_ways_for_one_writer(self):
        row = summary(
            message("m1", "noreply@discuss.example", "Jay1987"),
            message("m2", "  NoReply@Discuss.Example ", "  jay1987 "),
        )

        self.assertEqual([p["name"] for p in row["participants"]], ["Jay1987"])

    def test_does_not_take_a_nameless_message_for_a_second_writer(self):
        row = summary(
            message("m1", "noreply@discuss.example", "Jay1987"), message("m2", "noreply@discuss.example", "")
        )

        self.assertEqual([p["name"] for p in row["participants"]], ["Jay1987"])

    def test_keeps_nameless_senders_by_their_addresses(self):
        row = summary(message("m1", "noreply@example.com", ""), message("m2", "alerts@example.com", ""))

        self.assertEqual(
            [p["email"] for p in row["participants"]], ["noreply@example.com", "alerts@example.com"]
        )

    def test_leaves_out_messages_with_no_sender(self):
        row = summary(message("m1", "", "Nobody"), message("m2", "ann@example.com", "Ann"))

        self.assertEqual([p["name"] for p in row["participants"]], ["Ann"])

    def test_names_ten_people_of_a_crowd_and_counts_them_all(self):
        row = summary(*(message(f"m{n}", f"p{n}@example.com", f"P{n}") for n in range(1, 41)))

        self.assertEqual(len(row["participants"]), 10)
        self.assertEqual(row["participants"][0]["name"], "P1")
        self.assertEqual(row["participant_count"], 40)

    def test_names_who_started_a_crowd_whenever_they_last_wrote(self):
        crowd = [message(f"m{n}", f"p{n}@example.com", f"P{n}") for n in range(1, 41)]
        crowd.insert(20, message("m99", "p1@example.com", "P1"))
        row = summary(*crowd)

        self.assertEqual([p["name"] for p in row["participants"] if p["first"]], ["P1"])
        self.assertEqual(len(row["participants"]), 10)

    def test_names_the_latest_to_write_in_a_crowd(self):
        row = summary(*(message(f"m{n}", f"p{n}@example.com", f"P{n}") for n in range(1, 41)))

        self.assertEqual([p["name"] for p in row["participants"][-2:]], ["P39", "P40"])

    def test_a_conversation_one_sender_wrote_alone_stacks_by_them(self):
        row = summary(message("m1", "Alerts@Example.com", "Alerts"), message("m2", "alerts@example.com", ""))

        self.assertEqual(row["lone_sender"], "alerts|alerts@example.com")

    def test_the_lone_sender_is_known_however_its_address_is_cased_or_spaced(self):
        row = summary(message("m1", "  Alerts@Example.com ", ""))

        self.assertEqual(row["lone_sender"], "|alerts@example.com")

    def test_a_conversation_you_answered_has_no_lone_sender(self):
        row = summary(message("m1", "alerts@example.com", "Alerts"), message("m2", "me@example.com", "Me"))

        self.assertIsNone(row["lone_sender"])

    def test_received_mail_in_the_inbox_can_be_archived_and_not_unarchived(self):
        row = summary(message("m1"))

        self.assertEqual((row["can_archive"], row["can_unarchive"]), (1, 0))

    def test_archived_mail_can_be_unarchived(self):
        row = summary(
            message("m1", folders=("arc",)), message("m2", "me@example.com", "Me", folders=("sent",))
        )

        self.assertEqual((row["can_archive"], row["can_unarchive"]), (0, 1))

    def test_only_your_own_sent_mail_has_nothing_to_archive(self):
        row = summary(message("m1", "me@example.com", "Me", folders=("sent",)))

        self.assertEqual((row["can_archive"], row["holds_received"]), (0, 0))

    def test_folder_chips_come_from_the_mail_you_received(self):
        row = summary(
            message("m1", folders=("in", "receipts")),
            message("m2", "me@example.com", "Me", folders=("sent", "travel")),
        )

        self.assertEqual([f["mailbox_id"] for f in row["filed_in"]], ["in", "receipts"])

    def test_a_conversation_of_only_your_own_mail_is_filed_where_your_mail_is(self):
        row = summary(
            message("m1", "me@example.com", "Me", folders=("sent", "clients")),
            message("m2", "me@example.com", "Me", folders=("drafts",), draft=1),
        )

        self.assertEqual([f["mailbox_id"] for f in row["filed_in"]], ["sent", "clients"])

    def test_the_folders_menu_learns_where_a_copy_has_no_other_folder(self):
        sent_copy = {**message("m3", folders=("sent",)), "duplicates": []}
        row = summary(
            message("m1", folders=("in", "receipts")),
            {**message("m2", folders=("in",)), "duplicates": [sent_copy]},
        )

        self.assertEqual(row["folder_ids"], ["in", "receipts", "sent"])
        self.assertEqual(row["sole_folder_ids"], ["in", "sent"])

    def test_names_the_drafts(self):
        row = summary(message("m1"), message("m2", "me@example.com", "Me", folders=("drafts",), draft=1))

        self.assertEqual(row["draft_ids"], ["m2"])


class RowSize(UnitTestCase):
    def test_a_rows_summary_stays_small_however_long_the_conversation(self):
        messages = [message(f"m{n}", f"p{n % 50}@example.com", f"Person {n % 50}") for n in range(1, 3001)]
        row = serialize_thread(messages, messages, roles=ROLES)
        summary_fields = {key: value for key, value in row.items() if key != "messages"}

        self.assertEqual(row["message_count"], 3000)
        self.assertLess(len(json.dumps(summary_fields)), 3 * 1024)
