import os
import shutil

import frappe

DOCTYPES = {"Provider Import Result": "Account Import Result", "Provider Import": "Account Import"}
SETTINGS = {
    "provider_import_read_threads": "account_import_read_threads",
    "provider_import_write_threads": "account_import_write_threads",
}


def execute() -> None:
    """Moves an existing site's imports to their new name, Account Import, before the model syncs:
    the doctypes and their tables, the app passwords kept for them, Mail Settings' thread numbers,
    their rate limits, the folders their archives and uploads are kept in, and the jobs of imports
    still queued, which name the old module. A no-op on a site that never had the old name."""

    rename_doctypes()
    move_passwords()
    rename_settings()
    rename_rate_limits()
    move_holdings()
    requeue_waiting()


def rename_doctypes() -> None:
    for old, new in DOCTYPES.items():
        if frappe.db.exists("DocType", old) and not frappe.db.exists("DocType", new):
            frappe.rename_doc("DocType", old, new, force=True)
            frappe.clear_cache(doctype=new)


def move_passwords() -> None:
    for old, new in DOCTYPES.items():
        frappe.db.sql("UPDATE `__Auth` SET doctype = %s WHERE doctype = %s", (new, old))


def rename_settings() -> None:
    for old, new in SETTINGS.items():
        frappe.db.sql(
            "UPDATE `tabSingles` SET field = %s WHERE doctype = 'Mail Settings' AND field = %s", (new, old)
        )
    frappe.clear_document_cache("Mail Settings")


def rename_rate_limits() -> None:
    from suite.mail.install import ACCOUNT_IMPORT_RATE_LIMITS

    for limit in ACCOUNT_IMPORT_RATE_LIMITS:
        new = limit["method_path"]
        old = new.replace("account_import", "provider_import")
        frappe.db.set_value("Rate Limit", {"method_path": old}, "method_path", new)
        frappe.cache.hdel("rate_limits", old)


def move_holdings() -> None:
    old = frappe.get_site_path("private", "provider_imports")
    if not os.path.isdir(old):
        return
    new = frappe.get_site_path("private", "account_imports")
    os.makedirs(new, exist_ok=True)
    for name in os.listdir(old):
        if not os.path.exists(os.path.join(new, name)):
            shutil.move(os.path.join(old, name), os.path.join(new, name))
    shutil.rmtree(old, ignore_errors=True)


def requeue_waiting() -> None:
    from suite.mail.account_import import transfer

    if not frappe.db.table_exists("Account Import"):
        return
    for name in frappe.get_all("Account Import", {"status": "Queued"}, pluck="name"):
        transfer.enqueue(name)
