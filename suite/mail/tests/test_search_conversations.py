# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""A search lists conversations, one row each, described by the newest message that matched."""

from unittest.mock import patch

from frappe.tests import UnitTestCase

from suite.mail import conversations
from suite.mail.api import mail

MAILBOXES = [
    {"id": "inbox", "role": "inbox"},
    {"id": "sent", "role": "sent"},
    {"id": "trash", "role": "trash"},
    {"id": "junk", "role": "junk"},
]


def message(id: str, at: str, *boxes: str, sender: str = "ana@example.com", **fields) -> dict:
    return {
        "name": f"name-{id}",
        "message_id": f"<{id}@example.com>",
        "id": id,
        "thread_id": "t",
        "from_name": sender.split("@")[0].title(),
        "from_email": sender,
        "subject": "Quarterly numbers",
        "html_body": f"<p>{id}</p>",
        "text_body": "",
        "preview": f"preview of {id}",
        "received_at": at,
        "draft": 0,
        "seen": 1,
        "junk": 0,
        "flagged": 0,
        "mailboxes": [{"mailbox_id": box} for box in boxes],
        "recipients": [],
        "reply_to": [],
        "attachments": [],
        **fields,
    }


QUESTION = message("q", "2026-10-01T09:00:00Z", "inbox")
REPLY = message("r", "2026-10-02T09:00:00Z", "sent", sender="me@example.com")
LATER = message("l", "2026-10-05T09:00:00Z", "inbox", sender="bo@example.com")


def search(conversation: list[dict], match: str) -> dict:
    with (
        patch.object(
            mail.conversations,
            "list_page",
            return_value=conversations.Page(
                [conversations.Conversation("t", match, conversation)], 1, None, False, listed=1
            ),
        ),
        patch.object(mail.conversations, "get_snippets", return_value={}),
        patch.object(mail, "get_user_for_jmap_account"),
        patch.object(mail, "get_cached_mailboxes", return_value=MAILBOXES),
        patch.object(mail, "add_user_images_to_emails"),
    ):
        rows, total = mail.search_threads("account", {"text": "numbers"}, 0, 20)
    assert total == 1
    [row] = rows
    return row


class TestSearchConversations(UnitTestCase):
    def test_a_row_is_the_conversation_described_by_its_newest_match(self):
        row = search([QUESTION, REPLY, LATER], "r")
        self.assertEqual(row["match_id"], "r")
        self.assertEqual(row["from_email"], "me@example.com")
        self.assertEqual(row["preview"], "preview of r")
        self.assertEqual(row["received_at"], REPLY["received_at"])
        self.assertEqual(row["message_count"], 3)
        self.assertEqual([copy["id"] for copy in row["match_copies"]], ["r"])

    def test_a_match_outside_trash_leaves_the_trashed_mail_out(self):
        trashed = message("x", "2026-10-03T09:00:00Z", "trash")
        row = search([QUESTION, trashed, LATER], "q")
        self.assertEqual(row["message_count"], 2)

    def test_a_match_in_trash_shows_the_conversation_as_trash_does(self):
        trashed = message("x", "2026-10-03T09:00:00Z", "trash")
        row = search([QUESTION, trashed, LATER], "x")
        self.assertEqual(row["match_id"], "x")
        self.assertEqual(row["message_count"], 1)
        self.assertEqual([copy["id"] for copy in row["match_copies"]], ["x"])


class TestSearchLeavesJunkAndTrashOut(UnitTestCase):
    def searched(self, filter: dict, junk_and_trash: bool = False) -> list[dict]:
        roles = {"trash": "trash", "junk": "junk"}
        with patch.object(mail, "get_mailbox_id_by_role", side_effect=lambda _, role: roles.get(role)):
            return mail.searched_filter("account", filter, junk_and_trash)["conditions"]

    def test_a_search_leaves_mail_only_in_junk_or_trash_out(self):
        self.assertIn({"inMailboxOtherThan": ["trash", "junk"]}, self.searched({"text": "numbers"}))

    def test_a_search_in_a_folder_or_asked_for_them_keeps_junk_and_trash(self):
        self.assertEqual(
            self.searched({"text": "numbers", "inMailbox": "trash"}),
            [{"text": "numbers"}, {"inMailbox": "trash"}],
        )
        self.assertEqual(self.searched({"text": "numbers"}, junk_and_trash=True), [{"text": "numbers"}])


ACCOUNTS = {
    "work": [
        {"id": "w1", "name": "Junk", "role": "junk"},
        {"id": "w2", "name": "Client Work", "isSubscribed": True},
        {"id": "w3", "name": "client-work", "isSubscribed": True},
    ],
    "home": [{"id": "h1", "name": "Spam", "role": "junk"}],
}


class TestSearchAFolderInEveryAccount(UnitTestCase):
    def searched(self, folder: str) -> dict[str, list[dict]]:
        asked = {}

        def search_threads(account, filter, start, limit):
            asked[account] = filter["conditions"]
            return [], 1

        def by_role(account, role):
            return next((m["id"] for m in ACCOUNTS[account] if m.get("role") == role), None)

        accounts = [{"name": name, "_name": name} for name in ACCOUNTS]
        with (
            patch.object(mail, "get_user_jmap_accounts", return_value=accounts),
            patch.object(mail, "get_cached_mailboxes", side_effect=ACCOUNTS.get),
            patch.object(mail, "get_mailbox_id_by_role", side_effect=by_role),
            patch.object(mail, "search_threads", side_effect=search_threads),
        ):
            result = mail.search_mails("work", {"text": "numbers", "inMailbox": folder}, all_accounts=True)
        self.assertEqual(result["total"], len(asked))
        return asked

    def test_each_account_is_searched_in_its_own_folder_whatever_it_calls_it(self):
        self.assertEqual(
            self.searched("junk"),
            {
                "work": [{"text": "numbers"}, {"inMailbox": "w1"}],
                "home": [{"text": "numbers"}, {"inMailbox": "h1"}],
            },
        )

    def test_an_account_without_the_folder_is_left_out(self):
        [(account, conditions)] = self.searched("client-work").items()
        self.assertEqual(account, "work")
        self.assertEqual(
            conditions[-1],
            {"operator": "OR", "conditions": [{"inMailbox": "w2"}, {"inMailbox": "w3"}]},
        )
