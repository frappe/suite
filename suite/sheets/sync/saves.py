"""Saving: a browser's number, and the changes it pushes.

A push is checked and saved under the lock on the sheet's control row. Each change that lands gets the next rev, and
all of a push is committed at once, so a killed worker leaves nothing of it. Sending a push again answers the revs its
changes got the first time.
"""

import gzip
import zlib
from dataclasses import dataclass, field
from functools import partial
from typing import Any

import frappe
import orjson
from frappe.query_builder import Table
from frappe.utils import now_datetime

from suite.content import Refusal, capacity, live
from suite.content.db import Unhex, insert_into
from suite.drive import Agent
from suite.sheets.content import APP
from suite.sheets.sync import changes, copies, rows
from suite.sheets.sync.changes import Change, Malformed, is_count
from suite.sheets.sync.labels import Labels
from suite.sheets.sync.lists import Tabs
from suite.sheets.sync.rows import StoredChange
from suite.sheets.sync.rules import Refused, Sender, Sheet, TooMuch, Work, land
from suite.sheets.sync.tables import CHANGE_TABLE, DOC_TABLE, SESSION_TABLE

EVENT = "suite_sheets_changes"
GZIP_START = b"\x1f\x8b"
CHANGES_MAX = 100
CHANGE_TEXT_MAX = 64 * 2**20
PUSH_TEXT_MAX = CHANGE_TEXT_MAX + 2**20
VALUES_MAX = 4_000_000
MISSED_MAX = 1000


@dataclass(frozen=True)
class Incoming:
    """One pushed change: its number in its session, how often it was refused, and what it holds or why it can't land."""

    seq: int
    tries: int
    change: Change | None
    packed: bytes
    refused: str | None = None


@dataclass(frozen=True)
class Push:
    """What a browser sends at once, under one session."""

    lineage: str
    epoch: int
    apply: int
    session: int
    changes: list[Incoming]


def read_push(body: bytes) -> Push:
    """Read a push from its JSON, gzipped or not; refused when it is too large or not a push."""
    try:
        push = orjson.loads(unpacked(body))
    except orjson.JSONDecodeError:
        raise Refusal(400, "malformed") from None

    if not isinstance(push, dict) or not isinstance(push.get("changes"), list):
        raise Refusal(400, "malformed")

    has_numbers = all(is_count(push.get(name)) for name in ("epoch", "apply", "session"))
    if not has_numbers or not isinstance(push.get("lineage"), str) or len(push["changes"]) > CHANGES_MAX:
        raise Refusal(400, "malformed")

    incoming = [read_incoming(sent) for sent in push["changes"]]
    return Push(push["lineage"], push["epoch"], push["apply"], push["session"], incoming)


def unpacked(body: bytes) -> bytes:
    """Answer a push's JSON, refused as too large before it can use up the worker's memory."""
    text = body
    if body.startswith(GZIP_START):
        unzip = zlib.decompressobj(wbits=31)
        try:
            text = unzip.decompress(body, PUSH_TEXT_MAX + 1)
        except zlib.error:
            raise Refusal(400, "malformed") from None

    if len(text) > PUSH_TEXT_MAX or text.count(b",") > VALUES_MAX:
        raise Refusal(413, "size")

    return text


def read_incoming(sent: object) -> Incoming:
    """Read one pushed change. One that can never land says why, so the others still can."""
    if not isinstance(sent, dict) or not isinstance(sent.get("change"), dict):
        raise Refusal(400, "malformed")

    change: dict = sent["change"]
    seq: Any = sent.get("seq")
    tries: Any = sent.get("tries", 0)
    if not is_count(seq) or not is_count(tries):
        raise Refusal(400, "malformed")

    if change.get("v") != changes.VERSION:
        return Incoming(seq, tries, None, b"", "v")

    try:
        text = orjson.dumps(change)
    except orjson.JSONEncodeError:
        return Incoming(seq, tries, None, b"", "malformed")

    packed = gzip.compress(text, compresslevel=6, mtime=0)
    if len(text) > CHANGE_TEXT_MAX or len(packed) > capacity.edit_max():
        return Incoming(seq, tries, None, b"", "size")

    try:
        return Incoming(seq, tries, changes.read_change(change), packed)
    except Malformed:
        return Incoming(seq, tries, None, b"", "malformed")


