import gzip
import json
import time
import uuid
from concurrent.futures import ThreadPoolExecutor
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client

from suite import drive
from suite.content import live
from suite.sheets import content as sheets_content
from suite.sheets.drive import _workbook_json
from suite.sheets.sync import imports, places, rows, rules, saves, upgrades
from suite.sheets.sync.tests.support import (
    MAIN,
    add_sheet,
    delete_sheet,
    keep_new_sheets_on_todays_sync,
    remove_test_users,
)
from suite.tests.utils import ensure_user, session_for

OWNER = "sheets-sync-owner@example.com"
OTHER = "sheets-sync-other@example.com"


def typed(text: str, row: int = 1, frame: int = 0) -> dict:
    """A change that types `text` in the first column."""
    return {
        "v": 1,
        "frame": frame,
        "ops": [{"op": "set", "sheet": "0.1", "cells": [[f"0.{row}", "0.1", text, None, ""]]}],
    }


class Tab:
    """A browser tab that has the sheet open, over HTTP."""

    def __init__(self, node: str, user: str, sid: str | None) -> None:
        self.node, self.user = node, user
        self.client = get_test_client(use_cookies=False)
        self.cookie = {"Cookie": f"sid={sid}"} if sid else {}
        self.key = uuid.uuid4().hex
        self.seq = 0
        self.lineage = ""
        self.browser = 0

    def ask(self, method: str, path: str = "", body: bytes | None = None):
        """Send one request to the sheet's sync routes and answer its status and JSON."""
        options = {
            "method": method,
            "headers": {**self.cookie, "X-Expected-User": self.user},
            "data": body,
            "content_type": "application/octet-stream",
        }
        url = f"/api/suite/sheets/{self.node}/sync{path}"
        response = make_request(target=self.client.open, args=(url,), kwargs=options)
        return response.status_code, json.loads(response.get_data())

    def start(self) -> Tab:
        """Open the sheet and get a browser number."""
        self.lineage = self.ask("GET")[1]["lineage"]
        self.browser = self.ask("POST", "/session", json.dumps({"sid": self.key}).encode())[1]["browser"]
        return self

    def body(self, *changes: dict) -> bytes:
        """Answer the push of `changes`, as the tab's next ones."""
        sent = []
        for change in changes:
            self.seq += 1
            sent.append({"seq": self.seq, "tries": 0, "change": change})

        push = {
            "lineage": self.lineage,
            "epoch": 1,
            "apply": upgrades.APPLY_VERSION,
            "session": self.browser,
            "changes": sent,
        }
        return gzip.compress(json.dumps(push).encode())

    def push(self, body: bytes) -> tuple[int, dict]:
        """Send a push, again while the sheet is busy."""
        for _ in range(100):
            status, answer = self.ask("POST", "/changes", body)
            if status != 423:
                break

        return status, answer


