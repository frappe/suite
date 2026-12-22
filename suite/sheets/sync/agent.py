"""Reading and writing the cells of a sheet on the new sync in a request with no tab open, as an agent does.

Each call starts from the newest saved copy and every change after it, so it has the edits of a moment ago. A write is
saved as a browser's change is. The child runs in one of the server's calculation `places`, which background copies
take too, so together they stay within the server's memory.

A write from `base_rev` is worked out on the sheet as the agent read it, and moved on to the sheet as it is now, as a
tab's unsent edit is. A write with a `key` is saved under a session of its own, so sending it again answers the rev
it got the first time.
"""

import hashlib

import frappe
import orjson

from suite import drive
from suite.sheets.sync import contents, copies, fast_copies, followups, node, places, rows, saves

WAIT_S = 10
TRIES = 4
PASSING = {"a", "b", "c", "d", "e", "behind", "epoch", "frame", "looks", "restore", "version", "written"}


class CellsRefused(Exception):
    """The browser's code refuses the request. `refused` says why, for its caller to word."""

    def __init__(self, refused: dict) -> None:
        super().__init__(refused["reason"])
        self.refused = refused


class SaveRefused(Exception):
    """The save refuses the write for good."""


class Busy(Exception):
    """Others keep changing what the write is based on."""


class NoPlace(Exception):
    """Every calculation place of the server stayed taken while the agent's request waited."""


def ask(
    doc_id: str,
    kind: str,
    timeout_s: float = node.TIMEOUT_S,
    base_rev: int | None = None,
    request: dict | None = None,
    from_rev: int | None = None,
) -> tuple[int, dict]:
    """Answer the sheet's rev and the child's reply to the agent's request on the sheet as it is now.

    With `base_rev` the child gets the sheet from a saved copy at or before it. With `from_rev` it gets the sheet from a
    saved copy at or before that rev too, without a base.
    """
    at = base_rev if from_rev is None else from_rev
    from_copy = None if at is None else copy_before(doc_id, at)
    based = {} if base_rev is None else {"base": base_rev}
    rev, answer = ask_child(doc_id, "agent", {"kind": kind, **(request or {}), **based}, timeout_s, from_copy)
    if "refused" in answer:
        raise CellsRefused(answer["refused"])

    return rev, answer


def ask_child(
    doc_id: str, call: str, request: dict, timeout_s: float, from_copy: int | None = None
) -> tuple[int, dict]:
    """Answer the sheet's rev and the child's reply to the `call` header holding `request`, on the sheet as it is now.

    A big sheet's copy has a fast file too, sent last, so the child opens the sheet from it as a browser does. The
    child runs in one of the server's calculation places, with the request's transaction ended.
    """
    now = contents.read(doc_id, from_copy=from_copy)
    fast = fast_copies.load(doc_id, now.copy_rev)
    end_read()
    header = {call: {"revs": now.applied_revs, **request, **({"fast": True} if fast else {})}}
    parts = contents.parts_of(now, now.applied_revs)
    with places.place_now(WAIT_S) as has_place:
        if not has_place:
            raise NoPlace

        return now.rev, node.ask(header, [*parts, fast] if fast else parts, timeout_s)


def end_read() -> None:
    """End the request's transaction before a child runs, so it holds no read open meanwhile; what the request wrote
    before is committed, not dropped."""
    if frappe.db.transaction_writes:
        frappe.db.commit()
    else:
        frappe.db.rollback()


def copy_before(doc_id: str, base_rev: int) -> int | None:
    """Answer the newest kept saved copy at or before `base_rev` whose later changes are all kept, or None when the
    newest copy is; refused when `base_rev` is past the head or older than every such copy."""
    doc = rows.load_doc(doc_id)
    if doc is None or base_rev > int(doc.head_rev):
        raise CellsRefused({"reason": "base_ahead"})

    if base_rev >= int(doc.copy_rev):
        return None

    kept = [rev for rev in copies.copy_revs(doc_id) if int(doc.trimmed_rev) <= rev <= base_rev]
    if not kept:
        raise CellsRefused({"reason": "old"})

    return kept[0]


def check_undo(doc: frappe._dict, rev: int, user: str) -> None:
    """Refuse an undo of `rev` unless it is a write that `user` made through these calls, after a saved copy the sheet
    still keeps.

    Only these calls mark their change `batch`, so a change saved in a tab is never one.
    """
    found = rows.load_change(doc.id, rev)
    if found is None and rev <= int(doc.trimmed_rev):
        raise CellsRefused({"reason": "undo_old"})

    if found is None or found[0] != user or found[1].get("batch") != 1:
        raise CellsRefused({"reason": "undo_rev"})

    try:
        copy_before(doc.id, rev - 1)
    except CellsRefused:
        raise CellsRefused({"reason": "undo_old"}) from None


def keyed_sid(user: str, key: str) -> str:
    """Answer the session id that a write's key names, apart for each user."""
    return hashlib.sha256(f"{user}\n{key}".encode()).hexdigest()[:32]


def write(
    doc: frappe._dict,
    op: dict,
    *,
    is_new: bool = False,
    base_rev: int | None = None,
    undo: int | None = None,
    key: str | None = None,
    timeout_s: float = node.TIMEOUT_S,
) -> int:
    """Save the agent's write as a change of the request's user, and answer the sheet's rev after it.

    The browser's code turns it into a change; when someone else's change is in its way, it does so again on the newest
    sheet. In a sheet that `is_new`, the first tab added is the empty one it has. A write from `base_rev` carries the
    text its cells had then, and is refused when a change it missed wrote in them. An `undo` takes back the change at
    that rev, worked out from a saved copy before it, and is checked the same way. The child gets `timeout_s` for each
    try.
    """
    user = frappe.session.user
    sid = frappe.generate_hash(length=32) if key is None else keyed_sid(user, key)
    if key is not None:
        first = saves.first_rev(doc.id, sid)
        if first is not None:
            return first

    browser = saves.start_session(doc.id, sid, user)
    for tried in range(TRIES):
        current = rows.load_doc(doc.id) or doc
        request = {"write": op, "browser": browser, "isNew": is_new}
        from_rev = None if undo is None else undo - 1
        rev, answer = ask(doc.id, "write", timeout_s, base_rev=base_rev, request=request, from_rev=from_rev)
        if not answer["ops"]:
            return rev

        change = {"v": 1, "frame": rev, "batch": 1, "ops": answer["ops"]}
        if base_rev is not None or undo is not None:
            change["checked"] = 1

        push = {
            "lineage": current.lineage,
            "epoch": int(current.epoch),
            "apply": int(current.apply_version),
            "session": browser,
            "changes": [{"seq": 1, "tries": tried, "change": change}],
        }
        pushed = saves.read_push(orjson.dumps(push))
        [saved] = saves.push_changes(doc.id, pushed, user, drive.agent_for_request())["answers"]
        if "rev" in saved:
            followups.touch(doc.node)
            return saved["rev"]

        if saved["refused"] not in PASSING:
            raise SaveRefused(saved["refused"])

    raise Busy
