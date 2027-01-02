"""A file attached in Mail compose is private to the person who uploaded it.

Compose saves each attachment as a private framework `File` before the mail is
sent. Recipients never read that row: sending uploads the bytes to the mail
server, which delivers them as part of the message. So nobody but the uploader
may list, read, change or download it (issue #1085).
"""

from pathlib import Path

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import get_files_path, set_request
from frappe.utils.response import download_private_file
from werkzeug.exceptions import Forbidden

from suite.mail.api.mail import upload_file
from suite.mail.tests.fixtures import upload_request
from suite.tests.utils import ABSENT, ensure_user, restore_local

UPLOADER = "attachment-uploader@example.com"
OTHER = "attachment-other@example.com"


class TestAttachmentAccess(IntegrationTestCase):
    def setUp(self):
        for user in (UPLOADER, OTHER):
            ensure_user(user)
            frappe.get_doc("User", user).add_roles("Suite User")
        self.addCleanup(frappe.set_user, "Administrator")

        frappe.set_user(UPLOADER)
        with upload_request(b"payroll for March", "payroll.txt", folder="Home/Frappe Mail"):
            self.file = upload_file()
        self.addCleanup(frappe.delete_doc, "File", self.file.name, force=True, ignore_permissions=True)

        self.addCleanup(restore_local, "request", getattr(frappe.local, "request", ABSENT))
        set_request(method="GET", path=self.file.file_url)

    def test_the_uploader_can_list_and_download_the_attachment(self):
        frappe.set_user(UPLOADER)

        self.assertTrue(self.file.is_private)
        self.assertEqual(
            frappe.get_list("File", filters={"name": self.file.name}, pluck="name"), [self.file.name]
        )
        self.assertTrue(frappe.has_permission("File", "read", self.file.name))
        self.assertEqual(download_private_file(self.file.file_url).status_code, 200)

    def test_another_user_cannot_list_read_change_or_download_the_attachment(self):
        frappe.set_user(OTHER)

        self.assertEqual(frappe.get_list("File", filters={"name": self.file.name}, pluck="name"), [])
        for ptype in ("read", "write", "delete"):
            with self.subTest(ptype=ptype):
                self.assertFalse(frappe.has_permission("File", ptype, self.file.name))
        with self.assertRaises(Forbidden):
            download_private_file(self.file.file_url)

    def test_an_upload_that_sends_no_file_is_refused(self):
        unlisted = Path(get_files_path("unlisted-notes.bin", is_private=True))
        unlisted.write_bytes(b"kept on disk, in no File record")
        self.addCleanup(unlisted.unlink, missing_ok=True)
        frappe.set_user(OTHER)

        with upload_request(None, "", file_url="/private/files/unlisted-notes.bin"):
            with self.assertRaises(frappe.ValidationError):
                upload_file()

        self.assertEqual(frappe.db.count("File", {"file_url": "/private/files/unlisted-notes.bin"}), 0)

    def test_two_people_uploading_the_same_name_in_chunks_each_get_their_own_file(self):
        def send(user: str, half: bytes, chunk_index: int):
            chunk = {"chunk_index": str(chunk_index), "chunk_byte_offset": str(4 * chunk_index)}
            with (
                self.set_user(user),
                upload_request(half, "plan.txt", total_chunk_count="2", total_file_size="8", **chunk),
            ):
                return upload_file()

        send(UPLOADER, b"mine", 0)
        send(OTHER, b"them", 0)

        self.assertEqual(send(UPLOADER, b"MINE", 1).get_content(), b"mineMINE")
        self.assertEqual(send(OTHER, b"THEM", 1).get_content(), b"themTHEM")

    def test_a_file_sent_whole_leaves_a_same_named_upload_in_chunks_alone(self):
        def send(half: bytes, chunk_index: int):
            chunk = {"chunk_index": str(chunk_index), "chunk_byte_offset": str(4 * chunk_index)}
            with upload_request(half, "plan.txt", total_chunk_count="2", total_file_size="8", **chunk):
                return upload_file()

        send(b"mine", 0)
        with upload_request(b"whole", "plan.txt"):
            self.assertEqual(upload_file().get_content(), b"whole")

        self.assertEqual(send(b"MINE", 1).get_content(), b"mineMINE")

    def test_someone_without_desk_access_cannot_upload_a_web_page(self):
        visitor = frappe.get_doc(
            doctype="User",
            email=f"no-desk-{frappe.generate_hash(length=6)}@example.com",
            first_name="No Desk",
            user_type="Website User",
            send_welcome_email=0,
        ).insert(ignore_permissions=True)

        with self.set_user(visitor.name):
            with upload_request(b"<script></script>", "page.html"):
                self.assertRaises(frappe.ValidationError, upload_file)
            with upload_request(b"hello", "note.txt"):
                self.assertEqual(upload_file().file_name, "note.txt")
