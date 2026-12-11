import io
import json
import struct
import uuid
from datetime import datetime, timedelta
from unittest.mock import patch

import frappe
import openpyxl
import pycrdt
from bs4 import BeautifulSoup
from frappe.tests import IntegrationTestCase

from suite import content, drive
from suite.content import capacity, conversions, convert, jobs, log, logged, scheduling, tables
from suite.content.conversions import ConversionRefused
from suite.drive._core.access import grant
from suite.drive.framework import principals_for
from suite.sheets import content as sheets_content
from suite.sheets.api import get_conversion
from suite.sheets.content import conversion
from suite.sheets.content.tests.support import (
    CURRENT_BODY,
    DEVELOP_BODY,
    cells_of,
    converted,
    in_job,
    require_converter,
)
from suite.sheets.doctype.sheet.storage import encode_sheets_data
from suite.sheets.sync.tests.support import keep_new_sheets_on_todays_sync
from suite.tests.utils import ensure_user

OWNER = "sheets-collab-owner@example.com"
READER = "sheets-collab-reader@example.com"
SHEETS_ROW = {"parent": "Suite Collab Settings", "parentfield": "apps", "app": sheets_content.APP}
CONVERT_ONE = "suite.content.jobs.convert_one"


def xlsx_bytes() -> bytes:
    """A two-sheet workbook with text, a number and a formula."""
    book = openpyxl.Workbook()
    data = book.active
    data.title = "Data"
    data.append(["Name", "Amount"])
    data.append(["Rent", 1200])
    data.append(["Total", "=SUM(B2:B2)"])
    book.create_sheet("Second")["A1"] = "hello"
    stream = io.BytesIO()
    book.save(stream)
    return stream.getvalue()


def opened_state(frame: bytes) -> str:
    """Read the state an open frame's header gives."""
    (length,) = struct.unpack(">I", frame[:4])
    return json.loads(frame[4 : 4 + length])["state"]


def pause_sheets(paused: int) -> None:
    frappe.db.set_value("Suite Collab App", SHEETS_ROW, "conversion_paused", paused)
    frappe.clear_document_cache("Suite Collab Settings", "Suite Collab Settings")
    frappe.db.commit()


class TestConverter(IntegrationTestCase):
    """The built converter bundle, run by the layer on one stored body."""

    def setUp(self):
        require_converter(self)
        in_job(self)

    def test_converts_a_body_todays_editor_saved(self):
        result = converted(CURRENT_BODY)

        assert isinstance(result, convert.Converted)
        self.assertEqual(
            cells_of(result.state),
            {"Budget": {"A1": "Rent", "B1": "1200", "A2": "Food", "B2": "350.5", "B4": "=SUM(B1:B2)"}},
        )
        self.assertEqual(result.dropped, [])
        self.assertIn("<td>=SUM(B1:B2)</td>", result.html)

    def test_converts_a_develop_body_and_records_the_renamed_sheet(self):
        result = converted(DEVELOP_BODY)

        assert isinstance(result, convert.Converted)
        self.assertEqual(
            cells_of(result.state),
            {
                "Budget": {"A1": "Item", "B1": "Amount", "A2": "Rent", "B2": "1200"},
                "Q1_Q2": {"B3": "=Budget!B2*2"},
            },
        )
        self.assertEqual(result.dropped, [{"kind": "renamed-sheet", "from": "Q1/Q2", "to": "Q1_Q2"}])

    def test_refuses_a_sheet_bigger_than_a_room(self):
        self.assertEqual(converted(CURRENT_BODY, max_state=64), convert.Refused("too_large"))

    def test_refuses_a_body_it_cannot_read(self):
        for body in ("not json", '{"_z": "gzip", "data": "H4sI"}', '{"engine": "AQID"}'):
            with self.subTest(body):
                self.assertEqual(converted(body), convert.Refused("check"))


