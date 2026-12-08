# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""What the large-conversations reads take of Stalwart's behaviour (wayfinder/mail-large-conversations,
stage 0), checked against a live server. Mail is imported straight into a new member's mailbox:
nothing is sent.

The results on 0.16.27, and the checks that need data this suite can't make (thousands of messages,
several accounts), are recorded in implementation.md beside the plan.
"""

import uuid
from email.utils import formatdate

import httpx

from suite.mail.conversations import TOO_LARGE
from suite.mail.jmap import account_view
from suite.mail.tests.base import StalwartIntegrationTestCase
from suite.mail.utils import get_config

NEWEST_FIRST = [{"property": "receivedAt", "isAscending": False}]


class StalwartConversationReads(StalwartIntegrationTestCase):
    @classmethod
    def setUpClass(cls) -> None:
        super().setUpClass()
        cls.member = cls.create_member()
        cls.account = cls.personal_account(cls.member)
        cls.client = account_view(cls.get_user_jmap_client(cls.member.email), cls.account)
        with cls.client.batch() as b:
            h = b.mail.mailbox.get(ids=None, properties=["id", "role"])
        cls.inbox = next(m.to_wire()["id"] for m in h.result.items if m.to_wire().get("role") == "inbox")

    @classmethod
    def import_mail(cls, *, subject: str, count: int = 1, parent: str | None = None) -> list[str]:
        """Import `count` copies of one message into the Inbox; ids, oldest first."""

        message_id = f"<{uuid.uuid4()}@example.invalid>"
        headers = (
            f"From: Someone <someone@example.invalid>\r\nTo: {cls.member.email}\r\nSubject: {subject}\r\n"
            f"Message-ID: {message_id}\r\nDate: {formatdate()}\r\n"
            + (f"In-Reply-To: {parent}\r\nReferences: {parent}\r\n" if parent else "")
        )
        raw = f"{headers}MIME-Version: 1.0\r\nContent-Type: text/plain\r\n\r\n{'body text ' * 100}\r\n"
        session = cls.client.session
        upload_url = session.upload_url.replace("{accountId}", cls.account)
        blob = httpx.post(
            upload_url,
            content=raw.encode(),
            headers={"Content-Type": "message/rfc822"},
            auth=(cls.member.email, cls.get_app_password(cls.member.email)),
            verify=bool(get_config("verify_ssl")),
        ).json()["blobId"]
        ids = []
        for start in range(0, count, 400):
            with cls.client.batch() as b:
                h = b.mail.email.import_(
                    emails={
                        f"m{n}": {"blobId": blob, "mailboxIds": {cls.inbox: True}, "keywords": {}}
                        for n in range(start, min(count, start + 400))
                    }
                )
            ids += [created.id for created in h.result.created.values()]
        return ids

    def query(self, **arguments) -> dict:
        with self.client.batch() as b:
            h = b.mail.email.query(
                filter={"inMailbox": self.inbox}, sort=NEWEST_FIRST, collapseThreads=True, **arguments
            )
        return h.result.to_wire()

    def test_an_anchored_query_with_collapsed_threads_starts_at_the_anchors_real_place(self):
        for n in range(6):
            self.import_mail(subject=f"Anchor {n} {uuid.uuid4()}")
        ids = self.query(limit=6)["ids"]

        after = self.query(anchor=ids[2], anchor_offset=1, limit=3)

        self.assertEqual(after["position"], 3)
        self.assertEqual(after["ids"], ids[3:6])

    def test_a_thread_lists_its_mail_oldest_first(self):
        first = self.import_mail(subject="Ordered")[0]
        with self.client.batch() as b:
            g = b.mail.email.get(ids=[first], properties=["threadId", "messageId"])
        parent = f"<{g.result.items[0].to_wire()['messageId'][0]}>"
        replies = [self.import_mail(subject="Re: Ordered", parent=parent)[0] for _ in range(3)]
        thread_id = g.result.items[0].to_wire()["threadId"]

        with self.client.batch() as b:
            t = b.mail.thread.get(ids=[thread_id], properties=["emailIds"])
            e = b.mail.email.get(ids=t.ref_list("emailIds"), properties=["receivedAt"])
        email_ids = t.result.items[0].to_wire()["emailIds"]
        received = {email.to_wire()["id"]: email.to_wire()["receivedAt"] for email in e.result.items}

        self.assertEqual(set(email_ids), {first, *replies})
        self.assertEqual([received[id] for id in email_ids], sorted(received[id] for id in email_ids))

    def test_a_body_value_past_its_limit_says_it_was_cut(self):
        (id,) = self.import_mail(subject="Long body")
        with self.client.batch() as b:
            h = b.mail.email.get(
                ids=[id],
                properties=["textBody", "bodyValues"],
                fetchTextBodyValues=True,
                maxBodyValueBytes=256,
            )
        (value,) = h.result.items[0].to_wire()["bodyValues"].values()

        self.assertTrue(value["isTruncated"])
        self.assertLessEqual(len(value["value"].encode()), 256)

    def test_a_back_referenced_get_past_the_limit_fails_that_call_alone(self):
        limit = self.client.capabilities.limits.max_objects_in_get
        ids = self.import_mail(subject=f"Long thread {uuid.uuid4()}", count=limit + 5)
        with self.client.batch() as b:
            g = b.mail.email.get(ids=ids[:1], properties=["threadId"])
            t = b.mail.thread.get(ids=g.ref_list("threadId"), properties=["emailIds"])
            s = b.mail.email.get(ids=t.ref_list("emailIds"), properties=["id"])
            m = b.mail.mailbox.get(ids=[self.inbox], properties=["id"])

        self.assertGreater(len(t.result.items[0].to_wire()["emailIds"]), limit)
        self.assertEqual(s.error.type, TOO_LARGE)
        self.assertEqual(len(m.result.items), 1, "the rest of the request is answered")
