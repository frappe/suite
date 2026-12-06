"""Ask each route of a table until it turns the user away, as a tab that keeps asking would."""

import re
from collections.abc import Callable, Iterable, Mapping
from contextlib import contextmanager
from types import ModuleType

import frappe
from frappe.tests import IntegrationTestCase
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite.composition.http import Route
from suite.content.http.routes import EXPECTED_USER_HEADER
from suite.tests.utils import ensure_user

FIRST = "collab-limit-first@example.com"
SECOND = "collab-limit-second@example.com"
ELSEWHERE = "collab-limit-elsewhere@example.com"
PLACEHOLDER = re.compile(r"\{(\w+)\}")
REFUSED_EARLY = frozenset({400, 409})


def ask(module: ModuleType, route: Route) -> int:
    """Send one empty request from a tab that expects another user; it is refused before any access check."""
    environ = EnvironBuilder(method=route.method, headers={EXPECTED_USER_HEADER: ELSEWHERE}).get_environ()
    frappe.local.request = Request(environ)
    frappe.local.form_dict = frappe._dict()
    params = {name: "0" for name in PLACEHOLDER.findall(route.path)}
    try:
        return getattr(module, route.handler)(**params).status_code
    finally:
        frappe.local.request = None


def swallowing_refusals(call: Callable[[], object]) -> Callable[[], None]:
    """`call` as a tab makes it: the handler may answer or refuse, and only a limit's refusal escapes."""

    def call_ignoring_refusal() -> None:
        try:
            call()
        except frappe.RateLimitExceededError:
            raise
        except Exception:
            frappe.local.message_log = []

    return call_ignoring_refusal


@contextmanager
def requested():
    """Stand in an empty GET request, as a limit counts only calls made over HTTP."""
    frappe.local.request = Request(EnvironBuilder(method="GET").get_environ())
    frappe.local.form_dict = frappe._dict()
    try:
        yield
    finally:
        frappe.local.request = None


class LimitCase(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        for user in (FIRST, SECOND):
            ensure_user(user)

        frappe.db.commit()

    def setUp(self):
        super().setUp()
        frappe.cache.delete_keys("rl:suite.")
        self.addCleanup(frappe.cache.delete_keys, "rl:suite.")
        self.addCleanup(frappe.set_user, "Administrator")

    def assert_limited(self, module: ModuleType, routes: Iterable[Route], limits: Mapping[str, int]) -> None:
        """Each route answers a user `limits[handler]` times in a minute, then turns them away, and not another user."""
        routes = tuple(routes)
        self.assertEqual({route.handler for route in routes}, set(limits))
        for route in routes:
            with self.subTest(route.handler):
                frappe.set_user(FIRST)
                answered = {ask(module, route) for _request in range(limits[route.handler])}
                self.assertLessEqual(answered, REFUSED_EARLY)
                with self.assertRaises(frappe.RateLimitExceededError):
                    ask(module, route)

                frappe.set_user(SECOND)
                self.assertIn(ask(module, route), REFUSED_EARLY)

    def assert_call_limited(self, call: Callable[[], object], limit: int) -> None:
        """`call` answers a user `limit` times in a minute, then turns them away, and not another user."""
        with requested():
            frappe.set_user(FIRST)
            for _request in range(limit):
                call()
            with self.assertRaises(frappe.RateLimitExceededError):
                call()

            frappe.set_user(SECOND)
            call()

    def assert_each_call_limited(self, calls: Mapping[str, tuple[Callable[[], object], int]]) -> None:
        """Each named call answers a user its limit's times in a minute, then turns them away, and not another user."""
        for name, (call, limit) in calls.items():
            with self.subTest(name):
                self.assert_call_limited(swallowing_refusals(call), limit)
