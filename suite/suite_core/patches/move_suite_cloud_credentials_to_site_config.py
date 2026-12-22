import frappe
from frappe.installer import update_site_config
from frappe.utils.password import get_decrypted_password

ONLINE = True

SETTINGS = "Suite Settings"
SECRET = "suite_cloud_secret"
KEYS = ("suite_cloud_url", "suite_cloud_tenant", SECRET)


def execute() -> None:
    """Carry Suite Cloud credentials saved in Suite Settings to the site config, now their only home.

    A saved value replaces the site config's, as it won while both were read. A secret that cannot
    be read is left behind: the site could not use it either. Before model sync, while the old
    values are sure to be there.
    """

    expand()
    contract()


def expand() -> None:
    """Copy the values. In an online update the old release still serves, and prefers the saved ones."""
    saved = frappe.db.get_singles_dict(SETTINGS)
    for key in KEYS:
        value = saved.get(key)
        if value and key == SECRET:
            value = read_secret()
        if value:
            update_site_config(key, value)


def contract() -> None:
    """Drop the saved values, once no release reads them."""
    frappe.db.delete("Singles", {"doctype": SETTINGS, "field": ("in", KEYS)})
    frappe.db.delete("__Auth", {"doctype": SETTINGS, "name": SETTINGS, "fieldname": SECRET})


def read_secret() -> str | None:
    try:
        return get_decrypted_password(SETTINGS, SETTINGS, SECRET, raise_exception=False)
    except (frappe.ValidationError, ValueError):
        return None
