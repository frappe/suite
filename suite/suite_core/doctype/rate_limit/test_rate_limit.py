# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

import frappe
from frappe.tests import IntegrationTestCase, UnitTestCase
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite.suite_core.doctype.rate_limit.rate_limit import create_rate_limit
from suite.utils.rate_limiter import dynamic_rate_limit

EXTRA_TEST_RECORD_DEPENDENCIES = []
IGNORE_TEST_RECORD_DEPENDENCIES = []

PROBE_IP = "203.0.113.7"


@dynamic_rate_limit()
def probe_inner() -> str:
    return "inner"


@dynamic_rate_limit()
def probe_outer() -> str:
    return probe_inner()


OUTER_PATH = f"{__name__}.probe_outer"
INNER_PATH = f"{__name__}.probe_inner"


class UnitTestRateLimit(UnitTestCase):
    """
    Unit tests for RateLimit.
    Use this class for testing individual functions and methods.
    """

    def test_ip_matching_uses_exact_ip_or_cidr_not_prefix(self):
        from suite.utils.rate_limiter import _ip_matches

        self.assertTrue(_ip_matches("10.0.0.1", ["10.0.0.1"]))
        self.assertFalse(_ip_matches("10.0.0.10", ["10.0.0.1"]))
        self.assertFalse(_ip_matches("10.0.0.100", ["10.0.0.1"]))
        self.assertTrue(_ip_matches("10.0.0.100", ["10.0.0.0/24"]))
        self.assertFalse(_ip_matches("10.0.1.1", ["10.0.0.0/24"]))
        self.assertTrue(_ip_matches("2001:0db8::1", ["2001:db8::1"]))
        self.assertFalse(_ip_matches("2001:db8::10", ["2001:db8::1"]))
        self.assertTrue(_ip_matches("::ffff:10.0.0.1", ["10.0.0.1"]))
        self.assertTrue(_ip_matches("::ffff:10.0.0.5", ["10.0.0.0/24"]))
        self.assertFalse(_ip_matches("::ffff:10.0.0.10", ["10.0.0.1"]))
        self.assertTrue(_ip_matches("10.0.0.5", ["10.0.0."]))
        self.assertFalse(_ip_matches("10.0.1.5", ["10.0.0."]))
        self.assertFalse(_ip_matches("10.0.0.1", ["not-an-ip", "2001:db8::/32"]))


