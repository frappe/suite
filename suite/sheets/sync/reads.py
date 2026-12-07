"""Opening a sheet on the new sync, and catching up with what was saved since."""

import frappe
import orjson

from suite.content import live
from suite.sheets.content import APP
from suite.sheets.sync import fast_copies, rows
from suite.sheets.sync.upgrades import upgraded


def opened(doc: frappe._dict, *, can_write: bool) -> bytes:
    """Answer what a tab starts from: the newest saved copy's rev, the changes after it and the live rooms.

    `fast` says whether that copy has a fast file too."""
    doc = upgraded(doc)
    copy_rev = int(doc.copy_rev)
    has_fast = fast_copies.exists(doc.id, copy_rev)
    return answer(doc, copy_rev, copy=copy_rev, fast=has_fast, can_write=can_write)


def changes_after(doc: frappe._dict, after_rev: int) -> bytes:
    """Answer the changes after `after_rev`, or `rebuild` when the tab can't go on from there and must open again."""
    if not int(doc.trimmed_rev) <= after_rev <= int(doc.head_rev):
        return orjson.dumps({"state": "rebuild"})

    return answer(doc, after_rev)


def answer(doc: frappe._dict, after_rev: int, **fields: object) -> bytes:
    """Answer the sheet's head with the changes after `after_rev`. When they end before `head`, the tab asks again."""
    header = {
        "state": "live",
        "lineage": doc.lineage,
        "epoch": int(doc.epoch),
        "apply": int(doc.apply_version),
        "head": int(doc.head_rev),
        "rooms": live.rooms(APP, doc.id, doc.lineage),
        **fields,
    }
    return orjson.dumps(header)[:-1] + b',"changes":' + rows.load_changes(doc, after_rev) + b"}"


def announce_threads(node: str) -> None:
    """Tell the open tabs of a sheet on the new sync to read its comment threads again."""
    doc = rows.find_doc(node)
    if doc:
        live.publish_control(APP, doc.id, doc.lineage, kind="threads")


def close_rooms(node: str) -> None:
    """Move a sheet on the new sync to new rooms, and tell the tabs in the old ones to ask again."""
    doc = rows.find_doc(node)
    if doc:
        live.close_rooms(APP, doc.id, doc.lineage)
