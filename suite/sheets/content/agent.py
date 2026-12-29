"""Writing and reading a spreadsheet's cells in a request with no tab open, as an agent does.

The converter child does the work on the doc (frontend/src/apps/sheets/collab/agent.ts): it checks the
agent's values, and a write's update is the one a tab's typing would make, on the write's own session. It
words nothing, so a refusal it names is worded here.
"""

import base64
import io
import json
import subprocess
import zlib
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from functools import partial
from typing import NoReturn, cast

import frappe
import pycrdt
from frappe import _
from frappe.utils.file_lock import LockTimeoutError
from frappe.utils.synchronization import filelock

from suite import content, drive
from suite.content import ChainBroken, checker, convert, jobs
from suite.sheets.content import APP, CONVERTER_BUILD, EDITOR
from suite.sheets.content.readable_copy import NEEDS_BUILD
from suite.sheets.sync import agent as sync_agent
from suite.sheets.sync import converts, downloads, readable_xlsx
from suite.sheets.sync import node as node_child
from suite.sheets.sync import rows as sync_rows
from suite.sheets.sync.contents import CopyFailed
from suite.sheets.time_zone import user_time_zone

TITLE_MAX = 140
PASSING = ("busy", "compacting", "restoring", "restored")
TURN_LOCK = "sheets_agent_turn"
CREATE_LOCK = "sheets_agent_create"
LOCK_STRIPES = 1024
TURN_WAIT_S = 10
TURN_RETRY_MS = 1000
VALUES_TIMEOUT_S = 10
TOO_HEAVY_S = 3600
TOO_HEAVY_KEY = "sheets_agent_too_heavy:{node}"
SORT_HEAVY_KEY = "sheets_agent_sort_heavy:{node}"
XLSX_REFUSED_KEY = "sheets_agent_xlsx_refused:{node}"
KEY_MAX = 200
CREATED_KEY = "sheets_agent_created:{key}"
CREATED_S = 24 * 3600
REASONS = {
    "no_sheets": "sheets must list at least one sheet",
    "too_many_sheets": "A spreadsheet holds at most 200 sheets",
    "name": "A sheet's name must be 1 to 31 characters, with none of [ ] : * ? / \\",
    "taken": "The spreadsheet already has a sheet named {sheet}",
    "no_sheet": "The spreadsheet has no sheet named {sheet}",
    "start": "start must be a cell such as B2, inside the sheet",
    "rows": "rows must be a list of rows, each a list of values",
    "value": "A value must be text, a number, true, false or null",
    "too_long": "{cell} on {sheet}: a cell holds at most 32,767 characters",
    "too_many_cells": "A write holds at most 10,000 cells",
    "past_grid": "The rows run past the last row or column of {sheet}",
    "merged": "{cell} on {sheet} is under a merged cell: send null for it",
    "protected": "{cell} on {sheet} is protected",
    "too_large": "The spreadsheet is too large to read in one call",
    "too_many_values": "A values read shows at most 50,000 cells with a value: read the spreadsheet as typed",
    "row": "start on {sheet} must be a whole row number from 1 to 1,048,576",
    "heights": "heights on {sheet} must be a list of 1 to 10,000 heights",
    "height": "A height on {sheet} must be a number of pixels from 16 to 400, or null",
    "too_heavy": "The formulas take too long or too much memory to work out here: read the spreadsheet as typed",
    "failed": "FAILED: the converter failed to work out the values. It gets the same answer until the spreadsheet "
    "changes: read the spreadsheet as typed",
    "gone": "GONE: {cell} on {sheet} was deleted after base_rev. Read the spreadsheet again",
    "gone_sheet": "GONE: the sheet {sheet} was deleted after base_rev. Read the spreadsheet again",
    "changed": "CHANGED: {cell} on {sheet} changed after base_rev. Read it again before you write it",
    "old": "OLD_REV: base_rev is older than this spreadsheet keeps. Read the spreadsheet again",
    "base_ahead": "BAD_REV: base_rev is newer than the spreadsheet. Send the rev a read answered",
    "range": "RANGE: range must name a sheet, or a sheet and its cells, such as Costs, Costs!B2:D10, Costs!A:C or Costs!2:5",
    "include": "INCLUDE: include must list some of formats, sizes, merges and objects",
    "too_large_range": "TOO_LARGE: formats on {sheet} cover over 100,000 cells: send a smaller range",
    "steps": "STEPS: steps must be a list of 1 to 100 steps",
    "step": "STEP: the field {field} is missing or wrong. The steps guide gives each step's fields",
    "last_sheet": "LAST_SHEET: {sheet} is the only sheet, and a spreadsheet keeps at least one",
    "last_line": "LAST_LINE: a delete would leave {sheet} with no rows or no columns",
    "sort_merged": "MERGED: the sort on {sheet} crosses merged cells. Unmerge them first, as in a tab",
    "sort_too_large": "TOO_LARGE: a sort works out the spreadsheet's values, and it holds over 50,000 cells with "
    "a value. Sort it in a tab",
    "sort_too_heavy": "TOO_HEAVY: the formulas take too long or too much memory to work out for a sort here. Sort it "
    "in a tab",
    "undo_alone": "UNDO: an undo step goes alone in its steps call, without base_rev",
    "undo_rev": "UNDO_REV: that rev is not a change you made through these calls. An edit in a tab, or another "
    "user's change, can't be undone here",
    "undo_old": "OLD_REV: the change is older than this spreadsheet keeps, so it can't be undone here. Use version "
    "history",
    "undo_changed": "CHANGED: {cell} on {sheet} changed after the change you undo. Read it, and write it yourself if "
    "you still want it changed",
    "undo_looks": "CHANGED: someone changed how cells on {sheet} look after the change you undo. Read them, and set "
    "the looks yourself",
    "undo_size": "CHANGED: {cell} on {sheet} was resized after the change you undo. Read its size, and set it "
    "yourself if you still want it changed",
    "undo_gone": "GONE: rows, columns or a sheet that the change you undo wrote, on {sheet}, were deleted after it. "
    "Read the spreadsheet again",
    "cant_undo": "CANT_UNDO: the change can't be undone any more: someone typed in the rows, columns or sheet it "
    "added, sorted its rows again, or restored a version since. Read the spreadsheet, and change it yourself",
    "undo_nothing": "NOTHING: everything the change did is undone already, so nothing was written",
    downloads.OLD_FORMAT: "NEW_SYNC_ONLY: only a spreadsheet on the new sync can be downloaded here: read it instead",
    downloads.NO_COPY: "NO_COPY: this spreadsheet has no readable copy to build a file from",
    downloads.TOO_LARGE: "TOO_LARGE: the spreadsheet is too large to download here: over {cells} cells, cells "
    "spread over more than {places} places, or more memory than the server gives a file: read it instead",
    downloads.TOO_SLOW: "TOO_SLOW: the file took over {seconds} seconds to build. It gets the same answer until the "
    "spreadsheet changes: read it instead",
    downloads.FAILED: "FAILED: the converter failed to build the file. It gets the same answer until the spreadsheet "
    "changes: read it instead",
}
CONFLICTS = {
    "gone",
    "gone_sheet",
    "changed",
    "old",
    "base_ahead",
    "undo_old",
    "undo_changed",
    "undo_looks",
    "undo_size",
    "undo_gone",
    "undo_nothing",
    "cant_undo",
}
NEW_SYNC_ONLY = "NEW_SYNC_ONLY: base_rev, key, range and include work only on spreadsheets on the new sync"
NEW_SYNC_STEPS = (
    "NEW_SYNC_ONLY: steps work only on spreadsheets on the new sync. Use the cell, row and sheet calls"
)


