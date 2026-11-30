import frappe
from frappe.model.document import Document


class DriveDownload(Document):
    """One person's zip of Drive nodes, built in the background and kept for a day."""

    def autoname(self) -> None:
        self.name = frappe.generate_hash(length=32)
