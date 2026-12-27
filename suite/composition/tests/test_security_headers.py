from collections.abc import Iterator
from contextlib import contextmanager
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase, UnitTestCase
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client
from werkzeug.datastructures import Headers
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request, Response

from suite.composition import http
from suite.composition.security_headers import apply_security_headers

PORTAL = "https://portal.example.test"
DOCS = "https://docs.example.test"
EMBEDDING_SITES = f"{PORTAL} {DOCS} 'self'"
EMBEDDABLE_PATHS = (
    "/drive",
    "/drive/f/n1",
    "/d/n1",
    "/drive/l/token",
    "/api/suite/drive/nodes/n1",
    "/api/method/suite.api.ping",
)

DRIVE_BLOB = "drive0blob"
OTHER_BLOB = "other0blob"


_MISSING = object()


class UnreachableDatabase:
    def exists(self, doctype: str, filters: dict) -> bool:
        raise ConnectionError("database unreachable")


@contextmanager
def bind_local(name: str, value: object) -> Iterator[None]:
    """Bind `frappe.local.<name>` for one block and restore the binding it replaced.

    `unittest.mock.patch.object` cannot do this: `frappe.local` keeps its
    attributes outside `__dict__`, so patch thinks they are new and deletes
    them on exit.
    """
    previous = getattr(frappe.local, name, _MISSING)
    setattr(frappe.local, name, value)
    try:
        yield
    finally:
        if previous is _MISSING:
            delattr(frappe.local, name)
        else:
            setattr(frappe.local, name, previous)


class DriveFiles:
    """The one read the hook makes: which blobs Drive nodes hold."""

    def __init__(self, *blobs: str):
        self.blobs = blobs
        self.lookups: list[str] = []

    def exists(self, doctype: str, filters: dict) -> bool:
        self.lookups.append(filters.get("blob"))
        return doctype == "Drive Node" and filters.get("blob") in self.blobs


def setUpModule():
    if not getattr(frappe.local, "initialised", False):
        frappe.init(site="")


def directives(policy: str) -> dict[str, str]:
    return dict(part.strip().split(" ", 1) for part in policy.split(";"))


