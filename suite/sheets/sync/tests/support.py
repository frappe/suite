"""Sheets on the new sync, made straight in its tables, for a node that needs no document."""

import dataclasses
import gzip
import secrets
from unittest import TestCase
from unittest.mock import patch

import frappe
import orjson
from frappe.sessions import hash_sid
from frappe.storage.gc import delete_blob
from frappe.tests.test_api import make_request
from frappe.utils import add_to_date, get_test_client, now_datetime

from suite.content import log, tables
from suite.content.db import Unhex, insert_into
from suite.content.log import chain_seed
from suite.sheets import drive as sheets_drive
from suite.sheets.content import APP
from suite.sheets.sync import copies, reads, rows, saves, starts
from suite.sheets.sync.ids import Line
from suite.sheets.sync.lists import Tab, Tabs
from suite.sheets.sync.tables import DOC_TABLE
from suite.sheets.sync.upgrades import APPLY_VERSION
from suite.tests.utils import session_for

NEW_SYNC_SPEC = sheets_drive.SPEC
DRIVE_REGISTRY = "drive_content_registry"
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


def remove_test_users(*emails: str) -> None:
    """Delete each test user, their contact, their drive and their stored files, as an admin offboards someone."""
    frappe.db.rollback()
    frappe.set_user("Administrator")
    for email in emails:
        users = frappe.get_all("User", filters={"email": email}, pluck="name")
        owners = [email, *users]
        for user in users:
            frappe.db.delete("Sessions", {"user": user})
            for contact in frappe.get_all("Contact", filters={"user": user}, pluck="name"):
                frappe.delete_doc("Contact", contact, ignore_permissions=True, delete_permanently=True)
            frappe.delete_doc("User", user, ignore_permissions=True, force=True, delete_permanently=True)
            frappe.db.delete(
                "Deleted Document", {"deleted_doctype": "Notification Settings", "deleted_name": user}
            )

        frappe.db.commit()
        purge_drives(owners)
        delete_unused_blobs(owners)


def purge_drives(owners: list[str]) -> None:
    """Purge the archived Personal roots of `owners` as an admin does, and run here the jobs that queues."""
    roots = frappe.get_all(
        "Drive Root", filters={"kind": "Personal", "state": "Archived", "user": ["in", owners]}, pluck="name"
    )
    if not roots:
        return

    sheets = frappe.get_all(
        "Drive Node", filters={"root": ["in", roots], "content_doctype": "Sheet"}, pluck="name"
    )
    sid = session_for("Administrator")
    queued: list[tuple[str, dict]] = []
    with patch.object(frappe, "enqueue", lambda method, **kwargs: queued.append((method, kwargs))):
        for root in roots:
            response = make_request(
                target=get_test_client(use_cookies=False).open,
                args=(f"/api/suite/drive/roots/{root}",),
                kwargs={"method": "DELETE", "headers": {"Cookie": f"sid={sid}"}},
            )
            if response.status_code >= 300:
                raise AssertionError(response.get_data(as_text=True))

    frappe.db.delete("Sessions", {"sid": hash_sid(sid)})
    frappe.cache.hdel("session", hash_sid(sid))
    for method, kwargs in queued:
        frappe.call(method, **kwargs)

    for node in sheets:
        delete_purged_logs(node)

    frappe.db.commit()


def delete_purged_logs(node: str) -> None:
    """Delete what both syncs still keep of a purged sheet, when a test purged it with its jobs held back."""
    logs = f"SELECT `id` FROM `{tables.table(APP, 'doc')}` WHERE `node` = %s AND `mode` = 'purged'"
    for doc_id in frappe.db.sql(logs, node, pluck=True):
        log.delete_purged(APP, doc_id)

    synced = f"SELECT `id` FROM `{DOC_TABLE}` WHERE `node` = %s AND `state` = 'purged'"
    for doc_id in frappe.db.sql(synced, node, pluck=True):
        starts.delete_purged(doc_id)


def delete_unused_blobs(owners: list[str]) -> None:
    """Delete the stored files of `owners` that nothing uses any more, as the daily storage clean-up would."""
    stats = {"bytes_delete_errors": 0}
    soon = add_to_date(now_datetime(), days=1)
    blobs = frappe.get_all(
        "File Blob", filters={"owner": ["in", owners]}, fields=["name", "key", "driver", "is_private"]
    )
    deleted = [blob.name for blob in blobs if delete_blob(blob, soon, frappe.logger("storage"), stats)]
    if deleted:
        frappe.db.delete(
            "Deleted Document", {"deleted_doctype": "File Blob", "deleted_name": ["in", deleted]}
        )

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
        return self.push({"v": 1, "frame": int(self.doc.head_rev), "ops": list(ops)}, apply=apply)

    def push(self, change: dict, apply: int | None = None) -> dict:
        """Push `change` as a tab sends it and answer what the server said to it."""
        self.seq += 1
        doc = self.doc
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
    """Make every sheet `case` creates start on today's sync, with an old body and a log, as before the new sync, for
    the rest of the test."""
    old_way = sheets_drive._LOGGED_SPEC
    spec = dataclasses.replace(
        sheets_drive.SPEC, create_empty=old_way.create_empty, import_from_file=old_way.import_from_file
    )
    case.enterContext(patch.object(sheets_drive, "SPEC", spec))
    drop_drive_registry()
    case.addCleanup(drop_drive_registry)


def back_on_the_new_sync(case: TestCase) -> None:
    """Undo `keep_new_sheets_on_todays_sync` for the rest of the test: new sheets, imports and copies start on the new
    sync, as they do on a site."""
    case.enterContext(patch.object(sheets_drive, "SPEC", NEW_SYNC_SPEC))
    drop_drive_registry()
    case.addCleanup(drop_drive_registry)


def drop_drive_registry() -> None:
    """Drop the content registry Drive caches on `frappe.local` for the request, so the next Drive call reads
    `sheets_drive.SPEC` again. `DRIVE_REGISTRY` is the name `suite/drive/_core/content.py` keeps it under
    (`REGISTRY_CACHE_ATTR`); Sheets may not import that module."""
    if hasattr(frappe.local, DRIVE_REGISTRY):
        delattr(frappe.local, DRIVE_REGISTRY)