class SheetsRefused(frappe.ValidationError):
    """The cells hold what a spreadsheet can't keep."""

    http_status_code = 422


class WriteRefused(frappe.ValidationError):
    """The spreadsheet refuses the write, for the reason a tab's edit gets."""

    http_status_code = 409


class WriteBusy(frappe.ValidationError):
    """The spreadsheet or the converter is busy; the same call works later."""

    http_status_code = 429

    def __init__(self, *args: object, retry_ms: int | None = None) -> None:
        super().__init__(*args)
        self.retry_ms = retry_ms


class SortTooHeavy(Exception):
    """A steps call's child, given a values read's time for its sort, ran out of time or memory."""


class Unchanged(Exception):
    """The write holds only what the cells hold already."""


@dataclass(frozen=True)
class Logged:
    """A spreadsheet's log as it stands: the rev at its head, its checkpoint and the rows after it."""

    head: int
    checkpoint: bytes | None
    rows: list[bytes]


def create(parent: str, title: str, sheets: object, key: object = None) -> tuple[str, int]:
    """Create a spreadsheet in the folder `parent` holding `sheets`, and answer its node and rev.

    A create with a `key` that the same user sent in the last `CREATED_S` answers the spreadsheet it made then, and
    one sent while that create still runs waits for it.
    """
    key = checked_key(key)
    if key is None:
        return made(parent, title, sheets)

    sid = sync_agent.keyed_sid(frappe.session.user, key)
    created = CREATED_KEY.format(key=sid)
    try:
        with filelock(create_lock(sid), timeout=TURN_WAIT_S):
            read_anew()
            if found := frappe.cache.get_value(created):
                return found[0], found[1]

            node, rev = made(parent, title, sheets)
            frappe.cache.set_value(created, [node, rev], expires_in_sec=CREATED_S)
            return node, rev
    except LockTimeoutError:
        raise WriteBusy(_("Another create is still running. Try again."), retry_ms=TURN_RETRY_MS) from None


