"""The stored rows of one sheet on the new sync: its control row, its lists and its changes."""

import contextlib
import gzip
import hashlib
import secrets
from collections.abc import Iterator
from dataclasses import dataclass

import frappe
import orjson
from frappe.query_builder import Table
from frappe.query_builder.functions import Length
from frappe.utils import now_datetime
from frappe.utils.background_jobs import get_redis_conn
from pypika.terms import Case
from redis.exceptions import RedisError

from suite.content import Refusal, capacity
from suite.content.admission import RELEASE_SCRIPT
from suite.content.db import Unhex, insert_into
from suite.content.log import chain_next
from suite.content.wire import busy_refusal
from suite.drive import Agent, agent_columns
from suite.sheets.sync.ids import Line
from suite.sheets.sync.labels import Labels
from suite.sheets.sync.lists import Tab, Tabs
from suite.sheets.sync.tables import CHANGE_TABLE, DOC_TABLE, LINES_TABLE, SESSION_TABLE

LOCK_SECONDS = 1
WAITERS = 4
READ_ROWS = 1000
READ_BYTES = 4 * 2**20
READ_TEXT_BYTES = 16 * 2**20
DOC_FIELDS = (
    "id",
    "node",
    "lineage",
    "head_rev",
    "last_layout_rev",
    "trimmed_rev",
    "epoch",
    "apply_version",
    "copy_rev",
)

LOCKED_FIELDS = """d.`id`, d.`lineage`, d.`head_rev`, d.`head_chain`, d.`last_layout_rev`, d.`trimmed_rev`, d.`epoch`,
    d.`apply_version`, d.`next_browser`, d.`state`"""
LOCK = f"SELECT {LOCKED_FIELDS} FROM `{DOC_TABLE}` d WHERE d.`id` = %s FOR UPDATE"
LOCK_WITH_SESSION = f"""SELECT {LOCKED_FIELDS}, s.`sid`, s.`browser`, s.`user`, s.`last_seq`, s.`last_id`
    FROM `{DOC_TABLE}` d LEFT JOIN `{SESSION_TABLE}` s ON s.`doc_id` = d.`id` AND s.`browser` = %s
    WHERE d.`id` = %s FOR UPDATE"""


def load_doc(doc_id: str) -> frappe._dict | None:
    """Load a sheet's control row by its id; None once the sheet is gone or has moved back."""
    doc = Table(DOC_TABLE)
    query = frappe.qb.from_(doc).select(*DOC_FIELDS).where(doc.id == doc_id).where(doc.state == "live")
    rows = query.run(as_dict=True)
    return rows[0] if rows else None


def without_live_doc(query, node):
    """Keep the rows of `query` whose sheet, `node`, has no live control row on the new sync."""
    doc = Table(DOC_TABLE)
    return query.left_join(doc).on((doc.node == node) & (doc.state == "live")).where(doc.id.isnull())


def find_doc(node: str) -> frappe._dict | None:
    """Load the control row of a sheet on the new sync; None for any other, and where the tables are missing."""
    doc = Table(DOC_TABLE)
    query = frappe.qb.from_(doc).select(*DOC_FIELDS).where(doc.node == node).where(doc.state == "live")
    try:
        rows = query.run(as_dict=True)
    except Exception as error:
        if frappe.db.is_table_missing(error):
            return None

        raise

    return rows[0] if rows else None


def lock_doc(doc_id: str, browser: int | None = None) -> frappe._dict:
    """Start a transaction that holds the sheet, and load its control row, with the session of `browser` if given.

    It waits up to `LOCK_SECONDS` behind at most `WAITERS` others, and is refused as busy after that.
    """
    lock, values = (LOCK, (doc_id,)) if browser is None else (LOCK_WITH_SESSION, (browser, doc_id))
    if frappe.db.db_type == "sqlite":
        rows = locked_on_sqlite(lock, values)
    else:
        frappe.db.commit()
        rows = frappe.db.sql(f"{lock} SKIP LOCKED", values, as_dict=True)
        if not rows:
            rows = locked_after_wait(doc_id, lock, values)

    if not rows:
        frappe.db.rollback()
        raise busy_refusal()

    if rows[0].state != "live":
        frappe.db.rollback()
        raise Refusal(409, "old")

    return rows[0]


