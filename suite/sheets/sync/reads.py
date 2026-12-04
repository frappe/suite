"""Opening a sheet on the new sync, and catching up with what was saved since."""

import frappe
import orjson

from suite.content import live
from suite.sheets.content import APP
from suite.sheets.sync import places, rows
from suite.sheets.sync.copy_jobs import MAKE_COPY
from suite.sheets.sync.upgrades import upgraded


def opened(doc: frappe._dict, *, can_write: bool) -> bytes:
    """Answer what a tab starts from: the newest saved copy's rev, the changes after it and the live rooms.

    The first one to open the sheet after a deploy with another apply version may get `preparing`, as everyone does
    until the new code has made a saved copy.
    """
    doc = upgraded(doc)
    if doc.copy_rev is None:
        places.request_calculation(MAKE_COPY, doc.id)
        return orjson.dumps({"state": "preparing", "apply": int(doc.apply_version)})

    copy_rev = int(doc.copy_rev)
    return answer(doc, copy_rev, copy=copy_rev, can_write=can_write)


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


def close_rooms(node: str) -> None:
    """Move a sheet on the new sync to new rooms, and tell the tabs in the old ones to ask again."""
    doc = rows.find_doc(node)
    if doc:
        live.close_rooms(APP, doc.id, doc.lineage)
