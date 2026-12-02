from unittest.mock import patch

import frappe
import sentry_sdk
from frappe.tests import UnitTestCase

from suite.suite_core import build

TAG_HOOK = "suite.suite_core.build.tag_error_reports"


class BackendErrorReports(UnitTestCase):
    """A backend Sentry event names the Suite version that raised it."""

    def test_an_error_in_a_job_reports_the_suite_version(self) -> None:
        events: list[dict] = []
        client = sentry_sdk.Client(
            dsn="https://key@sentry.invalid/1",
            before_send=lambda event, hint: events.append(event),
        )
        self.addCleanup(sentry_sdk.get_global_scope().remove_tag, "suite_version")

        with patch.object(build, "__version__", "9.8.7"), sentry_sdk.new_scope() as scope:
            scope.set_client(client)
            frappe.call(TAG_HOOK, method="a.job", kwargs={}, transaction_type="job")
            sentry_sdk.capture_message("the job failed")

        self.assertEqual(events[0].get("tags", {}).get("suite_version"), "9.8.7")
