# Copyright (c) 2026, Asif and Contributors
# See license.txt
"""The whitelisted Sheets API offers no way to write a body but the live room.

Every edit reaches a sheet through the content layer's room
(`suite.sheets.content`), which checks access on each push. The old endpoints
that saved `sheets_data`, wrote the op log, or relayed edits and presence over
realtime are gone, so nothing can write a sheet around that check.
"""

from __future__ import annotations

import unittest
from types import SimpleNamespace

import frappe

from suite.composition.http import Route
from suite.sheets import api
from suite.sheets.http.routes import CONTRACT_ROUTES

OLD_SAVE_PATH = (
    "save_sheet",
    "record_op",
    "broadcast_op",
    "broadcast_cursor",
    "ping_presence",
    "yjs_relay",
)


class OldSavePathIsGone(unittest.TestCase):
    def test_the_api_has_no_old_save_path_endpoint(self):
        for name in OLD_SAVE_PATH:
            with self.subTest(name=name):
                self.assertFalse(hasattr(api, name))

    def test_no_route_writes_a_body_or_reads_the_op_log(self):
        routes: tuple[Route, ...] = CONTRACT_ROUTES
        paths = {route.path for route in routes}
        self.assertNotIn("/api/method/suite.sheets.api.save_sheet", paths)
        self.assertFalse([path for path in paths if "versioning" in path])

    def test_the_old_body_still_opens_read_only_and_a_new_sheet_can_be_made(self):
        self.assertTrue(callable(api.get_sheet))
        self.assertTrue(callable(api.create_sheet))


MUTATING_ENDPOINTS = (
    api.create_sheet,
    api.save_ai_settings,
    api.ai_assist,
)

READ_ONLY_ENDPOINTS = (
    api.get_sheet,
    api.get_conversion,
    api.get_ai_settings,
)


def _name(endpoint) -> str:
    return f"{endpoint.__module__}.{endpoint.__qualname__}"


class MutatingSheetsEndpointsAcceptPostOnly(unittest.TestCase):
    def test_every_mutating_endpoint_allows_only_post(self):
        for endpoint in MUTATING_ENDPOINTS:
            with self.subTest(endpoint=_name(endpoint)):
                allowed = frappe.allowed_http_methods_for_whitelisted_func.get(endpoint) or ()
                self.assertEqual(tuple(allowed), ("POST",))

    def test_every_mutating_endpoint_refuses_get_and_accepts_post(self):
        from frappe.handler import is_valid_http_method

        missing = object()
        previous = getattr(frappe.local, "request", missing)
        try:
            for method, refused in (("GET", True), ("POST", False)):
                frappe.local.request = SimpleNamespace(method=method)
                for endpoint in MUTATING_ENDPOINTS:
                    with self.subTest(endpoint=_name(endpoint), method=method):
                        if refused:
                            with self.assertRaises(frappe.PermissionError):
                                is_valid_http_method(endpoint)
                        else:
                            is_valid_http_method(endpoint)
        finally:
            if previous is missing:
                del frappe.local.request
            else:
                frappe.local.request = previous

    def test_read_only_endpoints_still_accept_get(self):
        for endpoint in READ_ONLY_ENDPOINTS:
            with self.subTest(endpoint=_name(endpoint)):
                allowed = frappe.allowed_http_methods_for_whitelisted_func.get(endpoint) or ()
                self.assertIn("GET", allowed)

    def test_ai_assist_is_limited_to_thirty_requests_a_minute(self):
        frappe.cache.delete_keys("rl:suite.sheets.api.ai_assist")
        self.addCleanup(frappe.cache.delete_keys, "rl:suite.sheets.api.ai_assist")

        missing = object()
        previous_request = getattr(frappe.local, "request", missing)
        previous_user = frappe.session.user
        previous_headers = getattr(frappe.local, "response_headers", missing)
        try:
            frappe.local.request = SimpleNamespace(method="POST")
            frappe.session.user = "ai-assist-limit@example.test"
            if previous_headers is missing:
                frappe.local.response_headers = {}

            for _request in range(30):
                with self.assertRaises(TypeError):
                    api.ai_assist()

            with self.assertRaises(frappe.RateLimitExceededError):
                api.ai_assist()
        finally:
            frappe.session.user = previous_user
            if previous_request is missing:
                del frappe.local.request
            else:
                frappe.local.request = previous_request
            if previous_headers is missing:
                del frappe.local.response_headers
            else:
                frappe.local.response_headers = previous_headers


if __name__ == "__main__":
    unittest.main()
