# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

EXTRA_TEST_RECORD_DEPENDENCIES = []
IGNORE_TEST_RECORD_DEPENDENCIES = []


class IntegrationTestMailMessage(IntegrationTestCase):
    """
    Integration tests for MailMessage.
    Use this class for testing interactions between multiple components.
    """

    def test_a_name_that_is_not_account_and_id_is_not_found(self):
        from suite.mail.doctype.mail_message import mail_message

        with patch.object(mail_message, "get_messages") as get_messages:
            for name in ("Ma0ca", "|Ma0ca", "acc|", "acc|Ma0ca|extra"):
                with self.subTest(name=name), self.assertRaises(frappe.DoesNotExistError):
                    frappe.get_doc("Mail Message", name)
        get_messages.assert_not_called()
