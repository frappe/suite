"""The update log: every committed change to a collaborative document, in one order.

Pushes take the control row with `SKIP LOCKED` as the first statement of a fresh
transaction, so a web thread never waits on a document: a held lock answers
`busy` at once. Only a hiding or closing tab's last push, which can't retry,
waits up to two seconds for it, and only one such push per document at a time.
Each row gets the next gap-free `rev` and extends a hash chain, and is committed
before the push answers. A push that repeats seqs already committed gets their
original answer back, checked against each seq's sha, so a lost answer costs one
request and never a second row. One that also reaches past them commits only the rest.
"""

import contextlib
import dataclasses
import hashlib
import json
import secrets
from collections.abc import Iterator
from datetime import datetime
from typing import cast

import frappe
import pycrdt
from frappe.query_builder import Table
from frappe.utils import now_datetime
from frappe.utils.background_jobs import get_redis_conn
from redis.exceptions import RedisError

from suite.content import (
    admission,
    capacity,
    ingest,
    live,
    restore_notice,
    restores,
    scheduling,
    stage,
    updates,
)
from suite.content.db import Unhex, insert_into
from suite.content.editors import EditorSpec, spec_of
from suite.content.log import Refusal, chain_next
from suite.content.sessions import load_session, session_for
from suite.content.snapshot import start_clocks
from suite.content.tables import table
from suite.content.wire import WRITERS_HIGH, PushHeader, adaptive_pace_ms, busy_refusal

UPGRADING_RETRY_MS = 30_000
SUSPECT_RETRY_MS = 5 * 60_000
FINAL_PUSH_WAIT_S = 2
SQLITE_PUSH_WAIT_S = 0.25


def stored_seqs_through(
    app: str, doc_id: str, header: PushHeader, last_seq: int
) -> dict[int, tuple[bytes, frappe._dict]]:
    """Load each committed seq of the push through `last_seq` with its sha and the row that holds it."""
    update = Table(table(app, "update"))
    rows = (
        frappe.qb.from_(update)
        .select(update.rev, update.seq_from, update.seq_to, update.seq_shas, update.chain)
        .where(update.doc_id == doc_id)
        .where(update.sid == header.sid)
        .where(update.seq_to >= header.seq_from)
        .where(update.seq_from <= last_seq)
        .orderby(update.rev)
        .run(as_dict=True)
    )

    stored_seqs: dict[int, tuple[bytes, frappe._dict]] = {}
    for row in rows:
        shas = bytes(row.seq_shas)
        for index, seq in enumerate(range(int(row.seq_from), int(row.seq_to) + 1)):
            stored_seqs[seq] = (shas[32 * index : 32 * index + 32], row)

    return stored_seqs


def replay(app: str, doc_id: str, header: PushHeader, acked_seq: int, head_rev: int) -> dict | None:
    """Answer a committed push as first answered if every sha matches; one reaching past is only checked."""
    if header.seq_from > acked_seq:
        return None

    last_seq = min(header.seq_to, acked_seq)
    stored_seqs = stored_seqs_through(app, doc_id, header, last_seq)
    for seq in range(header.seq_from, last_seq + 1):
        sha, _row = stored_seqs.get(seq, (None, None))
        if sha != header.shas[seq - header.seq_from]:
            raise Refusal(409, "seq_conflict")

    if header.seq_to > acked_seq:
        return None

    last_row = stored_seqs[last_seq][1]
    return {
        "dup": True,
        "rev": int(last_row.rev),
        "chain": bytes(last_row.chain).hex(),
        "acked": acked_seq,
        "head": max(head_rev, int(last_row.rev)),
    }


@contextlib.contextmanager
def lock_clause(app: str, doc_id: str, final: bool) -> Iterator[str]:
    """How a push takes the control row: a final push waits, one per document, so they can't tie up the workers."""
    if not final:
        yield "SKIP LOCKED"
        return

    key = f"suite:collab:final-wait:{frappe.local.site}:{app}:{doc_id}"
    token = secrets.token_hex(16)
    try:
        redis = get_redis_conn()
        taken = redis.set(key, token, nx=True, ex=FINAL_PUSH_WAIT_S + 1)
    except RedisError:
        taken = False

    if not taken:
        yield "SKIP LOCKED"
        return

    try:
        yield f"WAIT {FINAL_PUSH_WAIT_S}"
    finally:
        with contextlib.suppress(RedisError):
            redis.eval(admission.RELEASE_SCRIPT, 1, key, token)


def unacked_part(header: PushHeader, payload: bytes, acked: int, next_clock: int) -> tuple[PushHeader, bytes]:
    """Cut a push to its seqs past `acked`, with the update cut to the writer's clocks from `next_clock`."""
    committed = acked + 1 - header.seq_from
    state = (
        updates.encoded_uint(1) + updates.encoded_uint(header.client_id) + updates.encoded_uint(next_clock)
    )
    unacked = dataclasses.replace(header, seq_from=acked + 1, shas=header.shas[committed:])
    return unacked, pycrdt.get_update(payload, state)


