import shutil

import frappe

EXCHANGES = {
    "Mail Exchange": "mail-exchange",
    "Contacts Exchange": "contacts-exchange",
    "Calendar Exchange": "calendar-exchange",
}


def execute() -> None:
    """End what the removed exchange imports left behind: cancel the ones still queued or running,
    whose job no longer exists, delete the uploads attached to every import, and remove their
    working directories."""

    for doctype, directory in EXCHANGES.items():
        imports = {"operation": "Import"}
        running = {**imports, "status": ["in", ("Queued", "In Progress")]}
        frappe.db.set_value(doctype, running, "status", "Cancelled", update_modified=False)
        names = frappe.get_all(doctype, imports, pluck="name")
        attached = {"attached_to_doctype": doctype, "attached_to_name": ["in", names]}
        for file in frappe.get_all("File", attached, pluck="name") if names else []:
            frappe.delete_doc("File", file, ignore_permissions=True, force=True)
        shutil.rmtree(frappe.get_site_path(directory, "import"), ignore_errors=True)
