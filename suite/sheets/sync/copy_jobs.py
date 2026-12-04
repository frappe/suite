"""Making saved copies in the background, so a save never waits for one.

A job reads the newest copy and the changes after it, lets the browser's own code apply them, and stores the result.
The copy is used only once its last file is written, in one transaction, and only after two checks: the code opened it
again and found the same texts, formats, objects and shown values, and its rows, columns and tabs are the server's.
"""

import base64
import gzip
from collections.abc import Iterable
from dataclasses import dataclass, field
from datetime import timedelta
from functools import partial

import frappe
import orjson
from frappe.query_builder import Order, Table
from frappe.query_builder.functions import Length, Min
from frappe.utils import now_datetime

from suite.content import checker
from suite.content.db import changed_rows
from suite.sheets.sync import copies, core, places, rows, upkeep
from suite.sheets.sync.lists import Tabs
from suite.sheets.sync.tables import CHANGE_TABLE, COPY_TABLE, DOC_TABLE
from suite.sheets.sync.upgrades import APPLY_VERSION

MAKE_COPY = "suite.sheets.sync.copy_jobs.make_copy"
DUE_CHANGES = 500
QUIET = timedelta(minutes=2)
LARGE_COPY_BYTES = 750_000
JOB_BYTES = 32 * 2**20
FAILED_KEY = "sheets_copy_failed:{}"
RETRY_S = 1800
KEPT_COPIES = 2
WEEK = timedelta(days=7)
KEPT_CHANGES = timedelta(days=30)


@dataclass(frozen=True)
class Tail:
    """A sheet as its job found it: its newest copy, the changes from there to `rev`, and the copies that those load.

    `tabs` are the server's lists at `rev`, or None when the sheet goes on after it.
    """

    doc: frappe._dict
    copy_rev: int
    rev: int
    changes: dict[int, bytes] = field(repr=False)
    loaded: list[int]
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
        .where(doc.copy_rev.isnull() | (doc.copy_rev < doc.head_rev))
        .run(as_dict=True)
    )
    for sheet in behind:
        if is_due(sheet) and not frappe.cache.get_value(FAILED_KEY.format(sheet.id)):
            places.request_calculation(MAKE_COPY, sheet.id)


def is_due(sheet: frappe._dict) -> bool:
    """Whether a sheet with changes since its last copy needs a new one now."""
    if sheet.copy_rev is None or sheet.head_rev - sheet.copy_rev >= DUE_CHANGES:
        return True

    if now_datetime() - sheet.created >= QUIET:
        return True

    is_large = copies.size_of(sheet.id, sheet.copy_rev) > LARGE_COPY_BYTES
    return is_large and sheet.last_layout_rev > sheet.copy_rev


def make_copy(doc_id: str) -> None:
    """Make the sheet's next saved copy, as a background calculation. Safe to repeat.

    One that fails is logged, and isn't due again for a while: the sheet is saved and opened without it.
    """
    try:
        make_next(doc_id)
    except core.CoreFailed as failed:
        frappe.db.rollback()
        frappe.cache.set_value(FAILED_KEY.format(doc_id), 1, expires_in_sec=RETRY_S)
        frappe.log_error(title="Sheets: no new saved copy", message=f"{doc_id}: {failed}")


def make_next(doc_id: str) -> None:
    """Store the copy after the newest one, or take back the change that stops the code from making it."""
    tail = read_tail(doc_id)
    frappe.db.rollback()
    if tail is None or tail.rev == tail.copy_rev:
        return

    answer = applied(tail)
    if answer["apply"] != APPLY_VERSION:
        raise core.CoreFailed("the built converter is of another version")

    if "failed" in answer:
        take_back(tail, answer["failed"])
        places.request_calculation(MAKE_COPY, doc_id)
        return

    files = [base64.b64decode(file) for file in answer["files"]]
    if not has_same_lists(tail, files[0]):
        raise core.CoreFailed("its rows, columns and tabs are not the server's")

    if install(tail, files):
        delete_old_copies(doc_id)
        if tail.rev < tail.doc.head_rev:
            places.request_calculation(MAKE_COPY, doc_id)


def take_back(tail: Tail, failed: int | None) -> None:
    """Void the change that fails, once it has failed twice.

    Without `failed` only the last calculation did, so this one calculates after every change to find which.
    """
    answer = applied(tail, evaluate_each=failed is None)
    rev = answer.get("failed")
    if rev is None:
        raise core.CoreFailed("a change failed only once")

    reason = checker.plain_reason(answer["reason"])
    frappe.log_error(title="Sheets: took back a change", message=f"{tail.doc.id} rev {rev}: {reason}")
    upkeep.void(tail.doc.id, rev, tail.copy_rev, partial(copies.copied_tabs, tail.doc.id))


