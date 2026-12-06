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

EMBEDDING_SITES = (
    "https://gameplan.frappe.cloud https://frappecloud.com https://frappe.io https://cloud.frappe.io 'self'"
)

DRIVE_BLOB = "drive0blob"
OTHER_BLOB = "other0blob"


class DriveFiles:
    """The one read the hook makes: which blobs Drive nodes hold."""

    def __init__(self, *blobs: str):
        self.blobs = blobs

    def exists(self, doctype: str, filters: dict) -> bool:
        return doctype == "Drive Node" and filters.get("blob") in self.blobs


def setUpModule():
    if not getattr(frappe.local, "initialised", False):
        frappe.init(site="")


def directives(policy: str) -> dict[str, str]:
    return dict(part.strip().split(" ", 1) for part in policy.split(";"))


class TestSecurityHeaders(UnitTestCase):
    def setUp(self):
        self.addCleanup(setattr, frappe.local, "response_headers", frappe.local.response_headers)
        self.pending = Headers()
        frappe.local.response_headers = self.pending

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

    def test_drive_pages_documents_and_drive_answers_may_be_framed_by_the_frappe_sites(self):
        for path in (
            "/drive",
            "/drive/f/n1",
            "/d/n1",
            "/drive/l/token",
            "/api/suite/drive/nodes/n1",
            "/api/method/suite.api.ping",
        ):
            with self.subTest(path=path):
                headers = self.answer(path).headers

                self.assertEqual(headers["Content-Security-Policy"], f"frame-ancestors {EMBEDDING_SITES}")
                self.assertNotIn("X-Frame-Options", headers)
                reported = directives(headers["Content-Security-Policy-Report-Only"])
                self.assertEqual(reported["frame-ancestors"], EMBEDDING_SITES)
                self.assertEqual(headers["X-Content-Type-Options"], "nosniff")

    def file(self, blob: str, mimetype: str, disposition: str) -> Response:
        body = Response(b"%PDF-1.4", mimetype=mimetype, headers={"Content-Disposition": disposition})
        with patch.object(frappe.local, "db", DriveFiles(DRIVE_BLOB), create=True):
            return self.answer(f"/private/files/{blob}/brief.pdf", body, query_string="e=1&s=signature")

    def test_a_drive_pdf_shown_in_place_may_be_framed_by_the_frappe_sites(self):
        headers = self.file(DRIVE_BLOB, "application/pdf", 'inline; filename="brief.pdf"').headers

        self.assertEqual(headers["Content-Security-Policy"], f"frame-ancestors {EMBEDDING_SITES}")
        self.assertNotIn("X-Frame-Options", headers)
        self.assertEqual(headers["X-Content-Type-Options"], "nosniff")

    def test_every_other_private_file_may_be_framed_by_the_site_alone(self):
        cases = (
            ("a private PDF no Drive file holds", OTHER_BLOB, "application/pdf", "inline"),
            ("a Drive PDF saved as a download", DRIVE_BLOB, "application/pdf", "attachment"),
            ("a Drive file of another type", DRIVE_BLOB, "image/svg+xml", "inline"),
        )
        for case, blob, mimetype, disposition in cases:
            with self.subTest(case):
                self.pending.clear()

                headers = self.file(blob, mimetype, f'{disposition}; filename="brief.pdf"').headers

                self.assertEqual(headers["Content-Security-Policy"], "frame-ancestors 'self'")
                self.assertEqual(headers["X-Frame-Options"], "SAMEORIGIN")

    def test_a_path_that_only_shares_a_prefix_with_drive_is_not_embeddable(self):
        for path in ("/drivers", "/docs", "/api/suite/drive-legacy"):
            with self.subTest(path=path):
                headers = self.answer(path).headers

                self.assertEqual(headers["Content-Security-Policy"], "frame-ancestors 'self'")
                self.assertEqual(headers["X-Frame-Options"], "SAMEORIGIN")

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


class TestSecurityHeadersOnTheWire(IntegrationTestCase):
    def test_an_api_answer_leaves_frappe_with_the_site_headers(self):
        response = make_request(target=get_test_client().get, args=("/api/method/ping",), kwargs={})

        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["X-Content-Type-Options"], "nosniff")
        self.assertEqual(response.headers["Referrer-Policy"], "strict-origin-when-cross-origin")
        self.assertEqual(response.headers["Content-Security-Policy"], f"frame-ancestors {EMBEDDING_SITES}")
        self.assertIn("Content-Security-Policy-Report-Only", response.headers)
