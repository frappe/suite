# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe
from frappe.model.document import Document
from frappe.utils.response import send_private_file
from werkzeug.wrappers import Response

from suite.mail import account_export
from suite.utils.permissions import refuse_higher_ranked_user

DESK_ROLES = ("System Manager", "Administrator")


class AccountExport(Document):
    """One export of a Suite account into a zip to download. A row inserted from the desk is
    admitted as ``account_export.start`` admits one."""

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
        title: DF.Data | None
        user: DF.Link
    # end: auto-generated types

    def before_insert(self) -> None:
        if not self.flags.queued:
            account_export.queue(self)

    @frappe.whitelist(methods=["POST"])
    def cancel_export(self) -> None:
        """The desk's Cancel: ends the export while it is queued or running."""

        frappe.only_for(DESK_ROLES)
        account_export.cancel(user=self.user, name=self.name)

    @frappe.whitelist(methods=["POST"])
    def retry_export(self) -> None:
        """The desk's Retry: queues a failed export again, whatever its retries."""

        frappe.only_for(DESK_ROLES)
        account_export.force_retry(self)


def has_permission(doc: Document, ptype: str, user: str | None = None) -> bool:
    """An export is written only as it is made: the desk needs write to fill in a new one, and the
    job alone changes it afterwards. No one reaches one of a person who outranks them."""

    return (ptype != "write" or doc.is_new()) and refuse_higher_ranked_user(doc, ptype, user)


@frappe.whitelist(methods=["GET"])
def download(name: str) -> Response:
    """The desk's Download: the zip of a completed export, under the name the person gets it as."""

    frappe.only_for(DESK_ROLES)
    frappe.has_permission("Account Export", "read", doc=name, throw=True)
    user = frappe.db.get_value("Account Export", name, "user")
    return send_private_file(*account_export.get_download(user, name))
