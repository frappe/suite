"""`suite.writer.api.embed`: pictures in a document, as media nodes below it.

`add` decides nothing itself: it names the document as the upload destination
and `drive.store_file` runs the UPLOAD check on it. `get` streams a media
node's bytes after Drive's READ check on it. These cases pin both halves and
the refusals around them.
"""

from contextlib import contextmanager
from io import BytesIO

import frappe
from frappe.handler import execute_cmd
from frappe.tests import IntegrationTestCase
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite import drive
from suite.drive._core.access import grant
from suite.drive._core.errors import DriveForbidden, DriveNotFound
from suite.drive._core.nodes import create_folder, purge, update
from suite.drive._core.principals import Principals
from suite.drive._core.roots import personal_root_for, provision_personal_root
from suite.drive.tests.fixtures import storage_v2
from suite.tests.utils import ensure_user
from suite.writer.api import embed

OWNER = "writer-embed-owner@example.com"
OTHER = "writer-embed-other@example.com"

PNG = (
    b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01\x08\x06"
    b"\x00\x00\x00\x1f\x15\xc4\x89\x00\x00\x00\nIDATx\x9cc\x00\x01\x00\x00\x05\x00"
    b"\x01\r\n-\xb4\x00\x00\x00\x00IEND\xaeB`\x82"
)


def _admin() -> Principals:
    return Principals("Administrator", ("Administrator",), (), is_admin=True, is_system=True)


@contextmanager
def upload_request(content: bytes, filename: str):
    builder = EnvironBuilder(
        path="/api/method/suite.writer.api.embed.add",
        method="POST",
        data={"file": (BytesIO(content), filename)},
    )
    frappe.local.request = Request(builder.get_environ())
    values = {
        "uuid": frappe.generate_hash(12),
        "chunk_index": "",
        "total_chunk_count": "",
        "chunk_byte_offset": "",
    }
    frappe.form_dict.update(values)
    try:
        yield
    finally:
        for key in values:
            frappe.form_dict.pop(key, None)
        del frappe.local.request


