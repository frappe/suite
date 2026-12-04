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
from suite.sheets.sync import rows, saves
from suite.sheets.sync.tests.support import MAIN, add_sheet, delete_sheet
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

        push = {"lineage": self.lineage, "epoch": 1, "apply": 1, "session": self.browser, "changes": sent}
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
        for user in (OWNER, OTHER):
            ensure_user(user)

        frappe.db.commit()

    def setUp(self):
        super().setUp()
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
            saves.push_changes(doc_id, push, OWNER)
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
            saves.push_changes(doc_id, saves.read_push(body), OWNER)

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
                saves.push_changes(doc_id, push, OWNER)

            counts.append(sum("sheets_sync" in str(call.args[0]) for call in statements.call_args_list))

        one_update = frappe.db.db_type != "sqlite"
        self.assertEqual(counts, [4 if one_update else 5] * 2)

    def test_one_editor_cannot_keep_the_sheet_or_the_server_busy(self):
        self.move_to_new_sync()
        tab = self.tab().start()
        started = time.monotonic()

        long_number = tab.push(tab.body(typed("+" + "1" * 50_000 + "x")))[1]
        scattered = [[0, row * 2 + 1, 1] for row in range(60_000)]
        delete = {"op": "delete", "sheet": "0.1", "axis": "row", "ids": scattered}
        again = {"op": "delete", "sheet": "0.1", "axis": "row", "ids": [[0, 2, 1]]}
        back = {"op": "restore", "sheet": "0.1", "axis": "row", "ids": [[0, 2, 1]]}
        rewriting = tab.push(tab.body({"v": 1, "frame": 1, "ops": [delete, *[again, back] * 2000]}))[1]
        many = {"op": "format", "sheet": "0.1", "ranges": [[None, None]] * 6000, "set": {}}
        too_many = tab.ask("POST", "/changes", tab.body({"v": 1, "frame": 1, "ops": [many]}))

        self.assertEqual(long_number["answers"], [{"seq": 1, "rev": 1}])
        self.assertEqual(rewriting["answers"][0]["refused"], "size")
        self.assertEqual(too_many, (413, {"collab": "size"}))
        self.assertLess(time.monotonic() - started, 20)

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
