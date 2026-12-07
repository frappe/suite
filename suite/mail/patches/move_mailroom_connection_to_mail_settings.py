import frappe

FIELDS = ("mailroom_url", "mail_tenant", "mail_tenant_secret", "mail_connection_source")
SECRET = "mail_tenant_secret"


def execute() -> None:
    """Carry the site's Mailroom connection from Suite Settings to Mail Settings, where it now lives.

    Before model sync, while the old values are sure to be there: a later save of Suite Settings
    drops the values of fields it no longer has. The secret moves in the password store as it is.
    """

    saved = frappe.db.get_singles_dict("Suite Settings")
    moved = {field: saved[field] for field in FIELDS if field in saved}
    if not moved:
        return
    frappe.db.set_single_value("Mail Settings", moved, update_modified=False)
    frappe.db.delete("Singles", {"doctype": "Suite Settings", "field": ("in", FIELDS)})

    auth = frappe.qb.Table("__Auth")
    is_secret = (auth.name == "Suite Settings") & (auth.fieldname == SECRET)
    (
        frappe.qb.update(auth)
        .set(auth.doctype, "Mail Settings")
        .set(auth.name, "Mail Settings")
        .where((auth.doctype == "Suite Settings") & is_secret)
        .run()
    )
