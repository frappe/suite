import frappe

ONLINE = True

FIELDS = ("mailroom_url", "mail_tenant", "mail_tenant_secret", "mail_connection_source")
SECRET = "mail_tenant_secret"


def execute() -> None:
    """Carry the site's Mailroom connection from Suite Settings to Mail Settings, where it now lives.

    Before model sync, while the old values are sure to be there: a later save of Suite Settings
    drops the values of fields it no longer has. The secret is copied in the password store as it is.
    """

    expand()
    contract()


def expand() -> None:
    """Copy the values. In an online update the old release still serves and reads the old place."""
    saved = frappe.db.get_singles_dict("Suite Settings")
    moved = {field: saved[field] for field in FIELDS if field in saved}
    if not moved:
        return
    frappe.db.set_single_value("Mail Settings", moved, update_modified=False)

    auth = frappe.qb.Table("__Auth")
    saved_secret = (
        frappe.qb.from_(auth)
        .select(auth.password, auth.encrypted)
        .where(
            (auth.doctype == "Suite Settings") & (auth.name == "Suite Settings") & (auth.fieldname == SECRET)
        )
        .run()
    )
    for password, encrypted in saved_secret:
        frappe.db.delete("__Auth", get_secret_row("Mail Settings"))
        (
            frappe.qb.into(auth)
            .columns("doctype", "name", "fieldname", "password", "encrypted")
            .insert("Mail Settings", "Mail Settings", SECRET, password, encrypted)
            .run()
        )


def contract() -> None:
    """Drop the old values, once no release reads them."""
    frappe.db.delete("Singles", {"doctype": "Suite Settings", "field": ("in", FIELDS)})
    frappe.db.delete("__Auth", get_secret_row("Suite Settings"))


def get_secret_row(settings: str) -> dict:
    return {"doctype": settings, "name": settings, "fieldname": SECRET}
