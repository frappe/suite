"""Tries failed exports again, as imports are tried again: a failed export keeps its archive, so the
next run reads only what the last one did not."""

from collections.abc import Iterable, Mapping
from datetime import datetime

import frappe
from frappe.model.document import Document
from frappe.query_builder.functions import Max
from frappe.utils import add_days, add_to_date, get_datetime, now_datetime

from suite.mail.account_export.records import ACTIVE, DOCTYPE

ROOM_WAIT = 60 * 60
RETRY_FIELDS = ("name", "account", "creation", "status", "failure", "modified", "retries", "max_retries")


def retry() -> None:
    """Queues again every failed export that has retries left, each in a transaction of its own.
    One that failed for want of room on the disk waits ``ROOM_WAIT`` seconds first, so a full disk
    does not spend its retries in minutes."""

    from suite.mail.account_export.job import KEPT_DAYS

    room_wait = add_to_date(now_datetime(), seconds=-ROOM_WAIT)
    filters = {"status": "Failed", "modified": [">=", add_days(now_datetime(), -KEPT_DAYS)]}
    failed = frappe.get_all(DOCTYPE, filters, RETRY_FIELDS)
    newest = get_newest(row.account for row in failed)
    for row in failed:
        if (row.failure != "No Room" or row.modified < room_wait) and awaits_retry(row, newest):
            try:
                retry_one(row.name)
                frappe.db.commit()
            except Exception:
                frappe.db.rollback()
                frappe.log_error(title=f"Account export {row.name} could not be tried again")


def retry_one(name: str) -> None:
    """Queues one failed export again, unless its job is still queued or running or another export
    of its account is under way. Locks the account's row first, as ``start`` does."""

    from frappe.utils.background_jobs import is_job_enqueued

    from suite.mail.account_export import job

    doc = frappe.get_doc(DOCTYPE, name)
    frappe.db.get_value("JMAP Account", doc.account, "name", for_update=True)
    if is_job_enqueued(job.get_job_id(name)):
        return
    if frappe.db.exists(DOCTYPE, {"account": doc.account, "status": ["in", ACTIVE]}):
        return
    requeue(doc, retries=doc.retries + 1)


def force_retry(doc: Document) -> None:
    """Queues a failed export again whatever its retries, as a System Manager asks from the desk:
    its retries count from nought again. Refused while its account has an export under way."""

    from frappe import _
    from frappe.utils.background_jobs import is_job_enqueued

    from suite.mail.account_export import job

    if doc.status != "Failed":
        frappe.throw(_("Only an export that failed can be tried again."))
    frappe.db.get_value("JMAP Account", doc.account, "name", for_update=True)
    under_way = frappe.db.exists(DOCTYPE, {"account": doc.account, "status": ["in", ACTIVE]})
    if under_way or is_job_enqueued(job.get_job_id(doc.name)):
        frappe.throw(_("This account already has an export under way. Wait for it to finish."))
    if not requeue(doc, retries=0):
        frappe.throw(_("This export is being tried again already."))


def requeue(doc: Document, *, retries: int) -> bool:
    """Moves a failed export back to the queue with ``retries`` counted, and answers whether it
    did: a run or cancel that moved it first wins."""

    from suite.mail.account_export import job

    requeued = {"retries": retries, "failure": "", "log": "", "completed_at": None}
    if not job.move(doc.name, ("Failed",), status="Queued", **requeued):
        return False
    job.enqueue(doc.name)
    doc.reload()
    job.record(doc)
    return True


def awaits_retry(row: frappe._dict | Document, newest: Mapping[str, datetime]) -> bool:
    """Whether ``retry`` will queue a failed export again: it failed within ``KEPT_DAYS`` days, with
    retries left, and no newer export of its account has started since. ``newest`` says when each
    account's newest export was made."""

    from suite.mail.account_export.job import KEPT_DAYS

    return (
        row.status == "Failed"
        and row.retries < row.max_retries
        and get_datetime(row.modified) >= add_days(now_datetime(), -KEPT_DAYS)
        and get_datetime(row.creation) >= newest[row.account]
    )


def get_retries_left(row: frappe._dict | Document, newest: Mapping[str, datetime]) -> int:
    """How many more times ``retry`` will queue the export: none once it would not be retried."""

    return row.max_retries - row.retries if awaits_retry(row, newest) else 0


def get_newest(accounts: Iterable[str]) -> dict[str, datetime]:
    """When each of ``accounts`` had its newest export made."""

    accounts = set(accounts)
    if not accounts:
        return {}
    table = frappe.qb.DocType(DOCTYPE)
    query = frappe.qb.from_(table).select(table.account, Max(table.creation)).groupby(table.account)
    rows = query.where(table.account.isin(accounts)).run()
    return {account: get_datetime(newest) for account, newest in rows}