def made(parent: str, title: str, sheets: object) -> tuple[str, int]:
    """Create a spreadsheet in the folder `parent` holding `sheets`, and answer its node and rev."""
    if not title.strip():
        raise frappe.ValidationError(_("A Drive file title is required"))

    if len(title) > TITLE_MAX:
        raise frappe.ValidationError(_("title must be {0} characters or fewer").format(TITLE_MAX))

    drive.check(parent, drive.UPLOAD)
    write = {"kind": "sheets", "sheets": sheets, "timeZone": user_time_zone()}
    answered({"write": write})
    node = drive.create_document(parent, title, content_doctype=EDITOR.doctype)
    return node, push(node, write, is_new=True)


def write_cells(
    node: str, sheet: object, start: object, rows: object, base_rev: object = None, key: object = None
) -> int:
    """Type `rows` into the sheet named `sheet` from the cell `start`, and answer the rev that makes."""
    writable(node)
    write = {"kind": "cells", "sheet": sheet, "start": start, "rows": rows}
    return push(node, write, base_rev=checked_rev(base_rev), key=checked_key(key))


def append_rows(node: str, sheet: object, rows: object, key: object = None) -> int:
    """Type `rows` into the sheet named `sheet` below its last used row, and answer the rev that makes."""
    writable(node)
    return in_turn(node, {"kind": "rows", "sheet": sheet, "rows": rows}, key=checked_key(key))


def add_sheet(node: str, name: object, rows: object, key: object = None) -> int:
    """Add a sheet named `name` after the others, holding `rows` from A1, and answer the rev that makes."""
    writable(node)
    sheet = {"name": name}
    if rows is not None:
        sheet["rows"] = rows

    return in_turn(node, {"kind": "sheets", "sheets": [sheet]}, key=checked_key(key))


def set_row_heights(
    node: str, sheet: str, start: object, heights: object, base_rev: object = None, key: object = None
) -> int:
    """Size the rows of `sheet` from row `start` to `heights`, as a tab's drag does, and answer the rev."""
    writable(node)
    try:
        json.dumps(heights, allow_nan=False)
    except ValueError:
        raise SheetsRefused(_(REASONS["height"]).format(sheet=sheet)) from None

    write = {"kind": "heights", "sheet": sheet, "start": start, "heights": heights}
    return in_turn(node, write, base_rev=checked_rev(base_rev), key=checked_key(key))


def apply_steps(node: str, steps: object, base_rev: object = None, key: object = None) -> int:
    """Apply `steps` to the spreadsheet as one change, all of them or none, and answer the rev that makes.

    A call with a sort works out the spreadsheet's values, so it has a values read's size and time, and one that runs out
    of time or memory is refused again at once until the spreadsheet changes. One from an older `base_rev` works the
    sheet out twice, so its refusal is not kept.
    """
    writable(node)
    doc = sync_rows.find_doc(node)
    if not doc:
        raise SheetsRefused(_(NEW_SYNC_STEPS))

    write = {"kind": "steps", "steps": steps}
    base, keyed = checked_rev(base_rev), checked_key(key)
    if undone := undone_rev(steps, base):
        try:
            sync_agent.check_undo(doc, undone, frappe.session.user)
        except sync_agent.CellsRefused as refused:
            refuse(refused.refused)

        return in_turn(node, write, undo=undone, key=keyed)

    if not sorts(steps):
        return in_turn(node, write, base_rev=base, key=keyed)

    heavy = SORT_HEAVY_KEY.format(node=node)
    head = int(doc.head_rev)
    if refused_at(heavy, head):
        raise SheetsRefused(_(REASONS["sort_too_heavy"]))

    try:
        return in_turn(node, write, base_rev=base, key=keyed, timeout_s=VALUES_TIMEOUT_S)
    except SortTooHeavy:
        if base is None or base >= head:
            remember_refusal(heavy, head, "too_heavy")
        raise SheetsRefused(_(REASONS["sort_too_heavy"])) from None


