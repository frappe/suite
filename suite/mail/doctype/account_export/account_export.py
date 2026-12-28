# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from uuid import uuid7

from frappe.model.document import Document


class AccountExport(Document):
    """One export of a Suite account into a zip to download. ``account_export.start`` makes one."""

    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        account: DF.Link
        completed_at: DF.Datetime | None
        contacts: DF.Int
        events: DF.Int
        expires_at: DF.Datetime | None
        failure: DF.Literal["", "Timed Out", "No Room", "Unexpected"]
        filters: DF.Int
        include_calendars: DF.Check
        include_contacts: DF.Check
        include_filters: DF.Check
        include_mail: DF.Check
        items_failed: DF.Int
        log: DF.Code | None
        mail_format: DF.Literal["Maildir", "mbox"]
        max_retries: DF.Int
        messages: DF.Int
        messages_found: DF.Int
        messages_read: DF.Int
        progress: DF.Percent
        retries: DF.Int
        size: DF.Int
        stage: DF.Literal["", "Reading", "Packing"]
        started_at: DF.Datetime | None
        status: DF.Literal["Queued", "In Progress", "Completed", "Failed", "Cancelled"]
        user: DF.Link
    # end: auto-generated types

    def autoname(self) -> None:
        self.name = str(uuid7())
