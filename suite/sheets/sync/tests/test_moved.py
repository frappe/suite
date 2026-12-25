import hashlib
import json
import struct
import uuid
from datetime import timedelta
from unittest.mock import patch

import frappe
import pycrdt
from frappe.tests import IntegrationTestCase
from frappe.utils import background_jobs, now_datetime
from frappe.utils.background_jobs import get_job

from suite import content, drive
from suite.content import jobs, log, logged, scheduling, tables, touches
from suite.content.http import routes
from suite.sheets import content as sheets_content
from suite.sheets.content.tests.test_pushes import call_route, opened
from suite.sheets.drive import typed_workbook
from suite.sheets.sync.old_log import mark_moved
from suite.sheets.sync.tests.support import keep_new_sheets_on_todays_sync, remove_test_users
from suite.tests.utils import ensure_user

APP = sheets_content.APP
OWNER = "sheets-moved-owner@example.com"
TWO_DAYS = timedelta(days=2)


def type_in(text: str):
    def change(doc: pycrdt.Doc) -> None:
        doc.get("inputs", type=pycrdt.Map)["s1:e1:e1"] = text

    return change


class Tab:
    """A browser tab that opened the sheet before it moved."""

    def __init__(self, node: str) -> None:
        self.node = node
        self.sid = uuid.uuid4().hex
        answer = call_route(routes.sessions_post, node, json.dumps({"sid": self.sid}).encode())
        self.client_id = json.loads(answer.get_data())["client_id"]
        self.header, self.state = opened(node)
        self.seq = 0

    def edit(self, text: str) -> bytes:
        """Type `text`, and answer the push that saves it."""
        doc: pycrdt.Doc = pycrdt.Doc(client_id=self.client_id)
        doc.apply_update(self.state)
        seen = doc.get_state()
        type_in(text)(doc)
        payload = doc.get_update(seen)
        self.seq += 1
        fields = {
            "lineage": self.header["lineage"],
            "expected_user": frappe.session.user,
            "sid": self.sid,
            "from": self.seq,
            "to": self.seq,
            "cid": self.client_id,
            "seen_rev": 0,
            "schema": sheets_content.SCHEMA.version,
            "shas": [hashlib.sha256(payload).hexdigest()],
        }
        encoded = json.dumps(fields).encode()
        self.state = doc.get_update()
        return struct.pack(">I", len(encoded)) + encoded + payload

    def send(self, push: bytes) -> tuple[int, dict]:
        answer = call_route(routes.updates_post, self.node, push)
        return answer.status_code, json.loads(answer.get_data())


