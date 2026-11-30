import frappe
from frappe.model.document import Document

VALID_OP_TYPES = {
    "create",
    "save",
    "restore",
    "edit",
    "paste",
    "fill",
    "import",
    "find-replace",
    "delete",
    "insert",
    "format",
    "sort",
    "filter",
    "merge",
    "unmerge",
    "resize",
    "freeze",
    "hide",
    "unhide",
    "sheet",
    "validation",
    "comment",
    "cond-format",
    "chart",
    "ai_assist",
}


class SheetOpLog(Document):
    # begin: auto-generated types
    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        actor: DF.Link | None
        after_json: DF.LongText | None
        before_json: DF.LongText | None
        cell_refs: DF.LongText | None
        op_type: DF.Data
        seq: DF.Int
        sheet: DF.Link
        sub_sheet: DF.Data | None
        summary: DF.Data | None
    # end: auto-generated types

    def validate(self):
        if self.op_type not in VALID_OP_TYPES:
            frappe.throw(f"Unknown op_type: {self.op_type}")