class TestSecurityHeaders(UnitTestCase):
    def setUp(self):
        self.pending = Headers()
        self.enterContext(bind_local("response_headers", self.pending))
        self.enterContext(patch.dict(frappe.conf))
        frappe.conf.pop("embed_frame_ancestors", None)

    def embed(self, configured: object = (PORTAL, DOCS)) -> None:
        frappe.conf["embed_frame_ancestors"] = (
            list(configured) if isinstance(configured, tuple) else configured
        )

    def assertSiteOnly(self, headers: Headers) -> None:
        self.assertEqual(headers["Content-Security-Policy"], "frame-ancestors 'self'")
        self.assertEqual(headers["X-Frame-Options"], "SAMEORIGIN")

    def answer(self, path: str, response: Response | None = None, **environ) -> Response:
        request = Request(EnvironBuilder(path=path, **environ).get_environ())
        if path.startswith(http.PREFIX):
            request.environ[http.ORIGINAL_PATH] = path
            request.path = "/api/v2/method/suite.api.routes.handler"
        response = response or Response("<html></html>", mimetype="text/html")
        apply_security_headers(request=request, response=response)
        response.headers.update(self.pending)
        return response

    def test_app_pages_and_api_answers_may_be_framed_by_the_site_alone(self):
        for path in (
            "/mail/inbox",
            "/home",
            "/api/v2/method/frappe.auth.get_logged_user",
            "/api/suite/account",
        ):
            with self.subTest(path=path):
                headers = self.answer(path).headers

                self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
                self.assertEqual(headers["Referrer-Policy"], "strict-origin-when-cross-origin")
                self.assertEqual(headers["Content-Security-Policy"], "frame-ancestors 'self'")
                self.assertEqual(headers["X-Frame-Options"], "SAMEORIGIN")
                reported = directives(headers["Content-Security-Policy-Report-Only"])
                self.assertEqual(reported["frame-ancestors"], "'self'")
                self.assertEqual(reported["object-src"], "'none'")
                self.assertEqual(reported["base-uri"], "'self'")

    def test_by_default_drive_may_be_framed_by_the_site_alone_without_a_database_read(self):
        for path in EMBEDDABLE_PATHS:
            with self.subTest(path=path):
                headers = self.answer(path).headers

                self.assertSiteOnly(headers)
                reported = directives(headers["Content-Security-Policy-Report-Only"])
                self.assertEqual(reported["frame-ancestors"], "'self'")
        drive = DriveFiles(DRIVE_BLOB)

        headers = self.file(DRIVE_BLOB, "application/pdf", {"Content-Disposition": "inline"}, drive).headers

        self.assertSiteOnly(headers)
        self.assertEqual(drive.lookups, [])

    def test_drive_pages_documents_and_drive_answers_may_be_framed_by_the_configured_sites(self):
        self.embed()
        for path in EMBEDDABLE_PATHS:
            with self.subTest(path=path):
                headers = self.answer(path).headers

                self.assertEqual(headers["Content-Security-Policy"], f"frame-ancestors {EMBEDDING_SITES}")
                self.assertNotIn("X-Frame-Options", headers)
                reported = directives(headers["Content-Security-Policy-Report-Only"])
                self.assertEqual(reported["frame-ancestors"], EMBEDDING_SITES)
                self.assertEqual(headers["X-Content-Type-Options"], "nosniff")

    def test_a_config_that_is_not_a_list_of_origins_leaves_drive_to_the_site_alone(self):
        for configured in (
            ("; script-src *",),
            ("*",),
            ("javascript:alert(1)",),
            ("data:",),
            ("'self' https://evil.example.test",),
            ("https://ok.example.test\r\nX-Evil: 1",),
            ("https://ok.example.test, https://evil.example.test",),
            ("https://portal.example.test/drive",),
            ("https://*.example.test",),
            ("",),
            (None, 42),
            PORTAL,
            {"origin": PORTAL},
            None,
        ):
            with self.subTest(configured=configured):
                self.pending.clear()
                self.embed(configured)

                headers = self.answer("/drive").headers

                self.assertSiteOnly(headers)
                reported = directives(headers["Content-Security-Policy-Report-Only"])
                self.assertEqual(reported["frame-ancestors"], "'self'")

    def test_only_the_valid_origins_in_a_mixed_config_may_frame_drive(self):
        self.embed((f"  {PORTAL} ", "*", "; script-src *", DOCS, "http://localhost:8080"))

        headers = self.answer("/drive").headers

        self.assertEqual(
            headers["Content-Security-Policy"],
            f"frame-ancestors {PORTAL} {DOCS} http://localhost:8080 'self'",
        )
        self.assertNotIn("X-Frame-Options", headers)

    def file(
        self, blob: str, mimetype: str, headers: dict[str, str], db: object = DriveFiles(DRIVE_BLOB)
    ) -> Response:
        body = Response(b"%PDF-1.4", headers={"Content-Type": mimetype, **headers})
        with bind_local("db", db):
            return self.answer(f"/private/files/{blob}/brief.pdf", body, query_string="e=1&s=signature")

    def test_a_drive_pdf_shown_in_place_may_be_framed_by_the_configured_sites(self):
        self.embed()
        cases = (
            ("served by Frappe", "application/pdf", {"Content-Disposition": 'inline; filename="brief.pdf"'}),
            ("served by nginx", "application/pdf", {"X-Accel-Redirect": "/protected/brief.pdf"}),
            ("with an uppercase type", "APPLICATION/PDF", {"Content-Disposition": "INLINE"}),
        )
        for case, mimetype, own in cases:
            with self.subTest(case):
                self.pending.clear()

                headers = self.file(DRIVE_BLOB, mimetype, own).headers

                self.assertEqual(headers["Content-Security-Policy"], f"frame-ancestors {EMBEDDING_SITES}")
                self.assertNotIn("X-Frame-Options", headers)
                self.assertEqual(headers["X-Content-Type-Options"], "nosniff")

    def test_a_drive_pdf_whose_lookup_fails_still_gets_the_site_headers(self):
        self.embed()
        inline = {"Content-Disposition": "inline"}

        headers = self.file(DRIVE_BLOB, "application/pdf", inline, UnreachableDatabase()).headers

        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(headers["Referrer-Policy"], "strict-origin-when-cross-origin")
        self.assertSiteOnly(headers)

    def test_every_other_private_file_may_be_framed_by_the_site_alone(self):
        self.embed()
        pdf = "application/pdf"
        inline = {"Content-Disposition": "inline"}
        attachment = {"Content-Disposition": "attachment"}
        accel = {"X-Accel-Redirect": "/protected/brief.pdf"}
        cases = (
            ("a private PDF no Drive file holds", OTHER_BLOB, pdf, inline),
            ("a Drive PDF saved as a download", DRIVE_BLOB, pdf, attachment),
            ("a Drive PDF nginx serves as a download", DRIVE_BLOB, pdf, {**accel, **attachment}),
            ("a Drive PDF with no disposition", DRIVE_BLOB, pdf, {}),
            ("a Drive file of another type", DRIVE_BLOB, "image/svg+xml", inline),
        )
        for case, blob, mimetype, own in cases:
            with self.subTest(case):
                self.pending.clear()

                headers = self.file(blob, mimetype, own).headers

                self.assertSiteOnly(headers)

    def test_a_path_that_only_shares_a_prefix_with_drive_is_not_embeddable(self):
        self.embed()
        for path in ("/drivers", "/docs", "/api/suite/drive-legacy", "/mail/inbox"):
            with self.subTest(path=path):
                headers = self.answer(path).headers

                self.assertSiteOnly(headers)

    def test_a_sandboxed_download_keeps_its_own_policy_and_gets_no_report_only_policy(self):
        for policy in ("sandbox", "default-src 'none'; sandbox"):
            for path in ("/dav/files/report.html", "/api/suite/drive/nodes/n1"):
                with self.subTest(policy=policy, path=path):
                    download = Response(b"<script>", headers={"Content-Security-Policy": policy})

                    headers = self.answer(path, download).headers

                    self.assertEqual(headers.getlist("Content-Security-Policy"), [policy])
                    self.assertNotIn("Content-Security-Policy-Report-Only", headers)
                    self.assertEqual(headers["X-Content-Type-Options"], "nosniff")

    def test_headers_an_endpoint_set_are_kept_wherever_it_set_them(self):
        own = {
            "X-Frame-Options": "DENY",
            "Referrer-Policy": "no-referrer",
            "Content-Security-Policy-Report-Only": "default-src 'none'",
        }
        for place in ("response", "frappe.local.response_headers"):
            with self.subTest(place=place):
                self.pending.clear()
                response = Response("{}", mimetype="application/json")
                (response.headers if place == "response" else self.pending).extend(own)

                headers = self.answer("/api/v2/method/frappe.auth.get_logged_user", response).headers

                for name, value in own.items():
                    self.assertEqual(headers.getlist(name), [value])
                self.assertNotIn("Content-Security-Policy", headers)

    def test_desk_pages_get_the_frame_policy_without_the_report_only_policy(self):
        for path in ("/app", "/app/user", "/desk"):
            with self.subTest(path=path):
                headers = self.answer(path).headers

                self.assertEqual(headers["Content-Security-Policy"], "frame-ancestors 'self'")
                self.assertNotIn("Content-Security-Policy-Report-Only", headers)
        self.assertIn("Content-Security-Policy-Report-Only", self.answer("/apps").headers)

    def test_only_an_answer_a_browser_runs_carries_the_report_only_policy(self):
        for mimetype, reported in (
            ("text/html", True),
            ("text/javascript", True),
            ("image/svg+xml", True),
            ("application/json", False),
            ("image/png", False),
            ("application/octet-stream", False),
        ):
            with self.subTest(mimetype=mimetype):
                headers = self.answer("/api/suite/account", Response(b"{}", mimetype=mimetype)).headers

                self.assertEqual("Content-Security-Policy-Report-Only" in headers, reported)
                self.assertEqual(headers["Content-Security-Policy"], "frame-ancestors 'self'")

    def test_the_report_only_policy_allows_what_the_frontend_loads(self):
        reported = directives(
            self.answer("/meet/room", base_url="https://suite.example.test").headers[
                "Content-Security-Policy-Report-Only"
            ]
        )

        self.assertEqual(
            reported["script-src"], "'self' 'unsafe-inline' 'wasm-unsafe-eval' https://cdn.jsdelivr.net"
        )
        self.assertEqual(reported["style-src"], "'self' 'unsafe-inline'")
        self.assertEqual(reported["worker-src"], "'self' blob:")
        self.assertEqual(reported["img-src"], "* data: blob:")
        self.assertEqual(reported["connect-src"], "'self' https: wss:")

    def test_a_plain_http_site_may_also_reach_plain_http_and_websocket_servers(self):
        cases = (
            ({"base_url": "http://suite.localhost:8000"}, "'self' http: https: ws: wss:"),
            (
                {"base_url": "http://suite.localhost:8000", "headers": {"X-Forwarded-Proto": "https"}},
                "'self' https: wss:",
            ),
        )
        for environ, connect in cases:
            with self.subTest(environ=environ):
                headers = self.answer("/home", **environ).headers

                reported = directives(headers["Content-Security-Policy-Report-Only"])
                self.assertEqual(reported["connect-src"], connect)

    def test_oauth_and_frappe_methods_stay_site_only_when_embed_origins_are_configured(self):
        self.embed()
        for path in (
            "/api/method/frappe.integrations.oauth2.authorize",
            "/api/method/login",
            "/api/method/logout",
        ):
            with self.subTest(path=path):
                self.assertSiteOnly(self.answer(path).headers)


class TestSecurityHeadersOnTheWire(IntegrationTestCase):
    def test_an_api_answer_leaves_frappe_with_the_site_headers_and_the_default_frame_policy(self):
        response = make_request(target=get_test_client().get, args=("/api/method/ping",), kwargs={})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(response.headers["Referrer-Policy"], "strict-origin-when-cross-origin")
        self.assertEqual(response.headers["Content-Security-Policy"], "frame-ancestors 'self'")
        self.assertEqual(response.headers["X-Frame-Options"], "SAMEORIGIN")
        self.assertNotIn("Content-Security-Policy-Report-Only", response.headers)
