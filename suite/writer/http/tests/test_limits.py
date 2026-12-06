import frappe

from suite.content.http.tests.limits import LimitCase
from suite.writer.api import docs, embed
from suite.writer.doctype.writer_document.writer_document import WriterDocument
from suite.writer.http import routes


class TestWriterLimits(LimitCase):
    def test_the_document_read_turns_a_user_away_past_its_limit(self):
        self.assert_call_limited(
            lambda: self.assertRaises(frappe.DoesNotExistError, routes.document, "missing"), 300
        )

    def test_each_editor_route_turns_a_user_away_past_its_limit(self):
        unsaved = frappe.get_doc({"doctype": "Writer Document"})
        self.assert_each_call_limited(
            {
                "document_settings": (lambda: routes.document_settings("missing", "{}"), 120),
                "update_settings": (lambda: WriterDocument.update_settings(unsaved, "{}"), 120),
                "agent_guide": (routes.agent_guide, 300),
                "unknown": (routes.unknown, 300),
                "embed.add": (lambda: embed.add("missing"), 120),
                "get_extension": (lambda: docs.get_extension("missing"), 300),
                "create_blog": (lambda: docs.create_blog("missing", "<p></p>"), 30),
            }
        )
