import gzip
from datetime import timedelta
from pathlib import Path
from threading import Thread
from unittest.mock import patch

import frappe
import orjson
from frappe import storage
from frappe.tests import IntegrationTestCase
from frappe.utils import now_datetime
from frappe.utils.logging import connection_for

import suite
from suite.content import checker, convert
from suite.sheets import content as sheets_content
from suite.sheets.sync import copies, copy_jobs, fast_copies, node, places, saves, upgrades
from suite.sheets.sync.tables import ensure_tables
from suite.sheets.sync.tests.support import OpenSheet, add_sheet, delete_sheet, typed

FORMAT_UNDO = Path(suite.__file__).parents[1] / "frontend/src/apps/sheets/sync/__fixtures__/format-undo.json"
HAS_NODE = checker.usable_node(convert.NODE_MIN) and sheets_content.CONVERTER_BUILD.is_file()


class SheetCase(OpenSheet, IntegrationTestCase):
    """A sheet on the new sync that one browser changes, with its jobs run by hand."""

    def setUp(self):
        super().setUp()
        ensure_tables()
        self.node = frappe.generate_hash(length=20)
        self.doc_id = add_sheet(self.node)
        self.addCleanup(delete_sheet, self.doc_id)
        self.start_session()
        asked = patch.object(places, "request_calculation")
        self.asked = asked.start()
        self.addCleanup(asked.stop)
        self.addCleanup(frappe.cache.delete_value, copy_jobs.TRIED_KEY.format(self.doc_id))


