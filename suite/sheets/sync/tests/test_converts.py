import contextlib
import gzip
import json
import struct
import time
import uuid
from unittest.mock import patch

import frappe
import pycrdt
from frappe.tests import IntegrationTestCase
from frappe.utils.background_jobs import create_job_id, get_queue
from frappe.utils.logging import connection_for
from rq.executions import Execution
from rq.job import Job, JobStatus
from rq.registry import StartedJobRegistry

from suite import content, drive
from suite.content import Refusal, conversions, live, log, logged, tables
from suite.content.http import routes
from suite.sheets import content as sheets_content
from suite.sheets.content.tests.support import DEVELOP_BODY, in_job, require_converter
from suite.sheets.content.tests.test_pushes import call_route
from suite.sheets.doctype.sheet.storage import encode_sheets_data
from suite.sheets.sync import contents, converts, fast_copies, node, places, rows, upgrades, versions
from suite.sheets.sync.systems import system_of
from suite.sheets.sync.tests.support import (
    add_sheet,
    delete_sheet,
    keep_new_sheets_on_todays_sync,
    remove_test_users,
)
from suite.sheets.sync.tests.test_moved import Tab
from suite.tests.utils import ensure_user

APP = sheets_content.APP
OWNER = "sheets-converts-owner@example.com"
OUT_OF_DATE = "Sheets: the converter bundle is out of date, rebuild it"
STALE = "the converter failed: the built converter is of another version"


def type_in_first_cell(text: str):
    def change(doc: pycrdt.Doc) -> None:
        sheet = doc.get("sheets", type=pycrdt.Array)[0]
        row = doc.get("rows", type=pycrdt.Map)[sheet][0]
        col = doc.get("cols", type=pycrdt.Map)[sheet][0]
        doc.get("inputs", type=pycrdt.Map)[f"{sheet}:{row}:{col}"] = text

    return change


