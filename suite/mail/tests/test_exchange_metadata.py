# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""An exchange's JSON Metadata and Filter are checked when it is saved: a typo or a wrong shape
must be refused then, not surface later inside the import or export job."""

import json
from unittest.mock import patch

import frappe
from frappe.model.base_document import get_controller
from frappe.model.document import Document
from frappe.tests import IntegrationTestCase

from suite.mail.doctype.user_settings.test_user_settings import make_user


def mail_import(metadata: str) -> Document:
    return frappe.new_doc(
        "Mail Exchange",
        operation="Import",
        import_format="eml",
        import_file="/private/files/inbox.eml",
        import_metadata=metadata,
    )


def contacts_import(metadata: str) -> Document:
    return frappe.new_doc(
        "Contacts Exchange",
        operation="Import",
        import_format="vcf",
        import_file="/private/files/people.vcf",
        import_metadata=metadata,
    )


class TestMailImportMetadata(IntegrationTestCase):
    def test_flags_set_to_false_are_dropped_and_the_date_is_read_as_utc(self):
        doc = mail_import(
            json.dumps(
                {
                    "mailboxIds": {"inbox": True, "archive": False},
                    "keywords": {"$seen": True, "$flagged": False},
                    "receivedAt": "2026-01-31T09:30:00+05:30",
                }
            )
        )
        doc.validate_import()

        self.assertEqual(
            doc.import_metadata_dict,
            {
                "mailboxIds": {"inbox": True},
                "keywords": {"$seen": True},
                "receivedAt": "2026-01-31T04:00:00Z",
            },
        )

    def test_malformed_metadata_is_refused(self):
        for metadata in (
            '{"mailboxIDs": {"inbox": true}}',
            '{"mailboxIds": {}}',
            '{"mailboxIds": ["inbox"]}',
            '{"mailboxIds": {"inbox": true}, "receivedAt": "last week"}',
            "{mailboxIds: {inbox: true}}",
        ):
            with self.subTest(metadata=metadata), self.assertRaises(frappe.ValidationError):
                mail_import(metadata).validate_import()


class TestContactsExchangeJSON(IntegrationTestCase):
    def test_target_address_books_are_kept(self):
        doc = contacts_import('{"addressBookIds": {"work": true}}')
        doc.validate_import()

        self.assertEqual(doc.target_address_book_ids, {"work": True})

    def test_malformed_metadata_is_refused(self):
        for metadata in ('{"addressBooks": {"work": true}}', '{"addressBookIds": "work"}', "[]"):
            with self.subTest(metadata=metadata), self.assertRaises(frappe.ValidationError):
                contacts_import(metadata).validate_import()

    def test_export_filter_must_be_a_json_object(self):
        doc = frappe.new_doc("Contacts Exchange", operation="Export", export_archive_type=".zip")

        doc.export_filter = '{"text": "ann"}'
        doc.validate_export()
        self.assertEqual(json.loads(doc.export_filter), {"text": "ann"})

        for export_filter in ('["ann"]', "text=ann"):
            doc.export_filter = export_filter
            with self.subTest(export_filter=export_filter), self.assertRaises(frappe.ValidationError):
                doc.validate_export()


class TestWhoMayImport(IntegrationTestCase):
    """An import puts a file's contents in a mailbox, so both must be the session user's to use."""

    def setUp(self):
        super().setUp()
        self.member = make_user("importer")
        self.victim = make_user("victim")
        for doctype in ("Mail Exchange", "Contacts Exchange", "Calendar Exchange"):
            self.enterContext(patch.object(get_controller(doctype), "validate_account"))

    def imports(self, user: str, extension_url: str) -> list[Document]:
        metadata = json.dumps({"mailboxIds": {"inbox": True}})
        formats = {
            "Mail Exchange": ("eml", metadata),
            "Contacts Exchange": ("vcf", None),
            "Calendar Exchange": ("ics", None),
        }
        return [
            frappe.new_doc(
                doctype,
                user=user,
                account="acc",
                operation="Import",
                import_format=import_format,
                import_file=extension_url,
                import_metadata=import_metadata,
            )
            for doctype, (import_format, import_metadata) in formats.items()
        ]

    def archive_of(self, user: str) -> str:
        with self.set_user(user):
            return (
                frappe.get_doc(
                    doctype="File",
                    file_name=f"{frappe.generate_hash(length=8)}.zip",
                    is_private=1,
                    content=frappe.generate_hash().encode(),
                )
                .insert()
                .file_url
            )

    def test_only_a_file_the_member_can_read_is_imported(self):
        own, theirs = self.archive_of(self.member), self.archive_of(self.victim)
        with self.set_user(self.member):
            for doc in self.imports(self.member, theirs):
                with (
                    self.subTest(doctype=doc.doctype),
                    self.assertRaisesRegex(frappe.PermissionError, "permission to read this file"),
                ):
                    doc.insert(ignore_links=True)
                draft = frappe.copy_doc(doc)
                draft.operation = "Export"
                draft.export_archive_type = ".zip"
                draft.insert(ignore_links=True)
                draft.operation = "Import"
                with (
                    self.subTest(doctype=doc.doctype, via="operation-switch"),
                    self.assertRaisesRegex(frappe.PermissionError, "permission to read this file"),
                ):
                    draft.save()
            for doc in self.imports(self.member, own):
                with self.subTest(doctype=doc.doctype):
                    self.assertEqual(doc.insert(ignore_links=True).owner, self.member)

    def test_a_member_cannot_import_into_someone_elses_account(self):
        own = self.archive_of(self.member)
        with self.set_user(self.member):
            for doc in self.imports(self.victim, own):
                with self.subTest(doctype=doc.doctype), self.assertRaises(frappe.PermissionError):
                    doc.insert(ignore_links=True)