class TestCheck(IntegrationTestCase):
    """`check`, which refuses before anything writes."""

    def setUp(self):
        require_converter(self)
        in_job(self)
        result = converted(CURRENT_BODY)
        assert isinstance(result, convert.Converted)
        self.result = result
        self.old = conversion.OldSheet("sheet", {}, "print", frappe.utils.now_datetime())

    def test_answers_the_cleaned_copy(self):
        checked = conversion.check("node", self.old, self.result)

        text = BeautifulSoup(checked.html, "html.parser").get_text()
        self.assertTrue(sheets_content.is_html_complete(self.result.state, checked.html, text))
        self.assertEqual(checked.dropped, [])

    def test_refuses_a_state_over_the_room_limit(self):
        with patch.object(capacity, "STATE_MAX", len(self.result.state) - 1):
            with self.assertRaises(ConversionRefused) as refused:
                conversion.check("node", self.old, self.result)

        self.assertEqual(refused.exception.outcome, "too_large")

    def test_refuses_a_copy_missing_a_cell(self):
        partial = convert.Converted(**{**self.result.__dict__, "html": self.result.html.replace("Rent", "")})

        with self.assertRaises(ConversionRefused) as refused:
            conversion.check("node", self.old, partial)

        self.assertEqual((refused.exception.outcome, refused.exception.reason), ("check", "copy"))

    def test_refuses_a_key_later_pushes_could_not_carry(self):
        doc: pycrdt.Doc = pycrdt.Doc()
        doc.apply_update(self.result.state)
        doc.get("names", type=pycrdt.Map)["GRÖSSE"] = {"name": "Größe"}
        unkeyable = convert.Converted(**{**self.result.__dict__, "state": doc.get_update()})

        with self.assertRaises(ConversionRefused) as refused:
            conversion.check("node", self.old, unkeyable)

        self.assertEqual((refused.exception.outcome, refused.exception.reason), ("check", "schema"))

    def test_refuses_a_root_the_layout_has_no_place_for(self):
        doc: pycrdt.Doc = pycrdt.Doc()
        doc.apply_update(self.result.state)
        doc.get("stray", type=pycrdt.Map)["x"] = 1
        stray = convert.Converted(**{**self.result.__dict__, "state": doc.get_update()})

        with self.assertRaises(ConversionRefused) as refused:
            conversion.check("node", self.old, stray)

        self.assertEqual(refused.exception.outcome, "check")


