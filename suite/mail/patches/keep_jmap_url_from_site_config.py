import frappe

ONLINE = True


def execute() -> None:
    """Save the JMAP URL a site took from its site config, which is no longer read for it."""

    url = (frappe.conf.mail or {}).get("server_url")
    if url and not frappe.db.get_single_value("Mail Settings", "server_url"):
        frappe.db.set_single_value("Mail Settings", "server_url", url, update_modified=False)


def expand() -> None:
    """The new release does not read the site config, so save the URL before the switch."""
    execute()
