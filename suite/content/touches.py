"""Telling the app a document changed and taking its automatic versions: after a push, and from the sweep
for the edits after."""

from collections.abc import Callable
from contextlib import suppress
from dataclasses import dataclass
from datetime import datetime, timedelta

import frappe
from frappe.query_builder import Criterion, Table
from frappe.utils import now_datetime

from suite import drive
from suite.content import scheduling
from suite.content.db import changed_rows
from suite.content.log import Refusal
from suite.content.tables import table

TOUCH_EVERY = timedelta(minutes=10)
TOUCH_BATCH = 100


@dataclass(frozen=True)
class Claim:
    node: str
    at: datetime
    rev: int
    previous_rev: int


@dataclass(frozen=True)
class Follower:
    """What the app is told after edits: `column` names its `_at` and `_rev` columns, `hook` tells Drive."""

    column: str
    hook: Callable[[str, str, Claim], None]
    failure: str


def touch_body(node: str) -> None:
    """Tell Drive the document behind `node` changed."""
    doctype = frappe.db.get_value("Drive Node", node, "content_doctype")
    document_name = frappe.db.get_value(doctype, {drive.node_field(doctype): node})
    drive.touch(doctype, document_name)


def version_body(node: str, kind: str, label: str | None) -> None:
    """Store the document's body as a Drive version of `kind`; a milestone Drive refuses is refused."""
    try:
        drive.take_version(node, kind=kind, label=label)
    except drive.DriveError as error:
        if kind != "milestone":
            raise

        raise Refusal(409, "milestone_failed", message=str(error)) from None


def version_edits(app: str, doc_id: str, claim: Claim) -> None:
    """Store the edits `claim` follows as an automatic version, credited to who made most of them."""
    actor, agent = main_author(app, doc_id, claim)
    drive.take_version(claim.node, kind="auto", actor=actor, agent=agent)


TOUCH = Follower(
    column="touched",
    hook=lambda _app, _doc_id, claim: touch_body(claim.node),
    failure="Collab: Drive touch failed",
)
VERSION = Follower(column="versioned", hook=version_edits, failure="Collab: automatic version failed")
FOLLOWERS = {follower.column: follower for follower in (TOUCH, VERSION)}


def due(doc: frappe._dict, follower: Follower) -> bool:
    """Whether `follower` is due on the doc row: edits it hasn't followed, and none for TOUCH_EVERY."""
    followed_at = doc[f"{follower.column}_at"]
    unfollowed = int(doc.head_rev) > int(doc[f"{follower.column}_rev"])
    quiet = followed_at is None or followed_at <= now_datetime() - TOUCH_EVERY
    return doc.mode != "purged" and unfollowed and quiet


def schedule(app: str, doc_id: str, follower: Follower) -> None:
    """Queue one follower to run after the push commits, once per document and follower."""

    def enqueue() -> None:
        try:
            scheduling.enqueue(
                "suite.content.jobs.follow",
                f"suite-collab-{follower.column}-{app}-{doc_id}",
                app=app,
                doc_id=doc_id,
                column=follower.column,
            )
        except Exception:
            frappe.log_error(
                title="Collab follow: request failed",
                message=f"{app} document {doc_id} {follower.column}\n{frappe.get_traceback()}",
                reference_doctype="Suite Collab Settings",
                defer_insert=True,
            )

    _after_commit(enqueue)


def _after_commit(callback: Callable[[], None]) -> None:
    frappe.db.after_commit.add(callback)


def follow(app: str, doc_id: str, follower: Follower) -> None:
    """Do what `follower` does after edits, once per TOUCH_EVERY at most, after a push or from the sweep."""
    claim = claimed(app, doc_id, follower)
    if claim is None:
        return

    try:
        follower.hook(app, doc_id, claim)
        frappe.db.commit()
    except Exception:
        frappe.db.rollback()
        with suppress(Exception):
            give_back(app, doc_id, follower, claim)

        with suppress(Exception):
            traceback = frappe.get_traceback()
            frappe.log_error(
                title=follower.failure,
                message=f"{app} document {doc_id}\n{traceback}",
                reference_doctype="Suite Collab Settings",
            )