def locked_on_sqlite(lock: str, values: tuple) -> list[frappe._dict]:
    """Take the database's one writer lock, which a transaction in a write request begins with."""
    previous_timeout = frappe.db.get_execution_timeout()
    frappe.db.set_execution_timeout(LOCK_SECONDS)
    try:
        frappe.db.commit()
        return frappe.db.sql(lock, values, as_dict=True)
    except frappe.QueryTimeoutError:
        return []
    finally:
        frappe.db.set_execution_timeout(previous_timeout)


def locked_after_wait(doc_id: str, lock: str, values: tuple) -> list[frappe._dict]:
    """Wait for the sheet's row, unless `WAITERS` others do: a waiting push keeps a web thread."""
    with waiting_place(doc_id) as has_place:
        if not has_place:
            return []

        try:
            return frappe.db.sql(f"{lock} WAIT {LOCK_SECONDS}", values, as_dict=True)
        except frappe.QueryTimeoutError:
            return []


@contextlib.contextmanager
def waiting_place(doc_id: str) -> Iterator[bool]:
    """Hold one of the sheet's `WAITERS` places, which expire by themselves; False when all are taken."""
    token = secrets.token_hex(16)
    keys = [f"suite:sheets:push-wait:{frappe.local.site}:{doc_id}:{index}" for index in range(WAITERS)]
    try:
        redis = get_redis_conn()
        taken = next((key for key in keys if redis.set(key, token, nx=True, ex=LOCK_SECONDS + 1)), None)
    except RedisError:
        taken = None

    try:
        yield taken is not None
    finally:
        if taken:
            with contextlib.suppress(RedisError):
                redis.eval(RELEASE_SCRIPT, 1, taken, token)


def load_tabs(doc_id: str, with_lists: set[str] | None = None) -> Tabs:
    """Load the sheet's tabs. Only those in `with_lists` get their rows and columns, or all of them without it."""
    lines = Table(LINES_TABLE)
    row_runs, col_runs = lines.row_runs, lines.col_runs
    if with_lists is not None:
        is_named = lines.tab.isin(sorted(with_lists) or [""])
        row_runs, col_runs = (Case().when(is_named, runs).else_("[]") for runs in (row_runs, col_runs))

    query = frappe.qb.from_(lines).select(lines.tab, lines.name, lines.alive, row_runs, col_runs)
    return {
        tab: Tab(name, int(alive), Line(orjson.loads(rows)), Line(orjson.loads(cols)))
        for tab, name, alive, rows, cols in query.where(lines.doc_id == doc_id).run()
    }


def save_tabs(doc_id: str, before: Tabs, after: Tabs) -> None:
    """Write the tabs that changed and delete those that are gone.

    A row that exists is updated: replacing it would also lock the gap to the next sheet's rows.
    """
    lines = Table(LINES_TABLE)
    gone = [tab_id for tab_id in before if tab_id not in after]
    if gone:
        frappe.qb.from_(lines).delete().where(lines.doc_id == doc_id).where(lines.tab.isin(gone)).run()

    for tab_id, tab in after.items():
        if before.get(tab_id) is tab:
            continue

        row_runs, col_runs = as_json(tab.rows.runs), as_json(tab.cols.runs)
        if tab_id not in before:
            row = {"doc_id": doc_id, "tab": tab_id, "name": tab.name, "alive": tab.alive}
            insert_into(LINES_TABLE, {**row, "row_runs": row_runs, "col_runs": col_runs}).run()  # type: ignore[operator]  # frappe adds run() at runtime
            continue

        update = frappe.qb.update(lines).set(lines.name, tab.name).set(lines.alive, tab.alive)
        update = update.set(lines.row_runs, row_runs).set(lines.col_runs, col_runs)
        update.where(lines.doc_id == doc_id).where(lines.tab == tab_id).run()


def load_labels(doc_id: str, after_rev: int, through_rev: int) -> list[Labels]:
    """Load the labels of the changes after `after_rev`, through `through_rev`."""
    change = Table(CHANGE_TABLE)
    query = (
        frappe.qb.from_(change)
        .select(change.labels)
        .where(change.doc_id == doc_id)
        .where(change.rev > after_rev)
        .where(change.rev <= through_rev)
        .orderby(change.rev)
    )
    return [orjson.loads(labels) for (labels,) in query.run()]


@dataclass(frozen=True)
class StoredChange:
    """A change that got a rev. `sid` and `seq` are its session's, and None for one the server made."""

    rev: int
    packed: bytes
    labels: Labels
    sid: str | None = None
    seq: int | None = None