class IntegrationTestRateLimit(IntegrationTestCase):
    """
    Integration tests for RateLimit.
    Use this class for testing interactions between multiple components.
    """

    def setUp(self) -> None:
        for path in (OUTER_PATH, INNER_PATH):
            frappe.db.delete("Rate Limit", {"method_path": path})
            create_rate_limit(method_path=path, limit=1000, seconds=60, ignore_in_developer_mode=False)
            frappe.cache.hdel("rate_limits", path)
        self._reset_counters()

    def tearDown(self) -> None:
        self._reset_counters()
        for path in (OUTER_PATH, INNER_PATH):
            frappe.cache.hdel("rate_limits", path)

    def test_nested_endpoints_charge_their_own_bucket(self):
        """An endpoint delegating to another spends one hit from each, not two from its own."""

        self._dispatch(OUTER_PATH)

        self.assertEqual(self._counter(OUTER_PATH), 1)
        self.assertEqual(self._counter(INNER_PATH), 1)

    def test_limits_apply_when_the_request_carries_no_command(self):
        """frappe's v2 dispatcher calls the method directly, leaving form_dict.cmd unset."""

        self._dispatch(None)

        self.assertEqual(self._counter(OUTER_PATH), 1)
        self.assertEqual(self._counter(INNER_PATH), 1)

    def test_limits_apply_when_dispatched_under_an_alias(self):
        """override_whitelisted_methods leaves the caller's alias in form_dict.cmd.

        No Rate Limit row can name that alias - `validate_method_path` resolves the path through
        `frappe.get_attr`, and an alias like `mail.api.outbound.send` is not importable - so a limit
        keyed on the request's command would simply not be found.
        """

        self._dispatch("legacy.alias.probe_outer")

        self.assertEqual(self._counter(OUTER_PATH), 1)
        self.assertEqual(self._counter(INNER_PATH), 1)

    def test_allowed_and_blocked_ips_do_not_match_prefix_siblings(self):
        frappe.db.set_value("Rate Limit", {"method_path": OUTER_PATH}, "allowed_ips", "203.0.113.7")
        frappe.db.set_value("Rate Limit", {"method_path": OUTER_PATH}, "blocked_ips", "203.0.113.8")
        frappe.cache.hdel("rate_limits", OUTER_PATH)

        sibling_allowed = "203.0.113.70"
        sibling_blocked = "203.0.113.80"
        for ip in (sibling_allowed, sibling_blocked):
            self.addCleanup(
                frappe.cache.delete,
                frappe.cache.make_key(f"rl:{OUTER_PATH}:{ip}") + b":60",
            )

        self._dispatch(OUTER_PATH, ip=sibling_allowed)
        self.assertEqual(self._counter(OUTER_PATH, ip=sibling_allowed), 1)

        self._dispatch(OUTER_PATH, ip=sibling_blocked)
        self.assertEqual(self._counter(OUTER_PATH, ip=sibling_blocked), 1)

        self._dispatch(OUTER_PATH, ip="203.0.113.7")
        self.assertEqual(self._counter(OUTER_PATH, ip="203.0.113.7"), 0)

        self._dispatch(OUTER_PATH, ip="::ffff:203.0.113.7")
        self.assertEqual(self._counter(OUTER_PATH, ip="::ffff:203.0.113.7"), 0)

        with self.assertRaises(frappe.RateLimitExceededError):
            self._dispatch(OUTER_PATH, ip="203.0.113.8")

        with self.assertRaises(frappe.RateLimitExceededError):
            self._dispatch(OUTER_PATH, ip="::ffff:203.0.113.8")

        doc = frappe.get_doc("Rate Limit", {"method_path": OUTER_PATH})
        doc.allowed_ips = "203.0.114.0/24"
        doc.blocked_ips = "203.0.115.0/24"
        doc.save()

        self._dispatch(OUTER_PATH, ip="203.0.114.99")
        self.assertEqual(self._counter(OUTER_PATH, ip="203.0.114.99"), 0)

        with self.assertRaises(frappe.RateLimitExceededError):
            self._dispatch(OUTER_PATH, ip="203.0.115.42")

        doc.blocked_ips = "not-an-ip"
        with self.assertRaisesRegex(frappe.ValidationError, "valid IP address or CIDR"):
            doc.save()

        doc.reload()
        doc.allowed_ips = "203.0.114.1"
        doc.blocked_ips = "203.0.114.1/32"
        with self.assertRaisesRegex(frappe.ValidationError, "both allowed and blocked"):
            doc.save()

    def _dispatch(self, cmd: str | None, ip: str = PROBE_IP) -> None:
        """Calls probe_outer as a request dispatched under `cmd`."""

        builder = EnvironBuilder(path=f"/api/method/{cmd}", method="POST")
        previous_request = getattr(frappe.local, "request", None)
        previous_cmd = frappe.form_dict.cmd
        frappe.local.request = Request(builder.get_environ())
        frappe.local.request_ip = ip
        frappe.form_dict.cmd = cmd
        try:
            probe_outer()
        finally:
            frappe.form_dict.cmd = previous_cmd
            if previous_request is None:
                delattr(frappe.local, "request")
            else:
                frappe.local.request = previous_request

    def test_creating_existing_limits_again_adds_no_rows_and_keeps_a_tuned_limit(self):
        self.create_limits()
        frappe.db.set_value("Rate Limit", {"method_path": OUTER_PATH, "value": "Low"}, "limit", 25)

        self.create_limits()

        limits = frappe.get_all(
            "Rate Limit", filters={"method_path": OUTER_PATH, "seconds": 3600}, pluck="limit"
        )
        self.assertEqual(sorted(limits), [10, 10, 25])

    @staticmethod
    def create_limits() -> None:
        create_rate_limit(method_path=OUTER_PATH, limit=10, seconds=3600)
        for value in ("Low", "Normal"):
            create_rate_limit(method_path=OUTER_PATH, key="priority", value=value, limit=10, seconds=3600)

    @staticmethod
    def _counter_key(path: str, seconds: int = 60, ip: str = PROBE_IP) -> bytes:
        return frappe.cache.make_key(f"rl:{path}:{ip}") + f":{seconds}".encode()

    def _counter(self, path: str, ip: str = PROBE_IP) -> int:
        value = frappe.cache.get(self._counter_key(path, ip=ip))
        return int(value) if value else 0

    def _reset_counters(self) -> None:
        for path in (OUTER_PATH, INNER_PATH):
            frappe.cache.delete(self._counter_key(path))