class TestCopyJobs(SheetCase):
    def setUp(self):
        super().setUp()
        if not HAS_NODE:
            self.skipTest("needs Node and the built Sheets converter")

    def test_a_tab_opens_the_newest_copy_and_the_changes_after_it(self):
        self.save(
            typed(A1="7", B1="=A1*2"),
            {"op": "insert", "sheet": "0.1", "axis": "row", "ids": [self.session, 1, 1], "before": "0.1"},
        )

        copy_jobs.make_copy(self.doc_id)
        self.save(typed(A2="later"))

        opened = self.open()
        self.assertEqual((opened["copy"], opened["head"]), (1, 2))
        self.assertEqual([entry["rev"] for entry in opened["changes"]], [2])
        self.assertEqual(self.texts(), {"0.1": ["7", "=A2*2"]})
        [tab] = opened["sheet"]["head"]["tabs"]
        self.assertEqual(tab["rows"], [[self.session, 1, 1, 1], [0, 1, 500_000, 1]])

    def test_a_copy_job_that_fails_leaves_the_last_copy_in_use_and_saving_goes_on(self):
        self.save(typed(A1="one"))
        copy_jobs.make_copy(self.doc_id)
        self.save(typed(A1="two"))
        before = copies.copy_revs(self.doc_id)

        with (
            self.subTest("the code can't run"),
            patch.object(node, "ask", side_effect=node.NodeFailed("gone")),
        ):
            copy_jobs.make_copy(self.doc_id)

        with (
            self.subTest("it dies after writing the copy's files"),
            patch.object(copy_jobs, "changed_rows", side_effect=frappe.db.OperationalError("killed")),
            self.assertRaises(frappe.db.OperationalError),
        ):
            copy_jobs.make_copy(self.doc_id)

        frappe.db.rollback()
        self.assertEqual((copies.copy_revs(self.doc_id), self.doc.copy_rev), (before, 1))
        self.assertEqual(self.save(typed(A2="three")), {"seq": 3, "rev": 3})

    def test_a_copy_whose_rows_are_not_the_servers_is_refused(self):
        self.save(typed(A1="one"))
        answer = node.ask

        def with_other_rows(header: dict, parts: list[bytes]) -> dict:
            found = answer(header, parts)
            file = orjson.loads(gzip.decompress(copy_jobs.base64.b64decode(found["copy"]["files"][0])))
            file["head"]["tabs"][0]["rows"] = [[0, 2, 499_999, 1]]
            found["copy"]["files"][0] = copy_jobs.base64.b64encode(gzip.compress(orjson.dumps(file))).decode()
            return found

        with patch.object(node, "ask", with_other_rows):
            copy_jobs.make_copy(self.doc_id)

        self.assertEqual(self.doc.copy_rev, 0)

    def test_a_change_that_the_formula_engine_refuses_is_taken_back(self):
        self.save(typed(A1="kept"))
        bad = {"op": "name", "name": "not a name", "formula": "=Sheet1!$A$1", "before": None}
        self.assertEqual(self.save(bad, typed(A1="lost"))["rev"], 2)
        self.save(typed(A2="also kept"))
        epoch = self.doc.epoch

        copy_jobs.make_copy(self.doc_id)

        doc = self.doc
        self.assertEqual((doc.head_rev, doc.epoch), (4, epoch + 1))
        self.assertEqual(self.open()["changes"][-1]["change"]["voids"], 2)
        copy_jobs.make_copy(self.doc_id)
        self.assertEqual((self.open()["copy"], self.texts()), (4, {"0.1": ["kept"], "0.2": ["also kept"]}))

    def test_a_big_sheets_copy_has_a_fast_file_that_is_replaced_by_the_next_one(self):
        self.enterContext(patch.dict(frappe.local.conf, {"storage_v2": 1}))
        self.save(typed(A1="small"))
        copy_jobs.make_copy(self.doc_id)
        self.assertFalse(self.open()["fast"])
        self.assertEqual(frappe.get_all("Sheet Fast Copy", {"doc_id": self.doc_id}), [])

        self.save_big()
        copy_jobs.make_copy(self.doc_id)
        self.assertTrue(self.open()["fast"])
        self.assertGreater(len(gzip.decompress(fast_copies.load(self.doc_id, 2))), 20_000)

        self.save(typed(A1="new"))
        copy_jobs.make_copy(self.doc_id)
        self.assertEqual(frappe.get_all("Sheet Fast Copy", {"doc_id": self.doc_id}, pluck="rev"), [3])
        with patch.object(fast_copies, "APPLY_VERSION", upgrades.APPLY_VERSION + 1):
            self.assertFalse(self.open()["fast"], "another engine made it")

        with patch.object(storage, "get_driver", side_effect=RuntimeError("storage is down")):
            self.assertFalse(self.open()["fast"], "its storage fails")
            self.assertIsNone(fast_copies.load(self.doc_id, 3))

        blob = fast_copies.stored(self.doc_id, 3)
        storage.get_driver(blob.driver).delete(blob.key, is_private=True)
        self.assertFalse(self.open()["fast"], "its bytes are gone")
        self.assertIsNone(fast_copies.load(self.doc_id, 3))

    def test_a_fast_file_that_fails_leaves_the_copy_in_use_and_saving_goes_on(self):
        self.enterContext(patch.dict(frappe.local.conf, {"storage_v2": 1}))
        frappe.db.sql("INSERT INTO `tabSheet` (`name`, `node`) VALUES (%s, %s)", (self.node, self.node))
        frappe.db.commit()
        self.addCleanup(lambda: (frappe.db.delete("Sheet", {"node": self.node}), frappe.db.commit()))
        self.save_big()
        copy_jobs.make_copy(self.doc_id)
        self.save(typed(A1="next"))
        with patch.object(storage, "put_blob", side_effect=OSError("disk full")):
            copy_jobs.make_copy(self.doc_id)

        opened = self.open()
        self.assertEqual((opened["copy"], opened["fast"]), (2, False))
        self.assertEqual(frappe.get_all("Sheet Fast Copy", {"doc_id": self.doc_id}), [], "the older one")
        self.assertIn("<td>19999</td>", frappe.db.get_value("Sheet", {"node": self.node}, "html") or "")

        self.save(typed(A1="after"))
        copy_jobs.make_copy(self.doc_id)
        opened = self.open()
        self.assertEqual((opened["copy"], opened["fast"]), (3, True))

    def save_big(self):
        cells = [[f"0.{row}", "0.1", str(row), None, None] for row in range(1, 20_001)]
        self.save({"op": "set", "sheet": "0.1", "cells": cells})

    def test_a_save_while_the_copy_is_made_does_not_stop_it(self):
        self.save(typed(A1="one"))
        answer = node.ask

        def ask_while_someone_saves(header: dict, parts: list[bytes]) -> dict:
            site = frappe.local.site

            def save() -> None:
                frappe.init(site)
                frappe.connect()
                self.save(typed(A2="two"))
                frappe.destroy()

            saving = Thread(target=save)
            saving.start()
            saving.join()
            return answer(header, parts)

        with patch.object(node, "ask", ask_while_someone_saves):
            copy_jobs.make_copy(self.doc_id)

        self.assertEqual((self.doc.copy_rev, self.doc.head_rev), (1, 2))

    def test_restoring_an_older_copy_survives_the_next_copies(self):
        self.save(typed(A1="old"))
        copy_jobs.make_copy(self.doc_id)
        self.save(typed(A1="new"))
        copy_jobs.make_copy(self.doc_id)
        self.assertEqual(self.save({"op": "load", "rev": 9})["refused"], "copy")

        self.assertEqual(self.save({"op": "load", "rev": 1})["rev"], 3)
        self.save(typed(A2="after"))
        copy_jobs.make_copy(self.doc_id)

        self.assertEqual(self.texts(), {"0.1": ["old"], "0.2": ["after"]})

    def test_after_a_deploy_with_another_apply_version_old_tabs_cannot_save_and_the_sheet_opens(self):
        self.save(typed(A1="one"))
        before = self.open()
        newer = upgrades.APPLY_VERSION + 1
        with patch.object(upgrades, "APPLY_VERSION", newer):
            opened = self.open()
            self.assertEqual((opened["apply"], opened["epoch"]), (newer, before["epoch"] + 1))
            self.assertEqual((opened["copy"], opened["changes"]), (before["copy"], before["changes"]))
            refused = self.save(typed(A1="old tab"), apply=before["apply"])
            self.assertEqual(refused["refused"], "version")
            self.assertEqual(self.save(typed(A1="new tab"))["rev"], 2)

            copy_jobs.make_copy(self.doc_id)
            self.assertEqual(self.open()["copy"], 0, "the built code is of the old version")

    def test_a_converter_bundle_of_another_version_is_logged_once_an_hour_not_once_per_copy(self):
        frappe.cache.delete_value("suite_sheets_converter_out_of_date")
        self.addCleanup(frappe.cache.delete_value, "suite_sheets_converter_out_of_date")
        self.save(typed(A1="one"))
        started = now_datetime()

        with patch.object(upgrades, "APPLY_VERSION", upgrades.APPLY_VERSION + 1):
            for _ in range(2):
                frappe.cache.delete_value(copy_jobs.TRIED_KEY.format(self.doc_id))
                copy_jobs.make_copy(self.doc_id)

        self.assertEqual(self.doc.copy_rev, 0)
        logged = connection_for("Error Log").get_all(
            "Error Log", filters={"creation": [">", started], "method": ["like", "Sheets:%"]}, pluck="method"
        )
        self.assertEqual(logged, ["Sheets: the converter bundle is out of date, rebuild it"])


