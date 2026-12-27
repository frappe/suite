# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class ProviderImportResult(Document):
    """What became of one kind of item a provider import wrote."""

    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        copied: DF.Int
        failed: DF.Int
        item: DF.Literal[
            "Mailboxes",
            "Emails",
            "Calendars",
            "Calendar events",
            "Address books",
            "Contact cards",
            "Sieve scripts",
        ]
        parent: DF.Data
        parentfield: DF.Data
        parenttype: DF.Data
        skipped: DF.Int
    # end: auto-generated types