class TestWriterEmbed(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(OWNER)
        ensure_user(OTHER)
        frappe.db.commit()

    def setUp(self):
        super().setUp()
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        root = drive.personal_root_for(OWNER) or drive.ensure_personal_root(OWNER)
        node = drive.create_document(
            root, f"Embeds {frappe.generate_hash(6)}", content_doctype="Writer Document"
        )
        self.document = frappe._dict(name=node)
        self.addCleanup(self._purge, self.document.name)

    @staticmethod
    def _purge(node: str):
        frappe.set_user("Administrator")
        if not frappe.db.exists("Drive Node", node):
            return
        update(_admin(), node, state="Trashed")
        purge(_admin(), node)
        frappe.db.commit()

    def add(self, document: str, content: bytes = PNG, filename: str = "shot.png"):
        with storage_v2(), upload_request(content, filename):
            return embed.add(document)

    def test_a_picture_added_to_a_linked_document_becomes_a_node_below_it(self):
        """§9.4: an embed is a media node under the document it is in. The
        answer is still the legacy `embed.get?id=` URL the editor writes into
        the body, so the frontend contract is unchanged."""
        answer = self.add(self.document.name)

        node = answer["file_url"].rsplit("=", 1)[1]
        row = frappe.db.get_value("Drive Node", node, ("parent_node", "kind", "title"), as_dict=True)
        self.assertEqual(row.parent_node, self.document.name)
        self.assertEqual(row.kind, "file")
        self.assertTrue(row.title.startswith(f"{self.document.name} embed -"))
        self.assertEqual(answer["file_url"], f"/api/method/suite.writer.api.embed.get?id={node}")

    def test_a_picture_the_owner_uploaded_first_is_added_by_its_file_name(self):
        with storage_v2():
            picture = frappe.get_doc(
                {"doctype": "File", "file_name": "shot.png", "content": PNG, "is_private": 1}
            ).insert()
            notes = frappe.get_doc(
                {"doctype": "File", "file_name": "notes.html", "content": b"<p>hi</p>", "is_private": 1}
            ).insert()
            answer = embed.add(self.document.name, file=picture.name)
            with self.assertRaises(frappe.ValidationError):
                embed.add(self.document.name, file=notes.name)

        _url, node = answer["file_url"].rsplit("=", 1)
        stored, _mime = drive.read_file(node)
        self.assertEqual(self._children(self.document.name), [node])
        self.assertEqual(stored.read(), PNG)
        self.assertFalse(frappe.db.exists("File", picture.name))
        self.assertTrue(frappe.db.exists("File", notes.name))

    def test_a_stranger_cannot_add_a_picture_and_is_not_told_the_document_exists(self):
        """The gate is `store_file`'s UPLOAD check on the document node. §5.4
        hides a node below Read, so a stranger gets `DriveNotFound`."""
        frappe.set_user(OTHER)
        with self.assertRaises(DriveNotFound):
            self.add(self.document.name)

        self.assertEqual(self._children(self.document.name), [])

    def test_a_reader_cannot_add_a_picture(self):
        """A Read grant is not UPLOAD, and a reader is told so rather than
        hidden from."""
        grant(self.document.name, OTHER, drive.READ, _admin())
        frappe.db.commit()

        frappe.set_user(OTHER)
        with self.assertRaises(DriveForbidden):
            self.add(self.document.name)

        frappe.set_user("Administrator")
        self.assertEqual(self._children(self.document.name), [])

    def test_an_id_neither_store_holds_is_refused_before_the_upload(self):
        """`add` names its own destination, so an id that is not a document
        must not reach `store_file` — it would place the picture wherever the
        caller pointed."""
        with self.assertRaises(frappe.DoesNotExistError):
            self.add("no-such-document")

    def test_a_folder_of_somebody_elses_cannot_be_named_as_the_document(self):
        """A `Drive Node` that is not a Writer document is not a document id.
        The refusal is by name, before any byte is written."""
        frappe.set_user("Administrator")
        root = personal_root_for(OTHER) or provision_personal_root(OTHER)
        theirs = create_folder(_admin(), root, f"Theirs {frappe.generate_hash(6)}")
        self.addCleanup(self._purge, theirs)
        frappe.db.commit()

        frappe.set_user(OWNER)
        with self.assertRaises(frappe.DoesNotExistError):
            self.add(theirs)

        self.assertEqual(self._children(theirs), [])

    def test_only_pictures_and_videos_are_embedded_or_shown_inline(self):
        """A document body is read on the site's own origin, so a file the
        browser would run as a page must neither be accepted as an embed nor
        be shown inline when one is already stored below the document, as an
        older upload or Drive's own transfer can leave it."""
        for filename, content in (
            ("notes.html", b"<html><body>notes</body></html>"),
            ("drawing.svg", b'<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
            ("drawing.png", b'<svg xmlns="http://www.w3.org/2000/svg"></svg>'),
        ):
            with self.subTest(filename), self.assertRaises(frappe.ValidationError):
                self.add(self.document.name, content, filename)
        self.assertEqual(self._children(self.document.name), [])

        picture = self.add(self.document.name)["file_url"].rsplit("=", 1)[1]
        shown = self.get(picture)
        self.assertTrue(shown.mimetype.startswith("image/"), shown.mimetype)
        self.assertFalse(shown.headers.get("Content-Disposition", "").startswith("attachment"))
        self.assertEqual(shown.headers["X-Content-Type-Options"], "nosniff")

        with storage_v2():
            untyped = drive.store_file(
                self.document.name, f"{self.document.name} embed -photo.png", BytesIO(b"picture bytes")
            )
        self.assertEqual(frappe.db.get_value("Drive Node", untyped, "mime"), "application/octet-stream")
        older = self.get(untyped)
        self.assertTrue(older.mimetype.startswith("image/"), older.mimetype)
        self.assertFalse(older.headers.get("Content-Disposition", "").startswith("attachment"))

        with storage_v2():
            page = drive.store_file(
                self.document.name,
                f"{self.document.name} embed -notes.html",
                BytesIO(b"<html><body>notes</body></html>"),
            )
        served = self.get(page)
        self.assertTrue(served.headers["Content-Disposition"].startswith("attachment"))
        self.assertEqual(served.headers["X-Content-Type-Options"], "nosniff")

    def test_the_owner_reads_the_picture_back(self):
        """The bytes come back under the picture's own type, which is what an
        `<img src>` needs."""
        node = self.add(self.document.name)["file_url"].rsplit("=", 1)[1]

        response = self.get(node)

        self.assertTrue(response.mimetype.startswith("image/"), response.mimetype)
        self.assertEqual(b"".join(response.response), PNG)

    def test_a_stranger_is_refused_the_picture(self):
        node = self.add(self.document.name)["file_url"].rsplit("=", 1)[1]
        frappe.db.commit()

        frappe.set_user(OTHER)
        with self.assertRaises(DriveNotFound):
            self.get(node)

    def test_a_reader_of_the_document_reads_its_pictures(self):
        """An embed inherits the document's grants, because it hangs under it."""
        node = self.add(self.document.name)["file_url"].rsplit("=", 1)[1]
        grant(self.document.name, OTHER, drive.READ, _admin())
        frappe.db.commit()

        frappe.set_user(OTHER)
        response = self.get(node)

        self.assertEqual(b"".join(response.response), PNG)

    def test_a_node_that_is_not_below_a_writer_document_is_not_an_embed(self):
        """The endpoint is guest-reachable, so it must not become a general
        byte reader for any node id a caller can name."""
        frappe.set_user("Administrator")
        root = personal_root_for(OWNER) or provision_personal_root(OWNER)
        folder = create_folder(_admin(), root, f"Loose {frappe.generate_hash(6)}")
        self.addCleanup(self._purge, folder)
        deck = drive.create_document(
            folder, f"Deck {frappe.generate_hash(6)}", content_doctype="Presentation"
        )
        frappe.db.commit()

        frappe.set_user(OWNER)
        with self.assertRaises(ValueError):
            self.get(deck)

    def test_an_old_writer_image_url_still_reads_the_picture(self):
        _, node = self.add(self.document.name)["file_url"].rsplit("=", 1)

        response = self.dispatch("writer.api.embed.get", node)

        self.assertEqual(b"".join(response.response), PNG)

    def test_an_old_writer_image_url_refuses_a_stranger(self):
        _, node = self.add(self.document.name)["file_url"].rsplit("=", 1)
        frappe.db.commit()

        frappe.set_user(OTHER)
        with self.assertRaises(DriveNotFound):
            self.dispatch("writer.api.embed.get", node)

    def test_an_image_url_without_an_id_is_a_bad_request(self):
        for cmd in ("suite.writer.api.embed.get", "writer.api.embed.get"):
            with self.subTest(cmd), self.assertRaises(frappe.ValidationError) as refused:
                self.dispatch(cmd, None)
            self.assertEqual(refused.exception.http_status_code, 400)

    @staticmethod
    def get(node: str):
        """Call `get` the way a browser's `<img src>` does: one GET request."""
        frappe.local.request = Request(
            EnvironBuilder(path="/api/method/suite.writer.api.embed.get", method="GET").get_environ()
        )
        try:
            return embed.get(node)
        finally:
            del frappe.local.request

    @staticmethod
    def dispatch(cmd: str, node: str | None):
        frappe.local.request = Request(EnvironBuilder(path=f"/api/method/{cmd}", method="GET").get_environ())
        if node is not None:
            frappe.form_dict.update({"id": node})
        try:
            return execute_cmd(cmd)
        finally:
            frappe.form_dict.pop("id", None)
            del frappe.local.request

    def _children(self, node: str) -> list[str]:
        return frappe.get_all("Drive Node", filters={"parent_node": node, "state": "Active"}, pluck="name")