class TestCopySchedule(SheetCase):
    def test_the_change_that_stops_the_calculation_is_found_by_halves(self):
        for rev in range(1, 8):
            self.save(typed(A1=str(rev)))

        def ask(header: dict, _parts: list[bytes]) -> dict:
            return {"copy": {"failed": None} if 5 in header["copy"]["revs"] else {"files": []}}

        with patch.object(node, "ask", ask), patch.object(copy_jobs.upkeep, "void") as void:
            copy_jobs.make_copy(self.doc_id)

        void.assert_called_once_with(self.doc_id, 5, 0)

    def test_a_calculation_that_fails_only_once_takes_nothing_back(self):
        self.save(typed(A1="one"))
        works = {"copy": {"files": []}}
        fails = {"copy": {"failed": None}}
        with (
            patch.object(node, "ask", side_effect=[fails, works]),
            patch.object(copy_jobs.upkeep, "void") as void,
        ):
            copy_jobs.make_copy(self.doc_id)

        void.assert_not_called()

    def test_a_job_that_was_killed_is_not_asked_for_again_at_once(self):
        self.save(typed(A1="one"))
        self.set_change(1, minutes=3)
        with patch.object(node, "ask", side_effect=SystemExit), self.assertRaises(SystemExit):
            copy_jobs.make_copy(self.doc_id)

        self.assertFalse(self.is_asked())

    def set_change(self, rev: int, **age: int) -> None:
        created = now_datetime() - timedelta(**age)
        values = (created, self.doc_id, rev)
        frappe.db.sql(
            "UPDATE `__sheets_sync_change` SET `created` = %s WHERE `doc_id` = %s AND `rev` = %s", values
        )
        frappe.db.commit()

    def is_asked(self) -> bool:
        self.asked.reset_mock()
        copy_jobs.request_due_copies()
        return self.doc_id in [call.args[1] for call in self.asked.call_args_list]

    def use_copy(self, rev: int) -> None:
        copies.store_copy(self.doc_id, rev, copies.empty_copy())
        frappe.db.sql("UPDATE `__sheets_sync_doc` SET `copy_rev` = %s WHERE `id` = %s", (rev, self.doc_id))
        frappe.db.commit()

    def test_a_copy_is_due_after_two_quiet_minutes_or_many_changes(self):
        self.assertFalse(self.is_asked(), "no changes")
        self.save(typed(A1="one"))
        self.assertFalse(self.is_asked(), "someone is typing")
        self.set_change(1, minutes=3)
        self.assertTrue(self.is_asked(), "left alone")

        self.set_change(1, minutes=0)
        with patch.object(copy_jobs, "DUE_CHANGES", 1):
            self.assertTrue(self.is_asked(), "many changes")

        self.save({"op": "delete", "sheet": "0.1", "axis": "row", "ids": [[0, 9, 1]]})
        with patch.object(copy_jobs, "LARGE_COPY_BYTES", 1):
            self.assertTrue(self.is_asked(), "a deleted row on a large sheet")

        self.use_copy(2)
        self.assertFalse(self.is_asked(), "all in the copy")

    def test_a_copy_that_a_kept_change_loads_is_kept(self):
        for rev in (1, 2, 3):
            self.save(typed(A1=str(rev)))
            self.use_copy(rev)

        self.save({"op": "load", "rev": 2})
        for rev in (4, 5, 6):
            self.save(typed(A1=str(rev)))
            self.use_copy(rev)

        copy_jobs.delete_old_copies(self.doc_id)

        self.assertEqual(copies.copy_revs(self.doc_id), [6, 5, 2, 1])

    def test_old_changes_are_deleted_only_once_a_kept_copy_holds_them(self):
        for rev, days in ((1, 80), (2, 50), (3, 40), (4, 35), (5, 1), (6, 0)):
            self.save(typed(A1=str(rev)))
            self.set_change(rev, days=days)

        copy_jobs.trim_old_changes()
        self.assertEqual(self.doc.trimmed_rev, 0)

        for rev in (1, 2, 3, 5, 6):
            self.use_copy(rev)

        copy_jobs.delete_old_copies(self.doc_id)
        copy_jobs.trim_old_changes()

        self.assertEqual(self.doc.trimmed_rev, 3)
        left = frappe.db.sql("SELECT `rev` FROM `__sheets_sync_change` WHERE `doc_id` = %s", self.doc_id)
        self.assertEqual([rev for (rev,) in left], [4, 5, 6])
        self.assertEqual(self.save(typed(A1="7"))["rev"], 7)


