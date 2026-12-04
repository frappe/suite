"""An app's conversion records, one per old body and converter version, in the app's own table.

`run_pending` is the scheduled job's loop: it pages through the app's documents that have no log, newest
first, and hands each to `convert_document`, which converts one document. It passes over a document this
converter refused unless the row changed after the refused attempt began. `run_one` takes one document the
same way, for the job an import queues and, with `opened`, for the job an open queues. Pausing an app's
conversion stops the first two only: a document someone opened converts paused or not, so a migrated site's
documents become editable as people open them while the rest wait for the loop.

`convert_document` runs the app's converter on the old body the app's `read_old` answers, and installs
the answer in one transaction under the row's lock: the app's `check` refuses before the first write,
"Before collaboration" is kept, the log starts from the answer, the app's `fix_up` runs and the readable
copy is written last. A refusal rolls back and writes only its record.

A record with no outcome is an attempt, committed before the converter runs. It is in progress until
`finished` reaches `started`, so a worker that dies on a body leaves it in progress, and a later run counts
that as a failure and tries the body again. A run that fails on a body counts the failure and ends the
attempt. Failures within COUNT_EVERY of the last counted one aren't counted, so a short fault counts once
however often the body is tried. At FAILURES under one converter version a body is recorded with an outcome.
Only `retry_over_quota` clears a refusal, an over_quota one, once space is freed. The record keeps `dropped`,
which holds document text, so it goes nowhere else.
"""

import json
import time
from datetime import datetime, timedelta
from typing import NotRequired, TypedDict

import frappe
from frappe import _
from frappe.query_builder import Table
from frappe.utils import now_datetime
from pypika.terms import Criterion, Values

from suite import drive
from suite.content import checker, convert, copies, live, log, selftest
from suite.content.checkpoints import replace_start
from suite.content.db import changed_rows, insert_into
from suite.content.editors import CheckedBody, Conversion, OldBody, spec_of
from suite.content.tables import table

FAILURES = 3
COUNT_EVERY = timedelta(minutes=15)
ATTEMPTS = 3
STALE_ATTEMPT = timedelta(seconds=1500)
PASSING = frozenset({"child_timeout", "child_crash"})
CHANGED = "changed"
LOGGED = "logged"


def open_attempt(conversion: Table, node: str, fingerprint: str, version: str) -> Criterion:
    """Match this body's record under this converter while it has no outcome."""
    return (
        (conversion.node == node)
        & (conversion.fingerprint == fingerprint)
        & (conversion.converter_version == version)
        & conversion.outcome.isnull()
    )


class ConversionStatus(TypedDict):
    state: str
    reason: NotRequired[str]
    rooms: NotRequired[live.Rooms]


class ConversionRefused(Exception):
    def __init__(self, outcome: str, reason: str | None = None) -> None:
        super().__init__(outcome)
        self.outcome = outcome
        self.reason = reason


class ConversionPostponed(Exception):
    """Not now: nothing is recorded, and the next run tries again."""


def conversion_of(app: str) -> Conversion:
    """Return the app's conversion; only an app with old documents to convert gets here."""
    conversion = spec_of(app).conversion
    assert conversion is not None
    return conversion


def run_pending(app: str, conversion: Conversion) -> None:
    """Convert the app's documents that have no log, page by page, until none is left or time runs out."""
    convert.clear_block("scheduler")
    deadline = time.monotonic() + convert.RUN_FOR
    if not has_prerequisites(app):
        return

    page = convert.pending_page(app, conversion.version, None)
    if not page or not converter_runs(app, conversion):
        return

    while page and convert_page(app, page, deadline):
        page = convert.pending_page(app, conversion.version, page[-1])


def run_one(app: str, conversion: Conversion, node: str, *, opened: bool = False) -> None:
    """Convert `node` now, behind the checks `run_pending` makes; a document this can't convert waits for that run.

    `opened` is for a document someone opened, which converts while the app's conversion is paused.
    """
    if has_prerequisites(app) and converter_runs(app, conversion):
        convert_node(app, node, opened=opened)


def has_prerequisites(app: str) -> bool:
    """Whether the site has what the app's conversion needs; logs what it lacks."""
    missing = convert.missing_prerequisite(app)
    if missing:
        convert.log_reason(app, missing)

    return not missing


def converter_runs(app: str, conversion: Conversion) -> bool:
    """Whether the self-test passes and this version's converter is here; logs why not."""
    fault = selftest.self_test_fault()
    if fault:
        convert.log_reason(app, f"the collaboration self-test fails: {fault}")
        return False

    return convert.converter_ready(app, conversion)


def convert_page(app: str, page: list[frappe._dict], deadline: float) -> bool:
    """Convert each document on `page`; False once time runs out, the app pauses or the converter changes."""
    for row in page:
        if time.monotonic() > deadline:
            return False
        if frappe.db.db_type == "sqlite":
            frappe.db.commit()
        if not convert_node(app, row.node):
            return False

    return True