def undone_rev(steps: object, base_rev: int | None) -> int | None:
    """Answer the rev that a steps call's undo step names, or None for a call without one; refused unless the undo goes
    alone, without `base_rev`, with only its fields."""
    if not isinstance(steps, list) or not any(
        isinstance(step, dict) and step.get("op") == "undo" for step in steps
    ):
        return None

    if len(steps) != 1 or base_rev is not None:
        refuse({"reason": "undo_alone"})

    [step] = steps
    for field in step.keys() - {"op", "rev"}:
        refuse({"reason": "step", "field": field, "step": 1})

    rev = step.get("rev")
    if isinstance(rev, bool) or not isinstance(rev, int) or rev < 1:
        refuse({"reason": "step", "field": "rev", "step": 1})

    return rev


def sorts(steps: object) -> bool:
    """Whether a steps call holds a sort."""
    return isinstance(steps, list) and any(
        isinstance(step, dict) and step.get("op") == "sort" for step in steps
    )


def turn_lock(node: str) -> str:
    """Name the lock that a spreadsheet's writes which pick their place from a read take in turn."""
    return striped(TURN_LOCK, node)


def read_anew() -> None:
    """Let the reads after a wait see what the write waited for saved, not the database as it was before the wait."""
    frappe.db.commit()


def create_lock(sid: str) -> str:
    """Name the lock a create with the key that `sid` names holds while it runs."""
    return striped(CREATE_LOCK, sid)


def striped(lock: str, name: str) -> str:
    """Name the one of `LOCK_STRIPES` locks called `lock` that `name` takes, so a site never keeps a lock file for each
    spreadsheet or key."""
    return f"{lock}_{zlib.crc32(name.encode()) % LOCK_STRIPES}"


def checked_rev(base_rev: object) -> int | None:
    """Answer a write's `base_rev`, refused when it isn't a rev."""
    if base_rev is None:
        return None

    if isinstance(base_rev, bool) or not isinstance(base_rev, int) or base_rev < 0:
        raise SheetsRefused(_("base_rev must be the rev a read answered, a whole number"))

    return base_rev


def checked_key(key: object) -> str | None:
    """Answer a write's `key`, refused when it isn't 1 to `KEY_MAX` characters of text."""
    if key is None:
        return None

    if not isinstance(key, str) or not 0 < len(key) <= KEY_MAX:
        raise SheetsRefused(_("key must be text of 1 to {0} characters").format(KEY_MAX))

    return key


def in_turn(
    node: str,
    write: dict,
    *,
    base_rev: int | None = None,
    undo: int | None = None,
    key: str | None = None,
    timeout_s: float | None = None,
) -> int:
    """Push `write` while no other write to the spreadsheet that picks its place from a read runs, and answer its
    rev."""
    try:
        with filelock(turn_lock(node), timeout=TURN_WAIT_S):
            read_anew()
            return push(node, write, base_rev=base_rev, undo=undo, key=key, timeout_s=timeout_s)
    except LockTimeoutError:
        raise WriteBusy(
            _(
                "Another write that adds rows, adds a sheet, sets row heights or applies steps is landing. Try again."
            ),
            retry_ms=TURN_RETRY_MS,
        ) from None


def read(node: str, range: object = None, include: object = None) -> dict:
    """Answer each sheet's cells as typed, from A1 to its last used row, in the form a write takes.

    On the new sync it answers the rev it read at too, for a write to send back as `base_rev`. `range` reads one
    sheet or part of one, and `include` adds how its cells look.
    """
    check_readable(node)
    area = area_of(range, include)
    doc = sync_rows.find_doc(node)
    if doc:
        try:
            rev, answer = synced(doc, "read", request=area)
        except node_child.NodeFailed:
            raise no_answer() from None

        return {"sheets": answer["sheets"], "rev": rev}

    if area:
        raise SheetsRefused(_(NEW_SYNC_ONLY))

    logged = logged_parts(node)
    return {"sheets": answered({"read": True}, logged.checkpoint, logged.rows)["sheets"]}


