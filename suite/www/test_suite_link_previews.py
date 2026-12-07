import uuid
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client
from werkzeug.datastructures import Headers
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite import drive
from suite.tests.utils import ensure_user, session_for
from suite.www import suite as www

OWNER = "link-preview-owner@example.com"
SITE = "http://suite.example.com"
DRIVE = "/api/suite/drive"
TITLE = '<script>alert("x")</script> Q3 & plan'
ESCAPED_TITLE = "&lt;script&gt;alert(&#34;x&#34;)&lt;/script&gt; Q3 &amp; plan"
APPS = (
    ("Writer Document", "/assets/suite/writer/images/writer.png", "Document in Writer"),
    ("Sheet", "/assets/suite/sheets/images/sheets.png", "Spreadsheet in Sheets"),
    ("Presentation", "/assets/suite/slides/images/slides.png", "Presentation in Slides"),
    ("Drawing", "/assets/suite/draw/images/draw.png", "Drawing in Draw"),
)


class SuiteLinkPreviews(IntegrationTestCase):
    CLIENT = get_test_client(use_cookies=False)

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(OWNER)
        drive.ensure_personal_root(OWNER)
        frappe.db.commit()
        cls.owner_sid = session_for(OWNER)

    def setUp(self):
        super().setUp()
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        root = drive.ensure_personal_root(OWNER)
        self.parent = frappe.db.get_value("Drive Root", root, "node")

    def document(self, content_doctype: str, *, published: bool) -> tuple[str, str]:
        """Create a document titled with markup and answer its node and the title as HTML escapes it.

        Publishing goes through Drive's HTTP route, which commits, so every
        document is rolled back or deleted through Drive when the test ends.
        """
        frappe.set_user(OWNER)
        suffix = uuid.uuid4().hex[:8]
        node = drive.create_document(self.parent, f"{TITLE} {suffix}", content_doctype=content_doctype)
        self.addCleanup(self._drop, node)
        if published:
            self._drive("PUT", f"nodes/{node}/grants/$PUBLIC", {"role": drive.READ})
        return node, f"{ESCAPED_TITLE} {suffix}"

    def _drive(self, method: str, path: str, body: dict | None = None) -> None:
        """Send one Drive request as the owner, then read what it committed."""
        frappe.db.commit()
        kwargs = {"method": method, "headers": {"Cookie": f"sid={self.owner_sid}"}}
        if body is not None:
            kwargs["json"] = body
        response = make_request(target=self.CLIENT.open, args=(f"{DRIVE}/{path}",), kwargs=kwargs)
        frappe.db.rollback()
        self.assertLess(response.status_code, 300, response.get_data(as_text=True))

    def _drop(self, node: str):
        frappe.set_user("Administrator")
        frappe.db.rollback()
        if not frappe.db.exists("Drive Node", node):
            return
        if frappe.db.get_value("Drive Node", node, "state") != "Trashed":
            self._drive("PATCH", f"nodes/{node}", {"state": "Trashed"})
        self._drive("DELETE", f"nodes/{node}")

    def head(self, path: str, *, user: str) -> str:
        """Render the page head for `path` as `user` sees it on `SITE`, leaving the test's writes uncommitted."""
        frappe.set_user(user)
        frappe.local.request = Request(EnvironBuilder(path=path, base_url=SITE).get_environ())
        frappe.local.response_headers = Headers()
        site = {"host_name": SITE, "hostname": None, "http_port": None, "webserver_port": None}
        try:
            with patch.dict(frappe.local.conf, site), patch.object(frappe.local.db, "commit"):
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
