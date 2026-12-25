# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from uuid import uuid7

import frappe
from frappe import _
from frappe.model.document import Document

from suite.mail.provider_import import uploads
from suite.mail.provider_import.sources import FILE_SOURCES, PRESETS, get_source


class ProviderImport(Document):
    """One import from a provider account or an uploaded archive into a Suite account. Inserting
    it queues it."""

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
        if self.source in FILE_SOURCES:
            self.flags.upload = uploads.find(self.file, {self.user, frappe.session.user})
        elif not self.password:
            frappe.throw(_("Enter the app password of the account you are importing."))
        self.update({"status": "Queued", "stage": "", "failure": "", "retries": 0, "progress": 0})

    def after_insert(self) -> None:
        from suite.mail.provider_import.transfer import enqueue

        if self.flags.upload:
            uploads.attach(self.flags.upload, self.name)
        enqueue(self.name)

    def validate(self) -> None:
        if self.source not in PRESETS:
            self.provider = "Other"
        source = get_source(self.source, self.provider, self.email_address, self.host, self.port, self.url)
        self.update({"email_address": source.login, "host": source.host, "port": source.port})
        self.update({"url": source.url, "file": self.file if source.is_file else None})

    def on_trash(self) -> None:
        from suite.mail.provider_import.transfer import forget_source

        forget_source(self.name)


def has_permission(doc: Document, ptype: str, user: str | None = None) -> bool:
    """An import is written only as it is made: the desk needs write to fill in a new one, and the
    job alone changes it afterwards."""

    return ptype != "write" or doc.is_new()