def start_session(doc_id: str, sid: str, user: str) -> int:
    """Answer the browser number of the session `sid`, the next one when it has none."""
    doc = rows.lock_doc(doc_id)
    session, control = Table(SESSION_TABLE), Table(DOC_TABLE)
    found = (
        frappe.qb.from_(session)
        .select(session.browser, session.user)
        .where(session.doc_id == doc_id)
        .where(session.sid == sid)
        .run()
    )
    if found:
        frappe.db.rollback()
        browser, owner = found[0]
        if owner != user:
            raise Refusal(409, "session_owner")

        return int(browser)

    browser = int(doc.next_browser)
    row = {"doc_id": doc_id, "sid": sid, "browser": browser, "user": user, "created": now_datetime()}
    insert_into(SESSION_TABLE, row).run()  # type: ignore[operator]  # frappe adds run() at runtime
    frappe.qb.update(control).set(control.next_browser, browser + 1).where(control.id == doc_id).run()
    frappe.db.commit()
    return browser


def first_rev(doc_id: str, sid: str) -> int | None:
    """Answer the rev that the first change of the session `sid` got, or the head when that one was trimmed since; None
    when no change of it landed."""
    session, change = Table(SESSION_TABLE), Table(CHANGE_TABLE)
    found = (
        frappe.qb.from_(session)
        .select(session.last_seq)
        .where(session.doc_id == doc_id)
        .where(session.sid == sid)
        .run()
    )
    if not found or not found[0][0]:
        return None

    query = frappe.qb.from_(change).select(change.rev).where(change.doc_id == doc_id)
    landed = query.where(change.sid == sid).where(change.seq == 1).run()
    if landed:
        return int(landed[0][0])

    doc = rows.load_doc(doc_id)
    return None if doc is None else int(doc.head_rev)


def push_changes(doc_id: str, push: Push, user: str, agent: Agent | None) -> dict:
    """Save what can land of a push and answer each change's rev, or why it was refused."""
    doc = rows.lock_doc(doc_id, push.session)
    try:
        save = Save(doc, push, agent)
        refused = refused_whole(doc, push, user)
        if refused:
            answers: list[dict] = [{"seq": sent.seq, "refused": refused} for sent in push.changes]
        else:
            answers = save.answers()

        if save.landed:
            save.write()
            frappe.db.commit()
        else:
            frappe.db.rollback()
    except BaseException:
        frappe.db.rollback()
        raise

    if save.landed:
        publish(doc, save)

    return {"epoch": int(doc.epoch), "head": save.head_rev, "answers": answers}


def refused_whole(doc: frappe._dict, push: Push, user: str) -> str | None:
    """Why nothing in the push can land: another sheet, session, epoch or apply version."""
    if push.lineage != doc.lineage:
        return "lineage"

    if doc.sid is None or doc.user != user:
        return "session"

    if push.epoch != doc.epoch:
        return "epoch"

    return "version" if push.apply != doc.apply_version else None