def claimed(app: str, doc_id: str, follower: Follower) -> Claim | None:
    """Mark the head followed when it is due, committed, so only one request follows it."""
    now = now_datetime()
    followed_before = now - TOUCH_EVERY
    doc = Table(table(app, "doc"))
    followed_at = getattr(doc, f"{follower.column}_at")
    followed_rev = getattr(doc, f"{follower.column}_rev")
    due_condition = Criterion.all(
        [
            doc.id == doc_id,
            doc.mode != "purged",
            doc.head_rev > followed_rev,
            followed_at.isnull() | (followed_at <= followed_before),
        ]
    )
    previous = frappe.qb.from_(doc).select(followed_rev).where(due_condition).run()
    if not previous:
        return None

    claimed_count = changed_rows(
        frappe.qb.update(doc).set(followed_at, now).set(followed_rev, doc.head_rev).where(due_condition)
    )
    ((node, claimed_rev),) = frappe.qb.from_(doc).select(doc.node, followed_rev).where(doc.id == doc_id).run()
    frappe.db.commit()
    if not claimed_count:
        return None

    ((previous_rev,),) = previous
    return Claim(node=node, at=now, rev=claimed_rev, previous_rev=previous_rev)


def main_author(app: str, doc_id: str, claim: Claim) -> tuple[str, drive.Agent | None]:
    """Name the person and agent that sent the most of the rows `claim` follows, the latest on a tie.

    A sweep runs as the system user and a push as whoever sent it, so neither is who made the
    changes. The document's owner when no row names a person, as for a copy's start.
    """
    rows = table(app, "update")
    sessions = table(app, "session")
    authors = frappe.db.sql(
        f"""SELECT `session`.`user`, `session`.`agent_via`, `session`.`agent_name` FROM `{rows}` AS `row`
        JOIN `{sessions}` AS `session`
            ON `session`.`doc_id` = `row`.`doc_id` AND `session`.`client_id` = `row`.`client_id`
        WHERE `row`.`doc_id` = %s AND `row`.`rev` > %s AND `row`.`rev` <= %s
        GROUP BY `session`.`user`, `session`.`agent_via`, `session`.`agent_name`
        ORDER BY COUNT(*) DESC, MAX(`row`.`rev`) DESC LIMIT 1""",
        (doc_id, claim.previous_rev, claim.rev),
    )
    if not authors:
        return frappe.db.get_value("Drive Node", claim.node, "owner"), None

    user, via, name = authors[0]
    return user, drive.stored_agent(via, name)


def give_back(app: str, doc_id: str, follower: Follower, claim: Claim) -> None:
    """Put the followed head back to before `claim`, unless another request has claimed it since."""
    doc = Table(table(app, "doc"))
    followed_at = getattr(doc, f"{follower.column}_at")
    followed_rev = getattr(doc, f"{follower.column}_rev")
    (
        frappe.qb.update(doc)
        .set(followed_rev, claim.previous_rev)
        .where(doc.id == doc_id)
        .where(followed_at == claim.at)
        .where(followed_rev == claim.rev)
        .run()
    )
    frappe.db.commit()


def sweep(app: str) -> None:
    """Touch and version the documents edited since, longest waiting first, TOUCH_BATCH at most of each."""
    sweep_for(app, TOUCH)
    sweep_for(app, VERSION)


def sweep_for(app: str, follower: Follower) -> None:
    """Follow the documents edited since `follower` last did, longest waiting first, TOUCH_BATCH at most."""
    followed_before = now_datetime() - TOUCH_EVERY
    doc = Table(table(app, "doc"))
    followed_at = getattr(doc, f"{follower.column}_at")
    followed_rev = getattr(doc, f"{follower.column}_rev")
    due_doc_ids = (
        frappe.qb.from_(doc)
        .select(doc.id)
        .where(followed_at <= followed_before)
        .where(doc.head_rev > followed_rev)
        .where(doc.mode != "purged")
        .orderby(followed_at)
        .limit(TOUCH_BATCH)
        .run()
    )
    for (doc_id,) in due_doc_ids:
        follow(app, doc_id, follower)
