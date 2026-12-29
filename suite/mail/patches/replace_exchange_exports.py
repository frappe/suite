import shutil

import frappe

from suite.mail.install import ACCOUNT_EXPORT_RATE_LIMITS
from suite.suite_core.doctype.rate_limit.rate_limit import create_rate_limit

EXCHANGES = {
    "Mail Exchange": "mail-exchange",
    "Contacts Exchange": "contacts-exchange",
    "Calendar Exchange": "calendar-exchange",
}
METHOD_PATHS = (
    "suite.mail.api.account.create_mail_export",
    "suite.mail.api.account.create_calendar_export",
    "suite.mail.api.account.create_contacts_export",
)


def execute() -> None:
    """Replace the exchange exports with account exports: delete the exchanges' downloads, working
    folders and doctypes, drop the limits of the methods that made them, and limit how often an
    account export starts. A download is let go of its exchange first, whose code is gone."""

    for doctype, directory in EXCHANGES.items():
        for file in frappe.get_all("File", {"attached_to_doctype": doctype}, pluck="name"):
            frappe.db.set_value("File", file, {"attached_to_doctype": None, "attached_to_name": None})
            frappe.delete_doc("File", file, ignore_permissions=True, force=True)
        shutil.rmtree(frappe.get_site_path(directory), ignore_errors=True)
        frappe.delete_doc("DocType", doctype, force=True, ignore_missing=True)
    for method_path in METHOD_PATHS:
        frappe.db.delete("Rate Limit", {"method_path": method_path})
        frappe.cache.hdel("rate_limits", method_path)
    for limit in ACCOUNT_EXPORT_RATE_LIMITS:
        create_rate_limit(**limit)
