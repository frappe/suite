import frappe
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client

from suite.content import live
from suite.content.http import routes
from suite.content.http.tests.limits import LimitCase

LIMITS = {
    "document_get": 300,
    "updates_get": 300,
    "updates_post": 600,
    "stage_put": 600,
    "sessions_post": 120,
    "suspect_post": 60,
    "html_post": 120,
    "restore_post": 120,
    "restore_cancel_post": 120,
}
READS_A_MINUTE = 300
JOINABLE = "/api/method/suite.content.live.joinable"
GUEST_ADDRESS = "198.51.100.10"
OTHER_GUEST_ADDRESS = "198.51.100.11"


class TestCollabLimits(LimitCase):
    def test_each_collab_route_turns_a_user_away_past_its_limit(self):
        self.assert_limited(routes, routes.ROUTES, LIMITS)

    def test_an_unknown_address_turns_a_user_away_past_the_read_limit(self):
        self.assert_call_limited(
            lambda: self.assertRaises(frappe.DoesNotExistError, routes.unknown), READS_A_MINUTE
        )

    def test_the_join_check_turns_a_user_away_past_the_read_limit(self):
        self.assert_call_limited(live.joinable, READS_A_MINUTE)

    def test_a_guest_is_turned_away_by_address_and_other_guests_are_not(self):
        client = get_test_client(use_cookies=False)

        def ask(address: str) -> int:
            kwargs = {"headers": {"X-Forwarded-For": address}}
            return make_request(target=client.get, args=(JOINABLE,), kwargs=kwargs).status_code

        answered = [ask(GUEST_ADDRESS) for _request in range(READS_A_MINUTE)]
        self.assertEqual(set(answered), {200})
        self.assertEqual(ask(GUEST_ADDRESS), 429)
        self.assertEqual(ask(OTHER_GUEST_ADDRESS), 200)
