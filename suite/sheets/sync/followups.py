"""What Drive is told about a sheet's edits: that it changed, and a version of it now and then."""

from datetime import timedelta

import frappe
from frappe.query_builder import Order, Table
from frappe.query_builder.functions import Count
from frappe.utils import now_datetime

from suite import drive
from suite.content.touches import touch_body
from suite.sheets.sync import rows
from suite.sheets.sync.tables import CHANGE_TABLE

EVERY = timedelta(minutes=10)
OWED_KEY = "sheets_versions_owed"


def touch(node: str) -> None:
    """Tell Drive that someone edited the sheet, once in ten minutes at most. The edit is saved already, so this can fail."""
    key = frappe.cache.make_key(f"sheets_touched:{node}")
    if not frappe.cache.set(key, 1, nx=True, ex=EVERY):
        return

    try:
        touch_body(node)
        frappe.db.commit()
    except Exception:
        frappe.db.rollback()
        frappe.log_error(title="Sheets: Drive touch failed", message=node)


def owe_version(doc: frappe._dict) -> None:
    """Ask for an automatic version of a sheet that has a new saved copy."""
    frappe.cache.hset(OWED_KEY, doc.id, doc.node)


def take_owed_versions() -> None:
    """Every minute: take the automatic versions that were asked for, ten minutes apart for each sheet."""
    for doc_id, node in frappe.cache.hgetall(OWED_KEY).items():
        name = frappe.as_unicode(doc_id)
        try:
            is_done = rows.load_doc(name) is None or take_version(name, node)
            frappe.db.commit()
        except Exception as failed:
            frappe.db.rollback()
            frappe.log_error(title="Sheets: no automatic version", message=f"{node}: {type(failed).__name__}")
            is_done = True

        if is_done:
            frappe.cache.hdel(OWED_KEY, name)


def take_version(doc_id: str, node: str) -> bool:
    """Take an automatic version, credited to who saved most since the last one; False when it is too soon."""
    newest = drive.list_versions(node, limit=1)["rows"]
    since = newest[0]["creation"] if newest else None
    if since and now_datetime() - since < EVERY:
        return False

    actor, agent = main_author(doc_id, since)
    drive.take_version(node, kind="auto", actor=actor, agent=agent)
    return True


def main_author(doc_id: str, since: object) -> tuple[str | None, drive.Agent | None]:
    """Answer who saved the most changes since then and through which agent; an agent's changes count apart."""
    change = Table(CHANGE_TABLE)
    count = Count(change.rev)
    author = (change.user, change.agent_via, change.agent_name)
    query = frappe.qb.from_(change).select(*author).where(change.doc_id == doc_id)
    query = query.where(change.sid.isnotnull()).groupby(*author).orderby(count, order=Order.desc)
    found = (query.where(change.created > since) if since else query).limit(1).run()
    if not found:
        return None, None

    user, via, name = found[0]
    return user, drive.stored_agent(via, name)