class TestSyncRoutes(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.addClassCleanup(remove_test_users, OWNER, OTHER)
        for user in (OWNER, OTHER):
            ensure_user(user)

        frappe.db.commit()

    def setUp(self):
        super().setUp()
        keep_new_sheets_on_todays_sync(self)
        sheets_content.turn_on()
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        root = frappe.db.get_value("Drive Root", drive.ensure_personal_root(OWNER), "node")
        self.node = drive.create_document(root, f"Sync {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        frappe.db.commit()
        self.sids = {user: session_for(user) for user in (OWNER, OTHER)}

    def move_to_new_sync(self) -> str:
        doc_id = add_sheet(self.node)
        self.addCleanup(delete_sheet, doc_id)
        return doc_id

    def tab(self, user: str = OWNER) -> Tab:
        return Tab(self.node, user, self.sids.get(user))

    def share(self, method: str, principal: str, body: dict | None = None) -> None:
        response = make_request(
            target=get_test_client(use_cookies=False).open,
            args=(f"/api/suite/drive/nodes/{self.node}/grants/{principal}",),
            kwargs={"method": method, "headers": {"Cookie": f"sid={self.sids[OWNER]}"}, "json": body},
        )
        self.assertLess(response.status_code, 300, response.get_data(as_text=True))

    def test_a_tab_opens_saves_and_catches_up(self):
        self.move_to_new_sync()
        tab, other = self.tab().start(), self.tab().start()
        status, opened = tab.ask("GET")
        self.assertEqual((status, opened["state"], opened["head"], opened["changes"]), (200, "live", 0, []))
        self.assertTrue(opened["can_write"])
        self.assertNotEqual(tab.browser, other.browser)
        self.assertEqual(
            tab.ask("POST", "/session", json.dumps({"sid": tab.key}).encode())[1]["browser"], tab.browser
        )

        body = tab.body(typed("one"), typed("=A1", row=2))
        first = tab.push(body)

        saved = {"epoch": 1, "head": 2, "answers": [{"seq": 1, "rev": 1}, {"seq": 2, "rev": 2}]}
        self.assertEqual(first, (200, saved))
        self.assertEqual(tab.push(body), (200, saved))
        pulled = other.ask("GET", "/changes?after=1")[1]
        entry = {"rev": 2, "session": tab.browser, "seq": 2, "change": typed("=A1", row=2)}
        self.assertEqual((pulled["head"], pulled["changes"]), (2, [entry]))
        self.assertEqual(other.ask("GET", "/changes?after=3")[1], {"state": "rebuild"})

    def test_a_sheet_on_todays_system_answers_old(self):
        tab = self.tab()

        answers = [
            tab.ask("GET"),
            tab.ask("GET", "/changes?after=0"),
            tab.ask("POST", "/session", json.dumps({"sid": tab.key}).encode()),
            tab.ask("POST", "/changes", tab.body(typed("one"))),
        ]

        self.assertEqual(answers, [(200, {"state": "old"}), *[(409, {"collab": "old"})] * 3])

    def test_a_failed_import_shows_every_reader_what_was_imported_and_changes_nothing(self):
        self.enterContext(patch.dict(frappe.local.conf, sheets_new_sync="new"))
        self.enterContext(patch.object(places, "request_calculation"))
        root = frappe.db.get_value("Drive Root", drive.ensure_personal_root(OWNER), "node")
        self.node = drive.create_document(root, f"Import {uuid.uuid4().hex[:8]}", content_doctype="Sheet")
        imports.wait(
            self.node, _workbook_json({"Sheet": {"rows": {"0": ["Budget", 5]}}}, {}, {}, "Forecast.xlsx")
        )
        frappe.db.commit()
        frappe.cache.set_value(imports.FAILED_KEY.format(self.node), 1, expires_in_sec=imports.RETRY_S)
        self.addCleanup(frappe.cache.delete_value, imports.FAILED_KEY.format(self.node))
        self.share("PUT", OTHER, {"role": drive.READ})
        kept = frappe.db.get_value(
            "Sheet", {"node": self.node}, ["name", "sheets_data", "modified"], as_dict=True
        )

        for user, refused in ((OWNER, (409, {"collab": "old"})), (OTHER, (403, {"collab": "forbidden"}))):
            tab = self.tab(user)
            self.assertEqual(tab.ask("GET"), (200, {"state": "failed"}))
            self.assertEqual(tab.ask("POST", "/changes", tab.body(typed("lost"))), refused)
            response = make_request(
                target=tab.client.open,
                args=(f"/api/method/suite.sheets.api.get_sheet?name={kept.name}",),
                kwargs={"method": "GET", "headers": tab.cookie},
            )
            body = json.loads(json.loads(response.get_data())["message"]["sheets_data"])
            self.assertEqual(body["imported_from"], "Forecast.xlsx")
            self.assertEqual(body["sheet"]["sheets"], {"Sheet": {"rows": {"0": ["Budget", 5]}}})

        now = frappe.db.get_value(
            "Sheet", {"node": self.node}, ["name", "sheets_data", "modified"], as_dict=True
        )
        self.assertEqual(now, kept)
        self.assertTrue(imports.is_waiting(self.node), "the import can still be tried again")

    def test_a_viewer_reads_and_cannot_write_and_a_stranger_gets_nothing(self):
        self.move_to_new_sync()
        owner, other = self.tab().start(), self.tab(OTHER)
        other.lineage, other.browser = owner.lineage, owner.browser
        requests = [
            ("GET", "", None),
            ("GET", "/changes?after=0", None),
            ("POST", "/session", json.dumps({"sid": other.key}).encode()),
            ("POST", "/changes", other.body(typed("not mine"))),
        ]
        refused = (404, {"collab": "not_found"})
        self.assertEqual([other.ask(*request) for request in requests], [refused] * 4)

        self.share("PUT", OTHER, {"role": drive.READ})
        self.assertFalse(other.ask("GET")[1]["can_write"])
        self.assertEqual([other.ask(*request)[0] for request in requests], [200, 200, 403, 403])

        self.share("PUT", OTHER, {"role": drive.EDIT})
        taken_over = other.ask(*requests[3])[1]
        self.assertEqual(taken_over["answers"], [{"seq": 1, "refused": "session"}])

        guest = self.tab("Guest")
        self.assertEqual([guest.ask(*request)[0] for request in requests], [404, 404, 401, 401])
        self.assertEqual(owner.ask("GET")[1]["head"], 0)

    def test_a_committed_change_is_sent_to_the_room_and_a_refused_one_is_not(self):
        doc_id = self.move_to_new_sync()
        tab = self.tab().start()
        sent = []

        def hear(event, message, room):
            frappe.db.rollback()
            [[head]] = frappe.db.sql("SELECT `head_rev` FROM `__sheets_sync_doc` WHERE `id` = %s", doc_id)
            sent.append((event, room, message, head))

        doc = rows.find_doc(self.node)
        push = saves.read_push(tab.body(typed("one"), typed("=A1", frame=9)))
        with patch.object(live, "time", wraps=live.time) as clock, patch("frappe.publish_realtime", hear):
            clock.time.return_value = 150 * 1000
            saves.push_changes(doc_id, push, OWNER, None)
            [room, _] = live.rooms(sheets_content.APP, doc_id, doc.lineage)["keys"]

        entry = {"rev": 1, "session": tab.browser, "seq": 1, "change": typed("one")}
        message = {"lineage": doc.lineage, "epoch": 1, "head": 1, "changes": [entry]}
        self.assertEqual(sent, [(saves.EVENT, room, message, 1)])

    def test_a_person_whose_access_is_removed_is_in_a_room_that_gets_nothing(self):
        self.move_to_new_sync()
        self.share("PUT", OTHER, {"role": drive.READ})
        heard = self.tab(OTHER).ask("GET")[1]["rooms"]["keys"]

        self.share("DELETE", OTHER)

        self.assertFalse({*heard} & {*self.tab().ask("GET")[1]["rooms"]["keys"]})

    def test_saves_at_once_get_different_numbers_with_no_gap(self):
        doc_id = self.move_to_new_sync()
        tabs = [self.tab().start() for _ in range(4)]

        def type_away(tab: Tab) -> list[int]:
            return [
                tab.push(tab.body(typed("text", row=tab.browser)))[1]["answers"][0]["rev"] for _ in range(5)
            ]

        with ThreadPoolExecutor(len(tabs)) as threads:
            revs = [rev for saved in threads.map(type_away, tabs) for rev in saved]

        self.assertEqual(sorted(revs), list(range(1, 21)))
        frappe.db.rollback()
        stored = frappe.db.sql(
            "SELECT `rev` FROM `__sheets_sync_change` WHERE `doc_id` = %s ORDER BY `rev`", doc_id
        )
        self.assertEqual([rev for (rev,) in stored], list(range(1, 21)))

    def test_a_save_that_fails_halfway_leaves_nothing_and_lands_when_sent_again(self):
        doc_id = self.move_to_new_sync()
        tab = self.tab().start()
        insert = {"op": "insert", "sheet": "0.1", "axis": "row", "ids": [tab.browser, 1, 2], "before": "0.5"}
        body = tab.body(typed("one"), {"v": 1, "frame": 0, "ops": [insert]})
        before = self.stored(doc_id)

        with patch.object(saves.Save, "move_head", side_effect=RuntimeError), self.assertRaises(RuntimeError):
            saves.push_changes(doc_id, saves.read_push(body), OWNER, None)

        self.assertEqual(self.stored(doc_id), before)
        self.assertEqual(tab.push(body)[1]["answers"], [{"seq": 1, "rev": 1}, {"seq": 2, "rev": 2}])
        frappe.db.rollback()
        self.assertEqual(
            rows.load_tabs(doc_id)["0.1"].rows.runs,
            [[0, 1, 4, 1], [tab.browser, 1, 2, 1], [0, 5, 499_996, 1]],
        )

    def stored(self, doc_id: str) -> list:
        frappe.db.rollback()
        names = ("doc", "change", "session", "lines")
        return [frappe.db.sql(f"SELECT * FROM `__sheets_sync_{name}` ORDER BY 1, 2") for name in names]

    def test_a_save_takes_the_same_few_statements_whatever_the_sheets_size(self):
        counts = []
        for runs in ([[0, 1, 1000, 1]], [[0, at * 2 + 1, 2, at % 2] for at in range(5000)]):
            doc_id = add_sheet(f"size-{len(runs)}", [{**MAIN, "rows": runs}])
            self.addCleanup(delete_sheet, doc_id)
            browser = saves.start_session(doc_id, uuid.uuid4().hex, OWNER)
            tab = self.tab()
            tab.browser, tab.lineage = browser, rows.find_doc(f"size-{len(runs)}").lineage
            push = saves.read_push(tab.body(typed("one", row=3)))
            with patch.object(frappe.db, "sql", wraps=frappe.db.sql) as statements:
                saves.push_changes(doc_id, push, OWNER, None)

            counts.append(sum("sheets_sync" in str(call.args[0]) for call in statements.call_args_list))

        one_update = frappe.db.db_type != "sqlite"
        self.assertEqual(counts, [4 if one_update else 5] * 2)

    def saved_within_seconds(self, doc_id: str, body: bytes) -> list[dict]:
        push = saves.read_push(body)
        started = time.monotonic()
        answers = saves.push_changes(doc_id, push, OWNER, None)["answers"]
        self.assertLess(time.monotonic() - started, 10)
        return answers

    def test_a_push_stops_before_it_keeps_a_sheet_in_many_pieces_locked(self):
        pieces = [[0, at + 1, 1, at % 2] for at in range(29_000)]
        doc_id = add_sheet(self.node, [{**MAIN, "rows": pieces}])
        self.addCleanup(delete_sheet, doc_id)
        tab = self.tab().start()
        deletes = [
            {"op": "delete", "sheet": "0.1", "axis": "row", "ids": [[0, at * 2 + 4, 1]]} for at in range(50)
        ]

        body = tab.body(*[{"v": 1, "frame": 0, "ops": [delete]} for delete in deletes])
        with patch.object(rules, "WORK_MAX", 300_000):
            answers = self.saved_within_seconds(doc_id, body)

        landed = [answer for answer in answers if "rev" in answer]

        self.assertTrue(0 < len(landed) < 50)
        self.assertEqual({answer["refused"] for answer in answers[len(landed) :]}, {"behind"})
        self.assertIn("rev", self.saved_within_seconds(doc_id, body)[len(landed)])

    def test_a_push_with_too_much_to_compare_lands_once_it_has_caught_up(self):
        doc_id = self.move_to_new_sync()
        tab, other = self.tab().start(), self.tab().start()
        for row in range(2, 502, 2):
            sort = {"op": "sort", "sheet": "0.1", "rows": [[0, row, 1]], "cols": None, "order": [0]}
            saves.push_changes(
                doc_id,
                saves.read_push(other.body({"v": 1, "frame": row // 2 - 1, "ops": [sort]})),
                OWNER,
                None,
            )

        ranges = [[[[0, 9, 1]], [[0, 1, 1]]]] * 5000
        op = {"op": "format", "sheet": "0.1", "ranges": ranges, "set": {"bold": True}}
        behind = self.saved_within_seconds(doc_id, tab.body({"v": 1, "frame": 0, "ops": [op]}))
        caught_up = self.saved_within_seconds(doc_id, tab.body({"v": 1, "frame": 250, "ops": [op]}))

        self.assertEqual(behind, [{"seq": 1, "refused": "a"}])
        self.assertEqual(caught_up, [{"seq": 2, "rev": 251}])

    def test_a_long_number_is_checked_at_once(self):
        doc_id = self.move_to_new_sync()
        tab = self.tab().start()
        answers = self.saved_within_seconds(doc_id, tab.body(typed("+" + "1" * 50_000 + "x")))

        self.assertEqual(answers, [{"seq": 1, "rev": 1}])

    def test_the_undo_of_a_delete_lands_after_a_large_change_it_missed(self):
        self.move_to_new_sync()
        tab, other = self.tab().start(), self.tab().start()
        rows_5 = {"sheet": "0.1", "axis": "row", "ids": [[0, 5, 1]]}
        tab.push(tab.body({"v": 1, "frame": 0, "ops": [{"op": "delete", **rows_5}]}))
        many = [typed("text", row=row)["ops"][0] for row in range(10, 60)]
        other.push(other.body({"v": 1, "frame": 1, "ops": many}))

        undone = tab.push(tab.body({"v": 1, "frame": 1, "ops": [{"op": "restore", **rows_5, "cells": []}]}))[
            1
        ]

        self.assertEqual(undone["answers"], [{"seq": 2, "rev": 3}])

    def test_a_busy_sheet_does_not_hold_up_the_sessions_of_another(self):
        if frappe.db.db_type == "sqlite":
            self.skipTest("SQLite has one lock for every sheet")

        busy, free = add_sheet("sync-gap-a"), add_sheet("sync-gap-b")
        self.addCleanup(delete_sheet, busy)
        self.addCleanup(delete_sheet, free)
        site = frappe.local.site

        def start_elsewhere() -> int:
            frappe.init(site)
            frappe.connect()
            try:
                frappe.db.sql("SET SESSION innodb_lock_wait_timeout = 2")
                return saves.start_session(free, uuid.uuid4().hex, OWNER)
            finally:
                frappe.destroy()

        rows.lock_doc(busy)
        self.addCleanup(frappe.db.rollback)
        with ThreadPoolExecutor(1) as thread:
            self.assertEqual(thread.submit(start_elsewhere).result(), 1)

    def test_a_setting_of_the_whole_sheet_lands_whatever_it_missed(self):
        self.move_to_new_sync()
        tab, other = self.tab().start(), self.tab().start()
        row = {"sheet": "0.1", "axis": "row", "ids": [[0, 5, 1]]}
        tab.push(tab.body({"v": 1, "frame": 0, "ops": [{"op": "delete", **row}]}))
        setting = {
            "op": "put",
            "sheet": None,
            "type": "dateOrder",
            "id": "dateOrder",
            "value": {"order": "dmy"},
        }

        missed_it = other.push(other.body({"v": 1, "frame": 0, "ops": [{**setting, "before": None}]}))[1]
        undone = tab.push(tab.body({"v": 1, "frame": 1, "ops": [{"op": "restore", **row, "cells": []}]}))[1]

        self.assertEqual(missed_it["answers"], [{"seq": 1, "rev": 2}])
        self.assertEqual(undone["answers"], [{"seq": 2, "rev": 3}])

    def test_undo_steps_with_their_sizes_and_expected_formats_land(self):
        self.move_to_new_sync()
        tab = self.tab().start()
        row = {"sheet": "0.1", "axis": "row", "ids": [[0, 5, 1]]}
        extent = {"op": "put", "sheet": "0.1", "type": "extent", "id": "0.1/extent"}
        fill = {"op": "format", "sheet": "0.1", "ranges": [[[[0, 1, 1]], [[0, 1, 1]]]]}
        changes = [
            [{"op": "delete", **row}],
            [{"op": "restore", **row, "cells": [], "inside": 1, "kept": 0}],
            [{**extent, "value": {"rows": 1005, "cols": 26}, "before": {"rows": 1000, "cols": 26}}],
            [
                {
                    **extent,
                    "value": {"rows": 1000, "cols": 26},
                    "before": {"rows": 1005, "cols": 26},
                    "added": {"row": [[0, 1001, 5]]},
                }
            ],
            [
                {
                    **extent,
                    "value": {"rows": 1005, "cols": 26},
                    "before": {"rows": 1000, "cols": 26},
                    "taken": {"row": [[0, 1001, 5]]},
                }
            ],
            [{**fill, "set": {"bold": True}}],
            [{**fill, "set": {}, "unset": ["bold"], "expect": {"prop": "bold", "value": True}}],
        ]
        for frame, ops in enumerate(changes):
            answer = tab.push(tab.body({"v": 1, "frame": frame, "ops": ops}))[1]
            self.assertEqual(answer["answers"], [{"seq": tab.seq, "rev": frame + 1}])

    def test_what_a_browser_must_not_send_is_refused(self):
        self.move_to_new_sync()
        tab = self.tab().start()
        cell = ["0.1", "0.1", "=B1", None, ""]
        hidden = {"op": "set", "sheet": "0.1", "cells": [cell], "rows": [[0, 9, 1]], "cols": [[0, 9, 1]]}
        steps = [
            {"op": "version", "version": 2},
            hidden,
            {"op": "sort", "sheet": "0.1", "rows": [[0, 1, 2]], "cols": None, "order": [1, 1]},
            {"op": "delete", "sheet": "0.1", "axis": "row", "ids": [[0, 1, 2], [0, 2, 1]]},
            {"op": "insert", "sheet": "0.1", "axis": "row", "ids": [tab.browser, 1, -5], "before": None},
            {"op": "set", "sheet": "0.1", "cells": [["0.01", "0.1", "", None, ""]]},
            {"op": []},
            {"op": "set", "sheet": "0.1", "cells": [cell], "from": []},
            {"op": "delete", "sheet": "0.1", "axis": [], "ids": [[0, 1, 1]]},
            {"op": "delete", "sheet": "0.1", "axis": "row", "ids": [[0, 1, 1]], "before": "x"},
            {
                "op": "restore",
                "sheet": "0.1",
                "axis": "row",
                "ids": [[0, 1, 1]],
                "cells": [["0.2", "0.1", "x"]],
            },
            {
                "op": "put",
                "sheet": None,
                "type": "chart",
                "id": "c",
                "value": {"range": ["0.1", "0.1", "0.2", "0.1"]},
            },
            {"op": "put", "sheet": None, "type": "gridlines", "id": "gridlines", "value": {}},
            {"op": "restore", "sheet": "0.1", "axis": "row", "ids": [[0, 1, 1]], "cells": [], "inside": "x"},
            {"op": "restore", "sheet": "0.1", "axis": "row", "ids": [[0, 1, 1]], "cells": [], "kept": -1},
            {
                "op": "put",
                "sheet": "0.1",
                "type": "extent",
                "id": "0.1/extent",
                "value": {},
                "added": {"row": 5},
            },
            {
                "op": "put",
                "sheet": "0.1",
                "type": "extent",
                "id": "0.1/extent",
                "value": {},
                "added": {"x": []},
            },
            {
                "op": "put",
                "sheet": "0.1",
                "type": "extent",
                "id": "0.1/extent",
                "value": {},
                "taken": {"row": 5},
            },
            {"op": "format", "sheet": "0.1", "ranges": [[None, None]], "set": {}, "expect": {"prop": 1}},
            {"op": "format", "sheet": "0.1", "ranges": [[None, None]], "set": {}, "expect": "fill"},
            {"op": "put", "sheet": None, "type": ["dateOrder"], "id": "dateOrder", "value": {}},
            {"op": "name", "sheet": ["0.1"], "name": "Rate", "formula": "=A1"},
        ]
        for step in steps:
            with self.subTest(step["op"], step=step):
                answer = tab.push(tab.body({"v": 1, "frame": 0, "ops": [step]}))[1]
                self.assertEqual(answer["answers"], [{"seq": tab.seq, "refused": "malformed"}])

        nested: list = []
        for _ in range(300):
            nested = [nested]

        answer = tab.push(tab.body({"v": 1, "frame": 0, "ops": [], "undo": nested}))[1]
        self.assertEqual(answer["answers"], [{"seq": tab.seq, "refused": "malformed"}])

        for body in (b"{", b"[]", b"\x1f\x8bno", b'{"changes": [1]}', b"[" * 100_000):
            with self.subTest(body[:20]):
                self.assertEqual(tab.ask("POST", "/changes", body), (400, {"collab": "malformed"}))

        with patch.object(saves, "PUSH_TEXT_MAX", 1000):
            answer = tab.ask("POST", "/changes", gzip.compress(b" " * 10_000))
            self.assertEqual(answer, (413, {"collab": "size"}))