def assembled_payload(app: str, doc_id: str, stage_id: str, header: PushHeader) -> bytes:
    """Join the staged pieces into the change; refused when they conflict or some are missing."""
    try:
        return stage.assemble(app, doc_id, stage_id, header.sid, header.seq_from, header.seq_to)
    except stage.Conflict:
        raise Refusal(409, "stage_conflict") from None
    except stage.Incomplete:
        raise Refusal(409, "stage_incomplete") from None


def replay_unlocked(app: str, doc_id: str, head_rev: int, header: PushHeader, user: str) -> dict | None:
    """Answer a repeat before the lock; its head is at least the replayed rev, since that rev is committed."""
    session = session_for(app, doc_id, header, user)
    return replay(app, doc_id, header, int(session.acked_seq), int(head_rev))


def checked_row(payload: bytes, client_id: int) -> ingest.Row:
    """Read the push's change as a row, refused as malformed when it can't be read."""
    try:
        return ingest.check_row(payload, client_id)
    except ValueError:
        raise Refusal(400, "malformed") from None


def admissible_row(spec: EditorSpec, header: PushHeader, payload: bytes) -> ingest.Row:
    """Answer the row the push makes, refused when it is too big, unreadable or not the editor's to write."""
    if len(payload) > capacity.edit_max():
        raise Refusal(400, "malformed")

    row = checked_row(payload, header.client_id)
    names_allowed = spec.schema.allows(row.update, header.schema)
    if not names_allowed or not spec.schema.could_write(row.update):
        raise Refusal(409, "poison")

    return row


def locked_doc(app: str, doc_id: str, is_final: bool) -> frappe._dict:
    """Load the control row under its lock, or refuse as `busy` when another push holds it."""
    doc_table = table(app, "doc")
    sqlite = frappe.db.db_type == "sqlite"
    if not sqlite:
        frappe.db.commit()
    with lock_clause(app, doc_id, is_final) as lock:
        previous_timeout = frappe.db.get_execution_timeout() if sqlite else None
        try:
            if sqlite:
                frappe.db.set_execution_timeout(
                    FINAL_PUSH_WAIT_S if lock.startswith("WAIT") else SQLITE_PUSH_WAIT_S
                )
            locked_rows = frappe.db.sql(
                f"""SELECT `lineage`, `head_rev`, `head_chain`, `mode`, `start_clocks`, `schema_steps`, `suspect_held`,
                `state_bytes`, `tail_rows`, `tail_bound`, `next_compaction_at`, `last_compaction_ms`,
                `restore_token`, `restore_deadline`, `restore_rev`
                FROM `{doc_table}` WHERE `id` = %s FOR UPDATE {"" if sqlite else lock}""",
                doc_id,
                as_dict=True,
            )
        except frappe.QueryTimeoutError:
            raise busy_refusal() from None
        finally:
            if previous_timeout is not None:
                frappe.db.set_execution_timeout(previous_timeout)

    if not locked_rows:
        raise busy_refusal()

    return locked_rows[0]


def schema_through(steps: list[list[int]], rev: int) -> int:
    """Answer the highest editor schema of the rows through `rev`."""
    return max((schema for first_rev, schema in steps if first_rev <= rev), default=0)


def check_doc_open(doc: frappe._dict, header: PushHeader) -> None:
    """Refuse a push the document can't take now: purged, moved, another lineage or schema, held or restoring."""
    if doc.mode == "purged":
        raise Refusal(404, "not_found")

    if doc.mode == "moved":
        raise Refusal(409, "moved")

    if header.lineage != doc.lineage:
        raise Refusal(409, "lineage")

    if header.schema < schema_through(json.loads(doc.schema_steps), header.seen_rev):
        raise Refusal(409, "schema")

    if doc.suspect_held:
        raise Refusal(423, "paused", reason="suspect", retry_ms=SUSPECT_RETRY_MS)

    if header.restore is not None:
        restores.check_landing(doc, header.restore, header.seen_rev, now_datetime())
    elif restores.fenced(doc, now_datetime()):
        raise Refusal(423, "paused", reason="restoring", retry_ms=restores.RESTORING_RETRY_MS)

    if header.seen_rev < int(doc.restore_rev):
        raise Refusal(409, "restored", restore_rev=int(doc.restore_rev))


def check_seqs(header: PushHeader, acked: int, head: int) -> None:
    """Refuse a push that doesn't follow its session's last seq or has seen past the head."""
    if header.seq_from != acked + 1:
        raise Refusal(409, "seq", acked=acked)

    if header.seen_rev > head:
        raise Refusal(409, "diverged")