def convert_node(app: str, node: str, *, opened: bool = False) -> bool:
    """Convert one document, logging what fails on it; False once the app pauses or the converter changes.

    `opened` is for a document someone opened, which converts while the app's conversion is paused.
    """
    if not convert.may_convert(app, lock=True, opened=opened):
        return False

    try:
        convert_document(app, node, opened=opened)
    except convert.ConverterChanged as changed:
        convert.log_reason(app, str(changed))
        return False
    except Exception as error:
        frappe.db.rollback()
        convert.log_reason(app, f"{node}: {type(error).__name__}")

    return True


def convert_document(app: str, node: str, *, opened: bool = False) -> str | None:
    """Convert `node`'s old body, reading it again if it changes; the outcome, or None to leave it to the next run.

    `opened` is for a document someone opened, which converts while the app's conversion is paused.
    """
    conversion = conversion_of(app)
    started = now_datetime()
    for _attempt in range(ATTEMPTS):
        old = conversion.read_old(node)
        if old is None:
            return None

        held = held_attempt(app, node, old.fingerprint)
        if held is not None and held.outcome is not None:
            mark_checked(app, node, old.fingerprint, old.modified)
            return None

        if held is not None and not has_failed(held):
            if started - held.started <= STALE_ATTEMPT:
                return None

            if held.failures + 1 >= FAILURES:
                return crashed_outcome(app, node, old.fingerprint, held)

            if not count_killed(app, node, old.fingerprint, held):
                return None

        converted = run_converter(app, node, old, started, retry=held is not None)
        if converted is None:
            return None

        if isinstance(converted, convert.Refused):
            return refused_outcome(app, node, old.fingerprint, converted.reason, started, converted.detail)

        outcome = install_conversion(app, node, old, converted, started)
        if outcome != CHANGED:
            return outcome

        if not convert.may_convert(app, lock=True, opened=opened):
            return None

    return None


def refused_outcome(
    app: str, node: str, fingerprint: str, reason: str, started: datetime, detail: str | None = None
) -> str | None:
    """Count a child failure that can clear up by itself; record any other refusal and tell the rooms."""
    if reason in PASSING:
        return count_failure(app, node, fingerprint, reason)

    record(app, node, fingerprint, started, reason, detail)
    frappe.db.commit()
    live.publish_conversion(app, node, "refused")
    return reason


def crashed_outcome(app: str, node: str, fingerprint: str, held: frappe._dict) -> str:
    """Record a body whose workers keep dying on it as `crashed` and tell the rooms."""
    record(app, node, fingerprint, held.started, "crashed")
    frappe.db.commit()
    live.publish_conversion(app, node, "refused")
    return "crashed"


def has_failed(held: frappe._dict) -> bool:
    """Whether a run failed on this attempt and ended it with no outcome, so the next run tries again."""
    return held.outcome is None and held.finished is not None and held.finished >= held.started


def run_converter(
    app: str, node: str, old: OldBody, started: datetime, retry: bool
) -> convert.Converted | convert.Refused | None:
    """Run the converter on `old` after committing its attempt, which goes again when it answers nothing."""
    conversion = conversion_of(app)
    start_attempt(app, node, old.fingerprint, started, retry)
    try:
        converted = convert.convert(conversion.build, conversion.version, old.legacy)
    except convert.ConverterChanged:
        drop_attempt(app, node, old.fingerprint)
        raise
    except checker.CheckerBusy:
        drop_attempt(app, node, old.fingerprint)
        return None
    except Exception:
        count_failure(app, node, old.fingerprint, "crashed")
        raise

    if converted is None:
        drop_attempt(app, node, old.fingerprint)

    return converted


def install_conversion(
    app: str, node: str, old: OldBody, converted: convert.Converted, started: datetime
) -> str | None:
    """Install `converted` whole or not at all: converted, a refusal, logged, changed, or None for not now; all but the first two let the attempt go."""
    try:
        dropped = write_conversion(app, node, old, converted)
    except ConversionPostponed:
        frappe.db.rollback()
        drop_attempt(app, node, old.fingerprint)
        return None
    except ConversionRefused as refused:
        frappe.db.rollback()
        record(app, node, old.fingerprint, started, refused.outcome, refused.reason)
        frappe.db.commit()
        live.publish_conversion(app, node, "refused")
        return refused.outcome
    except Exception as error:
        frappe.db.rollback()
        if frappe.db.db_type == "sqlite" and isinstance(
            error, frappe.QueryDeadlockError | frappe.QueryTimeoutError
        ):
            drop_attempt(app, node, old.fingerprint)
            return None
        count_failure(app, node, old.fingerprint, "crashed")
        raise

    if dropped is None:
        frappe.db.rollback()
        outcome = CHANGED if log.find(app, node) is None else LOGGED
        drop_attempt(app, node, old.fingerprint)
        return outcome

    record(app, node, old.fingerprint, started, "converted", dropped=dropped)
    frappe.db.commit()
    live.publish_conversion(app, node, "converted")
    return "converted"