class TestConvertDocument(IntegrationTestCase):
    """The layer converting a real sheet, as its scheduler job and first open do."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(OWNER)
        ensure_user(READER)
        logged.ensure_tables()
        frappe.db.commit()

    def setUp(self):
        super().setUp()
        require_converter(self)
        in_job(self)
        keep_new_sheets_on_todays_sync(self)
        if log.mode(sheets_content.APP) != "on":
            sheets_content.turn_on()
            frappe.db.commit()
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")

    def old_sheet(self, sheets_data: str) -> str:
        """A sheet made before collab was on: a row with a body and no log."""
        root = drive.ensure_personal_root(OWNER)
        parent = frappe.db.get_value("Drive Root", root, "node")
        node = drive.create_document(parent, f"Old {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        frappe.db.commit()
        self.addCleanup(self.delete_log, node)
        self.delete_log(node)
        docname = frappe.db.get_value("Drive Node", node, "content_docname")
        frappe.db.set_value("Sheet", docname, "sheets_data", encode_sheets_data(sheets_data))
        frappe.db.commit()
        return node

    def delete_log(self, node: str):
        doc = log.find(sheets_content.APP, node)
        if doc:
            for kind in ("update", "session", "stage", "checkpoint", "copy"):
                frappe.db.sql(f"DELETE FROM `{tables.table('sheets', kind)}` WHERE `doc_id` = %s", doc.id)

            frappe.db.sql(f"DELETE FROM `{tables.table('sheets', 'doc')}` WHERE `id` = %s", doc.id)

        frappe.db.sql(f"DELETE FROM `{tables.table('sheets', 'conversion')}` WHERE `node` = %s", node)
        frappe.db.commit()

    def records(self, node: str) -> list[tuple]:
        return frappe.db.sql(
            f"SELECT `outcome`, `reason` FROM `{tables.table('sheets', 'conversion')}` WHERE `node` = %s",
            node,
        )

    def test_converts_an_old_sheet_into_a_log_with_its_readable_copy(self):
        node = self.old_sheet(CURRENT_BODY)
        docname = frappe.db.get_value("Drive Node", node, "content_docname")
        stored = frappe.db.get_value("Sheet", docname, "sheets_data")

        self.assertEqual(conversions.convert_document(sheets_content.APP, node), "converted")

        snapshot = logged.live_checkpoint(sheets_content.APP, node)
        assert snapshot is not None
        self.assertEqual(cells_of(snapshot[1])["Budget"]["B4"], "=SUM(B1:B2)")
        html = frappe.db.get_value("Sheet", docname, "html")
        self.assertIn("<td>=SUM(B1:B2)</td>", html)
        self.assertEqual(frappe.db.get_value("Sheet", docname, "sheets_data"), stored)
        self.assertEqual(self.records(node), (("converted", None),))

    def test_a_sheet_a_reader_opens_converts_while_paused(self):
        node = self.old_sheet(CURRENT_BODY)
        grant(node, READER, drive.READ, principals_for())
        frappe.db.commit()
        self.addCleanup(
            pause_sheets, frappe.db.get_value("Suite Collab App", SHEETS_ROW, "conversion_paused")
        )
        pause_sheets(1)
        frappe.set_user(READER)

        with patch.object(frappe, "enqueue") as enqueue:
            first = opened_state(content.open_document(sheets_content.APP, node, can_write=False))

        [queued] = enqueue.call_args_list
        frappe.get_attr(queued.args[0])(app=queued.kwargs["app"], node=queued.kwargs["node"])
        frappe.set_user(READER)

        then = opened_state(content.open_document(sheets_content.APP, node, can_write=False))
        self.assertEqual((first, then), ("unconverted", "live"))
        self.assertEqual(self.records(node), (("converted", None),))

    def test_converts_a_develop_sheet(self):
        node = self.old_sheet(DEVELOP_BODY)

        self.assertEqual(conversions.convert_document(sheets_content.APP, node), "converted")

        snapshot = logged.live_checkpoint(sheets_content.APP, node)
        assert snapshot is not None
        self.assertEqual(sorted(cells_of(snapshot[1])), ["Budget", "Q1_Q2"])

    def test_a_refused_sheet_keeps_its_old_body_and_gets_no_log(self):
        node = self.old_sheet("not json")
        docname = frappe.db.get_value("Drive Node", node, "content_docname")

        self.assertEqual(conversions.convert_document(sheets_content.APP, node), "check")

        self.assertIsNone(log.find(sheets_content.APP, node))
        self.assertEqual(self.records(node), (("check", None),))
        self.assertTrue(frappe.db.get_value("Sheet", docname, "sheets_data"))

    def test_a_page_reading_a_sheet_learns_it_waits_was_refused_or_is_converted(self):
        waiting = self.old_sheet(CURRENT_BODY)
        refused = self.old_sheet("not json")
        done = self.old_sheet(CURRENT_BODY)
        self.assertEqual(conversions.convert_document(sheets_content.APP, refused), "check")
        self.assertEqual(conversions.convert_document(sheets_content.APP, done), "converted")

        def status(node: str) -> dict:
            return get_conversion(frappe.db.get_value("Drive Node", node, "content_docname"))

        with patch.object(scheduling, "enqueue") as enqueue:
            self.assertEqual(
                [status(node) for node in (waiting, refused, done)],
                [{"state": "pending"}, {"state": "refused", "outcome": "check"}, {"state": "converted"}],
            )
            frappe.set_user("Administrator")
            self.assertEqual(status(refused), {"state": "refused", "outcome": "check", "reason": "check"})

        self.assertEqual([call.kwargs["node"] for call in enqueue.call_args_list], [waiting])

    def test_a_page_waiting_on_a_failed_conversion_asks_again_at_most_once_a_minute(self):
        node = self.old_sheet(CURRENT_BODY)
        docname = frappe.db.get_value("Drive Node", node, "content_docname")
        grant(node, READER, drive.READ, principals_for())
        frappe.db.commit()

        def states_seen() -> list[str]:
            """The state each of two waiting people's pages reads."""
            seen = []
            for user in (OWNER, READER):
                frappe.set_user(user)
                seen.append(get_conversion(docname)["state"])

            return seen

        with patch.object(scheduling, "enqueue") as enqueue:
            content.open_document(sheets_content.APP, node, can_write=True)
            with patch.object(convert, "convert", side_effect=RuntimeError):
                jobs.convert_opened(sheets_content.APP, node)

            self.assertEqual(states_seen(), ["pending", "pending"])
            self.assertEqual(enqueue.call_count, 1)

            frappe.cache.delete_value(f"suite-convert-opened-{sheets_content.APP}-{node}")
            self.assertEqual(states_seen(), ["pending", "pending"])
            self.assertEqual(enqueue.call_count, 2)

        queued = enqueue.call_args
        frappe.get_attr(queued.args[0])(app=queued.kwargs["app"], node=queued.kwargs["node"])
        self.assertEqual(states_seen(), ["converted", "converted"])

    def wait_on_page(self, node: str, minute: int, **converter) -> str:
        """Read the sheet's state as a waiting page does `minute` minutes in, running the job it queues."""
        docname = frappe.db.get_value("Drive Node", node, "content_docname")
        now = datetime(2026, 9, 6, 12) + timedelta(minutes=minute)
        frappe.cache.delete_value(f"suite-convert-opened-{sheets_content.APP}-{node}")
        with (
            patch.object(conversions, "now_datetime", return_value=now),
            patch.object(scheduling, "enqueue") as enqueue,
            patch.object(convert, "convert", **(converter or {"side_effect": convert.convert})),
        ):
            frappe.set_user(OWNER)
            get_conversion(docname)
            for queued in enqueue.call_args_list:
                frappe.get_attr(queued.args[0])(app=queued.kwargs["app"], node=queued.kwargs["node"])

            frappe.set_user(OWNER)
            return get_conversion(docname)["state"]

    def test_a_sheet_upgrades_after_a_fault_of_ten_minutes_with_a_page_waiting(self):
        for fault in ({"side_effect": RuntimeError}, {"return_value": convert.Refused("child_crash")}):
            node = self.old_sheet(CURRENT_BODY)

            states = [self.wait_on_page(node, minute, **fault) for minute in range(11)]

            self.assertEqual(states, ["pending"] * 11, msg=fault)
            self.assertEqual(self.wait_on_page(node, 11), "converted", msg=fault)

    def test_a_sheet_upgrades_after_its_worker_was_killed_once(self):
        node = self.old_sheet(CURRENT_BODY)

        self.assertRaises(SystemExit, self.wait_on_page, node, 0, side_effect=SystemExit)

        self.assertEqual([self.wait_on_page(node, minute) for minute in (1, 26)], ["pending"] * 2)
        self.assertEqual(self.wait_on_page(node, 27), "converted")

    def test_a_reader_learns_a_sheet_was_refused_as_too_large(self):
        node = self.old_sheet(CURRENT_BODY)
        with patch.object(capacity, "STATE_MAX", 1):
            self.assertEqual(conversions.convert_document(sheets_content.APP, node), "too_large")

        grant(node, READER, drive.READ, principals_for())
        frappe.db.commit()
        frappe.set_user(READER)
        docname = frappe.db.get_value("Drive Node", node, "content_docname")
        self.assertEqual(get_conversion(docname), {"state": "refused", "outcome": "too_large"})

    def test_a_changed_body_fingerprints_again(self):
        node = self.old_sheet(CURRENT_BODY)
        before = conversion.read_fingerprint(node)
        docname = frappe.db.get_value("Drive Node", node, "content_docname")
        frappe.db.set_value(
            "Sheet", docname, "sheets_data", encode_sheets_data(DEVELOP_BODY), update_modified=False
        )

        self.assertNotEqual(conversion.read_fingerprint(node), before)
        self.assertEqual(conversion.read_old(node).fingerprint, conversion.read_fingerprint(node))

    def test_a_save_that_only_touches_modified_fingerprints_again(self):
        node = self.old_sheet(CURRENT_BODY)
        before = conversion.read_fingerprint(node)
        docname = frappe.db.get_value("Drive Node", node, "content_docname")
        frappe.db.set_value(
            "Sheet", docname, "modified", frappe.utils.add_to_date(None, days=1), update_modified=False
        )

        self.assertNotEqual(conversion.read_fingerprint(node), before)

    def test_reads_the_lowest_named_row_of_a_node_with_two_rows(self):
        node = self.old_sheet(CURRENT_BODY)
        docname = frappe.db.get_value("Drive Node", node, "content_docname")
        twin = frappe.get_doc(
            {"doctype": "Sheet", "node": node, "sheets_data": encode_sheets_data(DEVELOP_BODY)}
        )
        twin.name = ("0" if docname > "0" else "~") + docname
        twin.db_insert()
        frappe.db.commit()
        self.addCleanup(frappe.db.delete, "Sheet", twin.name)
        lowest = min(docname, twin.name)

        self.assertEqual(conversion.read_old(node).docname, lowest)

    def imported(self, title: str, raw: bytes, refused: bool = False) -> tuple[str, list[dict]]:
        """Import `raw` as "Open as spreadsheet" does; the node, and the conversions the import queued.

        `refused` makes the queue raise, as a full queue or a Redis outage does."""
        root = drive.ensure_personal_root(OWNER)
        parent = frappe.db.get_value("Drive Root", root, "node")
        source = drive.store_file(parent, title, io.BytesIO(raw))
        refusal = frappe.QueueOverloaded if refused else None
        with patch.object(scheduling, "enqueue", side_effect=refusal) as enqueue:
            node = drive.import_document(
                parent, f"Imported {uuid.uuid4().hex[:8]}", content_doctype="Sheet", from_node=source
            )
        frappe.db.commit()
        self.addCleanup(self.delete_log, node)
        queued = [call.kwargs for call in enqueue.call_args_list if call.args[0] == CONVERT_ONE]
        return node, queued

    def run_queued(self, queued: list[dict]) -> None:
        """Run the queued jobs as the worker would."""
        for kwargs in queued:
            frappe.get_attr(CONVERT_ONE)(app=kwargs["app"], node=kwargs["node"])

    def test_an_imported_xlsx_is_converted_by_the_job_its_import_queues(self):
        node, queued = self.imported("book.xlsx", xlsx_bytes())

        self.assertEqual(len(queued), 1)
        self.assertEqual((queued[0]["app"], queued[0]["node"]), (sheets_content.APP, node))
        self.assertTrue(queued[0]["enqueue_after_commit"])
        self.run_queued(queued)

        snapshot = logged.live_checkpoint(sheets_content.APP, node)
        assert snapshot is not None
        self.assertEqual(
            cells_of(snapshot[1]),
            {
                "Data": {
                    "A1": "Name",
                    "B1": "Amount",
                    "A2": "Rent",
                    "B2": "1200",
                    "A3": "Total",
                    "B3": "=SUM(B2:B2)",
                },
                "Second": {"A1": "hello"},
            },
        )
        self.assertEqual(self.records(node), (("converted", None),))

    def test_an_imported_csv_is_converted_by_the_job_its_import_queues(self):
        node, queued = self.imported("list.csv", b"Name,Amount\nRent,1200\n")

        self.assertEqual(len(queued), 1)
        self.run_queued(queued)

        snapshot = logged.live_checkpoint(sheets_content.APP, node)
        assert snapshot is not None
        [cells] = cells_of(snapshot[1]).values()
        self.assertEqual(cells, {"A1": "Name", "B1": "Amount", "A2": "Rent", "B2": "1200"})

    def test_the_job_converts_an_import_its_importer_cannot_edit(self):
        node, queued = self.imported("book.xlsx", xlsx_bytes())
        stranger = "sheets-collab-stranger@example.com"
        ensure_user(stranger)
        frappe.set_user(stranger)

        self.run_queued(queued)

        self.assertIsNotNone(log.find(sheets_content.APP, node))
        self.assertEqual(self.records(node), (("converted", None),))

    def test_an_import_survives_a_queue_that_refuses_its_conversion(self):
        node, _queued = self.imported("list.csv", b"Name,Amount\nRent,1200\n", refused=True)

        self.assertEqual(frappe.db.get_value("Drive Node", node, "content_doctype"), "Sheet")
        self.assertIsNone(log.find(sheets_content.APP, node))
