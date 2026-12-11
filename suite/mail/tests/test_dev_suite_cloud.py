# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from unittest.mock import patch

from frappe.tests import IntegrationTestCase
from frappe.utils.file_lock import LockTimeoutError
from frappe.utils.synchronization import filelock

from suite.mail import dev_suite_cloud
from suite.mail.dev_suite_cloud import DevSuiteCloud


class TestDevSuiteCloud(IntegrationTestCase):
    def test_a_call_waits_for_the_one_at_the_state_file(self):
        with (
            filelock(dev_suite_cloud.STATE_LOCK),
            patch.object(dev_suite_cloud, "STATE_WAIT_SECONDS", 0.1),
            patch.object(dev_suite_cloud, "_load") as load,
            patch.object(dev_suite_cloud, "_save"),
        ):
            self.assertRaises(LockTimeoutError, DevSuiteCloud("mailroom").call, "mail.domains.list_domains")

        load.assert_not_called()