def write_conversion(app: str, node: str, old: OldBody, converted: convert.Converted) -> list[dict] | None:
    """Check, then write, `converted` in the caller's transaction; what it dropped, or None if it can't start."""
    spec = spec_of(app)
    conversion = conversion_of(app)
    if conversion.read_old(node, lock=True) != old or log.find(app, node):
        return None

    checked: CheckedBody = conversion.check(node, old, converted)
    keep_old_version(node)
    doc_id = log.create(app, node)
    replace_start(app, doc_id, converted.state, spec.schema.version)
    conversion.fix_up(node, old, checked)
    if spec.readable_copy is not None:
        try:
            replaced = copies.replace_copy(app, doc_id, 1, checked.html, spec.readable_copy)
        except copies.CopyMismatch:
            raise ConversionRefused("check", "copy") from None

        if replaced is None:
            raise ConversionRefused("check", "copy")

    return [*converted.dropped, *checked.dropped]


def keep_old_version(node: str) -> None:
    """Keep the old body as a version before anything writes it; only a full site, not a full Drive, refuses it."""
    try:
        drive.take_version(
            node, kind="milestone", label=_("Before collaboration"), activity=False, site_limit_only=True
        )
    except drive.DriveStorageUnmeasured:
        raise ConversionPostponed from None
    except drive.DriveOverQuota:
        raise ConversionRefused("over_quota") from None


def is_waiting(app: str, node: str) -> bool:
    """Whether `node`'s body waits for a conversion: this converter has not refused it."""
    return refused_attempt(app, node) is None


def refused_attempt(app: str, node: str) -> frappe._dict | None:
    """Load this converter's record refusing `node`'s body as it stands, or None while a run may still convert it."""
    held = held_attempt(app, node, conversion_of(app).read_fingerprint(node))
    if held is None or held.outcome in {None, "converted"}:
        return None

    return held


def conversion_status(app: str, node: str) -> ConversionStatus:
    """Answer whether the next run converts `node`'s body, with the rooms told its outcome, or this converter refused it; the reason for System Managers."""
    return status_of(app, node, refused_attempt(app, node))


def status_of(app: str, node: str, refused: frappe._dict | None) -> ConversionStatus:
    """Answer `conversion_status` for `node`, given `refused_attempt(app, node)` (not a `held_attempt` row)."""
    if refused is None:
        pending: ConversionStatus = {
            "state": "pending",
            "rooms": live.conversion_rooms(app, node),
        }
        cause = convert.blocked_cause()
        if cause and "System Manager" in frappe.get_roles():
            pending["reason"] = cause

        return pending

    status: ConversionStatus = {"state": "refused"}
    if "System Manager" in frappe.get_roles():
        status["reason"] = refused.outcome
        if refused.reason:
            status["reason"] = f"{refused.outcome}: {refused.reason}"

    return status


def conversion_started(app: str) -> bool:
    """Whether the app has a conversion record, refused or open; false again once purges delete them all."""
    conversion_table = table(app, "conversion")
    if conversion_table not in frappe.db.get_tables(cached=False):
        return False

    return bool(frappe.db.sql(f"SELECT 1 FROM `{conversion_table}` LIMIT 1 LOCK IN SHARE MODE"))


def held_attempt(app: str, node: str, fingerprint: str) -> frappe._dict | None:
    """Load this body's record under this converter, when a run has already started on it."""
    conversion = Table(table(app, "conversion"))
    rows = (
        frappe.qb.from_(conversion)
        .select(
            conversion.started,
            conversion.finished,
            conversion.outcome,
            conversion.reason,
            conversion.failures,
        )
        .where(conversion.node == node)
        .where(conversion.fingerprint == fingerprint)
        .where(conversion.converter_version == conversion_of(app).version)
        .run(as_dict=True)
    )
    if not rows:
        return None

    return rows[0]


def start_attempt(app: str, node: str, fingerprint: str, started: datetime, retry: bool) -> None:
    """Commit a record with no outcome before the converter runs, so a worker that dies on it leaves a trace."""
    conversion = Table(table(app, "conversion"))
    version = conversion_of(app).version
    if retry:
        (
            frappe.qb.update(conversion)
            .set(conversion.started, started)
            .where(open_attempt(conversion, node, fingerprint, version))
            .run()
        )
    else:
        row = {"node": node, "fingerprint": fingerprint, "converter_version": version, "started": started}
        insert_into(table(app, "conversion"), row).run()  # type: ignore[operator]  # frappe adds run() at runtime

    frappe.db.commit()


