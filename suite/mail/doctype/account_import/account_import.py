# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document

from suite.mail import account_import
from suite.utils.permissions import refuse_higher_ranked_user

DESK_ROLES = ("System Manager", "Administrator")


class AccountImport(Document):
    """One import from a provider account or an uploaded archive into a Suite account. A row
    inserted from the desk is admitted as ``account_import.start`` admits one."""

    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        from suite.mail.doctype.account_import_result.account_import_result import AccountImportResult

        account: DF.Link
        act_as: DF.Data | None
        authentication: DF.Literal["Password", "OAuth", "Access Token", "Service Account"]
        authorization_url: DF.Data | None
        client_id: DF.Data | None
        client_secret: DF.Password | None
        completed_at: DF.Datetime | None
        email_address: DF.Data | None
        estimated_end: DF.Datetime | None
        failure: DF.Literal[
            "",
            "Provider Refused",
            "Address Refused",
            "Unreachable",
            "File Refused",
            "Incomplete",
            "Timed Out",
            "No Room",
            "Unexpected",
        ]
        file: DF.Attach | None
        host: DF.Data | None
        log: DF.Code | None
        max_retries: DF.Int
        messages_found: DF.Int
        messages_read: DF.Int
        messages_written: DF.Int
        password: DF.Password | None
        port: DF.Int
        progress: DF.Percent
        provider: DF.Literal["Gmail", "Outlook", "iCloud", "Yahoo", "Other"]
        results: DF.Table[AccountImportResult]
        retries: DF.Int
        scope: DF.Data | None
        source: DF.Literal["IMAP", "CalDAV", "CardDAV", "ManageSieve", "Maildir", "Takeout"]
        stage: DF.Literal["", "Reading", "Copying"]
        started_at: DF.Datetime | None
        status: DF.Literal["Queued", "In Progress", "Completed", "Failed", "Cancelled"]
        title: DF.Data | None
        token_url: DF.Data | None
        url: DF.Data | None
        user: DF.Link
    # end: auto-generated types

    def before_insert(self) -> None:
        if not self.flags.queued:
            account_import.queue(self, acting_user=frappe.session.user)

    def validate(self) -> None:
        account_import.fill_source(self)

    def on_trash(self) -> None:
        account_import.forget_source(self.name)

    @frappe.whitelist(methods=["POST"])
    def cancel_import(self) -> None:
        """The desk's Cancel: ends the import while it is queued or running."""

        frappe.only_for(DESK_ROLES)
        account_import.cancel(user=self.user, name=self.name)

    @frappe.whitelist(methods=["POST"])
    def retry_import(self) -> None:
        """The desk's Retry: queues a failed import again, whatever its retries, with the password
        or upload it kept."""

        frappe.only_for(DESK_ROLES)
        account_import.resume(user=self.user, name=self.name)


def has_permission(doc: Document, ptype: str, user: str | None = None) -> bool:
    """An import is written only as it is made: the desk needs write to fill in a new one, and the
    job alone changes it afterwards. No one reaches one of a person who outranks them."""

    return (ptype != "write" or doc.is_new()) and refuse_higher_ranked_user(doc, ptype, user)
