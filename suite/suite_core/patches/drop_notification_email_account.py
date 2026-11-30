import frappe

from suite.suite_core.utils import is_suite_cloud_configured

ACCOUNT = "Notifications"


def execute() -> None:
    if not is_suite_cloud_configured():
        return
    if (frappe.db.get_value("Email Account", ACCOUNT, "email_id") or "").startswith("notification@"):
        frappe.delete_doc("Email Account", ACCOUNT, ignore_permissions=True, force=True)
