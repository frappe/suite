import json
import lzma
from pathlib import Path
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.sheets.sync import copies, ids, rows, saves, upkeep
from suite.sheets.sync.tables import ensure_tables
from suite.sheets.sync.tests.support import add_sheet, delete_sheet, tabs_from

RECORDED = Path(__file__).with_name("recorded_runs.json.xz")
SHARD_COUNT = 6
RECORDED_APPLY = 1


class Replay:
    """One recorded run of the model's server, played on a sheet of its own."""

    def __init__(self, run: dict) -> None:
        self.run = run
        self.node = frappe.generate_hash(length=20)
        self.doc_id = add_sheet(self.node, run["start"]["tabs"], run["start"]["lineage"], RECORDED_APPLY)
        self.copies = {0: tabs_from(run["start"]["tabs"])}
        self.users: dict[int, str] = {}

    def play(self, event: dict) -> object:
        """Do what the event says and answer what the server did."""
        if event["do"] == "session":
            browser = saves.start_session(self.doc_id, frappe.generate_hash(length=32), event["user"])
            self.users[browser] = event["user"]
            return browser

        if event["do"] == "push":
            push = saves.read_push(json.dumps(event["push"]).encode())
            return saves.push_changes(self.doc_id, push, self.users.get(push.session, ""), None)

        if event["do"] == "copy":
            self.copies[event["rev"]] = tabs_from(event["tabs"])
        elif event["do"] == "void":
            copy_rev = max(rev for rev in self.copies if rev < event["rev"])
            return upkeep.void(self.doc_id, event["rev"], copy_rev)
        else:
            upkeep.trim(self.doc_id, event["rev"], self.copies[event["rev"]])

        return None

    def state(self) -> dict:
        """Read the sheet's numbers and lists, as the model writes them."""
        frappe.db.rollback()
        doc = rows.find_doc(self.node)
        tabs = rows.load_tabs(self.doc_id)
        return {
            "head": doc.head_rev,
            "epoch": doc.epoch,
            "last_layout": doc.last_layout_rev,
            "trimmed": doc.trimmed_rev,
            "lists": {
                tab_id: [tab.name, tab.alive, tab.rows.runs, tab.cols.runs] for tab_id, tab in tabs.items()
            },
        }


def expected_state(after: dict) -> dict:
    """Answer a recorded state with its tabs by id: the order of the tabs is the engine's."""
    lists = {tab["id"]: [tab["name"], tab["alive"], tab["rows"], tab["cols"]] for tab in after["lists"]}
    return {**after, "lists": lists}


def run_recorded_shard(test_case: IntegrationTestCase, shard_index: int) -> None:
    """Play one strided shard of the recorded model runs and verify full archive invariants."""
    ensure_tables()
    all_runs = json.loads(lzma.decompress(RECORDED.read_bytes()))
    total_events = sum(len(run["events"]) for run in all_runs)
    test_case.assertEqual((len(all_runs), total_events), (235, 14_970))

    runs = all_runs[shard_index::SHARD_COUNT]
    expected_shard_events = sum(len(run["events"]) for run in runs)
    answers = {"session": "browser", "push": "answer", "void": "as"}
    played = 0
    for run in runs:
        start = run["start"]
        with (
            test_case.subTest(run["name"]),
            patch.dict(ids.NEW_TAB, start["new_tab"]),
            patch.object(saves, "CHANGE_TEXT_MAX", start["max_bytes"]),
            patch("frappe.publish_realtime"),
        ):
            replay = Replay(run)
            copied = patch.object(copies, "copied_tabs", lambda _doc_id, rev: replay.copies.get(rev))
            copied.start()
            test_case.addCleanup(copied.stop)
            test_case.addCleanup(delete_sheet, replay.doc_id)
            for event in run["events"]:
                answer = replay.play(event)
                test_case.assertEqual(answer, event.get(answers.get(event["do"], "")), event)
                test_case.assertEqual(replay.state(), expected_state(event["after"]), event)
                played += 1

    test_case.assertEqual(played, expected_shard_events)
