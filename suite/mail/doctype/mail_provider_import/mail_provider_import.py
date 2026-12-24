# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from uuid import uuid7

from frappe.model.document import Document

from suite.mail.provider_import.sources import get_source


class MailProviderImport(Document):
    def autoname(self) -> None:
        self.name = str(uuid7())

    def validate(self) -> None:
        source = get_source(self.provider, self.email_address, self.host, self.port)
        self.email_address, self.host, self.port = source.login, source.host, source.port

    def on_trash(self) -> None:
        from suite.mail.provider_import.transfer import forget_source

        forget_source(self.name)
