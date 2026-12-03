import gzip
from types import SimpleNamespace
from unittest.mock import patch

import frappe

from suite.content import compaction, jobs, live, log, zipped
from suite.content.http import routes
from suite.writer import content as writer_content
from suite.writer.content.tests.compaction_case import CompactionCase
from suite.writer.content.tests.support import call_route

BROWSER_ENCODINGS = "gzip, deflate, br, zstd"


class TestGzippedOpen(CompactionCase):
    def setUp(self):
        super().setUp()
        clock = patch.object(live, "time", SimpleNamespace(time=lambda: 1_800_000_000.0))
        clock.start()
        self.addCleanup(clock.stop)

    def open_both_ways(self, node: str):
        raw = call_route(routes.document_get, node)
        encoded = call_route(routes.document_get, node, accept_encoding=BROWSER_ENCODINGS)
        return raw, encoded

    def zipped_rows(self, node: str) -> int:
        [(count,)] = frappe.db.sql(
            "SELECT COUNT(*) FROM `__writer_content_zipped` WHERE `doc_id` = %s", self.doc_row(node).id
        )
        return count

    def test_a_compacted_document_opens_gzipped_to_the_frame_it_opens_to_raw(self):
        node = self.new_document()
        self.type_into(node, [f"{number} " for number in range(300)])
        self.compact(node)
        self.type_into(node, ["and ", "more"])

        raw, encoded = self.open_both_ways(node)

        self.assertEqual(encoded.headers.get("Content-Encoding"), "gzip")
        self.assertIn("Accept-Encoding", encoded.headers.get("Vary", ""))
        self.assertEqual(gzip.decompress(encoded.get_data()), raw.get_data())
        self.assertLess(len(encoded.get_data()), len(raw.get_data()))

    def test_an_open_that_does_not_accept_gzip_answers_the_frame_raw(self):
        node = self.new_document()
        self.type_into(node, ["one ", "two"])
        self.compact(node)

        raw = call_route(routes.document_get, node)

        self.assertIsNone(raw.headers.get("Content-Encoding"))
        self.assertIn("Accept-Encoding", raw.headers.get("Vary", ""))

    def test_a_base_without_a_stored_copy_opens_raw_and_asks_for_one_once(self):
        node = self.new_document()
        self.type_into(node, ["one ", "two"])
        self.compact(node)
        doc_id = self.doc_row(node).id
        frappe.db.sql("DELETE FROM `__writer_content_zipped` WHERE `doc_id` = %s", doc_id)
        frappe.db.commit()

        raw, encoded = self.open_both_ways(node)

        self.assertIsNone(encoded.headers.get("Content-Encoding"))
        self.assertEqual(encoded.get_data(), raw.get_data())
        self.assertEqual(self.requested.count((jobs.ZIP_BASE, doc_id)), 1)

        jobs.zip_base(writer_content.APP, doc_id)
        raw, encoded = self.open_both_ways(node)

        self.assertEqual(encoded.headers.get("Content-Encoding"), "gzip")
        self.assertEqual(gzip.decompress(encoded.get_data()), raw.get_data())

    def test_a_stored_copy_of_another_state_is_never_answered(self):
        node = self.new_document()
        self.type_into(node, ["one ", "two"])
        self.compact(node)
        doc_id = self.doc_row(node).id
        other_node = self.new_document()
        self.type_into(other_node, ["something else"])
        self.compact(other_node)
        zipped.store(writer_content.APP, doc_id, self.body_of(other_node))

        raw, encoded = self.open_both_ways(node)

        self.assertIsNone(encoded.headers.get("Content-Encoding"))
        self.assertEqual(encoded.get_data(), raw.get_data())

    def test_a_compaction_replaces_the_stored_copy_with_its_new_base(self):
        node = self.new_document()
        self.type_into(node, ["one ", "two"])
        self.compact(node)
        self.type_into(node, [" three"])
        self.compact(node)

        raw, encoded = self.open_both_ways(node)

        self.assertEqual(self.zipped_rows(node), 1)
        self.assertEqual(gzip.decompress(encoded.get_data()), raw.get_data())

    def test_a_purged_log_gets_no_stored_copy(self):
        node = self.new_document()
        self.type_into(node, ["one ", "two"])
        self.compact(node)
        doc_id = self.doc_row(node).id
        frappe.db.sql("DELETE FROM `__writer_content_zipped` WHERE `doc_id` = %s", doc_id)
        frappe.db.sql("UPDATE `__writer_content_doc` SET `mode` = 'purged' WHERE `id` = %s", doc_id)
        frappe.db.commit()
        self.addCleanup(log.delete_purged, writer_content.APP, doc_id)

        zipped.store(writer_content.APP, doc_id, self.body_of(node))

        self.assertEqual(self.zipped_rows(node), 0)

    def test_a_fallback_base_opens_gzipped_too(self):
        node = self.new_document()
        self.type_into(node, ["one ", "two"])
        self.compact(node)
        self.type_into(node, [" three"])
        doc_id = self.doc_row(node).id
        snapshot = routes.content.read("writer", doc_id)
        state = compaction.pycrdt.merge_updates(self.body_of(node), *snapshot.payloads())
        self.compaction_job(doc_id).install(snapshot, compaction.Compacted(state, integrated=False))

        raw, encoded = self.open_both_ways(node)

        self.assertEqual(encoded.headers.get("Content-Encoding"), "gzip")
        self.assertEqual(gzip.decompress(encoded.get_data()), raw.get_data())
