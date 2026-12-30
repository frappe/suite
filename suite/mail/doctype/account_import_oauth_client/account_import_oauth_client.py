# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class AccountImportOAuthClient(Document):
    """This site's OAuth client at one provider, which people sign in through to import."""

    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        client_id: DF.Data
        client_secret: DF.Password | None
        parent: DF.Data
        parentfield: DF.Data
        parenttype: DF.Data
        provider: DF.Literal["Gmail", "Outlook", "Yahoo"]
    # end: auto-generated types
