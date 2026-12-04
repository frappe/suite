"""The stored rows of one sheet on the new sync: its control row, its lists and its changes."""

import contextlib
import gzip
import secrets
from collections.abc import Iterable, Iterator

import frappe
import orjson
from frappe.query_builder import Table
from frappe.query_builder.functions import Length
from frappe.utils.background_jobs import get_redis_conn
from pypika.terms import Case
from redis.exceptions import RedisError

from suite.content import Refusal, capacity
from suite.content.admission import RELEASE_SCRIPT
from suite.content.db import Unhex
from suite.content.wire import busy_refusal
from suite.sheets.sync.ids import Line
from suite.sheets.sync.lists import Tab, Tabs
from suite.sheets.sync.rules import Labels
from suite.sheets.sync.tables import CHANGE_TABLE, DOC_TABLE, LINES_TABLE, SESSION_TABLE

LOCK_SECONDS = 1
WAITERS = 4
READ_ROWS = 1000
READ_BYTES = 4 * 2**20
READ_TEXT_BYTES = 16 * 2**20

LOCK = f"""SELECT d.`id`, d.`lineage`, d.`head_rev`, d.`head_chain`, d.`last_layout_rev`, d.`trimmed_rev`, d.`epoch`,
    d.`apply_version`, d.`next_browser`, d.`state`, s.`sid`, s.`browser`, s.`user`, s.`last_seq`, s.`last_id`
    FROM `{DOC_TABLE}` d LEFT JOIN `{SESSION_TABLE}` s ON s.`doc_id` = d.`id` AND s.`browser` = %s
    WHERE d.`id` = %s FOR UPDATE"""


def load_doc(node: str) -> frappe._dict:
    """Load the control row of a sheet on the new sync, or refuse as `old` for any other."""
    doc = Table(DOC_TABLE)
    names = (
        "id",
        "lineage",
        "head_rev",
        "last_layout_rev",
        "trimmed_rev",
        "epoch",
        "apply_version",
        "copy_rev",
    )
    query = frappe.qb.from_(doc).select(*names).where(doc.node == node).where(doc.state == "live")
    try:
        rows = query.run(as_dict=True)
    except Exception as error:
        if not frappe.db.is_table_missing(error):
            raise

        rows = ()

    if not rows:
        raise Refusal(409, "old")

    return rows[0]


def lock_doc(doc_id: str, browser: int = 0) -> frappe._dict:
    """Start a transaction that holds the sheet, and load its control row with the session of `browser`.

    It waits up to `LOCK_SECONDS` behind at most `WAITERS` others, and is refused as busy after that.
    """
    if frappe.db.db_type == "sqlite":
        rows = locked_on_sqlite(doc_id, browser)
    else:
        frappe.db.commit()
        rows = frappe.db.sql(f"{LOCK} SKIP LOCKED", (browser, doc_id), as_dict=True)
        if not rows:
            rows = locked_after_wait(doc_id, browser)

    if not rows:
        frappe.db.rollback()
        raise busy_refusal()

    if rows[0].state != "live":
        frappe.db.rollback()
        raise Refusal(409, "old")

    return rows[0]


def locked_on_sqlite(doc_id: str, browser: int) -> list[frappe._dict]:
    """Take the database's one writer lock, which a transaction in a write request begins with."""
    previous_timeout = frappe.db.get_execution_timeout()
    frappe.db.set_execution_timeout(LOCK_SECONDS)
    try:
        frappe.db.commit()
        return frappe.db.sql(LOCK, (browser, doc_id), as_dict=True)
    except frappe.QueryTimeoutError:
        return []
    finally:
        frappe.db.set_execution_timeout(previous_timeout)


def locked_after_wait(doc_id: str, browser: int) -> list[frappe._dict]:
    """Wait for the sheet's row, unless `WAITERS` others do: a waiting push keeps a web thread."""
    with waiting_place(doc_id) as has_place:
        if not has_place:
            return []

        try:
            return frappe.db.sql(f"{LOCK} WAIT {LOCK_SECONDS}", (browser, doc_id), as_dict=True)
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
    """Write the tabs that changed, in one statement, and delete those that are gone."""
    if after is before:
        return

    lines = Table(LINES_TABLE)
    gone = [tab_id for tab_id in before if tab_id not in after]
    if gone:
        frappe.qb.from_(lines).delete().where(lines.doc_id == doc_id).where(lines.tab.isin(gone)).run()

    changed = [
        (doc_id, tab_id, tab.name, tab.alive, as_json(tab.rows.runs), as_json(tab.cols.runs))
        for tab_id, tab in after.items()
        if before.get(tab_id) is not tab
    ]
    if changed:
        columns = ("doc_id", "tab", "name", "alive", "row_runs", "col_runs")
        frappe.qb.into(lines).columns(*columns).replace(*changed).run()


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


def insert_changes(rows: Iterable[dict]) -> None:
    """Write changes, named by column, in one statement while they fit in the database's packet."""
    batch: list[dict] = []
    for row in rows:
        if batch and sum(len(one["gz"]) for one in [*batch, row]) > capacity.edit_max():
            insert_batch(batch)
            batch = []

        batch.append(row)

    insert_batch(batch)


def insert_batch(rows: list[dict]) -> None:
    """Write changes in one statement."""
    values = [
        {
            **row,
            "chain": Unhex(row["chain"].hex()),
            "gz": Unhex(row["gz"].hex()),
            "labels": as_json(row["labels"]),
        }
        for row in rows
    ]
    into = frappe.qb.into(Table(CHANGE_TABLE)).columns(*values[0])
    into.insert(*(tuple(row.values()) for row in values)).run()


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


def entry_json(rev: int, browser: int | None, seq: int | None, change: bytes) -> bytes:
    """Answer one change, stored as the JSON `change`, as every browser gets it."""
    head = orjson.dumps({"rev": int(rev), "session": int(browser or 0), "seq": int(seq or 0)})
    return head[:-1] + b',"change":' + change + b"}"


def as_json(value: object) -> str:
    """Answer a value as a JSON column holds it."""
    return orjson.dumps(value).decode()
