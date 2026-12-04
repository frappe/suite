"""Sheets on the new sync, made straight in its tables, for a node that needs no document."""

import secrets

import frappe
from frappe.query_builder import Table
from frappe.utils import now_datetime

from suite.content.db import Unhex, insert_into
from suite.content.log import chain_seed
from suite.sheets.sync import copies, rows
from suite.sheets.sync.ids import Line
from suite.sheets.sync.lists import Tab, Tabs
from suite.sheets.sync.tables import COLUMNS, DOC_TABLE
from suite.sheets.sync.upgrades import APPLY_VERSION

MAIN = {"id": "0.1", "name": "Sheet1", "alive": 1, "rows": [[0, 1, 500_000, 1]], "cols": [[0, 1, 8192, 1]]}


def tabs_from(recorded: list[dict]) -> Tabs:
    """Read tabs as the model writes them."""
    return {
        tab["id"]: Tab(tab["name"], tab["alive"], Line(tab["rows"]), Line(tab["cols"])) for tab in recorded
    }


def add_sheet(node: str, tabs: list[dict] | None = None, lineage: str = "") -> str:
    """Put a sheet on the new sync, at rev 0, and answer its id."""
    doc_id = frappe.generate_hash(length=20)
    lineage = lineage or secrets.token_hex(16)
    row = {
        "id": doc_id,
        "node": node,
        "lineage": lineage,
        "head_chain": Unhex(chain_seed(lineage).hex()),
        "epoch": 1,
        "apply_version": APPLY_VERSION,
        "copy_rev": 0,
        "state": "live",
        "created": now_datetime(),
    }
    insert_into(DOC_TABLE, row).run()
    copies.store_copy(doc_id, 0, copies.empty_copy())
    rows.save_tabs(doc_id, {}, tabs_from(tabs or [MAIN]))
    frappe.db.commit()
    return doc_id


def delete_sheet(doc_id: str) -> None:
    """Delete what `add_sheet` made and everything saved to it."""
    for name in COLUMNS:
        table = Table(name)
        key = table.id if name == DOC_TABLE else table.doc_id
        frappe.qb.from_(table).delete().where(key == doc_id).run()

    frappe.db.commit()
