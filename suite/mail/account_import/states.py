"""Where an import stands: each move from one status to the next, and how a run ended."""

from dataclasses import dataclass

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import get_url, now_datetime

from suite.mail.account_import import holdings
from suite.mail.account_import.records import (
    ACTIVE,
    DOCTYPE,
    NOT_RETRIED,
    RESULT_DOCTYPE,
    Failure,
    Result,
    Status,
)

EVENT = "account_import_updated"


@dataclass(frozen=True)
class Outcome:
    """How a transfer ended. ``failure`` is None when every item reached the account."""

    failure: Failure | None = None
    results: tuple[Result, ...] = ()
    log: str = ""


def finish(doc: Document, outcome: Outcome) -> bool:
    """Records how an import under way ended. Unless a retry will follow, it forgets the source
    and emails the person how the import ended.

    Answers False, and records nothing, when the import is no longer under way: it was
    cancelled meanwhile.
    """

    status: Status = "Failed" if outcome.failure else "Completed"
    if not move(doc.name, ACTIVE, status=status, completed_at=now_datetime()):
        return False
    is_ended = outcome.failure is None or outcome.failure in NOT_RETRIED or doc.retries >= doc.max_retries
    if is_ended:
        holdings.forget_source(doc.name)
    replace_results(doc, outcome.results)
    record(
        doc,
        status=status,
        stage="",
        estimated_end=None,
        progress=doc.progress if outcome.failure else 100,
        failure=outcome.failure or "",
        log=outcome.log,
    )
    if is_ended:
        notify(doc, succeeded=outcome.failure is None)
    return True


def notify(doc: Document, *, succeeded: bool) -> None:
    """Emails the person that the import ended, with a link to where they see what it brought."""

    from suite.mail.utils.user import get_user_email_address
    from suite.suite_core import suite_email

    if not (email := get_user_email_address(doc.user)):
        return
    subject = _("Your import is complete") if succeeded else _("Your import failed")
    link = get_url("/mail/imports-exports?tab=import")
    suite_email.enqueue(
        "data-exchange",
        email,
        {"app": "Mail", "action": "Import", "succeeded": succeeded, "link": link},
        local={
            "subject": subject,
            "template": "generic",
            "args": {
                "title": subject,
                "description": _("See what it brought into your account.")
                if succeeded
                else _("Open it to see what went wrong."),
                "button": _("View imports"),
                "link": link,
            },
        },
    )


def move(name: str, statuses: tuple[Status, ...], **values: object) -> bool:
    """Sets ``values`` on the import only while its status is one of ``statuses``, and answers
    whether it did. Two jobs, or a job and a person, that move the same import at once cannot
    both move it."""

    table = frappe.qb.DocType(DOCTYPE)
    update = frappe.qb.update(table).set(table.modified, now_datetime())
    for field, value in values.items():
        update = update.set(getattr(table, field), value)
    update.where(table.name == name).where(table.status.isin(statuses)).run()
    return frappe.db._cursor.rowcount == 1


def replace_results(doc: Document, results: tuple[Result, ...]) -> None:
    """Writes ``results`` in place of what an earlier run of the import recorded. ``record`` saves
    no child rows, so they are written here, to be committed with it."""

    frappe.db.delete(RESULT_DOCTYPE, {"parenttype": DOCTYPE, "parent": doc.name})
    doc.set("results", [])
    for result in results:
        counts = {"copied": result["copied"], "skipped": result["skipped"], "failed": result["failed"]}
        doc.append("results", {"item": result["type"], **counts}).db_insert()


def record(doc: Document, **values: object) -> None:
    """Saves ``values`` at once and tells every open window, so a long import shows where it is
    while it runs."""

    if values:
        doc.db_set(values, notify=True)
    frappe.db.commit()
    frappe.publish_realtime(EVENT, {"name": doc.name, "status": doc.status}, user=doc.user)