def values(node: str, range: object = None, include: object = None) -> dict:
    """Answer each sheet's cells as a tab shows them, in the typed read's shape: a formula as its result."""
    check_readable(node)
    area = area_of(range, include)
    doc = sync_rows.find_doc(node)
    if doc:
        head = int(doc.head_rev)
        work_out: Callable[[], tuple[int | None, dict]] = partial(
            synced, doc, "values", VALUES_TIMEOUT_S, area
        )
    else:
        if area:
            raise SheetsRefused(_(NEW_SYNC_ONLY))

        logged = logged_parts(node)
        head = logged.head
        work_out = partial(unsynced, {"values": True}, logged.checkpoint, logged.rows, VALUES_TIMEOUT_S)

    too_heavy = TOO_HEAVY_KEY.format(node=node)
    if reason := refused_at(too_heavy, head):
        raise SheetsRefused(_(REASONS[reason]))

    try:
        answer = work_out()
    except checker.CheckerBusy:
        raise no_answer() from None
    except (checker.CheckerFailed, node_child.NodeFailed) as failed:
        reason = stopped_reason(failed)
        if reason is None:
            raise no_answer() from None

        if reason == "failed":
            frappe.log_error(
                title="Sheets: the converter failed on a values read",
                message=f"{node}: {failed}",
                defer_insert=True,
            )

        remember_refusal(too_heavy, head, reason)
        raise SheetsRefused(_(REASONS[reason])) from None

    rev, shown = answer
    return {"sheets": shown["sheets"]} if rev is None else {"sheets": shown["sheets"], "rev": rev}


def xlsx(node: str) -> tuple[str, bytes]:
    """Answer the file name and the .xlsx file of a spreadsheet as it is now.

    A download refused for its size, its time or a converter failure is refused again at once until the spreadsheet
    changes, as a values read that is too heavy is.
    """
    check_readable(node)
    doc = sync_rows.find_doc(node)
    if not doc and converts.is_given_up(node):
        return unmoved_xlsx(node)

    if not doc:
        raise SheetsRefused(download_words(downloads.OLD_FORMAT))

    refused_key = XLSX_REFUSED_KEY.format(node=node)
    head = int(doc.head_rev)
    if reason := refused_at(refused_key, head):
        raise SheetsRefused(download_words(reason))

    try:
        return xlsx_name(drive.node_title(node)), downloads.xlsx(node)
    except downloads.DownloadRefused as refused:
        remember_refusal(refused_key, head, refused.reason)
        raise SheetsRefused(download_words(refused.reason)) from None
    except (node_child.NodeFailed, sync_agent.NoPlace, CopyFailed):
        raise no_answer() from None


def unmoved_xlsx(node: str) -> tuple[str, bytes]:
    """Answer the file name and the .xlsx file of a sheet the convert gave up on, built from its readable copy: what
    was typed in each tab, with no looks."""
    try:
        data = readable_xlsx.xlsx(
            frappe.db.get_value("Sheet", {"node": node}, "html"), downloads.LIMITS["cells"]
        )
    except readable_xlsx.NothingToExport:
        raise SheetsRefused(download_words(downloads.NO_COPY)) from None
    except readable_xlsx.TooLarge:
        raise SheetsRefused(download_words(downloads.TOO_LARGE)) from None

    return xlsx_name(drive.node_title(node)), data


def download_words(reason: str) -> str:
    """Word a download's refusal, with the limits the server holds a download to."""
    limits = downloads.LIMITS
    return _(REASONS[reason]).format(
        cells=f"{limits['cells']:,}", places=f"{limits['box']:,}", seconds=limits["ms"] // 1000
    )


def stopped_reason(failed: Exception) -> str | None:
    """Answer the reason a values read whose child stopped is refused at this rev: too heavy when it ran out of time or
    memory, failed when the new sync's child failed in another way; None when it never ran."""
    if isinstance(failed, node_child.NodeTimedOut | node_child.NodeOutOfMemory):
        return "too_heavy"

    if not isinstance(failed.__cause__, subprocess.TimeoutExpired | subprocess.CalledProcessError):
        return None

    return "failed" if isinstance(failed, node_child.NodeFailed) else "too_heavy"


def refused_at(key: str, head: int) -> str | None:
    """Answer the reason a call on the spreadsheet was refused at `head`, kept under `key`, if it was."""
    held = frappe.cache.get_value(key)
    return held[1] if isinstance(held, list) and held[0] == head else None