def admit_row(
    app: str,
    doc_id: str,
    doc: frappe._dict,
    header: PushHeader,
    row: ingest.Row,
    row_bound: int,
    session_next_clock: int,
) -> None:
    """Refuse a row the document has no room for, or one that doesn't continue its writer's clocks."""
    try:
        capacity.admit(doc, row.update, row_bound, now_datetime())
    except capacity.Full as full:
        raise Refusal(423, full.reason, retry_ms=full.retry_ms) from None

    try:
        ingest.check_closed(app, doc_id, row, header.client_id, start_clocks(doc), session_next_clock)
    except ingest.Unclosed as unclosed:
        raise Refusal(409, unclosed.reason, **unclosed.extra) from None


def move_head(
    app: str,
    doc_id: str,
    doc: frappe._dict,
    header: PushHeader,
    rev: int,
    chain: bytes,
    payload_len: int,
    row_bound: int,
) -> None:
    """Move the control row's head to `rev`, grow its tail and record a newer editor schema from `rev`."""
    schema_steps = json.loads(doc.schema_steps)
    if header.schema > schema_steps[-1][1]:
        schema_steps.append([rev, header.schema])

    doc_table = Table(table(app, "doc"))
    (
        frappe.qb.update(doc_table)
        .set(doc_table.head_rev, rev)
        .set(doc_table.head_chain, Unhex(chain.hex()))
        .set(doc_table.tail_rows, doc_table.tail_rows + 1)
        .set(doc_table.tail_bytes, doc_table.tail_bytes + payload_len)
        .set(doc_table.tail_bound, doc_table.tail_bound + row_bound)
        .set(doc_table.schema_steps, json.dumps(schema_steps))
        .where(doc_table.id == doc_id)
        .run()
    )


def insert_row(
    app: str,
    doc_id: str,
    doc: frappe._dict,
    header: PushHeader,
    payload: bytes,
    row_bound: int,
    rev: int,
    now: datetime,
) -> bytes:
    """Write the row as `rev` and move the head to it; answers the new chain."""
    payload_sha = hashlib.sha256(payload).digest()
    chain = chain_next(bytes(doc.head_chain), rev, payload_sha)
    insert_into(  # type: ignore[operator]  # frappe adds run() at runtime
        table(app, "update"),
        {
            "doc_id": doc_id,
            "rev": rev,
            "sid": header.sid,
            "seq_from": header.seq_from,
            "seq_to": header.seq_to,
            "client_id": header.client_id,
            "schema": header.schema,
            "payload": Unhex(payload.hex()),
            "bound": row_bound,
            "sha256": Unhex(payload_sha.hex()),
            "seq_shas": Unhex(b"".join(header.shas).hex()),
            "chain": Unhex(chain.hex()),
            "created": now,
        },
    ).run()
    move_head(app, doc_id, doc, header, rev, chain, len(payload), row_bound)
    return chain


def advance_session(
    app: str, doc_id: str, header: PushHeader, row: ingest.Row, session: frappe._dict, now: datetime
) -> None:
    """Move the session's acked seq and next clock on past the committed push."""
    next_clock = session.next_clock
    if row.update.structs:
        next_clock = row.clock_to

    session_table = Table(table(app, "session"))
    (
        frappe.qb.update(session_table)
        .set(session_table.acked_seq, header.seq_to)
        .set(session_table.next_clock, next_clock)
        .set(session_table.last_push_at, now)
        .where(session_table.doc_id == doc_id)
        .where(session_table.sid == header.sid)
        .run()
    )


@dataclasses.dataclass(frozen=True)
class Incoming:
    """A push's seqs, its change and the row the change makes."""

    header: PushHeader
    payload: bytes
    row: ingest.Row


def push(app: str, doc_id: str, head_rev: int, header: PushHeader, payload: bytes, user: str) -> dict:
    """Commit one session's contiguous seq range as the next rev, or refuse it."""
    spec = spec_of(app)
    replayed = replay_unlocked(app, doc_id, head_rev, header, user)
    if replayed:
        return replayed

    if header.schema > spec.schema.version:
        raise Refusal(423, "upgrading", retry_ms=UPGRADING_RETRY_MS)

    if header.stage_id is not None:
        payload = assembled_payload(app, doc_id, header.stage_id, header)

    incoming = Incoming(header, payload, admissible_row(spec, header, payload))
    doc = locked_doc(app, doc_id, header.is_final)
    return push_locked(app, doc_id, doc, incoming, user)


