# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from uuid import uuid7

import frappe
from frappe import _
from frappe.model.document import Document

from suite.mail.provider_import.sources import get_source


class MailProviderImport(Document):
    """One import of a provider account into a Suite account. Inserting it queues it."""

    def autoname(self) -> None:
        self.name = str(uuid7())

    def before_insert(self) -> None:
        from suite.mail import provider_import
        from suite.mail.doctype.user_account.user_account import is_jmap_account_belongs_to_user
        from suite.mail.provider_import.transfer import ACTIVE

        if not is_jmap_account_belongs_to_user(self.account, self.user):
            frappe.throw(_("An import goes into one of the person's own accounts."), frappe.PermissionError)
        if not provider_import.is_available():
            frappe.throw(_("Importing from another account is not available on this server."))
        if frappe.db.exists(self.doctype, {"account": self.account, "status": ["in", ACTIVE]}):
            frappe.throw(_("This account already has an import under way. Wait for it to finish."))
        if not self.password:
            frappe.throw(_("Enter the app password of the account you are importing."))
        self.update({"status": "Queued", "stage": "", "failure": "", "retries": 0, "progress": 0})

    def after_insert(self) -> None:
        from suite.mail.provider_import.transfer import enqueue

        enqueue(self.name)

    def validate(self) -> None:
        source = get_source(self.provider, self.email_address, self.host, self.port)
        self.email_address, self.host, self.port = source.login, source.host, source.port

    def on_trash(self) -> None:
        from suite.mail.provider_import.transfer import forget_source

        forget_source(self.name)
