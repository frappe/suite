import frappe

METHOD_PATHS = (
    "suite.mail.api.account.create_mail_import",
    "suite.mail.api.account.create_calendar_import",
    "suite.mail.api.account.create_contacts_import",
)


def execute() -> None:
    """Drop the limits of the exchange imports, whose methods are gone."""

    for method_path in METHOD_PATHS:
        frappe.db.delete("Rate Limit", {"method_path": method_path})
        frappe.cache.hdel("rate_limits", method_path)
