import uuid

import frappe
from frappe.tests import IntegrationTestCase
from werkzeug.datastructures import Headers
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

import suite.drive._core as drive_core
from suite import drive
from suite.tests.utils import ensure_user
from suite.www import suite as www

OWNER = "link-preview-owner@example.com"
SITE = "http://suite.example.com"
TITLE = '<script>alert("x")</script> Q3 & plan'
ESCAPED_TITLE = "&lt;script&gt;alert(&#34;x&#34;)&lt;/script&gt; Q3 &amp; plan"
APPS = (
    ("Writer Document", "/assets/suite/writer/images/writer.png", "Document in Writer"),
    ("Sheet", "/assets/suite/sheets/images/sheets.png", "Spreadsheet in Sheets"),
    ("Presentation", "/assets/suite/slides/images/slides.png", "Presentation in Slides"),
)


class SuiteLinkPreviews(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(OWNER)

    def setUp(self):
        super().setUp()
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        root = drive.ensure_personal_root(OWNER)
        self.parent = frappe.db.get_value("Drive Root", root, "node")

    def document(self, content_doctype: str, *, published: bool) -> tuple[str, str]:
        """Create a document titled with markup and answer its node and the title as HTML escapes it."""
        frappe.set_user(OWNER)
        suffix = uuid.uuid4().hex[:8]
        node = drive.create_document(self.parent, f"{TITLE} {suffix}", content_doctype=content_doctype)
        if published:
            owner = drive_core.principals.Principals(OWNER, (OWNER, "$GENERAL"), ("$PUBLIC",))
            drive_core.access.grant(node, "$PUBLIC", drive.READ, owner)
        return node, f"{ESCAPED_TITLE} {suffix}"

    def head(self, path: str, *, user: str) -> str:
        frappe.set_user(user)
        frappe.local.request = Request(EnvironBuilder(path=path, base_url=SITE).get_environ())
        frappe.local.response_headers = Headers()
        try:
            context = www.get_context(frappe._dict())
        finally:
            frappe.local.request = None
        return frappe.render_template("suite/templates/includes/link_preview.html", context)

    def test_a_published_document_link_shows_its_own_escaped_title_and_app_icon(self):
        for content_doctype, icon, description in APPS:
            with self.subTest(content_doctype=content_doctype):
                node, title = self.document(content_doctype, published=True)

                head = self.head(f"/d/{node}/q3-plan", user="Guest")

                self.assertIn(f"<title>{title}</title>", head)
                self.assertIn(f'<meta property="og:title" content="{title}" />', head)
                self.assertIn(f'<meta name="twitter:title" content="{title}" />', head)
                self.assertIn(f'<meta property="og:description" content="{description}" />', head)
                self.assertIn(f'<meta property="og:image" content="{SITE}{icon}" />', head)
                self.assertIn('<meta property="og:site_name" content="Frappe Suite" />', head)
                self.assertIn('<meta name="twitter:card" content="summary" />', head)
                self.assertNotIn("<script>", head)

    def test_a_signed_in_reader_sees_the_title_of_a_private_document_they_can_read(self):
        node, title = self.document("Writer Document", published=False)

        head = self.head(f"/d/{node}", user=OWNER)

        self.assertIn(f"<title>{title}</title>", head)

    def test_a_private_missing_or_non_document_link_looks_like_the_suite_home(self):
        generic = self.head("/home", user="Guest")
        self.assertIn("<title>Frappe Suite</title>", generic)
        self.assertIn(f'<meta property="og:image" content="{SITE}/assets/suite/images/suite.png" />', generic)

        for content_doctype, _icon, _description in APPS:
            with self.subTest(content_doctype=content_doctype):
                node, _title = self.document(content_doctype, published=False)
                head = self.head(f"/d/{node}/q3-plan", user="Guest")
                self.assertEqual(head, generic)
                self.assertNotIn("Q3", head)

        for path in ("/d/does-not-exist", "/d/", "/drive/recent", "/writer"):
            with self.subTest(path=path):
                self.assertEqual(self.head(path, user="Guest"), generic)