def active_writer_count(app: str, doc_id: str) -> int:
    """Count open sessions that pushed to `doc_id` within `QUIET_SPAN`, capped at `WRITERS_HIGH`."""
    session_table = Table(table(app, "session"))
    try:
        rows = (
            frappe.qb.from_(session_table)
            .select(1)
            .where(session_table.doc_id == doc_id)
            .where(session_table.closed == 0)
            .where(session_table.last_push_at >= now_datetime() - scheduling.QUIET_SPAN)
            .limit(WRITERS_HIGH)
            .run()
        )
    except Exception:
        return WRITERS_HIGH

    return len(rows)


def push_locked(app: str, doc_id: str, doc: frappe._dict, incoming: Incoming, user: str) -> dict:
    """Commit the push under the control row's lock; a repeat of committed seqs gets its first answer."""
    try:
        check_doc_open(doc, incoming.header)
        session = session_for(app, doc_id, incoming.header, user)
        acked = int(session.acked_seq)
        head = int(doc.head_rev)
        replayed = replay(app, doc_id, incoming.header, acked, head)
        if replayed:
            frappe.db.rollback()
            return replayed

        unsent = unsent_part(incoming, acked, int(session.next_clock))
        check_seqs(unsent.header, acked, head)
        rev, chain = commit_row(app, doc_id, doc, unsent, session)
    except Refusal as refusal:
        frappe.db.rollback()
        drop_stage_if_full(app, doc_id, incoming.header, refusal)
        raise
    except BaseException:
        frappe.db.rollback()
        raise

    token = unsent.header.restore
    live.publish_row(
        app, doc_id, doc.lineage, rev, unsent.header.schema, unsent.payload, restore=token is not None
    )
    if token is not None:
        restore_notice.landed(app, doc_id, token, rev)
        live.publish_control(app, doc_id, doc.lineage, kind="restored", restore_rev=rev)

    pace_ms = adaptive_pace_ms(active_writer_count(app, doc_id), int(doc.tail_rows))
    return {"rev": rev, "head": rev, "chain": chain.hex(), "acked": unsent.header.seq_to, "pace_ms": pace_ms}


def drop_stage_if_full(app: str, doc_id: str, header: PushHeader, refusal: Refusal) -> None:
    """Delete the pieces of a staged push refused as `doc_full`: its tab never sends them again."""
    if header.stage_id is None or refusal.body["collab"] != "doc_full":
        return

    stage.drop_stage(app, doc_id, header.stage_id)
    frappe.db.commit()


def unsent_part(incoming: Incoming, acked: int, next_clock: int) -> Incoming:
    """Cut the push to the seqs its session has not committed."""
    if incoming.header.seq_from > acked:
        return incoming

    header, payload = unacked_part(incoming.header, incoming.payload, acked, next_clock)
    return Incoming(header, payload, checked_row(payload, header.client_id))


def commit_row(
    app: str,
    doc_id: str,
    doc: frappe._dict,
    unsent: Incoming,
    session: frappe._dict,
) -> tuple[int, bytes]:
    """Write the push as the next rev, move its session on and commit; answers the rev and its chain."""
    header = unsent.header
    row_bound = capacity.row_bound(unsent.row.update, len(unsent.payload))
    admit_row(app, doc_id, doc, header, unsent.row, row_bound, int(session.next_clock or 0))
    rev = int(doc.head_rev) + 1
    now = now_datetime()
    chain = insert_row(app, doc_id, doc, header, unsent.payload, row_bound, rev, now)
    if header.stage_id is not None:
        stage.drop_stage(app, doc_id, header.stage_id)

    advance_session(app, doc_id, header, unsent.row, session, now)
    if header.restore is not None:
        restores.landed(app, doc_id, rev, now)

    frappe.db.commit()
    return rev, chain


def put_piece(app: str, doc_id: str, stage_id: str, piece: stage.Piece, user: str) -> dict:
    """Stage one piece of a big change for the user's session; one of a committed change is a duplicate."""
    doc_table = Table(table(app, "doc"))
    [doc] = (
        frappe.qb.from_(doc_table)
        .select(doc_table.lineage, doc_table.mode)
        .where(doc_table.id == doc_id)
        .run(as_dict=True)
    )
    if doc.mode == "purged":
        raise Refusal(404, "not_found")

    if piece.shape.lineage != doc.lineage:
        raise Refusal(409, "lineage")

    session = load_session(app, doc_id, piece.shape.sid, user)
    if session is None:
        raise Refusal(409, "session_unknown")

    if session.closed:
        raise Refusal(409, "client_closed")

    if piece.shape.purpose == "save" and int(session.acked_seq) >= cast(int, piece.shape.seq_to):
        return {"dup": True}

    try:
        stage.store_piece(app, doc_id, stage_id, piece, user)
    except stage.Conflict:
        raise Refusal(409, "stage_conflict") from None
    except stage.Full:
        raise Refusal(423, "stage_full", retry_ms=stage.FULL_RETRY_MS) from None

    frappe.db.commit()
    return {"staged": piece.index}
