# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""The patch that marks the own mail already there read, once: your own mail is always read, but
what a reply reminder or a snooze brought back unread is meant to be seen as new, and mail that only
comes from one of your addresses, with no copy in Sent, is someone else's (a shared or group address)."""

from contextlib import nullcontext
from unittest import mock

from frappe.tests import UnitTestCase

from suite.mail.doctype.mail_message import mail_message
from suite.mail.jmap import account_view
from suite.mail.patches import mark_own_mail_read as patch
from suite.mail.tests.fake_mail_server import ACCOUNT, USER, FakeEmail, FakeMailServer, minutes_after
from suite.mail.tests.test_large_conversations import clear_store

AT = "2026-06-01T00:00:00Z"
ALIAS = "me@other-domain.test"


class MarkOwnMailRead(UnitTestCase):
    def setUp(self) -> None:
        self.server = FakeMailServer()
        clear_store()
        self.addCleanup(clear_store)
        for patcher in (
            self.server.patched(),
            mock.patch.object(
                patch, "get_account_client", return_value=account_view(self.server.client(), ACCOUNT)
            ),
            mock.patch.object(patch, "get_enabled_account_user", return_value=USER),
            mock.patch.object(patch, "get_account_emails", return_value=[USER, ALIAS]),
            mock.patch.object(mail_message, "get_account_emails", return_value=[USER, ALIAS]),
            mock.patch.object(patch, "user_context", return_value=nullcontext()),
        ):
            patcher.__enter__()
            self.addCleanup(patcher.__exit__, None, None, None)

    def add(
        self, id: str, sender: tuple[str, str], keywords: dict, boxes: dict | None = None, thread: str = "T"
    ) -> None:
        self.server.add(
            FakeEmail(
                id=id,
                thread_id=thread,
                received_at=minutes_after(AT, len(self.server.emails)),
                mailbox_ids=boxes or {"inbox": True},
                keywords=keywords,
                sender=sender,
                message_id=f"<{id.removesuffix('-sent')}@example.test>",
            ),
            as_change=False,
        )

    def test_marks_only_the_unread_copies_of_mail_you_sent_from_any_of_your_addresses(self):
        self.add("copy-sent", ("Me", USER), {"$seen": True}, {"sent": True})
        self.add("copy", ("Me", USER.upper()), {})
        self.add("alias-copy-sent", ("Me", ALIAS), {"$seen": True}, {"sent": True})
        self.add("alias-copy", ("Me", ALIAS), {})
        self.add("returned-sent", ("Me", USER), {"$seen": True}, {"sent": True})
        self.add("returned", ("Me", USER), {"returned": True, "no_reply": True})
        self.add("shared", ("Team", USER), {}, thread="U")
        self.add("lookalike", ("Fan", f"fan-{USER}"), {})
        self.add("other", ("Ana", "ana@example.test"), {})

        marked = patch.mark_account_own_mail_read(ACCOUNT)

        self.assertEqual(sorted(marked), ["alias-copy", "copy"])
        unread = {id for id, email in self.server.emails.items() if not email.keywords.get("$seen")}
        self.assertEqual(unread, {"returned", "shared", "lookalike", "other"})
