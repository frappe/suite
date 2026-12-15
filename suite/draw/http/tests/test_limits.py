import frappe

from suite.content.http.tests.limits import LimitCase, requested, swallowing_refusals
from suite.draw.http import routes


class TestDrawLimits(LimitCase):
    def test_each_drawing_route_turns_a_user_away_past_its_limit(self):
        self.assert_each_call_limited(
            {
                "document": (lambda: routes.document("missing"), 300),
                "unknown": (routes.unknown, 300),
            }
        )

    def test_a_guest_is_turned_away_per_ip_not_as_one_shared_guest_bucket(self):
        self.addCleanup(setattr, frappe.local, "request_ip", getattr(frappe.local, "request_ip", None))
        self.addCleanup(frappe.set_user, "Administrator")
        call = swallowing_refusals(lambda: routes.document("missing"))
        with requested():
            frappe.set_user("Guest")
            frappe.local.request_ip = "198.51.100.1"
            for _request in range(routes.READS_A_MINUTE):
                call()
            with self.assertRaises(frappe.RateLimitExceededError):
                call()

            frappe.local.request_ip = "198.51.100.2"
            call()
