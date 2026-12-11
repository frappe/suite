# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class FrappeAccount(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        access_token: DF.Password | None
        connected_on: DF.Datetime | None
        refresh_token: DF.Password | None
        site_user: DF.Data | None
        token_expires_at: DF.Datetime | None
        user: DF.Link
    # end: auto-generated types

    """A user's account on the Frappe site, as they proved by signing in there, with the sign-in
    this site keeps to read that site as them. Deleting it signs them out there too."""

    def on_trash(self) -> None:
        from suite.suite_core.frappe_account import oauth

        oauth.revoke_quietly(self)
