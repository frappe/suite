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

    pass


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

    def _dispatch(self, cmd: str | None) -> None:
        """Calls probe_outer as a request dispatched under `cmd`."""

        builder = EnvironBuilder(path=f"/api/method/{cmd}", method="POST")
        previous_request = getattr(frappe.local, "request", None)
        previous_cmd = frappe.form_dict.cmd
        frappe.local.request = Request(builder.get_environ())
        frappe.local.request_ip = PROBE_IP
        frappe.form_dict.cmd = cmd
        try:
            probe_outer()
        finally:
            frappe.form_dict.cmd = previous_cmd
            if previous_request is None:
                delattr(frappe.local, "request")
            else:
                frappe.local.request = previous_request

    def test_creating_an_existing_limit_again_keeps_one_row(self):
        # An install retried after a failure runs the default limits a second time.
        frappe.db.delete("Rate Limit", {"method_path": OUTER_PATH, "seconds": 3600})
        create_rate_limit(method_path=OUTER_PATH, key="priority", value="Low", limit=10, seconds=3600)
        create_rate_limit(method_path=OUTER_PATH, key="priority", value="Low", limit=10, seconds=3600)
        create_rate_limit(method_path=OUTER_PATH, limit=10, seconds=3600)
        create_rate_limit(method_path=OUTER_PATH, limit=10, seconds=3600)

        rows = frappe.get_all(
            "Rate Limit", filters={"method_path": OUTER_PATH, "seconds": 3600}, fields=["key_", "value"]
        )
        self.assertEqual(sorted((r.key_ or "", r.value or "") for r in rows), [("", ""), ("priority", "Low")])

    def test_creating_an_existing_limit_again_keeps_a_tuned_value(self):
        frappe.db.delete("Rate Limit", {"method_path": OUTER_PATH, "seconds": 3600})
        doc = create_rate_limit(method_path=OUTER_PATH, limit=10, seconds=3600)
        frappe.db.set_value("Rate Limit", doc.name, "limit", 25)

        create_rate_limit(method_path=OUTER_PATH, limit=10, seconds=3600)

        self.assertEqual(
            frappe.get_all("Rate Limit", filters={"method_path": OUTER_PATH, "seconds": 3600}, pluck="limit"),
            [25],
        )

    @staticmethod
    def _counter_key(path: str, seconds: int = 60) -> bytes:
        return frappe.cache.make_key(f"rl:{path}:{PROBE_IP}") + f":{seconds}".encode()

    def _counter(self, path: str) -> int:
        value = frappe.cache.get(self._counter_key(path))
        return int(value) if value else 0

    def _reset_counters(self) -> None:
        for path in (OUTER_PATH, INNER_PATH):
            frappe.cache.delete(self._counter_key(path))
