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

    def test_preview_excludes_quoted_reply_trail(self):
        from suite.mail.doctype.mail_message.mail_message import preview_from_html

        for quote_class in ["gmail_quote", "frappe_mail_quote"]:
            html = (
                "<div>Sounds good, see you then!</div>"
                f'<div class="{quote_class}">On 28 Jul 2026 at 4:47 PM, x@y.com wrote: the original</div>'
            )
            self.assertEqual(preview_from_html(html), "Sounds good, see you then!")

    def test_preview_excludes_nested_quotes(self):
        from suite.mail.doctype.mail_message.mail_message import preview_from_html

        html = (
            "<p>Latest reply</p>"
            '<div class="gmail_quote">Previous reply'
            '<blockquote class="frappe_mail_quote">Original message</blockquote></div>'
        )
        self.assertEqual(preview_from_html(html), "Latest reply")

    def test_preview_excludes_trail_outlook_web_prefixed(self):
        from suite.mail.doctype.mail_message.mail_message import preview_from_html

        html = (
            "<div>Thanks.</div>"
            '<div class="x_frappe_mail_quote">On 18 Sep wrote:<blockquote>'
            '<div class="x_gmail_quote">older</div></blockquote></div>'
        )
        self.assertEqual(preview_from_html(html), "Thanks.")

    def test_preview_excludes_outlook_web_header_and_what_follows(self):
        from suite.mail.doctype.mail_message.mail_message import preview_from_html

        html = (
            "<div>Please find the attached.</div>"
            '<div id="appendonsend"></div><hr>'
            '<div id="divRplyFwdMsg"><b>From:</b> A<br><b>Sent:</b> Friday</div>'
            "<div><div>Hi, thanks for the list.</div></div>"
        )
        self.assertEqual(preview_from_html(html), "Please find the attached.")

    def test_preview_excludes_cite_blockquote_with_its_attribution(self):
        from suite.mail.doctype.mail_message.mail_message import preview_from_html

        html = (
            "<div>Yes.</div>"
            '<div class="moz-cite-prefix">On 18/09/2026 11:37, A wrote:</div>'
            '<blockquote type="cite"><div>the original</div></blockquote>'
        )
        self.assertEqual(preview_from_html(html), "Yes.")

    def test_preview_keeps_plain_blockquote_and_forwarded_message(self):
        from suite.mail.doctype.mail_message.mail_message import preview_from_html

        html = '<blockquote>a pull quote</blockquote><div class="frappe_mail_fwd">the forwarded message</div>'
        self.assertEqual(preview_from_html(html), "a pull quote the forwarded message")

    def test_preview_falls_back_to_full_body_for_quote_only_message(self):
        from suite.mail.doctype.mail_message.mail_message import preview_from_html

        html = '<div class="gmail_quote">On 28 Jul 2026, John wrote: the original</div>'
        self.assertEqual(preview_from_html(html), "On 28 Jul 2026, John wrote: the original")

    def test_a_name_that_is_not_account_and_id_is_not_found(self):
        from suite.mail.doctype.mail_message import mail_message

        with patch.object(mail_message, "get_messages") as get_messages:
            for name in ("Ma0ca", "|Ma0ca", "acc|", "acc|Ma0ca|extra"):
                with self.subTest(name=name), self.assertRaises(frappe.DoesNotExistError):
                    frappe.get_doc("Mail Message", name)
        get_messages.assert_not_called()
