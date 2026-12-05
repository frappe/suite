"""Making saved copies in the background, so a save never waits for one.

A job reads the newest copy and the changes after it, lets the browser's own code apply them, and stores the result.
The copy is used only once its last file is written, in one transaction, and only after two checks: the code opened it
again and found the same texts, formats, objects and shown values, and its rows, columns and tabs are the server's.
"""

import base64
import contextlib
from dataclasses import dataclass, field
from datetime import timedelta

import frappe
from frappe.query_builder import Order, Table
from frappe.query_builder.functions import Min
from frappe.utils import now_datetime

from suite.content import Refusal
from suite.content.db import changed_rows
from suite.sheets.sync import copies, fast_copies, followups, node, places, rows, upkeep
from suite.sheets.sync.contents import Contents, CopyFailed, loaded_by, next_copy, read
from suite.sheets.sync.lists import Tabs
from suite.sheets.sync.tables import CHANGE_TABLE, COPY_TABLE, DOC_TABLE

MAKE_COPY = "suite.sheets.sync.copy_jobs.make_copy"
DUE_CHANGES = 500
QUIET = timedelta(minutes=2)
LARGE_COPY_BYTES = 750_000
JOB_BYTES = 32 * 2**20
TRIED_KEY = "sheets_copy_tried:{}"
RETRY_S = 1800
KEPT_COPIES = 2
WEEK = timedelta(days=7)
KEPT_CHANGES = timedelta(days=30)


@dataclass(frozen=True)
class Tail:
    """A sheet as its job found it. `tabs` are the server's lists, or None when the sheet goes on after `contents`."""

    doc: frappe._dict
    contents: Contents
    tabs: Tabs | None = field(repr=False)


def request_due_copies() -> None:
    """Every minute: ask for a copy of each sheet that has 500 changes since its last one, or was left alone since."""
    doc, change = Table(DOC_TABLE), Table(CHANGE_TABLE)
    behind = (
        frappe.qb.from_(doc)
        .join(change)
        .on((change.doc_id == doc.id) & (change.rev == doc.head_rev))
        .select(doc.id, doc.head_rev, doc.last_layout_rev, doc.copy_rev, change.created)
        .where(doc.state == "live")
        .where(doc.copy_rev < doc.head_rev)
        .run(as_dict=True)
    )
    for sheet in behind:
        if is_due(sheet) and not frappe.cache.get_value(TRIED_KEY.format(sheet.id)):
            places.request_calculation(MAKE_COPY, sheet.id)


def is_due(sheet: frappe._dict) -> bool:
    """Whether a sheet with changes since its last copy needs a new one now."""
    if sheet.head_rev - sheet.copy_rev >= DUE_CHANGES or now_datetime() - sheet.created >= QUIET:
        return True

    is_large = copies.size_of(sheet.id, sheet.copy_rev) > LARGE_COPY_BYTES
    return is_large and sheet.last_layout_rev > sheet.copy_rev


def make_copy(doc_id: str) -> None:
    """Make the sheet's next saved copy, as a background calculation. Safe to repeat.

    One that fails or is killed isn't due again for a while: the sheet is saved and opened without it.
    """
    tried_key = TRIED_KEY.format(doc_id)
    frappe.cache.set_value(tried_key, 1, expires_in_sec=RETRY_S)
    try:
        make_next(doc_id)
    except (CopyFailed, node.NodeFailed) as failed:
        frappe.db.rollback()
        frappe.log_error(title="Sheets: no new saved copy", message=f"{doc_id}: {failed}")
        return

    frappe.cache.delete_value(tried_key)


def make_next(doc_id: str) -> None:
    """Store the copy after the newest one, or take back the change that stops the code from making it."""
    tail = read_tail(doc_id)
    frappe.db.rollback()
    if tail is None or tail.contents.rev == tail.contents.copy_rev:
        return

    answer = next_copy(tail.contents)
    if "failed" in answer:
        rev = failing_rev(tail.contents, answer["failed"])
        frappe.log_error(title="Sheets: took back a change", message=f"{doc_id} rev {rev}")
        upkeep.void(doc_id, rev, tail.contents.copy_rev)
        places.request_calculation(MAKE_COPY, doc_id)
        return

    files = [base64.b64decode(file) for file in answer["files"]]
    if not has_same_lists(tail, files[0]):
        raise CopyFailed("its rows, columns and tabs are not the server's")

    if install(tail, files):
        keep_fast_file(doc_id, tail.contents.rev, answer["fast"])
        write_text(tail.doc.node, answer["html"])
        followups.owe_version(tail.doc)
        delete_old_copies(doc_id)
        if tail.contents.rev < tail.doc.head_rev:
            places.request_calculation(MAKE_COPY, doc_id)


def failing_rev(contents: Contents, failed: int | None) -> int:
    """Answer the change to take back, once it has failed twice.

    Without `failed` the changes could be applied and not calculated, so this finds the first that can't be, by halves.
    """
    revs = contents.applied_revs
    if failed is not None:
        again = next_copy(contents, revs[: revs.index(failed) + 1], only_try=True)
        if again.get("failed") != failed:
            raise CopyFailed("a change failed only once")

        return failed

    works, fails = 0, len(revs)
    while fails - works > 1:
        middle = (works + fails) // 2
        if "failed" in next_copy(contents, revs[:middle], only_try=True):
            fails = middle
        else:
            works = middle

    if "failed" not in next_copy(contents, revs[: works + 1], only_try=True):
        raise CopyFailed("a calculation failed only once")

    return revs[works]


