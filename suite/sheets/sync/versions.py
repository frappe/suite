"""A sheet's versions in Drive: loading one into the sheet again, or into a copy of it."""

import base64
import dataclasses

import frappe

from suite import drive
from suite.content import Refusal, restore_notice
from suite.sheets.sync import copies, copy_jobs, places, rows, starts
from suite.sheets.sync.contents import Contents, from_file, next_copy
from suite.sheets.sync.tables import SESSION_TABLE

PREPARE = "suite.sheets.sync.versions.prepare"


def loadable_rev(node: str, seq: int) -> int | None:
    """Answer the rev of the saved copy that holds version `seq`, for a `load` change to name.

    None while a background calculation makes that copy: a version taken between two saved copies is one and the changes
    after it.
    """
    doc = rows.find_doc(node)
    contents = read_version(node, seq)
    if doc is None or contents.doc_id != doc.id:
        raise Refusal(409, "other_sheet")

    if copies.load_file(doc.id, contents.rev, 0) is not None:
        return contents.rev

    if contents.rev > contents.copy_rev:
        places.request_calculation(PREPARE, f"{doc.id}:{node}:{seq}")
        return None

    copies.store_copy(doc.id, contents.rev, contents.copies[contents.copy_rev])
    frappe.db.commit()
    return contents.rev


def prepared(node: str, seq: int) -> dict[str, int | str | None]:
    """Answer the rev to load version `seq` by, and the label of the version a restore keeps before it.

    Only the rev, as None, while a background calculation makes that version ready.
    """
    rev = loadable_rev(node, seq)
    if rev is None:
        return {"rev": None}

    label = restore_notice.before_restoring_label(restore_notice.restored_version(node, seq), seq)
    return {"rev": rev, "label": label}


def prepare(version: str) -> None:
    """Make the saved copy that holds a version, as a background calculation; `version` is `<sheet id>:<node>:<seq>`.

    A change that fails twice is left out, as the sheet's copy job takes it back.
    """
    doc_id, node, seq = version.split(":")
    contents = read_version(node, int(seq))
    marked = rows.marked_changes(doc_id, contents.copy_rev)
    voided = contents.voided | {change["voids"] for _, change in marked if "voids" in change}
    frappe.db.rollback()
    contents = dataclasses.replace(contents, voided=voided)
    answer = next_copy(contents)
    while "failed" in answer:
        skipped = copy_jobs.failing_rev(contents, answer["failed"])
        contents = dataclasses.replace(contents, voided=contents.voided | {skipped})
        answer = next_copy(contents)

    if copies.load_file(doc_id, contents.rev, 0) is None:
        copies.store_copy(doc_id, contents.rev, [base64.b64decode(file) for file in answer["files"]])


def start_from_version(node: str, source: str, seq: int) -> None:
    """Put version `seq` of the sheet `source` in its new copy `node`, which nobody has opened to edit."""
    contents = read_version(source, seq)
    doc = rows.find_doc(node)
    if doc is None:
        raise Refusal(409, "in_use")

    rows.lock_doc(doc.id)
    session = frappe.qb.Table(SESSION_TABLE)
    if frappe.qb.from_(session).select(1).where(session.doc_id == doc.id).limit(1).run():
        frappe.db.rollback()
        raise Refusal(409, "in_use")

    starts.delete_rows(doc.id)
    starts.start(node, contents)
    frappe.db.commit()


def read_version(node: str, seq: int) -> Contents:
    """Read a version that the user may see; refused when it is from before the sheet was on the new sync."""
    stream = drive.read_version(node, seq)
    try:
        contents = from_file(stream.read())
    finally:
        stream.close()

    if contents is None:
        raise Refusal(409, "old_version")

    return contents
