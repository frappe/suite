from frappe.model.document import Document


class SheetFastCopy(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        apply_version: DF.Int
        blob: DF.Link
        doc_id: DF.Data
        rev: DF.Int
    # end: auto-generated types

    pass
