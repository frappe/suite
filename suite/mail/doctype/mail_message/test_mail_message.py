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

    def test_a_list_page_reads_only_its_own_messages(self):
        from suite.mail.doctype.mail_message import mail_message

        ids = [f"m{n}" for n in range(1200)]

        def query(_account, _filter, position, limit, _sort):
            return {"ids": ids[position : position + limit], "total": len(ids)}

        with (
            patch.object(mail_message, "get_user_for_jmap_account", return_value="someone@example.com"),
            patch.object(mail_message, "query_message_ids", side_effect=query),
            patch.object(
                mail_message, "get_messages", side_effect=lambda _account, ids: [{"id": id} for id in ids]
            ),
        ):

            def page(start, page_length):
                rows = mail_message.MailMessage.get_list(
                    [["Mail Message", "account", "=", "a1"]], page_length=page_length, start=start
                )
                return [row["id"] for row in rows]

            self.assertEqual(page(20, 20), ids[20:40])
            self.assertEqual(page(0, 1_000_000), ids[:500])

    def test_a_name_that_is_not_account_and_id_is_not_found(self):
        from suite.mail.doctype.mail_message import mail_message

        with patch.object(mail_message, "get_messages") as get_messages:
            for name in ("Ma0ca", "|Ma0ca", "acc|", "acc|Ma0ca|extra"):
                with self.subTest(name=name), self.assertRaises(frappe.DoesNotExistError):
                    frappe.get_doc("Mail Message", name)
        get_messages.assert_not_called()