def insert_changes(
    doc: frappe._dict, changes: list[StoredChange], user: str, agent: Agent | None = None
) -> bytes:
    """Write changes after the locked sheet's head and answer its new head chain.

    It takes one statement while they fit in the database's packet.
    """
    mark = tuple(agent_columns(agent).values())
    chain = bytes(doc.head_chain)
    created = now_datetime()
    batch: list[tuple] = []
    size = 0
    for change in changes:
        chain = chain_next(chain, change.rev, hashlib.sha256(change.packed).digest())
        size += len(change.packed)
        if batch and size > capacity.edit_max():
            insert_batch(batch)
            batch, size = [], len(change.packed)

        origin = (doc.id, change.rev, change.sid, change.seq, user, created)
        stored = (Unhex(chain.hex()), as_json(change.labels), Unhex(change.packed.hex()))
        batch.append((*origin, *stored, *mark))

    insert_batch(batch)
    return chain


def insert_batch(values: list[tuple]) -> None:
    """Write changes in one statement."""
    columns = ("doc_id", "rev", "sid", "seq", "user", "created", "chain", "labels", "gz")
    frappe.qb.into(Table(CHANGE_TABLE)).columns(*columns, "agent_via", "agent_name").insert(*values).run()


def load_changes(doc: frappe._dict, after_rev: int) -> bytes:
    """Answer the changes after `after_rev` as a JSON list, as many as fit in one answer but always the next one."""
    change, session = Table(CHANGE_TABLE), Table(SESSION_TABLE)
    after = (change.doc_id == doc.id) & (change.rev > after_rev) & (change.rev <= doc.head_rev)
    sizes = frappe.qb.from_(change).select(change.rev, Length(change.gz)).where(after).orderby(change.rev)
    through_rev, size = after_rev, 0
    for rev, row_size in sizes.limit(READ_ROWS).run():
        size += row_size
        if size > READ_BYTES and through_rev > after_rev:
            break

        through_rev = rev

    rows = (
        frappe.qb.from_(change)
        .left_join(session)
        .on((session.doc_id == change.doc_id) & (session.sid == change.sid))
        .select(change.rev, session.browser, change.seq, change.gz)
        .where(after & (change.rev <= through_rev))
        .orderby(change.rev)
        .run()
    )
    entries: list[bytes] = []
    size = 0
    for rev, browser, seq, packed in rows:
        text = gzip.decompress(packed)
        size += len(text)
        if size > READ_TEXT_BYTES and entries:
            break

        entries.append(entry_json(rev, browser, seq, text))

    return b"[" + b",".join(entries) + b"]"


def load_change(doc_id: str, rev: int) -> tuple[str, dict] | None:
    """Answer the user who saved the change at `rev` and the change as it was sent, or None when the sheet keeps none."""
    change = Table(CHANGE_TABLE)
    query = frappe.qb.from_(change).select(change.user, change.gz).where(change.doc_id == doc_id)
    found = query.where(change.rev == rev).run()
    if not found:
        return None

    [(user, packed)] = found
    return user, orjson.loads(gzip.decompress(packed))


def entry_json(rev: int, browser: int | None, seq: int | None, change: bytes) -> bytes:
    """Answer one change, stored as the JSON `change`, as every browser gets it."""
    head = orjson.dumps({"rev": int(rev), "session": int(browser or 0), "seq": int(seq or 0)})
    return head[:-1] + b',"change":' + change + b"}"


def as_json(value: object) -> str:
    """Answer a value as a JSON column holds it."""
    return orjson.dumps(value).decode()


def marked_changes(doc_id: str, after_rev: int) -> Iterator[tuple[int, dict]]:
    """Answer each change after `after_rev` that loads a saved copy or takes another change back.

    Those are labelled as touching every tab, as some other large ones are, so only these are read.
    """
    change = Table(CHANGE_TABLE)
    marked = (change.doc_id == doc_id) & (change.rev > after_rev) & change.labels.like("%null%")
    for (rev,) in frappe.qb.from_(change).select(change.rev).where(marked).orderby(change.rev).run():
        stored = frappe.qb.from_(change).select(change.gz).where(change.doc_id == doc_id)
        text = gzip.decompress(stored.where(change.rev == rev).run()[0][0])
        if b'"load"' in text or b'"voids"' in text:
            yield int(rev), orjson.loads(text)