def remember_refusal(key: str, head: int, reason: str) -> None:
    """Keep the reason a call on the spreadsheet is refused at `head` under `key`."""
    frappe.cache.set_value(key, [head, reason], expires_in_sec=TOO_HEAVY_S)


def xlsx_name(title: str) -> str:
    """Answer a spreadsheet's title as an .xlsx file name a header can carry."""
    name = "".join(character for character in title if character.isprintable() and character not in '/\\"')
    return f"{name.strip(' .').removesuffix('.xlsx') or 'Spreadsheet'}.xlsx"


def save_xlsx(node: str, parent: str | None = None) -> str:
    """Keep the .xlsx file of a spreadsheet in Drive, in `parent` or else beside the spreadsheet, and answer its
    node."""
    folder = parent or drive.get_node(node)["parent_node"]
    if not folder:
        raise SheetsRefused(
            _("NO_FOLDER: the spreadsheet has no folder: send parent, the folder to keep the file in")
        )

    drive.check(folder, drive.UPLOAD)
    name, data = xlsx(node)
    return drive.store_file(folder, name, io.BytesIO(data))


def unsynced(
    header: dict, checkpoint: bytes | None, rows: Sequence[bytes], timeout_s: float | None = None
) -> tuple[None, dict]:
    """Answer a read of a spreadsheet on today's log, which has no rev to write from."""
    return None, asked(header, checkpoint, rows, timeout_s)


def describe(node: str) -> dict:
    """Answer each sheet's used range, frozen rows and columns, merges, protected ranges and objects, without its
    cells, and the rev."""
    check_readable(node)
    doc = sync_rows.find_doc(node)
    if not doc:
        raise SheetsRefused(_(NEW_SYNC_ONLY))

    try:
        rev, answer = synced(doc, "describe")
    except node_child.NodeFailed:
        raise no_answer() from None

    return {"sheets": answer["sheets"], "rev": rev}


def area_of(range: object, include: object) -> dict:
    """Answer what a read asks for besides every sheet's cells, for the child to check."""
    return {name: value for name, value in (("range", range), ("include", include)) if value is not None}


def check_readable(node: str) -> None:
    """Refuse a read of what isn't a spreadsheet the user can read."""
    if drive.check(node, drive.READ) != EDITOR.doctype:
        raise drive.DriveNotFound(_("That spreadsheet was not found"))


def synced(
    doc: frappe._dict, kind: str, timeout_s: float = node_child.TIMEOUT_S, request: dict | None = None
) -> tuple[int, dict]:
    """Answer the rev and a read of a spreadsheet on the new sync; the child's failure stays NodeFailed when it ran."""
    try:
        return sync_agent.ask(doc.id, kind, timeout_s, request=request)
    except sync_agent.CellsRefused as refused:
        refuse(refused.refused)
    except (sync_agent.NoPlace, CopyFailed):
        raise no_answer() from None


def refuse(refused: dict) -> NoReturn:
    """Raise what the child refused, in words: a write from a rev that conflicts with the sheet now as a conflict. A
    refusal of one of a call's steps names the step."""
    reason = refused["reason"]
    words = {name: refused.get(name) for name in ("sheet", "cell", "field")}
    refusal = WriteRefused if reason in CONFLICTS else SheetsRefused
    message = _(REASONS[reason]).format(**words)
    if step := refused.get("step"):
        message = _("{0} (step {1})").format(message, step)

    raise refusal(message)


def writable(node: str) -> None:
    """Refuse a write to what isn't a spreadsheet the user can edit."""
    if drive.check(node, drive.EDIT) != EDITOR.doctype:
        raise drive.DriveNotFound(_("That spreadsheet was not found"))


def logged_parts(node: str) -> Logged:
    """Answer the spreadsheet's log as it stands."""
    log = content.find(APP, node)
    if log and log.mode == "moved":
        raise WriteBusy(_("This spreadsheet is not converted yet. Try again in a minute."))

    try:
        snapshot = log and content.read(APP, log.id)
    except ChainBroken:
        raise WriteBusy(_("The spreadsheet changed during the read. Try again.")) from None

    if not snapshot:
        jobs.request_conversion(APP, node)
        raise WriteBusy(_("This spreadsheet is not converted yet. Try again in a minute."))

    return Logged(snapshot.head_rev, snapshot.checkpoint, snapshot.payloads())