def count_killed(app: str, node: str, fingerprint: str, held: frappe._dict) -> bool:
    """Count the failure of an attempt whose worker died, in the caller's transaction; False if another run did."""
    conversion = Table(table(app, "conversion"))
    return bool(
        changed_rows(
            frappe.qb.update(conversion)
            .set(conversion.failures, conversion.failures + 1)
            .set(conversion.finished, conversion.started)
            .where(open_attempt(conversion, node, fingerprint, conversion_of(app).version))
            .where(conversion.started == held.started)
            .where(conversion.failures == held.failures)
        )
    )


def count_failure(app: str, node: str, fingerprint: str, outcome: str) -> str | None:
    """Count a run's failure on this body's attempt, unless one counted within COUNT_EVERY before it began.

    At FAILURES under this converter, record and answer `outcome`.
    """
    held = held_attempt(app, node, fingerprint)
    if held and held.finished and held.started - held.finished < COUNT_EVERY:
        drop_attempt(app, node, fingerprint)
        return None

    conversion = Table(table(app, "conversion"))
    key = (node, fingerprint, conversion_of(app).version)
    (
        frappe.qb.update(conversion)
        .set(conversion.failures, conversion.failures + 1)
        .set(conversion.finished, now_datetime())
        .where(open_attempt(conversion, *key))
        .run()
    )
    (
        frappe.qb.update(conversion)
        .set(conversion.outcome, outcome)
        .where(open_attempt(conversion, *key))
        .where(conversion.failures >= FAILURES)
        .run()
    )
    frappe.db.commit()
    held = held_attempt(app, node, fingerprint)
    if held and held.outcome:
        live.publish_conversion(app, node, "refused")

    return held and held.outcome


def drop_attempt(app: str, node: str, fingerprint: str) -> None:
    """Let go of an attempt with no outcome: delete it, or end it and keep the failures counted before it."""
    conversion = Table(table(app, "conversion"))
    key = (node, fingerprint, conversion_of(app).version)
    frappe.qb.from_(conversion).delete().where(open_attempt(conversion, *key)).where(
        conversion.failures == 0
    ).run()
    frappe.qb.update(conversion).set(conversion.started, conversion.finished).where(
        open_attempt(conversion, *key)
    ).run()
    frappe.db.commit()


def mark_checked(app: str, node: str, fingerprint: str, checked: datetime) -> None:
    """Keep the node's newest `modified` a run last found this body unchanged at, so the pager skips it until a row moves."""
    conversion = Table(table(app, "conversion"))
    (
        frappe.qb.update(conversion)
        .set(conversion.checked, checked)
        .where(conversion.node == node)
        .where(conversion.fingerprint == fingerprint)
        .where(conversion.converter_version == conversion_of(app).version)
        .run()
    )
    frappe.db.commit()


def retry_over_quota(app: str) -> int:
    """Clear this converter's over_quota records, so the next run tries them again once space is freed."""
    conversion = Table(table(app, "conversion"))
    cleared = changed_rows(
        frappe.qb.from_(conversion)
        .delete()
        .where(conversion.outcome == "over_quota")
        .where(conversion.converter_version == conversion_of(app).version)
    )
    frappe.db.commit()
    return cleared


def record(
    app: str,
    node: str,
    fingerprint: str,
    started: datetime,
    outcome: str,
    reason: str | None = None,
    dropped: list[dict] | None = None,
) -> None:
    """Keep the outcome of converting this body with this converter, in the caller's transaction."""
    dropped_json = None
    if dropped is not None:
        dropped_json = json.dumps(dropped)

    conversion_table = table(app, "conversion")
    row = {
        "node": node,
        "fingerprint": fingerprint,
        "converter_version": conversion_of(app).version,
        "started": started,
        "finished": now_datetime(),
        "outcome": outcome,
        "reason": reason,
        "dropped": dropped_json,
    }
    updated_columns = ("started", "finished", "outcome", "reason", "dropped")
    if frappe.db.db_type == "sqlite":
        columns = ", ".join(row)
        placeholders = ", ".join(f"%({column})s" for column in row)
        updates = ", ".join(f"{column} = excluded.{column}" for column in updated_columns)
        frappe.db.sql(
            f"""INSERT INTO `{conversion_table}` ({columns}) VALUES ({placeholders})
            ON CONFLICT (node, fingerprint, converter_version) DO UPDATE SET {updates}""",
            row,
        )
        return

    query = insert_into(conversion_table, row)
    for column in updated_columns:
        query = query.on_duplicate_key_update(column, Values(column))

    query.run()  # type: ignore[operator]  # frappe adds run() at runtime
