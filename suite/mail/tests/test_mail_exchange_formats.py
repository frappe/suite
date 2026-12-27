# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe

from suite.mail.api.account import create_contacts_export, create_mail_export
from suite.mail.api.contacts import get_address_books
from suite.mail.api.mail import move_mails
from suite.mail.doctype.contact_card.contact_card import add_contact_card
from suite.mail.doctype.mail_message.mail_message import fetch_messages
from suite.mail.doctype.mailbox.mailbox import add_mailbox
from suite.mail.tests.base import StalwartIntegrationTestCase, unique_name


class TestMailExchangeFormats(StalwartIntegrationTestCase):
    """Exports in every format and archive type, each into an archive attached to the exchange."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.member = cls.create_member()
        cls.peer = cls.create_member()
        cls.disable_screening(cls.member)
        cls.account = cls.personal_account(cls.member)

    def _exported_file_url(self, doctype: str, name: str) -> str:
        url = frappe.db.get_value(
            "File", {"attached_to_doctype": doctype, "attached_to_name": name}, "file_url"
        )
        self.assertTrue(url, f"{doctype} {name} produced no export file.")
        return url

    def test_mail_exports_in_every_format(self):
        subjects = {f"Format seed {unique_name('subject')}" for _ in range(2)}
        messages = [self.deliver_mail(self.peer, self.member, subject=subject) for subject in subjects]

        with self.set_user(self.member.email):
            folder = add_mailbox(self.account, unique_name("formats"))
            move_mails(self.account, [message["id"] for message in messages], folder)

            def folder_subjects() -> set[str]:
                rows, _total = fetch_messages(self.account, {"inMailbox": folder})
                return {row["subject"] for row in rows}

            self.wait_until(lambda: folder_subjects() == subjects, message="Export seeds did not arrive.")

            for format, archive_type in (
                ("jmap", ".zip"),
                ("mbox", ".tgz"),
                ("maildir", ".tar.gz"),
                ("maildir-nested", ".zip"),
            ):
                with self.subTest(format=format, archive_type=archive_type):
                    create_mail_export(
                        self.account, format, archive_type, "Received At (DESC)", filter={"inMailbox": folder}
                    )
                    export = frappe.get_last_doc(
                        "Mail Exchange", {"account": self.account, "operation": "Export"}
                    )
                    export._export()
                    export.reload()
                    self.assertEqual(export.status, "Completed", f"{format} export failed")
                    self.assertTrue(
                        self._exported_file_url("Mail Exchange", export.name).endswith(archive_type)
                    )

    def test_contacts_exports_in_every_format(self):
        with self.set_user(self.member.email):
            books = get_address_books(self.account)
            default_book = next((b["id"] for b in books if b["default"]), books[0]["id"])
            add_contact_card(
                self.account,
                [default_book],
                full_name="Format Seed",
                emails=[{"address": f"{unique_name('contact')}@elsewhere.example.org", "type": "Personal"}],
            )

            for format, archive_type in (("vcf", ".zip"), ("jmap", ".tgz")):
                with self.subTest(format=format):
                    create_contacts_export(
                        self.account, format, archive_type, filter={"inAddressBook": default_book}
                    )
                    export = frappe.get_last_doc(
                        "Contacts Exchange", {"account": self.account, "operation": "Export"}
                    )
                    export._export()
                    export.reload()
                    self.assertEqual(export.status, "Completed", f"{format} export failed")
                    self.assertTrue(
                        self._exported_file_url("Contacts Exchange", export.name).endswith(archive_type)
                    )

    def test_failed_export_can_be_retried(self):
        with self.set_user(self.member.email):
            empty = add_mailbox(self.account, unique_name("empty"))
            create_mail_export(self.account, "mbox", ".zip", "Received At (ASC)", filter={"inMailbox": empty})
            doc = frappe.get_last_doc("Mail Exchange", {"account": self.account, "operation": "Export"})
            doc._export()
            doc.reload()
            self.assertEqual(doc.status, "Failed")

        doc.retry()
        doc.reload()
        self.assertEqual(doc.status, "Queued")

        with self.set_user(self.member.email):
            self.assertRaises(frappe.PermissionError, doc.retry)
