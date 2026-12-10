import frappe
from frappe.tests import IntegrationTestCase
from frappe.website.path_resolver import resolve_path
from frappe.website.serve import get_response
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request


class SuiteRoutes(IntegrationTestCase):
    def test_every_area_loads_the_suite_page_on_a_cold_load(self):
        for path in (
            "home",
            "drive",
            "drive/recent",
            "mail",
            "calendar",
            "contacts",
            "contacts/account/alice@example.com/contacts",
            "people",
            "people/alice@example.com",
            "admin",
            "admin/users",
            "admin/mail/domains",
            "book/onboarding-call",
            "book/onboarding-call/eyJiIjoiYWJjIn0.c2lnbmF0dXJl",
        ):
            with self.subTest(path=path):
                frappe.local.request = Request(EnvironBuilder(path="/" + path).get_environ())
                try:
                    self.assertEqual(resolve_path(path), "suite")
                finally:
                    frappe.local.request = None

    def test_the_push_worker_is_served_at_the_site_root_so_each_app_can_scope_it(self):
        frappe.local.request = Request(EnvironBuilder(path="/push-worker.js").get_environ())
        try:
            response = get_response("push-worker.js")
        finally:
            frappe.local.request = None

        self.assertEqual(response.status_code, 200)
        self.assertTrue(response.headers["Content-Type"].startswith("text/javascript"))
        self.assertIn("/assets/suite/frontend/sw.js", response.get_data(as_text=True))
