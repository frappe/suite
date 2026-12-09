"""Sheets on the new sync, made straight in its tables, for a node that needs no document."""

import gzip
import secrets
from unittest import TestCase
from unittest.mock import patch

import frappe
import orjson
from frappe.utils import now_datetime

from suite.content.db import Unhex, insert_into
from suite.content.log import chain_seed
from suite.sheets.sync import copies, reads, rows, saves, starts
from suite.sheets.sync.ids import Line
from suite.sheets.sync.lists import Tab, Tabs
from suite.sheets.sync.tables import DOC_TABLE
from suite.sheets.sync.upgrades import APPLY_VERSION

MAIN = {"id": "0.1", "name": "Sheet1", "alive": 1, "rows": [[0, 1, 500_000, 1]], "cols": [[0, 1, 8192, 1]]}


def tabs_from(recorded: list[dict]) -> Tabs:
    """Read tabs as the model writes them."""
    return {
        tab["id"]: Tab(tab["name"], tab["alive"], Line(tab["rows"]), Line(tab["cols"])) for tab in recorded
    }


def add_sheet(
    node: str, tabs: list[dict] | None = None, lineage: str = "", apply: int = APPLY_VERSION
) -> str:
    """Put a sheet on the new sync, at rev 0, and answer its id."""
    doc_id = frappe.generate_hash(length=20)
    lineage = lineage or secrets.token_hex(16)
    row = {
        "id": doc_id,
        "node": node,
        "lineage": lineage,
        "head_chain": Unhex(chain_seed(lineage).hex()),
        "epoch": 1,
        "apply_version": apply,
        "copy_rev": 0,
        "state": "live",
        "created": now_datetime(),
    }
    insert_into(DOC_TABLE, row).run()
    copies.store_copy(doc_id, 0, copies.empty_copy())
    rows.save_tabs(doc_id, {}, tabs_from(tabs or [MAIN]))
    frappe.db.commit()
    return doc_id


def delete_sheet(doc_id: str) -> None:
    """Delete what `add_sheet` made and everything saved to it."""
    starts.delete_rows(doc_id)
    frappe.db.commit()


def typed(sheet: str = "0.1", **cells: str) -> dict:
    """A step that types in cells of tab `sheet`, the first tab when not given, named like `A1`."""
    edits = [[f"0.{name[1:]}", f"0.{ord(name[0]) - 64}", text, None, None] for name, text in cells.items()]
    return {"op": "set", "sheet": sheet, "cells": edits}


class OpenSheet:
    """The sheet `doc_id` as one browser has it open, for a test case to inherit."""

    doc_id: str

    def start_session(self) -> None:
        """Get a browser number, for this one and what it saves from now on."""
        self.session = saves.start_session(self.doc_id, frappe.generate_hash(length=32), frappe.session.user)
        self.seq = 0

    @property
    def doc(self) -> frappe._dict:
        frappe.db.rollback()
        return rows.load_doc(self.doc_id)

    def save(self, *ops: dict, apply: int | None = None) -> dict:
        """Push one change and answer what the server said to it."""
        self.seq += 1
        doc = self.doc
        change = {"v": 1, "frame": int(doc.head_rev), "ops": list(ops)}
        push = {
            "lineage": doc.lineage,
            "epoch": int(doc.epoch),
            "apply": apply or int(doc.apply_version),
            "session": self.session,
            "changes": [{"seq": self.seq, "change": change}],
        }
        [answer] = saves.push_changes(
            self.doc_id, saves.read_push(orjson.dumps(push)), frappe.session.user, None
        )["answers"]
        return answer

    def open(self) -> dict:
        """Open the sheet as a tab does, with the files of its saved copy put together."""
        opened = orjson.loads(reads.opened(self.doc, can_write=True))
        if "copy" in opened:
            files = [orjson.loads(gzip.decompress(f)) for f in copies.load_files(self.doc_id, opened["copy"])]
            chunks = {name: chunk for file in files for name, chunk in file["chunks"].items()}
            opened["sheet"] = {"head": files[0]["head"], "chunks": chunks}

        return opened

    def texts(self) -> dict[str, list]:
        """Answer the rows of the saved copy that a tab opens."""
        return {row[0]: row[1] for chunk in self.open()["sheet"]["chunks"].values() for row in chunk["rows"]}

    def tab_texts(self) -> dict[str, dict[str, list]]:
        """Answer the rows of each tab in the saved copy that a tab opens, by the tab's name."""
        sheet = self.open()["sheet"]
        return {
            tab["name"]: {
                row[0]: row[1] for name, *_ in tab["chunks"] for row in sheet["chunks"][name]["rows"]
            }
            for tab in sheet["head"]["tabs"]
        }


def keep_new_sheets_on_todays_sync(case: TestCase) -> None:
    """Make every sheet `case` creates start on today's sync, as on a site set to `off`, for the rest of the test."""
    case.enterContext(patch.dict(frappe.local.conf, sheets_new_sync="off"))
