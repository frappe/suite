"""All of a sheet at one moment: a saved copy and the changes after it, as a copy or a version of the sheet keeps them.

The server can't calculate, so in a request these can't be made into one saved copy. A version in Drive is one file: a
JSON line that says what follows, then each gzipped part as it was stored. `sync/versionFile.ts` reads it too.
"""

import json
from collections.abc import Iterable
from dataclasses import dataclass, field

import frappe
import orjson
from frappe.query_builder import Table
from frappe.query_builder.functions import Length

from suite.sheets.sync import copies, node, rows
from suite.sheets.sync.tables import CHANGE_TABLE, DOC_TABLE
from suite.sheets.sync.upgrades import APPLY_VERSION

SCHEMA = "sheets-sync/1"


class CopyFailed(Exception):
    """No saved copy can be made of these contents."""


@dataclass(frozen=True)
class Contents:
    """`copies` are the gzipped files of the copy at `copy_rev`, and of each copy that a change loads."""

    doc_id: str
    rev: int
    copy_rev: int
    apply_version: int
    next_browser: int
    copies: dict[int, list[bytes]] = field(repr=False)
    changes: dict[int, bytes] = field(repr=False)
    voided: frozenset[int] = frozenset()

    @property
    def applied_revs(self) -> list[int]:
        """The revs of the changes that weren't taken back."""
        return [rev for rev in self.changes if rev not in self.voided]


def beginning(files: list[bytes]) -> Contents:
    """Answer the contents of a new sheet whose first saved copy is `files`."""
    return Contents("", 0, 0, APPLY_VERSION, 1, {0: files}, {})


def read(doc_id: str, *, bytes_max: int | None = None, from_copy: int | None = None) -> Contents:
    """Read the sheet as the caller's transaction sees it, with at most `bytes_max` of changes but always the next one.

    It starts from the saved copy at `from_copy` when given, which must be one whose later changes are all kept.
    """
    control, change = Table(DOC_TABLE), Table(CHANGE_TABLE)
    columns = (control.head_rev, control.copy_rev, control.apply_version, control.next_browser)
    [found] = frappe.qb.from_(control).select(*columns).where(control.id == doc_id).run()
    head_rev, copy_rev, apply_version, next_browser = map(int, found)
    if from_copy is not None:
        copy_rev = from_copy

    after = (change.doc_id == doc_id) & (change.rev > copy_rev) & (change.rev <= head_rev)
    sizes = frappe.qb.from_(change).select(change.rev, Length(change.gz)).where(after).orderby(change.rev)
    rev, size = copy_rev, 0
    for next_rev, next_size in sizes.run():
        size += next_size
        if bytes_max is not None and size > bytes_max and rev > copy_rev:
            break

        rev = int(next_rev)

    marked = dict(rows.marked_changes(doc_id, copy_rev))
    voided = frozenset(one["voids"] for one in marked.values() if "voids" in one)
    loads = loaded_by(one for at, one in marked.items() if at <= rev and at not in voided)
    stored = frappe.qb.from_(change).select(change.rev, change.gz).where(after & (change.rev <= rev))
    return Contents(
        doc_id=doc_id,
        rev=rev,
        copy_rev=copy_rev,
        apply_version=apply_version,
        next_browser=next_browser,
        copies={used: copies.load_files(doc_id, used) for used in [copy_rev, *sorted(loads)]},
        changes={int(at): bytes(packed) for at, packed in stored.orderby(change.rev).run()},
        voided=voided,
    )


def loaded_by(changes: Iterable[dict]) -> set[int]:
    """Answer the revs of the copies that these changes load."""
    return {op["rev"] for change in changes for op in change["ops"] if op["op"] == "load"}


def next_copy(
    contents: Contents,
    revs: Iterable[int] | None = None,
    *,
    only_try: bool = False,
    timeout_s: float | None = None,
) -> dict:
    """Let the browser's code apply the changes to the copy: answers the next copy's files, or the change that failed."""
    revs = contents.applied_revs if revs is None else list(revs)
    request = {"rev": contents.rev, "revs": revs, "onlyTry": only_try}
    parts = parts_of(contents, revs)
    answer = (
        node.ask({"copy": request}, parts)
        if timeout_s is None
        else node.ask({"copy": request}, parts, timeout_s)
    )
    return answer["copy"]


def parts_of(contents: Contents, revs: Iterable[int]) -> list[bytes]:
    """Answer the copy, these changes and the copies that they load, as the child reads them."""
    if not all(contents.copies.values()):
        raise CopyFailed("a saved copy it needs is gone")

    first, *loaded = contents.copies.values()
    return [*first, *(contents.changes[rev] for rev in revs), *(file for files in loaded for file in files)]


def to_file(contents: Contents) -> bytes:
    """Answer the contents as a version's one file."""
    head = {
        "schema": SCHEMA,
        "doc": contents.doc_id,
        "rev": contents.rev,
        "apply": contents.apply_version,
        "nextBrowser": contents.next_browser,
        "copies": [[rev, list(map(len, files))] for rev, files in contents.copies.items()],
        "changes": [[rev, len(packed)] for rev, packed in contents.changes.items()],
        "voided": sorted(contents.voided),
    }
    parts = [file for files in contents.copies.values() for file in files]
    return b"".join([json.dumps(head).encode(), b"\n", *parts, *contents.changes.values()])


def from_file(file: bytes) -> Contents | None:
    """Read a version's file; None for one from before the sheet was on the new sync."""
    first_line, _, rest = file.partition(b"\n")
    if not first_line.startswith(json.dumps({"schema": SCHEMA})[:-1].encode()):
        return None

    head = orjson.loads(first_line)
    view = memoryview(rest)
    at = 0

    def take(size: int) -> bytes:
        nonlocal at
        at += size
        return bytes(view[at - size : at])

    stored_copies = {rev: [take(size) for size in sizes] for rev, sizes in head["copies"]}
    return Contents(
        doc_id=head["doc"],
        rev=head["rev"],
        copy_rev=next(iter(stored_copies)),
        apply_version=head["apply"],
        next_browser=head["nextBrowser"],
        copies=stored_copies,
        changes={rev: take(size) for rev, size in head["changes"]},
        voided=frozenset(head["voided"]),
    )