def answered(header: dict, checkpoint: bytes | None = None, rows: Sequence[bytes] = ()) -> dict:
    """Ask the converter child for the agent's `header` on a doc's parts, and answer its reply."""
    try:
        return asked(header, checkpoint, rows)
    except checker.CheckerFailed:
        raise no_answer() from None


def no_answer() -> WriteBusy:
    """Answer the refusal for a converter that gave no answer."""
    return WriteBusy(_("The converter gave no answer. Try again in a moment."))


def asked(
    header: dict, checkpoint: bytes | None, rows: Sequence[bytes], timeout_s: float | None = None
) -> dict:
    """Answer the converter child's reply to `header` on a doc's parts; its failure stays CheckerFailed."""
    check_carried(header)
    answer = checker.ask(
        CONVERTER_BUILD, header, checkpoint, rows, minimum=convert.NODE_MIN, timeout_s=timeout_s
    )
    if answer is None:
        raise RuntimeError(NEEDS_BUILD)

    if answer.get("refused"):
        refuse(answer["refused"])

    return answer


def check_carried(header: dict) -> None:
    """Refuse a value that JSON can't carry to the child."""
    try:
        json.dumps(header, allow_nan=False)
    except ValueError:
        raise SheetsRefused(_(REASONS["value"])) from None


def push(
    node: str,
    write: dict,
    *,
    is_new: bool = False,
    base_rev: int | None = None,
    undo: int | None = None,
    key: str | None = None,
    timeout_s: float | None = None,
) -> int:
    """Push `write` to the spreadsheet as the request's user, and answer the rev it makes."""
    doc = sync_rows.find_doc(node)
    if doc:
        return push_synced(
            doc, write, is_new=is_new, base_rev=base_rev, undo=undo, key=key, timeout_s=timeout_s
        )

    if base_rev is not None or key is not None:
        raise SheetsRefused(_(NEW_SYNC_ONLY))

    try:
        return content.write(APP, node, writing(write))
    except Unchanged:
        log = content.find(APP, node)
        if not log:
            raise drive.DriveNotFound(_("That spreadsheet was not found")) from None

        return int(log.head_rev)
    except content.Refusal as refusal:
        reason = refusal.body["collab"]
        if reason == "not_found":
            raise drive.DriveNotFound(_("That spreadsheet was not found")) from None

        if reason == "paused" and refusal.body.get("reason") == "restoring":
            reason = "restoring"

        if reason == "moved":
            raise WriteBusy(_("This spreadsheet is not converted yet. Try again in a minute.")) from None

        if reason in PASSING:
            raise WriteBusy(reason, retry_ms=cast("int | None", refusal.body.get("retry_ms"))) from None

        if reason == "unconverted":
            jobs.request_conversion(APP, node)

        raise WriteRefused(reason) from None


def push_synced(
    doc: frappe._dict,
    write: dict,
    *,
    is_new: bool,
    base_rev: int | None = None,
    undo: int | None = None,
    key: str | None = None,
    timeout_s: float | None = None,
) -> int:
    """Push `write` to a spreadsheet on the new sync. With `timeout_s` the child gets that long, and one that runs out
    of time or memory raises SortTooHeavy."""
    check_carried(write)
    limit = {} if timeout_s is None else {"timeout_s": timeout_s}
    try:
        return sync_agent.write(doc, write, is_new=is_new, base_rev=base_rev, undo=undo, key=key, **limit)
    except sync_agent.CellsRefused as refused:
        refuse(refused.refused)
    except sync_agent.SaveRefused as refused:
        raise WriteRefused(str(refused)) from None
    except (sync_agent.Busy, content.Refusal):
        raise WriteBusy("busy") from None
    except node_child.NodeFailed as failed:
        if timeout_s is not None and isinstance(failed, node_child.NodeTimedOut | node_child.NodeOutOfMemory):
            raise SortTooHeavy from None

        raise no_answer() from None
    except (sync_agent.NoPlace, CopyFailed):
        raise no_answer() from None


def writing(write: dict) -> Callable[[pycrdt.Doc], None]:
    """Answer the change that applies the child's update for `write` to the doc as it stands."""

    def change(state: pycrdt.Doc) -> None:
        update = answered({"write": write, "client": state.client_id}, state.get_update())["update"]
        if update is None:
            raise Unchanged

        state.apply_update(base64.b64decode(update))

    return change
