import json
import unittest
from unittest.mock import patch

import frappe

from suite.writer import drive as writer


class TestWriterVersionEnvelope(unittest.TestCase):
    def test_a_version_envelope_round_trips_the_body_html_and_mode(self):
        payload = {
            "schema": writer.VERSION_SCHEMA,
            "content": "encoded body",
            "html": "<p>x</p>",
            "collab": 0,
        }
        read = writer._version_payload(json.dumps(payload).encode("utf-8"))
        self.assertEqual(
            read,
            {"content": payload["content"], "html": payload["html"], "collab": 0},
        )

    def test_a_legacy_html_snapshot_becomes_an_exact_non_collaborative_body(self):
        for html in ("<p>an old snapshot π</p>", "[]", "null", "123", "", "<p>x</p>"):
            with self.subTest(html=html):
                self.assertEqual(
                    writer._version_payload(html.encode("utf-8")),
                    {"content": writer.EMPTY_BODY, "html": html, "collab": 0},
                )

    def test_an_old_envelope_defaults_to_collaborative(self):
        payload = {"schema": writer.VERSION_SCHEMA, "content": "encoded body", "html": "<p>x</p>"}
        self.assertEqual(writer._version_payload(json.dumps(payload).encode())["collab"], 1)

    def test_an_envelope_of_another_schema_or_invalid_known_shape_is_refused(self):
        def throw(message, exc):
            raise exc(message)

        self.enterContext(patch.object(writer, "_", side_effect=lambda message: message))
        self.enterContext(patch.object(frappe, "throw", side_effect=throw))

        for raw in (
            json.dumps({"schema": "writer-document/2", "content": "a", "html": ""}).encode(),
            json.dumps({"schema": writer.VERSION_SCHEMA, "content": "", "html": ""}).encode(),
            json.dumps({"schema": writer.VERSION_SCHEMA, "content": "a", "html": None}).encode(),
            json.dumps({"schema": writer.VERSION_SCHEMA, "content": "a", "html": "", "collab": "1"}).encode(),
            b"{}",
            b'{"shema": "writer-document/1", "content": "a", "html": ""}',
            b'{"content": "a", "html": "<p>x</p>"}',
            b"\xff",
        ):
            with self.subTest(raw=raw), self.assertRaises(frappe.ValidationError):
                writer._version_payload(raw)


if __name__ == "__main__":
    unittest.main()