class TestLineRules(SheetCase):
    def test_a_delete_of_every_row_or_every_column_is_refused(self):
        every_row = {"op": "delete", "sheet": "0.1", "axis": "row", "ids": [[0, 1, 500_000]]}
        every_col = {"op": "delete", "sheet": "0.1", "axis": "col", "ids": [[0, 1, 8192]]}
        self.assertEqual(self.save(every_row)["refused"], "last-line")
        self.assertEqual(self.save(every_col)["refused"], "last-line")

        all_but_one = {"op": "delete", "sheet": "0.1", "axis": "row", "ids": [[0, 2, 499_999]]}
        self.assertEqual(self.save(all_but_one)["rev"], 1)
        self.assertEqual(self.save({**all_but_one, "ids": [[0, 1, 1]]})["refused"], "last-line")


class TestUndoneFormats(SheetCase):
    def push(self, change: dict) -> dict:
        self.seq += 1
        doc = self.doc
        push = {
            "lineage": doc.lineage,
            "epoch": int(doc.epoch),
            "apply": int(doc.apply_version),
            "session": self.session,
            "changes": [{"seq": self.seq, "change": change}],
        }
        [answer] = saves.push_changes(
            self.doc_id, saves.read_push(orjson.dumps(push)), frappe.session.user, None
        )["answers"]
        return answer

    def test_the_undo_of_a_first_format_that_a_tab_sends_is_saved(self):
        bold, undo = orjson.loads(FORMAT_UNDO.read_bytes())

        self.assertEqual(self.push(bold)["rev"], 1)
        self.assertEqual(self.push(undo)["rev"], 2)

        without_set = {**undo, "ops": [{k: v for k, v in undo["ops"][0].items() if k != "set"}]}
        self.assertEqual(self.push(without_set)["refused"], "malformed")
