import frappe

from suite.content.http.tests.limits import LimitCase
from suite.writer.http import routes


class TestWriterLimits(LimitCase):
    def test_the_document_read_turns_a_user_away_past_its_limit(self):
        self.assert_call_limited(
            lambda: self.assertRaises(frappe.DoesNotExistError, routes.document, "missing"), 300
        )