@dataclass
class Save:
    """One push on a locked sheet."""

    doc: frappe._dict
    push: Push
    agent: Agent | None
    landed: list[StoredChange] = field(default_factory=list)

    def __post_init__(self) -> None:
        self.head_rev = int(self.doc.head_rev)
        self.last_layout_rev = int(self.doc.last_layout_rev)
        self.last_seq = int(self.doc.last_seq or 0)
        self.last_id = int(self.doc.last_id or 0)
        self.work = Work()
        self.missed: list[Labels] = []
        self.missed_from = self.head_rev
        self.tabs: Tabs = {}
        self.stored_tabs: Tabs = {}

    def answers(self) -> list[dict]:
        """Let each new change land in turn, until one is refused."""
        revs = self.revs_of_repeats()
        if any(sent.seq > self.last_seq and sent.change for sent in self.push.changes):
            self.tabs = self.stored_tabs = rows.load_tabs(self.doc.id, self.tabs_named())

        answers: list[dict] = []
        is_blocked = False
        for sent in self.push.changes:
            if sent.seq <= self.last_seq:
                rev = revs.get(sent.seq)
                answers.append(
                    {"seq": sent.seq, "saved": True} if rev is None else {"seq": sent.seq, "rev": rev}
                )
            elif is_blocked:
                answers.append({"seq": sent.seq, "refused": "behind"})
            else:
                answers.append(self.answer(sent))
                is_blocked = "refused" in answers[-1]
                if not is_blocked:
                    revs[sent.seq] = self.head_rev

        return answers

    def answer(self, sent: Incoming) -> dict:
        """Give the change the next rev, or say why it can't have one."""
        if sent.change is None:
            return {"seq": sent.seq, "refused": sent.refused}

        sheet = Sheet(
            tabs=self.tabs,
            head_rev=self.head_rev,
            trimmed_rev=int(self.doc.trimmed_rev),
            last_layout_rev=self.last_layout_rev,
            labels_since=self.labels_since,
            copied_tabs=partial(copies.copied_tabs, self.doc.id),
            work=self.work,
        )
        try:
            left = land(sent.change, sheet, Sender(self.push.session, self.last_id, sent.tries))
        except TooMuch as refused:
            return {"seq": sent.seq, "refused": "behind" if self.landed else refused.reason}
        except Refused as refused:
            answer = {"seq": sent.seq, "refused": refused.reason}
            return answer if refused.step is None else {**answer, "step": refused.step}

        self.head_rev += 1
        self.tabs = left.tabs
        self.last_id = left.last_id
        self.last_seq = sent.seq
        if left.labels["layout"]:
            self.last_layout_rev = self.head_rev

        self.landed.append(StoredChange(self.head_rev, sent.packed, left.labels, self.doc.sid, sent.seq))
        return {"seq": sent.seq, "rev": self.head_rev}

    def revs_of_repeats(self) -> dict[int, int]:
        """Load the revs of the changes in this push that landed before; a trimmed one has none."""
        repeated = [sent.seq for sent in self.push.changes if sent.seq <= self.last_seq]
        if not repeated:
            return {}

        change = Table(CHANGE_TABLE)
        query = frappe.qb.from_(change).select(change.seq, change.rev).where(change.doc_id == self.doc.id)
        found = query.where(change.sid == self.doc.sid).where(change.seq.isin(repeated)).run()
        return {int(seq): int(rev) for seq, rev in found}

    def tabs_named(self) -> set[str]:
        """Answer the tabs whose rows and columns the push's steps need."""
        ops = [step.op for sent in self.push.changes if sent.change for step in sent.change.steps]
        named = {tab for op in ops for tab in (op.get("sheet"), op.get("from"))}
        cells = [
            cells
            for sent in self.push.changes
            if sent.change
            for step in sent.change.steps
            for cells in step.cells
        ]
        return {tab for tab in named | {one.tab for one in cells} if tab}

    def labels_since(self, rev: int) -> list[Labels]:
        """Answer the labels of the changes after `rev`, reading each stored one once.

        One that missed more than `MISSED_MAX` changes is refused as if a layout change was in the way: its browser gets
        what it missed and sends it again, and the sheet isn't locked while they are all read.
        """
        if self.head_rev - rev > MISSED_MAX:
            raise Refused("a")

        if rev < self.missed_from:
            self.missed = rows.load_labels(self.doc.id, rev, self.missed_from) + self.missed
            self.missed_from = rev

        known = [*self.missed, *(landed.labels for landed in self.landed)]
        return known[rev - self.missed_from :]

    def write(self) -> None:
        """Write what landed, the lists it changed, the sheet's head and the session in the open transaction."""
        chain = rows.insert_changes(self.doc, self.landed, self.doc.user, self.agent)
        rows.save_tabs(self.doc.id, self.stored_tabs, self.tabs)
        self.move_head(chain)

    def move_head(self, chain: bytes) -> None:
        """Move the sheet's head and the session on, in one statement where the database can."""
        doc, session = Table(DOC_TABLE), Table(SESSION_TABLE)
        head = {
            doc.head_rev: self.head_rev,
            doc.head_chain: Unhex(chain.hex()),
            doc.last_layout_rev: self.last_layout_rev,
        }
        used = {session.last_seq: self.last_seq, session.last_id: self.last_id}
        is_session = (session.doc_id == self.doc.id) & (session.browser == self.doc.browser)
        if frappe.db.db_type == "sqlite":
            updates = [
                (frappe.qb.update(doc), head, doc.id == self.doc.id),
                (frappe.qb.update(session), used, is_session),
            ]
        else:
            both = frappe.qb.update(doc).join(session).on(session.doc_id == doc.id)
            updates = [(both, head | used, (doc.id == self.doc.id) & is_session)]

        for update, values, condition in updates:
            for column, value in values.items():
                update = update.set(column, value)

            update.where(condition).run()


def publish(doc: frappe._dict, save: Save) -> None:
    """Send what was committed to everyone who has the sheet open."""
    entries = None
    if sum(len(landed.packed) for landed in save.landed) <= live.INLINE_MAX:
        texts = [
            rows.entry_json(landed.rev, save.push.session, landed.seq, gzip.decompress(landed.packed))
            for landed in save.landed
        ]
        if sum(map(len, texts)) <= live.INLINE_MAX:
            entries = [orjson.loads(text) for text in texts]

    announce(doc, int(doc.epoch), save.head_rev, entries)


def announce(doc: frappe._dict, epoch: int, head_rev: int, entries: list[dict] | None = None) -> None:
    """Tell the open tabs where the sheet's head is, with the changes that moved it there when they are small."""
    message = {"lineage": doc.lineage, "epoch": epoch, "head": head_rev, "changes": entries}
    live.publish(APP, doc.id, doc.lineage, EVENT, message)
