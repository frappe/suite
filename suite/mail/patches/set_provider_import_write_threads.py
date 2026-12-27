import frappe


def execute() -> None:
    """Give an existing site the write threads a new one gets from the field's default."""

    if frappe.db.get_single_value("Mail Settings", "provider_import_write_threads"):
        return
    default = frappe.get_meta("Mail Settings").get_field("provider_import_write_threads").default
    frappe.db.set_single_value("Mail Settings", "provider_import_write_threads", int(default))
