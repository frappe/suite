from types import SimpleNamespace
from unittest.mock import patch

from frappe.tests import UnitTestCase

from suite.mail.doctype.spam_check_log import spam_check_log
from suite.mail.doctype.spam_check_log.spam_check_log import SPAMD_RESPONSE_MAX_LENGTH


class TestSpamCheckLog(UnitTestCase):
    def test_message_is_scanned_before_the_log_row_is_inserted(self):
        events, stored = [], SimpleNamespace()
        stored.update = stored.__dict__.update
        stored.insert = lambda *, ignore_permissions=False: events.append("insert")

        def scan(message, *, source_ip=None):
            events.append("scan")
            return {"source_ip_address": source_ip, "spam_score": 9.5}

        with (
            patch.object(spam_check_log, "scan_message", side_effect=scan),
            patch.object(spam_check_log.frappe, "new_doc", return_value=stored),
        ):
            result = spam_check_log.create_spam_check_log("Subject: hi", source_ip="203.0.113.5")

        self.assertIs(result, stored)
        self.assertEqual(events, ["scan", "insert"])
        self.assertEqual((stored.source_ip_address, stored.spam_score), ("203.0.113.5", 9.5))

    def test_the_spamd_response_is_bounded_before_it_is_stored(self):
        response = "Spam: True ; 4.0 / 5.0\n" + ("X" * (SPAMD_RESPONSE_MAX_LENGTH + 100))
        config = {"spamd_host": "spamd", "spamd_port": 783, "spamd_scanning_mode": "Exclude Attachments"}
        with (
            patch.object(spam_check_log, "get_host_by_ip", return_value="mail.example.test"),
            patch.object(spam_check_log, "get_config", return_value=config),
            patch.object(spam_check_log, "query_spamd", return_value=response),
        ):
            scan = spam_check_log.scan_message("Subject: hi", source_ip="203.0.113.5")

        self.assertEqual(len(scan["spamd_response"]), SPAMD_RESPONSE_MAX_LENGTH)
        self.assertEqual((scan["source_host"], scan["spam_score"]), ("mail.example.test", 4.0))
