# Copyright (c) 2024, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.mail.doctype.spam_check_log import spam_check_log

CONFIG = {"spamd_host": "127.0.0.1", "spamd_port": 783, "spamd_scanning_mode": "Include Attachments"}


class TestSpamCheckLog(IntegrationTestCase):
    def test_the_log_keeps_the_score_and_not_the_scanned_message(self):
        message = "Subject: Plans\r\n\r\nmeet at the harbour"
        with (
            patch.object(spam_check_log, "get_config", return_value=CONFIG),
            patch.object(spam_check_log, "get_host_by_ip", return_value=None),
            patch.object(spam_check_log, "scan_message", return_value="Spam: False ; 1.5 / 5.0") as scan,
        ):
            log = spam_check_log.create_spam_check_log(message)

        self.assertEqual(scan.call_args.args[2], message)
        stored = frappe.db.get_value("Spam Check Log", log.name, "*", as_dict=True)
        self.assertEqual(stored.spam_score, 1.5)
        self.assertNotIn("harbour", str(stored))
