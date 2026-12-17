"""A sheet's versions in Drive: loading one into the sheet again, or into a copy of it."""

import base64
import dataclasses
import gzip
import json

import frappe

from suite import drive
from suite.content import Refusal, restore_notice
from suite.content.logged import CODEC
from suite.sheets.content import APP
from suite.sheets.sync import converts, copies, copy_jobs, places, rows, starts
from suite.sheets.sync import node as node_child
from suite.sheets.sync.contents import Contents, CopyFailed, beginning, from_file, next_copy
from suite.sheets.sync.tables import SESSION_TABLE

PREPARE = "suite.sheets.sync.versions.prepare"
CONVERT_S = 60
PREPARE_NOW_S = 10


def loadable_rev(node: str, seq: int) -> int | None:
    """Answer the rev of the saved copy that holds version `seq`, for a `load` change to name.

    A version taken between two saved copies is one and the changes after it: its copy is made in this request while a
    calculation place is free, so a restore doesn't wait behind the job queue. Otherwise, and when that takes longer
    than `PREPARE_NOW_S` or meets a change that fails, None while a background calculation makes it.
    """
    doc = rows.find_doc(node)
    contents = read_version(node, seq)
    if doc is None or contents.doc_id != doc.id:
        raise Refusal(409, "other_sheet")

    if copies.load_file(doc.id, contents.rev, 0) is not None:
        return contents.rev

    if contents.rev > contents.copy_rev:
        calculation = f"{doc.id}:{node}:{seq}"
        try:
            if places.run_now(PREPARE, calculation, in_request=True):
                return contents.rev
        except (node_child.NodeFailed, CopyFailed):
            frappe.db.rollback()

        places.request_calculation(PREPARE, calculation)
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


def prepare(version: str, *, in_request: bool = False) -> None:
    """Make the saved copy that holds a version, as a background calculation; `version` is `<sheet id>:<node>:<seq>`.

    A change that fails twice is left out, as the sheet's copy job takes it back. In a request, Node has
    `PREPARE_NOW_S`, and a change that fails raises `CopyFailed` for the background calculation to leave out.
    """
    doc_id, node, seq = version.split(":")
    contents = read_version(node, int(seq))
    marked = rows.marked_changes(doc_id, contents.copy_rev)
    voided = contents.voided | {change["voids"] for _, change in marked if "voids" in change}
    frappe.db.rollback()
    contents = dataclasses.replace(contents, voided=voided)
    answer = next_copy(contents, timeout_s=PREPARE_NOW_S if in_request else None)
    if in_request and "failed" in answer:
        raise CopyFailed("a change failed")

    while "failed" in answer:
        skipped = copy_jobs.failing_rev(contents, answer["failed"])
        contents = dataclasses.replace(contents, voided=contents.voided | {skipped})
        answer = next_copy(contents)

    if copies.load_file(doc_id, contents.rev, 0) is None:
        copies.store_copy(doc_id, contents.rev, [base64.b64decode(file) for file in answer["files"]])


def start_from_version(node: str, source: str, seq: int) -> None:
    """Put version `seq` of the sheet `source` in its new copy `node`, which nobody has opened to edit.

    A version saved before `source` moved to the new sync is converted first, the same way the move converts a sheet.
    """
    contents = copied_version(source, seq)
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
    contents = from_file(version_bytes(node, seq))
    if contents is None:
        raise Refusal(409, "old_version")

    return contents


def copied_version(node: str, seq: int) -> Contents:
    """Read a version for a copy to start from; one from before the move is converted, one older than that refused.

    The conversion holds a calculation place, so at most that many run on a server, and fails as a refusal after
    `CONVERT_S`, before the request would time out.
    """
    stored = version_bytes(node, seq)
    contents = from_file(stored)
    if contents is not None:
        return contents

    state = todays_sync_state(stored)
    if state is None:
        raise Refusal(409, "old_version")

    frappe.db.rollback()
    with places.place_now() as has_place:
        if not has_place:
            raise Refusal(409, "busy")

        try:
            files, _ = converts.converted([state], CONVERT_S)
        except node_child.NodeFailed:
            raise Refusal(409, "old_version") from None

    return beginning(files)


def todays_sync_state(stored: bytes) -> bytes | None:
    """Answer the Yjs state of a version that today's sync kept, or None for any other file."""
    try:
        record = json.loads(stored)
    except ValueError:
        return None

    if (
        not isinstance(record, dict)
        or record.get("schema") != f"{APP}-document/2"
        or record.get("codec") != CODEC
    ):
        return None

    state = record.get("state")
    return gzip.decompress(base64.b64decode(state)) if isinstance(state, str) else None


def version_bytes(node: str, seq: int) -> bytes:
    """Read version `seq` of `node` as Drive stores it."""
    stream = drive.read_version(node, seq)
    try:
        return stream.read()
    finally:
        stream.close()
