# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document

from suite.mail.api.account import (
    create_contacts_export,
    create_contacts_import,
    create_mail_export,
    create_mail_import,
)
from suite.mail.api.contacts import get_address_books, get_contacts
from suite.mail.api.mail import empty_user_mailbox, get_mailboxes, move_mails
from suite.mail.doctype.address_book.address_book import add_address_book
from suite.mail.doctype.contact_card.contact_card import add_contact_card, delete_contact_cards
from suite.mail.doctype.mail_message.mail_message import fetch_messages
from suite.mail.doctype.mailbox.mailbox import add_mailbox
from suite.mail.tests.base import StalwartIntegrationTestCase, unique_name


class TestMailExchangeFormats(StalwartIntegrationTestCase):
    """Round-trips the exchange format matrix: export in each format, re-import the artifact."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.member = cls.create_member()
        cls.peer = cls.create_member()
        cls.disable_screening(cls.member)
        cls.account = cls.personal_account(cls.member)

        with cls.set_user(cls.member.email):
            cls.inbox = {(m["role"] or "").lower(): m["id"] for m in get_mailboxes(cls.account)}["inbox"]

    def _exported_file_url(self, doctype: str, name: str) -> str:
        url = frappe.db.get_value(
            "File", {"attached_to_doctype": doctype, "attached_to_name": name}, "file_url"
        )
        self.assertTrue(url, f"{doctype} {name} produced no export file.")
        return url

    @staticmethod
    def _import_as_worker(exchange: Document) -> None:
        """Runs the import as its worker does: in a request of its own, with nothing cached."""

        frappe.local.request_cache.clear()
        exchange._import()
        exchange.reload()

    def _run_mail_round_trip(self, format: str, archive_type: str) -> None:
        subjects = {f"Format seed {unique_name('subject')}" for _ in range(2)}
        messages = [self.deliver_mail(self.peer, self.member, subject=subject) for subject in subjects]

        with self.set_user(self.member.email):
            folder = add_mailbox(self.account, unique_name(format))
            move_mails(self.account, [message["id"] for message in messages], folder)

            def folder_subjects() -> set[str]:
                rows, _total = fetch_messages(self.account, {"inMailbox": folder})
                return {row["subject"] for row in rows}

            self.wait_until(lambda: folder_subjects() == subjects, message="Export seeds did not arrive.")
            create_mail_export(
                self.account, format, archive_type, "Received At (DESC)", filter={"inMailbox": folder}
            )
            export = frappe.get_last_doc("Mail Exchange", {"account": self.account, "operation": "Export"})
            export._export()
            export.reload()
            self.assertEqual(export.status, "Completed", f"{format} export failed")

            empty_user_mailbox(self.account, folder)
            self.assertEqual(folder_subjects(), set())

            create_mail_import(
                self.account,
                format,
                self._exported_file_url("Mail Exchange", export.name),
                mailbox=folder if format in ("mbox", "maildir") else None,
            )
            imported = frappe.get_last_doc("Mail Exchange", {"account": self.account, "operation": "Import"})
            imported._import()
            imported.reload()
            self.assertEqual(imported.status, "Completed", f"{format} import failed")
            self.wait_until(
                lambda: folder_subjects() == subjects,
                message=f"{format} import did not restore both messages to the destination.",
            )

    def test_mail_format_round_trips(self):
        for format, archive_type in (
            ("jmap", ".zip"),
            ("mbox", ".tgz"),
            ("maildir", ".tar.gz"),
            ("maildir-nested", ".zip"),
        ):
            with self.subTest(format=format, archive_type=archive_type):
                self._run_mail_round_trip(format, archive_type)

    def test_contacts_format_round_trips(self):
        with self.set_user(self.member.email):
            books = get_address_books(self.account)
            default_book = next((b["id"] for b in books if b["default"]), books[0]["id"])

            for format, archive_type in (("vcf", ".zip"), ("jmap", ".tgz")):
                with self.subTest(format=format):
                    contact_email = f"{unique_name('contact')}@elsewhere.example.org"
                    contact_name = "Round Trip"
                    seed = add_contact_card(
                        self.account,
                        [default_book],
                        full_name=contact_name,
                        emails=[{"address": contact_email, "type": "Personal"}],
                    )
                    create_contacts_export(
                        self.account, format, archive_type, filter={"inAddressBook": default_book}
                    )
                    export = frappe.get_last_doc(
                        "Contacts Exchange", {"account": self.account, "operation": "Export"}
                    )
                    export._export()
                    export.reload()
                    self.assertEqual(export.status, "Completed", f"{format} export failed")

                    delete_contact_cards(self.account, [seed])
                    destination = add_address_book(self.account, unique_name(format))
                    destination_filter = {"inAddressBook": destination}
                    self.assertEqual(get_contacts(self.account, destination_filter), [])

                    create_contacts_import(
                        self.account,
                        format,
                        self._exported_file_url("Contacts Exchange", export.name),
                        address_book=destination,
                    )
                    imported = frappe.get_last_doc(
                        "Contacts Exchange", {"account": self.account, "operation": "Import"}
                    )
                    self._import_as_worker(imported)
                    self.assertEqual(imported.status, "Completed", f"{format} import failed")

                    self.wait_until(
                        lambda: (
                            (contact_name, contact_email)
                            in [
                                (contact["full_name"], contact["email"])
                                for contact in get_contacts(self.account, destination_filter)
                            ]
                        ),
                        message=f"{format} import did not restore the contact to the destination.",
                    )

    def test_failed_import_can_be_retried(self):
        missing = frappe.get_doc(
            {"doctype": "File", "file_name": "empty.zip", "content": b"not an archive", "is_private": 1}
        ).insert(ignore_permissions=True)

        with self.set_user(self.member.email):
            create_mail_import(self.account, "mbox", missing.file_url, mailbox=self.inbox)
            doc = frappe.get_last_doc("Mail Exchange", {"account": self.account, "operation": "Import"})
            doc._import()
            doc.reload()
            self.assertEqual(doc.status, "Failed")

        doc.retry()
        doc.reload()
        self.assertEqual(doc.status, "Queued")

        with self.set_user(self.member.email):
            self.assertRaises(frappe.PermissionError, doc.retry)