def read_tail(doc_id: str) -> Tail | None:
    """Read the sheet's newest copy and what came after it; None for a sheet that is gone.

    The control row is read again at the end: on SQLite each statement sees what was saved until then.
    """
    doc = rows.load_doc(doc_id)
    if doc is None:
        return None

    contents = read(doc_id, bytes_max=JOB_BYTES)
    tabs = rows.load_tabs(doc_id)
    current = rows.load_doc(doc_id)
    is_whole = current is not None and current.head_rev == contents.rev
    return Tail(doc=doc, contents=contents, tabs=tabs if is_whole else None)


def has_same_lists(tail: Tail, first_file: bytes) -> bool:
    """Whether the live tabs, rows and columns of a copy are the ones the server has kept for the same rev."""
    if tail.tabs is None:
        return True

    copied = copies.tabs_in(first_file)
    return live_lists(copied) == live_lists(tail.tabs)


def live_lists(tabs: Tabs) -> dict[str, tuple]:
    """Answer the name, rows and columns of each tab that isn't deleted, without those that are."""
    return {
        tab_id: (tab.name, *(line.between(0, line.length) for line in (tab.rows, tab.cols)))
        for tab_id, tab in tabs.items()
        if tab.alive
    }


def install(tail: Tail, files: list[bytes]) -> bool:
    """Store the copy and start using it; False, leaving nothing, when the sheet got a newer one or was reopened."""
    control = Table(DOC_TABLE)
    rev = tail.contents.rev
    if copies.load_file(tail.doc.id, rev, 0) is not None:
        copies.delete_copies(tail.doc.id, [rev])

    copies.store_copy(tail.doc.id, rev, files)
    used = changed_rows(
        frappe.qb.update(control)
        .set(control.copy_rev, rev)
        .where(control.id == tail.doc.id)
        .where(control.state == "live")
        .where(control.epoch == tail.doc.epoch)
        .where(control.apply_version == tail.doc.apply_version)
        .where(control.copy_rev == tail.contents.copy_rev)
    )
    if not used:
        frappe.db.rollback()
        return False

    frappe.db.commit()
    return True


def keep_fast_file(doc_id: str, rev: int, packed: str | None) -> None:
    """Store the fast file of the new copy, if it has one. The copy is in use already, so this can fail."""
    if packed is None:
        return

    try:
        fast_copies.keep(doc_id, rev, base64.b64decode(packed))
    except Exception as failed:
        frappe.db.rollback()
        frappe.log_error(title="Sheets: no fast file", message=f"{doc_id}: {type(failed).__name__}")


def write_text(node: str, html: str) -> None:
    """Write the sheet's readable copy, which holds the typed text of its cells, to its row."""
    frappe.db.set_value("Sheet", {"node": node}, "html", html, update_modified=False)
    frappe.db.commit()


def delete_old_copies(doc_id: str) -> None:
    """Keep the two newest copies, one a week for `trim_old_changes`, and those that a kept change loads.

    The sheet is locked while they are deleted, so none is deleted that a change being saved loads.
    """
    doc = rows.load_doc(doc_id)
    if doc is None:
        return

    loaded = loaded_by(change for _, change in rows.marked_changes(doc_id, doc.trimmed_rev))
    try:
        rows.lock_doc(doc_id)
    except Refusal:
        return

    loaded |= loaded_by(change for _, change in rows.marked_changes(doc_id, doc.head_rev))
    copy, change = Table(COPY_TABLE), Table(CHANGE_TABLE)
    found = (
        frappe.qb.from_(copy)
        .left_join(change)
        .on((change.doc_id == copy.doc_id) & (change.rev == copy.rev))
        .select(copy.rev, change.created)
        .where(copy.doc_id == doc_id)
        .where(copy.chunk == 0)
        .orderby(copy.rev)
        .run()
    )
    kept = {rev for rev, _ in found[-KEPT_COPIES:]} | loaded | {doc.copy_rev}
    last_kept = None
    for rev, created in found:
        if created is not None and (last_kept is None or created - last_kept >= WEEK):
            last_kept = created
            kept.add(rev)

    copies.delete_copies(doc_id, [rev for rev, _ in found if rev not in kept])
    frappe.db.commit()


def trim_old_changes() -> None:
    """Daily: delete the changes that are over 30 days old and in a saved copy that the sheet has used."""
    change = Table(CHANGE_TABLE)
    before = now_datetime() - KEPT_CHANGES
    oldest = frappe.qb.from_(change).select(change.doc_id).groupby(change.doc_id)
    for (doc_id,) in oldest.having(Min(change.created) < before).run():
        doc = rows.load_doc(doc_id)
        if doc is None:
            continue

        used = [rev for rev in copies.copy_revs(doc_id) if rev <= doc.copy_rev]
        query = frappe.qb.from_(change).select(change.rev).where(change.doc_id == doc_id)
        old_enough = query.where(change.created < before).where(change.rev.isin(used or [0]))
        found = old_enough.orderby(change.rev, order=Order.desc).limit(1).run()
        tabs = copies.copied_tabs(doc_id, int(found[0][0])) if found else None
        if tabs is not None:
            with contextlib.suppress(Refusal):
                upkeep.trim(doc_id, int(found[0][0]), tabs)
