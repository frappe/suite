import frappe

FIELDS = ("provider_import_read_threads", "provider_import_write_threads")


def execute() -> None:
    """Give an existing site the read and write threads a new one gets from the fields' defaults."""

    meta = frappe.get_meta("Mail Settings")
    for field in FIELDS:
        if not frappe.db.get_single_value("Mail Settings", field):
            frappe.db.set_single_value("Mail Settings", field, int(meta.get_field(field).default))
