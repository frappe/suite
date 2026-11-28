# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import io
import zipfile

import frappe

from suite.mail.api.mail import (
    create_mail,
    delete_mail,
    fetch_attachment,
    fetch_attachments_as_zip,
    fetch_mail_as_eml,
    get_mailboxes,
    get_mime_message,
    get_threads,
    get_unified_folders,
    get_unified_threads,
    open_conversation,
    update_draft_mail,
)
from suite.mail.tests.base import StalwartIntegrationTestCase, unique_name


class TestMailSendReceive(StalwartIntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.sender = cls.create_member()
        cls.receiver = cls.create_member()
        cls.disable_screening(cls.sender)
        cls.disable_screening(cls.receiver)
        cls.sender_account = cls.personal_account(cls.sender)
        cls.receiver_account = cls.personal_account(cls.receiver)

    def _mailbox_id(self, member, account, role):
        with self.set_user(member.email):
            return {(m["role"] or "").lower(): m["id"] for m in get_mailboxes(account)}[role]

    def test_send_and_receive(self):
        subject = f"Hello {unique_name('subject')}"
        with self.set_user(self.sender.email):
            result = create_mail(
                account=self.sender_account,
                from_email=self.sender.email,
                to=[{"email": self.receiver.email, "display_name": "Receiver"}],
                cc=[{"email": self.sender.email}],
                bcc=[],
                subject=subject,
                html_body="<p>A <b>rich</b> body.</p>",
            )
        self.assertEqual(result["status"], "Submitted", result.get("error"))
        self.assertTrue(result["thread_id"])

        thread = self.wait_until(
            lambda: next((t for t in self.get_inbox_threads(self.receiver) if t["subject"] == subject), None),
            timeout=60,
            message="Mail did not arrive in the receiver's inbox.",
        )
        self.assertEqual(thread["from_email"], self.sender.email)
        self.assertIn("rich", thread["preview"])
        recipients = {(r["type"], r["email"]) for r in thread["recipients"]}
        self.assertIn(("To", self.receiver.email), recipients)
        self.assertIn(("Cc", self.sender.email), recipients)
        self.assertFalse(thread["seen"])

        # The unified Inbox across all accounts lists it and counts it unread.
        with self.set_user(self.receiver.email):
            inbox = next(f for f in get_unified_folders() if f["slug"] == "inbox")
            self.assertGreaterEqual(inbox["unread_threads"], 1)
            # The split by account names the account the mail is in, and adds up to the total.
            self.assertGreaterEqual(inbox["unread_by_account"][self.receiver_account], 1)
            self.assertEqual(sum(inbox["unread_by_account"].values()), inbox["unread_threads"])
            self.assertIn(self.receiver_account, inbox["accounts"])
            merged = get_unified_threads("inbox", limit=10)["rows"]
            self.assertIn(subject, [t["subject"] for t in merged])
            self.assertEqual(merged[0]["account"], self.receiver_account)

    def test_reply_keeps_the_thread(self):
        subject = f"Thread {unique_name('subject')}"
        thread = self.deliver_mail(self.sender, self.receiver, subject=subject)
        original = self.row_message(self.receiver, thread)

        with self.set_user(self.receiver.email):
            reply = create_mail(
                account=self.receiver_account,
                from_email=self.receiver.email,
                to=[{"email": self.sender.email}],
                cc=[],
                bcc=[],
                subject=f"Re: {subject}",
                html_body="<p>Replying.</p>",
                in_reply_to=original["message_id"],
                in_reply_to_id=original["id"],
            )
        self.assertEqual(reply["status"], "Submitted", reply.get("error"))

        # The sender sees the reply in the same conversation.
        sender_thread = self.wait_until(
            lambda: next((t for t in self.get_inbox_threads(self.sender) if t["subject"] == subject), None),
            timeout=60,
            message="Reply did not arrive in the sender's inbox.",
        )
        with self.set_user(self.sender.email):
            messages = open_conversation(self.sender_account, sender_thread["thread_id"])["messages"]
        self.assertGreaterEqual(len(messages), 2)
        self.assertEqual({m["thread_id"] for m in messages}, {sender_thread["thread_id"]})

        # The receiver's own Inbox row keeps the date of the mail that arrived. Their reply is in Sent
        # and never in the Inbox, so answering a thread must not move it off the day it was received —
        # though the row still describes the conversation's latest message, which is now the reply.
        answered = self.wait_until(
            lambda: next(
                (
                    t
                    for t in self.get_inbox_threads(self.receiver)
                    if t["subject"] == subject and t["message_count"] > 1
                ),
                None,
            ),
            timeout=60,
            message="The reply did not join the receiver's copy of the thread.",
        )
        self.assertEqual(answered["received_at"], original["received_at"])
        self.assertIn("Replying", answered["preview"])

    def test_draft_lifecycle(self):
        subject = f"Draft {unique_name('subject')}"
        with self.set_user(self.sender.email):
            draft = create_mail(
                account=self.sender_account,
                from_email=self.sender.email,
                to=[{"email": self.receiver.email}],
                cc=[],
                bcc=[],
                subject=subject,
                html_body="<p>Draft body.</p>",
                save_as_draft=True,
            )
            self.assertNotEqual(draft["status"], "Submitted")

            drafts_id = self._mailbox_id(self.sender, self.sender_account, "drafts")
            threads = self.wait_until(
                lambda: get_threads(self.sender_account, drafts_id, limit=20)["rows"],
                message="Draft did not appear in the Drafts mailbox.",
            )
            row = next(t for t in threads if t["subject"] == subject)
            self.assertTrue(row["draft"])

            # Edit, then submit.
            edited_subject = f"{subject} v2"
            update_draft_mail(
                account=self.sender_account,
                id=draft["id"],
                from_email=self.sender.email,
                to=[{"email": self.receiver.email}],
                cc=[],
                bcc=[],
                subject=edited_subject,
                html_body="<p>Edited body.</p>",
                submit=False,
            )

            edited = self.wait_until(
                lambda: next(
                    (
                        t
                        for t in get_threads(self.sender_account, drafts_id, limit=20)["rows"]
                        if t["subject"] == edited_subject
                    ),
                    None,
                ),
                message="Edited draft did not show the new subject.",
            )

            submitted = update_draft_mail(
                account=self.sender_account,
                id=edited["id"],
                from_email=self.sender.email,
                to=[{"email": self.receiver.email}],
                cc=[],
                bcc=[],
                subject=edited_subject,
                html_body="<p>Edited body.</p>",
                submit=True,
            )
            self.assertEqual(submitted["status"], "Submitted", submitted.get("error"))

        self.wait_until(
            lambda: any(t["subject"] == edited_subject for t in self.get_inbox_threads(self.receiver)),
            timeout=60,
            message="Submitted draft did not reach the receiver.",
        )

    def test_attachments(self):
        content = b"attachment payload %s" % unique_name("blob").encode()
        file = frappe.get_doc(
            {
                "doctype": "File",
                "file_name": "note.txt",
                "content": content,
                "is_private": 1,
            }
        ).insert(ignore_permissions=True)

        subject = f"Attachment {unique_name('subject')}"
        with self.set_user(self.sender.email):
            result = create_mail(
                account=self.sender_account,
                from_email=self.sender.email,
                to=[{"email": self.receiver.email}],
                cc=[],
                bcc=[],
                subject=subject,
                html_body="<p>See attachment.</p>",
                attachments=[
                    {
                        "file_url": file.file_url,
                        "file_name": "note.txt",
                        "type": "text/plain",
                        "size": len(content),
                        "disposition": "attachment",
                    }
                ],
            )
        self.assertEqual(result["status"], "Submitted", result.get("error"))

        thread = self.wait_until(
            lambda: next((t for t in self.get_inbox_threads(self.receiver) if t["subject"] == subject), None),
            timeout=60,
            message="Attachment mail did not arrive.",
        )
        message = self.row_message(self.receiver, thread)
        attachments = message["attachments"]
        self.assertEqual([a["filename"] for a in attachments], ["note.txt"])

        with self.set_user(self.receiver.email):
            fetched = fetch_attachment(self.receiver_account, attachments[0]["blob_id"]).get_data()
            self.assertEqual(bytes(fetched), content)

            archive = fetch_attachments_as_zip(self.receiver_account, attachments + attachments).get_data()
            with zipfile.ZipFile(io.BytesIO(archive)) as zf:
                # The duplicate filename gets a counter suffix.
                self.assertEqual(sorted(zf.namelist()), ["note (1).txt", "note.txt"])

            eml = fetch_mail_as_eml(message["name"])
            self.assertIn(subject.encode(), bytes(eml.get_data()))

            mime = get_mime_message(message["name"])
            self.assertIn(subject, mime["subject"]["value"])
            self.assertIn(self.sender.email, mime["from"]["value"])
            self.assertIn(self.receiver.email, mime["to"]["value"])

            # Forwarding keeps the attachment by its blob, through draft saves and the final send,
            # even when the row also carries the attachment's download link.
            forwarded = {
                "blob_id": attachments[0]["blob_id"],
                "file_url": f"/api/method/suite.mail.api.mail.fetch_attachment?blob_id={attachments[0]['blob_id']}",
                "filename": "note.txt",
                "type": "text/plain",
                "size": len(content),
                "disposition": "attachment",
            }
            draft = create_mail(
                account=self.receiver_account,
                from_email=self.receiver.email,
                to=[{"email": self.sender.email}],
                cc=[],
                bcc=[],
                subject=f"Fwd: {subject}",
                html_body="<p>Forwarding.</p>",
                attachments=[forwarded],
                save_as_draft=True,
            )
            # Reopened, the draft shows its own copy of the attachment. Each save replaces the
            # draft, so the composer's copy names bytes an earlier version held.
            [reopened] = [
                m
                for m in open_conversation(self.receiver_account, draft["thread_id"])["messages"]
                if m["id"] == draft["id"]
            ]
            [own] = reopened["attachments"]
            compose = {
                "account": self.receiver_account,
                "from_email": self.receiver.email,
                "to": [{"email": self.sender.email}],
                "cc": [],
                "bcc": [],
                "subject": f"Fwd: {subject}",
                "attachments": [own],
            }
            saved = update_draft_mail(id=draft["id"], html_body="<p>Forwarding, edited.</p>", **compose)
            self.assertEqual(saved["status"], "Drafted", saved.get("error"))
            sent = update_draft_mail(id=saved["id"], html_body="<p>Forwarding.</p>", submit=True, **compose)
        self.assertEqual(sent["status"], "Submitted", sent.get("error"))

        arrived = self.wait_until(
            lambda: next(
                (t for t in self.get_inbox_threads(self.sender) if t["subject"] == f"Fwd: {subject}"), None
            ),
            timeout=60,
            message="The forwarded attachment did not arrive.",
        )
        returned = self.row_message(self.sender, arrived)["attachments"]
        self.assertEqual([a["filename"] for a in returned], ["note.txt"])
        with self.set_user(self.sender.email):
            self.assertEqual(
                bytes(fetch_attachment(self.sender_account, returned[0]["blob_id"]).get_data()), content
            )

    def test_reply_factories_and_delete(self):
        thread = self.deliver_mail(self.sender, self.receiver)
        message = self.row_message(self.receiver, thread)

        with self.set_user(self.receiver.email):
            doc = frappe.get_doc("Mail Message", message["name"])
            reply = doc.reply()
            self.assertIn(self.sender.email, str(reply.as_dict().get("recipients")))
            self.assertEqual(reply.in_reply_to_id, message["id"])
            forward = doc.forward()
            self.assertFalse(forward.as_dict().get("recipients"))
            self.assertIn(doc.subject, forward.subject)

            delete_mail(self.receiver_account, message["id"])

        self.wait_until(
            lambda: thread["subject"] not in [t["subject"] for t in self.get_inbox_threads(self.receiver)],
            message="Deleted mail is still in the inbox.",
        )
