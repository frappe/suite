import io
import zipfile
from unittest.mock import patch

import frappe
from frappe.tests import UnitTestCase

from suite.mail.api import mail

BLOBS = {f"b{n}": b"x" * 40 for n in range(20)}


class TestAttachmentsZip(UnitTestCase):
    """Downloading a mail's attachments together is limited by what the archive would hold."""

    def setUp(self):
        self.fetched = []
        self.enterContext(patch.object(mail, "MAX_ZIP_BYTES", 500))
        self.enterContext(patch.object(mail, "fetch_blobs", self.fetch))

    def fetch(self, _account, blob_ids):
        self.fetched += blob_ids
        return {blob_id: BLOBS[blob_id] for blob_id in blob_ids}

    def zip_of(self, *blob_ids):
        attachments = [{"blob_id": blob_id, "filename": "note.txt"} for blob_id in blob_ids]
        return mail.fetch_attachments_as_zip("account", attachments).get_data()

    def test_an_attachment_named_twice_is_fetched_once_and_kept_twice(self):
        with zipfile.ZipFile(io.BytesIO(self.zip_of("b1", "b1", "b2"))) as archive:
            self.assertEqual(sorted(archive.namelist()), ["note (1).txt", "note (2).txt", "note.txt"])
        self.assertEqual(self.fetched, ["b1", "b2"])

    def test_attachments_over_the_size_limit_are_refused_before_all_are_fetched(self):
        with self.assertRaisesRegex(frappe.ValidationError, "one at a time"):
            self.zip_of(*BLOBS)
        self.assertLess(len(self.fetched), len(BLOBS))

        with self.assertRaisesRegex(frappe.ValidationError, "one at a time"):
            self.zip_of(*["b1"] * 20)