class TestConvertAll(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.addClassCleanup(remove_test_users, OWNER)
        ensure_user(OWNER)
        logged.ensure_tables()
        connection_for("Error Log")
        frappe.db.commit()

    def setUp(self):
        super().setUp()
        require_converter(self)
        in_job(self)
        if log.mode(APP) != "on":
            sheets_content.turn_on()
            frappe.db.commit()
        keep_new_sheets_on_todays_sync(self)
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        self.started = frappe.utils.now_datetime()

    def old_sheet(self, sheets_data: str = DEVELOP_BODY, *, logged_in: bool = True) -> str:
        """A sheet on today's sync with `sheets_data` as its body; with `logged_in`, converted to its log there."""
        root = drive.ensure_personal_root(OWNER)
        parent = frappe.db.get_value("Drive Root", root, "node")
        node_name = drive.create_document(parent, f"Convert {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        frappe.db.commit()
        self.addCleanup(self.delete_everything, node_name)
        self.delete_log(node_name)
        docname = frappe.db.get_value("Drive Node", node_name, "content_docname")
        frappe.db.set_value("Sheet", docname, "sheets_data", encode_sheets_data(sheets_data))
        frappe.db.commit()
        if logged_in:
            self.assertEqual(conversions.convert_document(APP, node_name, opened=True), "converted")
            frappe.db.commit()
        return node_name

    def delete_log(self, node_name: str) -> None:
        doc = log.find(APP, node_name)
        if doc:
            for kind in tables.LOG_KINDS:
                frappe.db.sql(f"DELETE FROM `{tables.table(APP, kind)}` WHERE `doc_id` = %s", doc.id)
            frappe.db.sql(f"DELETE FROM `{tables.table(APP, 'doc')}` WHERE `id` = %s", doc.id)
        frappe.db.commit()

    def delete_everything(self, node_name: str) -> None:
        doc = rows.find_doc(node_name)
        if doc:
            delete_sheet(doc.id)
        self.delete_log(node_name)
        frappe.db.sql(f"DELETE FROM `{tables.table(APP, 'conversion')}` WHERE `node` = %s", node_name)
        frappe.db.commit()

    def convert_all(self, nodes: list[str]) -> dict:
        frappe.set_user("Administrator")
        try:
            return converts.convert_all(nodes)
        finally:
            frappe.set_user(OWNER)

    def hourly(self, *, running: bool | None = False) -> list[str] | None:
        """Run the hourly retry as the scheduler does; answer the sheets it queued, None when it queued nothing.
        `running` None reads the convert job's real state in the queue."""
        frappe.set_user("Administrator")
        try:
            with (
                patch.object(converts, "is_job_enqueued", return_value=running)
                if running is not None
                else contextlib.nullcontext(),
                patch.object(frappe, "enqueue") as enqueue,
            ):
                converts.retry_left()
        finally:
            frappe.set_user(OWNER)
        if not enqueue.call_args_list:
            return None
        (call,) = enqueue.call_args_list
        self.assertEqual(
            (call.args[0], call.kwargs["queue"], call.kwargs["job_id"], call.kwargs["deduplicate"]),
            ("suite.sheets.sync.converts.convert_all", "long", "suite-sheets-convert-all", True),
        )
        self.assertTrue(call.kwargs["queued"])
        return call.kwargs["nodes"]

    def run_queued(self, queued: list[str], mine: list[str]) -> dict:
        """Run the queued convert on this test's sheets only, as the long worker would."""
        frappe.set_user("Administrator")
        try:
            return converts.convert_all([node for node in queued if node in mine], queued=True)
        finally:
            frappe.set_user(OWNER)

    def body_rev_of(self, doc_id: str) -> int | None:
        return frappe.db.sql(f"SELECT `body_rev` FROM `{tables.table(APP, 'doc')}` WHERE `id` = %s", doc_id)[
            0
        ][0]

    def html_of(self, node_name: str) -> str:
        return frappe.db.get_value("Sheet", {"node": node_name}, "html") or ""

    def test_a_sheet_on_todays_sync_opens_on_the_new_one_with_what_it_holds_now(self):
        sheet = self.old_sheet()
        content.write(APP, sheet, type_in_first_cell("Typed after the conversion"))
        before = log.find(APP, sheet)
        self.assertNotEqual(self.body_rev_of(before.id), before.head_rev)

        outcome = self.convert_all([sheet])

        self.assertEqual(outcome, {"converted": {sheet: []}, "failed": {}})
        self.assertEqual(system_of(sheet), "new")
        moved = log.find(APP, sheet)
        self.assertEqual((moved.mode, self.body_rev_of(moved.id)), ("moved", moved.head_rev))
        doc = rows.find_doc(sheet)
        self.assertEqual([tab.name for tab in rows.load_tabs(doc.id).values()], ["Budget", "Q1_Q2"])
        html = self.html_of(sheet)
        self.assertIn("Typed after the conversion", html)
        self.assertIn("Rent", html)
        self.assertIn("=Budget!B2*2", html)

    def test_a_sheet_never_opened_on_todays_sync_converts_from_its_old_body(self):
        sheet = self.old_sheet(logged_in=False)

        self.assertEqual(self.convert_all([sheet])["converted"], {sheet: []})

        self.assertEqual(system_of(sheet), "new")
        self.assertIn("Rent", self.html_of(sheet))

    def test_a_sheet_whose_old_body_today_s_sync_refused_is_listed_with_that_reason(self):
        sheet = self.old_sheet(logged_in=False)
        refused = frappe._dict(outcome="check", reason="values differ")

        with (
            patch.object(converts.conversions, "convert_document", return_value=None),
            patch.object(converts.conversions, "refused_attempt", return_value=refused),
        ):
            outcome = self.convert_all([sheet])

        self.assertEqual(outcome["failed"], {sheet: "its old body did not convert (check: values differ)"})
        self.assertEqual(system_of(sheet), "old")

    def test_a_sheet_of_20000_cells_gets_its_fast_file(self):
        self.enterContext(patch.dict(frappe.local.conf, {"storage_v2": 1}))
        body = {"sheet": {"v": 2, "sheets": {"Big": {"rows": {str(r): ["1"] * 10 for r in range(2_000)}}}}}
        sheet = self.old_sheet(json.dumps(body))

        self.convert_all([sheet])

        self.assertTrue(fast_copies.exists(rows.find_doc(sheet).id, 0))

    def test_a_sheet_that_fails_is_listed_and_left_as_it_was_while_the_rest_convert(self):
        failing, fine = self.old_sheet(), self.old_sheet()
        asked = node.ask
        calls = iter([node.NodeFailed("exit 1: boom"), None])

        def ask(header, parts, *args, **kwargs):
            failed = next(calls)
            if failed:
                raise failed
            return asked(header, parts, *args, **kwargs)

        with patch.object(converts.node_child, "ask", ask):
            outcome = self.convert_all([failing, fine])

        self.assertEqual(outcome["converted"], {fine: []})
        self.assertEqual(outcome["failed"], {failing: "the converter failed: exit 1: boom"})
        self.assertEqual(system_of(failing), "old")
        self.assertEqual(log.find(APP, failing).mode, "active")
        self.assertEqual(system_of(fine), "new")

    def error_logs(self, filters: dict) -> list[str]:
        return connection_for("Error Log").get_all(
            "Error Log", filters=filters, pluck="error", order_by="creation desc"
        )

    def test_each_sheet_that_stays_and_the_outcome_go_to_the_error_log(self):
        failing, fine = self.old_sheet(logged_in=False), self.old_sheet(logged_in=False)
        convert = converts.convert

        def fail_one(sheet: str) -> list[str]:
            if sheet == failing:
                raise converts.ConvertFailed("its log can't be read")
            return convert(sheet)

        with patch.object(converts, "convert", fail_one):
            self.convert_all([failing, fine])

        self.assertEqual(
            self.error_logs({"method": converts.STAYS, "reference_name": failing}),
            [f"{failing}: its log can't be read"],
        )
        self.assertEqual(self.error_logs({"method": converts.STAYS, "reference_name": fine}), [])
        self.assertEqual(self.error_logs({"method": converts.FINISHED})[0], "Converted 1, failed 1")

    def test_a_sheet_whose_log_could_not_be_compacted_stays_on_todays_sync(self):
        sheet = self.old_sheet()
        content.write(APP, sheet, type_in_first_cell("Not compacted"))
        reasons = {
            0: "its log could not be compacted; run again",
            10**9: "today's sync keeps only an unchecked copy of it, so it needs a convert of its own",
        }

        for fallback, reason in reasons.items():
            with (
                self.subTest(reason),
                patch.object(converts.content_jobs, "compact"),
                patch.object(converts, "fallback_rev", return_value=fallback),
            ):
                self.assertEqual(self.convert_all([sheet])["failed"], {sheet: reason})
                self.assertEqual(system_of(sheet), "old")
                self.assertEqual(log.find(APP, sheet).mode, "active")

    def test_running_it_again_converts_nothing_and_changes_no_sheet(self):
        sheet = self.old_sheet()
        self.convert_all([sheet])
        doc = rows.find_doc(sheet)
        before = (doc, self.html_of(sheet), log.find(APP, sheet))

        self.assertEqual(self.convert_all([sheet]), {"converted": {}, "failed": {}})

        self.assertEqual((rows.find_doc(sheet), self.html_of(sheet), log.find(APP, sheet)), before)

    def test_a_sheet_already_on_the_new_sync_is_left_alone(self):
        sheet = self.old_sheet(logged_in=False)
        doc_id = add_sheet(sheet)
        before = rows.find_doc(sheet)

        self.assertEqual(self.convert_all([sheet]), {"converted": {}, "failed": {}})

        self.assertEqual(rows.find_doc(sheet), before)
        self.assertIsNone(log.find(APP, sheet))
        self.assertEqual(before.id, doc_id)

    def test_an_open_tab_is_told_to_reload(self):
        sheet = self.old_sheet()
        tab = Tab(sheet)
        unsaved = tab.edit("never saved")

        with patch.object(live.frappe, "publish_realtime") as published:
            self.convert_all([sheet])

        self.assertIn("suite_collab_ctl", [call.args[0] for call in published.call_args_list])
        frame = call_route(routes.updates_get, sheet).get_data()
        (length,) = struct.unpack(">I", frame[:4])
        self.assertEqual(json.loads(frame[4 : 4 + length])["state"], "rebuild")
        self.assertEqual(tab.send(unsaved), (409, {"collab": "moved"}))

    def pre_move_version(self) -> tuple[str, int, str]:
        """A converted sheet, a version of it saved before the move, and a new copy of the sheet."""
        sheet = self.old_sheet()
        content.write(APP, sheet, type_in_first_cell("Before the move"))
        seq = drive.take_version(sheet, kind="milestone", label="Before the move")
        content.write(APP, sheet, type_in_first_cell("Typed later"))
        frappe.db.commit()
        self.convert_all([sheet])
        parent = frappe.db.get_value("Drive Node", sheet, "parent_node")
        copied = drive.copy(sheet, parent, title=f"Copy {uuid.uuid4().hex[:8]}")
        frappe.db.commit()
        self.addCleanup(self.delete_everything, copied)
        return sheet, seq, copied

    def copied_cells(self, copied: str) -> bytes:
        copy = contents.read(rows.find_doc(copied).id)
        return b"".join(gzip.decompress(file) for file in copy.copies[copy.copy_rev])

    def test_a_version_from_before_the_move_starts_a_copy_and_says_why_it_is_not_restored(self):
        sheet, seq, copied = self.pre_move_version()

        versions.start_from_version(copied, sheet, seq)

        held = self.copied_cells(copied)
        self.assertIn(b"Before the move", held)
        self.assertNotIn(b"Typed later", held)
        self.assertIn(b"Rent", held)
        with self.assertRaises(Refusal) as refused:
            versions.prepared(sheet, seq)
        self.assertEqual(refused.exception.body, {"collab": "old_version"})

    def test_a_copy_from_before_the_move_is_refused_while_every_place_is_taken(self):
        sheet, seq, copied = self.pre_move_version()

        with patch.object(places, "PLACES", 1), places.place_now():
            with self.assertRaises(Refusal) as refused:
                versions.start_from_version(copied, sheet, seq)

        self.assertEqual(refused.exception.body, {"collab": "busy"})
        self.assertIn(b"Typed later", self.copied_cells(copied))

    def test_the_retry_runs_every_hour(self):
        self.assertIn("suite.sheets.sync.converts.retry_left", frappe.get_hooks("scheduler_events")["hourly"])

    def test_sheets_a_killed_convert_left_behind_convert_on_the_next_hourly_run(self):
        done, *left = [self.old_sheet(), self.old_sheet(logged_in=False), self.old_sheet()]
        convert = converts.convert

        def killed_after_the_first(node: str) -> list[str]:
            if node != done:
                raise SystemExit("worker restarted")
            return convert(node)

        with patch.object(converts, "convert", killed_after_the_first), self.assertRaises(SystemExit):
            self.convert_all([done, *left])
        frappe.db.rollback()
        self.assertEqual([system_of(sheet) for sheet in (done, *left)], ["new", "old", "old"])
        self.assertEqual(self.error_logs({"reference_name": ["in", [done, *left]]}), [])
        self.assertEqual(self.error_logs({"method": converts.FINISHED, "creation": [">", self.started]}), [])

        queued = self.hourly() or []

        self.assertNotIn(done, queued)
        self.assertLessEqual(set(left), set(queued))
        self.assertEqual(self.run_queued(queued, left)["converted"], {sheet: [] for sheet in left})
        self.assertEqual([system_of(sheet) for sheet in left], ["new", "new"])
        self.assertTrue(set(left).isdisjoint(self.hourly() or []))

    def killed_convert_job(self) -> tuple[Job, StartedJobRegistry]:
        """The convert job as RQ holds it after its worker was killed mid-run: started, no heartbeat for 2 minutes."""
        queue = get_queue(converts.QUEUE)
        job = Job.create(
            converts.CONVERT_ALL,
            id=create_job_id(converts.JOB_ID),
            connection=queue.connection,
            origin=queue.name,
        )
        job.set_status(JobStatus.STARTED)
        job.save()
        registry = StartedJobRegistry(queue=queue)
        with queue.connection.pipeline() as pipeline:
            execution = Execution.create(job, 90, pipeline=pipeline)
            pipeline.execute()
        self.addCleanup(job.delete)
        self.addCleanup(registry.remove_execution, execution)
        queue.connection.zadd(registry.key, {execution.composite_key: time.time() - 120}, xx=True)
        return job, registry

    def test_a_killed_convert_job_holds_the_retry_only_until_the_queue_marks_it_failed(self):
        sheet = self.old_sheet()
        job, registry = self.killed_convert_job()

        self.assertIsNone(self.hourly(running=None))

        registry.cleanup()

        self.assertEqual(job.get_status(), JobStatus.FAILED)
        self.assertIn(sheet, self.hourly(running=None) or [])

    def test_with_no_sheet_left_it_reads_once_and_queues_and_logs_nothing(self):
        logs = connection_for("Error Log")
        before = logs.count("Error Log")

        with (
            patch.object(converts, "left_behind", return_value=[]) as left_behind,
            patch.object(converts, "is_old") as is_old,
        ):
            self.assertIsNone(self.hourly())

        left_behind.assert_called_once_with()
        is_old.assert_not_called()
        self.assertEqual(logs.count("Error Log"), before)

    def test_it_queues_nothing_while_a_convert_is_queued_or_running(self):
        self.old_sheet()

        self.assertIsNone(self.hourly(running=True))

    def test_a_site_whose_config_still_names_the_old_setting_retries_too(self):
        old = self.old_sheet()

        with patch.dict(frappe.local.conf, sheets_new_sync="off"):
            self.assertIn(old, self.hourly())

    def test_an_import_waiting_to_start_is_not_queued(self):
        waiting, old = self.old_sheet(), self.old_sheet()

        with patch.object(converts.imports, "is_waiting", side_effect=lambda node: node == waiting):
            queued = self.hourly() or []

        self.assertNotIn(waiting, queued)
        self.assertIn(old, queued)

    def test_a_sheet_that_fails_three_times_is_left_alone_with_one_error_log_entry(self):
        sheet = self.old_sheet()

        with patch.object(converts, "convert", side_effect=converts.ConvertFailed("its log can't be read")):
            for _ in range(3):
                queued = self.hourly() or []
                self.assertIn(sheet, queued)
                self.run_queued(queued, [sheet])
            self.assertNotIn(sheet, self.hourly() or [])
            self.convert_all([sheet])

        self.assertEqual(len(self.error_logs({"method": converts.STAYS, "reference_name": sheet})), 4)
        (given_up,) = self.error_logs({"method": converts.GIVEN_UP, "reference_name": sheet})
        self.assertIn(sheet, given_up)
        self.assertEqual((system_of(sheet), log.find(APP, sheet).mode), ("old", "active"))

    def test_a_sheet_that_kills_the_convert_job_uses_up_its_tries_and_stops_holding_back_the_rest(self):
        bad, good = self.old_sheet(), self.old_sheet()
        convert = converts.convert

        def killed_on_bad(node: str) -> list[str]:
            if node == bad:
                raise SystemExit("worker ran out of memory")
            return convert(node)

        with patch.object(converts, "convert", killed_on_bad):
            for _ in range(converts.MAX_TRIES):
                queued = self.hourly() or []
                self.assertIn(bad, queued)
                with self.assertRaises(SystemExit):
                    self.run_queued(queued, [bad, good])
                frappe.db.rollback()

        queued = self.hourly() or []

        self.assertNotIn(bad, queued)
        self.assertIn(good, queued)
        self.assertEqual(len(self.error_logs({"method": converts.STAYS, "reference_name": bad})), 3)
        self.assertEqual(len(self.error_logs({"method": converts.GIVEN_UP, "reference_name": bad})), 1)
        self.assertEqual(system_of(bad), "old")

    def test_a_run_by_hand_charges_no_try_to_the_sheet_it_is_converting(self):
        sheet = self.old_sheet()

        def checked_mid_run(node: str) -> list[str]:
            with (
                patch.object(converts, "is_job_enqueued", return_value=False),
                patch.object(frappe, "enqueue"),
            ):
                converts.retry_left()
            raise SystemExit("stopped by hand")

        with patch.object(converts, "convert", checked_mid_run), self.assertRaises(SystemExit):
            self.convert_all([sheet])
        frappe.db.rollback()

        self.assertEqual(self.error_logs({"method": converts.STAYS, "reference_name": sheet}), [])
        self.assertIn(sheet, self.hourly() or [])

    def test_a_third_failure_in_a_run_by_hand_also_names_the_sheet(self):
        sheet = self.old_sheet()

        with patch.object(converts, "convert", side_effect=converts.ConvertFailed("its log can't be read")):
            for _ in range(3):
                self.convert_all([sheet])

        self.assertNotIn(sheet, self.hourly() or [])
        self.assertEqual(len(self.error_logs({"method": converts.GIVEN_UP, "reference_name": sheet})), 1)

    def test_a_converter_bundle_of_another_version_uses_up_no_try_and_is_logged_once_an_hour(self):
        sheets = [self.old_sheet(), self.old_sheet()]
        frappe.cache.delete_value("suite_sheets_converter_out_of_date")
        self.addCleanup(frappe.cache.delete_value, "suite_sheets_converter_out_of_date")

        with (
            patch.object(upgrades, "APPLY_VERSION", upgrades.APPLY_VERSION + 1),
            patch.object(converts.node_child, "ask", wraps=node.ask) as ask,
        ):
            for _ in range(converts.MAX_TRIES + 1):
                queued = self.hourly() or []
                self.assertLessEqual(set(sheets), set(queued))
                ask.reset_mock()
                self.assertEqual(self.run_queued(queued, sheets)["failed"], {})
                self.assertEqual(ask.call_count, 1, "the run stops at the first sheet")

        self.assertEqual([system_of(sheet) for sheet in sheets], ["old", "old"])
        self.assertEqual(self.error_logs({"method": converts.STAYS, "reference_name": ["in", sheets]}), [])
        self.assertEqual(len(self.error_logs({"method": OUT_OF_DATE, "creation": [">", self.started]})), 1)
        self.assertEqual(self.convert_all(sheets)["converted"], {sheet: [] for sheet in sheets})

    def test_the_update_forgets_only_the_tries_a_stale_converter_used_up_and_queues_those_sheets(self):
        from suite.sheets.patches import retry_sheets_a_stale_converter_left as patch_module

        stale_only, real_only, both = self.old_sheet(), self.old_sheet(), self.old_sheet()
        real = "the converter failed: exit 1: boom"
        for sheet, reasons in (
            (stale_only, [STALE] * 3),
            (real_only, [real] * 3),
            (both, [STALE, STALE, real]),
        ):
            for reason in reasons:
                frappe.log_error(
                    title=converts.STAYS,
                    message=f"{sheet}: {reason}",
                    reference_doctype="Drive Node",
                    reference_name=sheet,
                )
            frappe.log_error(
                title=converts.GIVEN_UP, message=sheet, reference_doctype="Drive Node", reference_name=sheet
            )
        many = [f"stale-{uuid.uuid4().hex[:10]}" for _ in range(25)]
        for sheet in many:
            for title, message in ((converts.STAYS, f"{sheet}: {STALE}"), (converts.GIVEN_UP, sheet)):
                frappe.log_error(
                    title=title, message=message, reference_doctype="Drive Node", reference_name=sheet
                )
        frappe.db.commit()
        self.assertEqual([converts.tries(sheet) for sheet in (stale_only, real_only, both)], [3, 3, 3])

        frappe.set_user("Administrator")
        with (
            patch.object(converts, "is_job_enqueued", return_value=False),
            patch.object(frappe, "enqueue") as enqueue,
        ):
            patch_module.execute()
            frappe.db.commit()
        frappe.set_user(OWNER)

        self.assertEqual([converts.tries(sheet) for sheet in (stale_only, real_only, both)], [0, 3, 1])
        self.assertEqual(
            self.error_logs({"method": converts.STAYS, "reference_name": both}), [f"{both}: {real}"]
        )
        given_up = [
            len(self.error_logs({"method": converts.GIVEN_UP, "reference_name": sheet}))
            for sheet in (stale_only, real_only, both)
        ]
        self.assertEqual(given_up, [0, 1, 0])
        self.assertEqual(self.error_logs({"reference_name": ["in", many]}), [])
        queued = enqueue.call_args.kwargs["nodes"]
        self.assertIn(stale_only, queued)
        self.assertIn(both, queued)
        self.assertNotIn(real_only, queued)