def read_tail(doc_id: str) -> Tail | None:
    """Read the sheet's newest copy and what came after it, as they are in one moment; None for a sheet that is gone."""
    doc = rows.load_doc(doc_id)
    if doc is None:
        return None

    [copy_rev, *_] = copies.copy_revs(doc_id)
    change = Table(CHANGE_TABLE)
    after = (change.doc_id == doc_id) & (change.rev > copy_rev) & (change.rev <= doc.head_rev)
    sizes = frappe.qb.from_(change).select(change.rev, Length(change.gz)).where(after).orderby(change.rev)
    through_rev, size = copy_rev, 0
    for rev, row_size in sizes.run():
        size += row_size
        if size > JOB_BYTES and through_rev > copy_rev:
            break

        through_rev = int(rev)

    marked = marked_changes(doc_id, copy_rev)
    voided = {one["voids"] for one in marked.values() if "voids" in one}
    stored = frappe.qb.from_(change).select(change.rev, change.gz)
    found = stored.where(after & (change.rev <= through_rev)).orderby(change.rev).run()
    loaded = loaded_by(one for rev, one in marked.items() if rev <= through_rev and rev not in voided)
    return Tail(
        doc=doc,
        copy_rev=copy_rev,
        rev=through_rev,
        changes={int(rev): bytes(packed) for rev, packed in found if rev not in voided},
        loaded=sorted(loaded),
        tabs=rows.load_tabs(doc_id) if is_whole(doc, through_rev) else None,
    )


def is_whole(doc: frappe._dict, rev: int) -> bool:
    """Whether the sheet still ends at `rev`, so its lists are the ones of that rev."""
    current = rows.load_doc(doc.id)
    return current is not None and current.head_rev == rev


def marked_changes(doc_id: str, after_rev: int) -> dict[int, dict]:
    """Answer by rev every change after `after_rev` that can load a copy or void another change: those touch all tabs."""
    change = Table(CHANGE_TABLE)
    query = frappe.qb.from_(change).select(change.rev, change.gz).where(change.doc_id == doc_id)
    found = query.where(change.rev > after_rev).where(change.labels.like("%null%")).run()
    return {int(rev): orjson.loads(gzip.decompress(packed)) for rev, packed in found}


def loaded_by(changes: Iterable[dict]) -> set[int]:
    """Answer the revs of the copies that these changes load."""
    return {op["rev"] for change in changes for op in change["ops"] if op["op"] == "load"}


def applied(tail: Tail, *, evaluate_each: bool = False) -> dict:
    """Let the browser's code apply the tail to its copy, and answer the next copy or the change that failed."""
    old_copies = {rev: copies.load_files(tail.doc.id, rev) for rev in [tail.copy_rev, *tail.loaded]}
    request = {
        "files": len(old_copies[tail.copy_rev]),
        "rev": tail.rev,
        "revs": list(tail.changes),
        "old": [[rev, len(old_copies[rev])] for rev in tail.loaded],
        **({"evaluateEach": True} if evaluate_each else {}),
    }
    parts = [*old_copies[tail.copy_rev], *tail.changes.values()]
    parts += [file for rev in tail.loaded for file in old_copies[rev]]
    return core.ask({"copy": request}, parts)["copy"]


def has_same_lists(tail: Tail, first_file: bytes) -> bool:
    """Whether the live tabs, rows and columns of a copy are the ones the server has kept for the same rev."""
    if tail.tabs is None:
        return True

    copied = copies.tabs_in(orjson.loads(gzip.decompress(first_file))["head"])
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
    copies.store_copy(tail.doc.id, tail.rev, files)
    used = changed_rows(
        frappe.qb.update(control)
        .set(control.copy_rev, tail.rev)
        .where(control.id == tail.doc.id)
        .where(control.state == "live")
        .where(control.epoch == tail.doc.epoch)
        .where(control.apply_version == tail.doc.apply_version)
        .where(control.copy_rev.isnull() | (control.copy_rev < tail.rev))
    )
    if not used:
        frappe.db.rollback()
        return False

    frappe.db.commit()
    return True


def delete_old_copies(doc_id: str) -> None:
    """Keep the two newest copies, one a week for `trim_old_changes`, and those that a change after them loads."""
    doc = rows.load_doc(doc_id)
    copy, change = Table(COPY_TABLE), Table(CHANGE_TABLE)
    if doc is None or doc.copy_rev is None:
        return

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
    kept = {rev for rev, _ in found[-KEPT_COPIES:]} | loaded_by(marked_changes(doc_id, doc.copy_rev).values())
    last_kept = None
    for rev, created in found:
        if created is not None and (last_kept is None or created - last_kept >= WEEK):
            last_kept = created
            kept.add(rev)

    copies.delete_copies(doc_id, [rev for rev, _ in found if rev not in kept])


def trim_old_changes() -> None:
    """Daily: delete the changes that are over 30 days old and in a saved copy."""
    change = Table(CHANGE_TABLE)
    before = now_datetime() - KEPT_CHANGES
    oldest = frappe.qb.from_(change).select(change.doc_id).groupby(change.doc_id)
    for (doc_id,) in oldest.having(Min(change.created) < before).run():
        query = frappe.qb.from_(change).select(change.rev).where(change.doc_id == doc_id)
        old_enough = query.where(change.created < before).where(change.rev.isin(copies.copy_revs(doc_id)))
        found = old_enough.orderby(change.rev, order=Order.desc).limit(1).run()
        tabs = copies.copied_tabs(doc_id, int(found[0][0])) if found else None
        if tabs is not None and rows.load_doc(doc_id):
            upkeep.trim(doc_id, int(found[0][0]), tabs)
