import base64
import contextlib
import gzip
import unittest
import zlib
from unittest.mock import patch

import frappe
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite.content import live
from suite.content.http import routes
from suite.content.log import Refusal


@contextlib.contextmanager
def _request(data: bytes, headers: dict[str, str]):
    environ = EnvironBuilder(method="POST", data=data, headers=headers).get_environ()
    frappe.local.request = Request(environ)
    try:
        yield
    finally:
        frappe.local.request = None


class TestWireCompression(unittest.TestCase):
    def test_request_bytes_gzip_round_trip_and_bounds(self):
        payload = b"hello collaborative wire " * 40
        compressed = gzip.compress(payload)
        with _request(compressed, {"Content-Encoding": "gzip"}):
            self.assertEqual(routes.request_bytes(len(payload)), payload)
            with self.assertRaises(Refusal) as over:
                routes.request_bytes(len(payload) - 1)
            self.assertEqual((over.exception.status, over.exception.body["collab"]), (413, "too_large"))

    def test_request_bytes_rejects_malformed_gzip_and_unknown_encoding(self):
        valid = gzip.compress(b"valid payload " * 30)
        for bad in (b"not-gzip", valid[: len(valid) // 2], valid[:-8], valid + b"trailing"):
            with _request(bad, {"Content-Encoding": "gzip"}), self.assertRaises(Refusal) as bad_err:
                routes.request_bytes(4096)
            self.assertEqual((bad_err.exception.status, bad_err.exception.body["collab"]), (400, "malformed"))

        with _request(b"raw", {"Content-Encoding": "br"}), self.assertRaises(Refusal) as enc_err:
            routes.request_bytes(4096)
        self.assertEqual(
            (enc_err.exception.status, enc_err.exception.body["collab"]), (415, "unsupported_encoding")
        )

    def test_binary_response_honors_accept_encoding_and_vary(self):
        body = b"frame-payload-" * 80
        with _request(b"", {"Accept-Encoding": "br, gzip;q=0.8"}):
            response = routes.binary_response(body)
            self.assertEqual(
                (response.headers.get("Content-Encoding"), response.headers.get("Vary")),
                ("gzip", "Accept-Encoding"),
            )
            self.assertEqual(gzip.decompress(response.get_data()), body)

        for accept, data in (("gzip;q=0", body), ("gzip", b"tiny")):
            with _request(b"", {"Accept-Encoding": accept}):
                response = routes.binary_response(data)
                self.assertIsNone(response.headers.get("Content-Encoding"))
                self.assertEqual(response.headers.get("Vary"), "Accept-Encoding")
                self.assertEqual(response.get_data(), data)

    def test_publish_row_selects_deflate_raw_inline_or_pull(self):
        sent: list[dict] = []
        with patch.object(live, "publish", side_effect=lambda *args: sent.append(args[4])):
            compressible = b"repeated collaborative text " * 40
            live.publish_row("writer", "d1", "lin", 1, 1, compressible)
            live.publish_row("writer", "d1", "lin", 2, 1, b"small")
            live.publish_row("writer", "d1", "lin", 3, 1, b"x" * (live.RAW_INLINE_MAX + 1))

        inflated = zlib.decompressobj(-zlib.MAX_WBITS).decompress(base64.b64decode(sent[0]["z"]))
        self.assertEqual(inflated, compressible)
        self.assertEqual(base64.b64decode(sent[1]["u"]), b"small")
        self.assertIsNone(sent[2]["u"])