class TestMovedSheet(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.addClassCleanup(remove_test_users, OWNER)
        ensure_user(OWNER)
        logged.ensure_tables()
        frappe.db.commit()

    def setUp(self):
        super().setUp()
        keep_new_sheets_on_todays_sync(self)
        self.hold_jobs()
        sheets_content.turn_on()
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        root = drive.ensure_personal_root(OWNER)
        parent = frappe.db.get_value("Drive Root", root, "node")
        self.node = drive.create_document(parent, f"Moved {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        frappe.db.commit()
        self.addCleanup(self.delete_log)
        self.doc_id = log.find(APP, self.node).id

    def hold_jobs(self):
        """Queue the test's jobs where no worker takes them, so each runs only when the test runs it."""
        unread = background_jobs.generate_qname(f"held-{uuid.uuid4().hex}")
        held = patch.object(background_jobs, "generate_qname", return_value=unread)
        held.start()
        self.addCleanup(held.stop)
        self.addCleanup(lambda: background_jobs.get_queue("default").delete(delete_jobs=True))

    def delete_log(self):
        for kind in tables.LOG_KINDS:
            frappe.db.sql(f"DELETE FROM `{tables.table(APP, kind)}` WHERE `doc_id` = %s", self.doc_id)

        frappe.db.sql(f"DELETE FROM `{tables.table(APP, 'doc')}` WHERE `id` = %s", self.doc_id)
        frappe.db.commit()

    def doc(self) -> frappe._dict:
        [row] = frappe.db.sql(
            f"SELECT * FROM `{tables.table(APP, 'doc')}` WHERE `id` = %s", self.doc_id, as_dict=True
        )
        return row

    def set_doc(self, **values) -> None:
        pairs = ", ".join(f"`{column}` = %s" for column in values)
        frappe.db.sql(
            f"UPDATE `{tables.table(APP, 'doc')}` SET {pairs} WHERE `id` = %s",
            (*values.values(), self.doc_id),
        )
        frappe.db.commit()

    def move(self) -> None:
        jobs.compact(APP, self.doc_id)
        self.assertTrue(mark_moved(self.doc_id, int(self.doc().head_rev)))
        frappe.db.commit()

    def stored(self) -> dict:
        """Everything the old system keeps of the sheet."""
        kept = {
            kind: frappe.db.sql(f"SELECT * FROM `{tables.table(APP, kind)}` WHERE `doc_id` = %s", self.doc_id)
            for kind in ("update", "checkpoint", "projection", "copy", "stage", "recovery")
        }
        sheet = frappe.db.sql(
            "SELECT `content`, `html`, `modified` FROM `tabSheet` WHERE `node` = %s", self.node
        )
        versions = len(drive.list_versions(self.node)["rows"])
        return {**kept, "doc": self.doc(), "sheet": sheet, "versions": versions}

    def test_an_open_tab_is_told_to_reopen_and_its_unsaved_edit_is_refused(self):
        tab = Tab(self.node)
        saved = tab.edit("saved")
        _status, first_answer = tab.send(saved)
        unsaved = tab.edit("never saved")
        self.move()
        before = self.stored()

        with self.subTest("a pull"):
            frame = call_route(routes.updates_get, self.node).get_data()
            (length,) = struct.unpack(">I", frame[:4])
            self.assertEqual(json.loads(frame[4 : 4 + length])["state"], "rebuild")

        with self.subTest("a push"):
            self.assertEqual(tab.send(unsaved), (409, {"collab": "moved"}))

        with self.subTest("a push saved before the move, sent again"):
            status, again = tab.send(saved)
            self.assertEqual((status, again["dup"], again["rev"]), (200, True, first_answer["rev"]))

        with self.subTest("opening the old document"):
            response = call_route(routes.document_get, self.node)
            self.assertEqual(
                (response.status_code, json.loads(response.get_data())), (409, {"collab": "moved"})
            )

        self.assertEqual(self.stored(), before)

    def test_a_restore_cannot_begin(self):
        content.write(APP, self.node, type_in("one"))
        drive.take_version(self.node, kind="milestone", label="First")
        frappe.db.commit()
        self.move()
        body = json.dumps({"seen_rev": int(self.doc().head_rev), "version": 1}).encode()

        response = call_route(routes.restore_post, self.node, body)

        self.assertEqual((response.status_code, json.loads(response.get_data())), (409, {"collab": "moved"}))
        self.assertEqual(self.doc().mode, "moved")

    def test_the_old_jobs_leave_it_alone(self):
        for text in ("one", "two", "three"):
            content.write(APP, self.node, type_in(text))

        log_rows = tables.table(APP, "update")
        long_ago = now_datetime() - TWO_DAYS
        frappe.db.sql(f"UPDATE `{log_rows}` SET `created` = %s WHERE `doc_id` = %s", (long_ago, self.doc_id))
        self.set_doc(touched_at=long_ago, touched_rev=1, versioned_at=long_ago, versioned_rev=1, copy_owed=1)
        self.move()
        before = self.stored()
        queued = []

        with patch.object(
            scheduling, "enqueue", side_effect=lambda *_args, **job: queued.append(job.get("doc_id"))
        ):
            jobs.sweep()

        for job in (
            jobs.compact,
            jobs.judge,
            jobs.check_render,
            jobs.render_owed,
            jobs.zip_base,
            jobs.delete_purged,
        ):
            with self.subTest(job.__name__):
                job(APP, self.doc_id)
                self.assertEqual(self.stored(), before)

        jobs.trim(APP)
        jobs.convert_one(APP, self.node)

        self.assertNotIn(self.doc_id, queued)
        self.assertEqual(self.stored(), before)

    def test_a_version_that_fails_while_the_sheet_moves_is_not_tried_again(self):
        content.write(APP, self.node, type_in("one"))
        self.set_doc(versioned_at=now_datetime() - TWO_DAYS, versioned_rev=0)

        def move_and_fail(*_args, **_kwargs):
            self.move()
            raise drive.DriveOverQuota("The drive is full")

        with patch.object(drive, "take_version", side_effect=move_and_fail):
            touches.follow(APP, self.doc_id, touches.VERSION)

        self.assertEqual((self.doc().mode, self.doc().versioned_rev), ("moved", 1))

    def test_a_sheet_whose_seed_job_is_still_queued_cannot_be_marked_moved(self):
        scheduling.enqueue(
            "suite.sheets.content.conversion.seed",
            f"suite-sheets-seed-{self.node}",
            node=self.node,
            workbook=typed_workbook([["one"]], {}),
            enqueue_after_commit=True,
        )
        frappe.db.commit()
        self.assertFalse(mark_moved(self.doc_id, 0))

        get_job(f"suite-sheets-seed-{self.node}").delete()

        self.assertTrue(mark_moved(self.doc_id, 0))

    def test_only_a_settled_sheet_can_be_marked_moved(self):
        content.write(APP, self.node, type_in("one"))
        self.assertFalse(mark_moved(self.doc_id, 1), "not compacted")
        jobs.compact(APP, self.doc_id)
        self.assertFalse(mark_moved(self.doc_id, 2), "another head")
        self.set_doc(suspect="client")
        self.assertFalse(mark_moved(self.doc_id, 1), "suspect")
        self.set_doc(suspect=None, mode="restoring", restore_deadline=now_datetime() + timedelta(minutes=1))
        self.assertFalse(mark_moved(self.doc_id, 1), "a restore under way")
        self.assertEqual(self.doc().mode, "restoring")

        self.set_doc(restore_deadline=now_datetime() - timedelta(minutes=1))
        self.assertTrue(mark_moved(self.doc_id, 1), "an abandoned restore")
        self.assertFalse(mark_moved(self.doc_id, 1), "already moved")
