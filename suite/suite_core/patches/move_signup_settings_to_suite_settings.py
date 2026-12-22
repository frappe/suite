import frappe

ONLINE = True

FIELDS = ("allow_signup", "signup_domains")


def execute() -> None:
    """Carry a site's signup choice from Mail Settings to Suite Settings, where the fields now live.

    Before model sync, while the old values are sure to be there: a later save of Mail Settings
    drops the values of fields it no longer has.
    """

    expand()
    contract()


def expand() -> None:
    """Copy the values. In an online update the old release still serves and reads the old place."""
    saved = frappe.db.get_singles_dict("Mail Settings")
    moved = {field: saved[field] for field in FIELDS if field in saved}
    if moved:
        frappe.db.set_single_value("Suite Settings", moved, update_modified=False)


def contract() -> None:
    """Drop the old values, once no release reads them."""
    frappe.db.delete("Singles", {"doctype": "Mail Settings", "field": ("in", FIELDS)})
