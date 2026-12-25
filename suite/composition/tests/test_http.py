import frappe
from frappe.tests import IntegrationTestCase, UnitTestCase
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite.composition import http


def setUpModule():
    if not getattr(frappe.local, "initialised", False):
        frappe.init(site="")


class TestDispatcher(UnitTestCase):
    def test_selects_product_and_top_level_suite_resources(self):
        cases = (
            ("/api/suite/drive/nodes/n1", "suite.drive.http.routes.node_get"),
            ("/api/suite/mail/inbox-summary", "suite.mail.http.routes.inbox_summary"),
            ("/api/suite/account", "suite.api.routes.account_get"),
        )
        for path, target in cases:
            with self.subTest(path=path):
                request = Request(EnvironBuilder(path=path).get_environ())
                frappe.local.request = request
                frappe.local.form_dict = frappe._dict()
                try:
                    http.handle_before_request()
                    self.assertEqual(request.path, "/api/v2/method/" + target)
                finally:
                    frappe.local.request = None
                    frappe.local.form_dict = frappe._dict()

    def test_unknown_owner_is_left_to_the_framework(self):
        path = "/api/suite/unknown/resource"
        request = Request(EnvironBuilder(path=path).get_environ())
        frappe.local.request = request
        frappe.local.form_dict = frappe._dict(cmd="kept")
        try:
            http.handle_before_request()
            self.assertEqual(request.path, path)
            self.assertEqual(frappe.local.form_dict.cmd, "kept")
        finally:
            frappe.local.request = None
            frappe.local.form_dict = frappe._dict()


class TestV2Envelope(IntegrationTestCase):
    def test_guest_account_success_uses_the_v2_data_envelope(self):
        response = make_request(
            target=get_test_client().open,
            args=("/api/suite/account",),
            kwargs={"method": "GET"},
        )
        self.assertEqual(response.status_code, 200, response.get_data(as_text=True))
        self.assertEqual(response.json, {"data": None})

    def test_unknown_owner_resource_uses_the_v2_error_envelope(self):
        response = make_request(
            target=get_test_client().open,
            args=("/api/suite/mail/not-a-resource",),
            kwargs={"method": "GET"},
        )
        self.assertEqual(response.status_code, 404, response.get_data(as_text=True))
        self.assertEqual(response.json["errors"][0]["type"], "DoesNotExistError")


@http.refusals_as_bad_request
def refuse_with(error: Exception) -> None:
    raise error


class TestRefusalsAsBadRequest(UnitTestCase):
    def setUp(self):
        self.addCleanup(frappe.local.flags.pop, "disable_traceback", None)

    def test_a_refusal_of_any_status_is_answered_without_a_traceback_and_a_plain_one_as_400(self):
        cases = (
            (frappe.ValidationError("Enter a port."), http.BadRequest, 400),
            (frappe.RateLimitExceededError("Slow down."), frappe.RateLimitExceededError, 429),
            (frappe.DoesNotExistError("Gone."), frappe.DoesNotExistError, 404),
        )
        for error, answered, status in cases:
            with self.subTest(error=type(error).__name__):
                frappe.local.flags.disable_traceback = False
                with self.assertRaises(answered) as raised:
                    refuse_with(error)
                self.assertEqual(
                    (raised.exception.args, raised.exception.http_status_code), (error.args, status)
                )
                self.assertTrue(frappe.local.flags.disable_traceback)

    def test_a_bug_keeps_its_traceback(self):
        frappe.local.flags.disable_traceback = False
        with self.assertRaises(KeyError):
            refuse_with(KeyError("missing"))
        self.assertFalse(frappe.local.flags.disable_traceback)
