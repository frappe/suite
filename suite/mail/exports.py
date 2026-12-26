"""A person's exports of their mail, contacts and calendars, listed together."""

from collections.abc import Sequence
from typing import Literal

import frappe
from frappe import _

ExchangeType = Literal["Mail Exchange", "Contacts Exchange", "Calendar Exchange"]
ExportStatus = Literal["Draft", "Queued", "In Progress", "Completed", "Failed", "Cancelled"]
EXCHANGE_TYPES: tuple[ExchangeType, ...] = ("Mail Exchange", "Contacts Exchange", "Calendar Exchange")
MAX_PAGE_LENGTH = 500
MAX_START = 10_000


def get_exports(
    user: str,
    fields: Sequence[str],
    *,
    doctype: ExchangeType | None = None,
    status: ExportStatus | None = None,
    start: int = 0,
    page_length: int = 100,
) -> tuple[list[dict], int]:
    """One page of ``user``'s exports, newest first, and how many there are in all: of one
    ``doctype``, or of every one together, each row with its ``doctype``.

    Each doctype is read as far as the page's end, so the page is the same slice of them all however
    they interleave. That is why a page may start no further back than ``MAX_START``.
    """

    filters = {"user": user, "operation": "Export"}
    if status:
        filters["status"] = status
    start = max(start, 0)
    if start > MAX_START:
        frappe.throw(_("Only the latest {0} exports can be listed.").format(MAX_START))
    end = start + max(1, min(page_length, MAX_PAGE_LENGTH))
    rows: list[dict] = []
    total = 0
    for exchange in (doctype,) if doctype else EXCHANGE_TYPES:
        found = frappe.get_all(
            exchange,
            fields=[*fields, "creation"],
            filters=filters,
            order_by="creation desc, name desc",
            limit=end,
        )
        rows += [{**row, "doctype": exchange} for row in found]
        total += frappe.db.count(exchange, filters)
    rows.sort(key=lambda row: (row.pop("creation"), row["name"]), reverse=True)
    return rows[start:end], total
