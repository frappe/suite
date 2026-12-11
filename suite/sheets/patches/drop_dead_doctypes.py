"""Drop the four Sheets tables nothing reads or writes any more.

`Sheet Op Log`, `Sheet Collab State`, `Sheet Seq` and `Sheet Cell` belonged to
the old save path. The app no longer declares them, so Frappe's orphan sweep
removes their DocType records at the end of `migrate`, but it keeps the tables.
This patch drops the tables too.

Drive's migration (`suite.drive.patches.build`) is the last reader: it takes a
sheet version's author from `Sheet Op Log` and rewrites shares on the op log
and the collaborative state. `suite/patches.txt` runs this patch after
`suite.drive.patches.cleanup`, and the patch refuses while the Patch Log does
not hold that cleanup. A refused patch is not logged, so the next `migrate`
tries again, and the tables stay until the migration has read them.
"""

import frappe

DEAD_DOCTYPES = ("Sheet Op Log", "Sheet Collab State", "Sheet Seq", "Sheet Cell")
DRIVE_MIGRATION_LAST_PATCH = "suite.drive.patches.cleanup"


class DriveMigrationPending(frappe.ValidationError):
    """Drive's migration has not run here yet and still reads the old tables."""


def drive_migration_done() -> bool:
    return bool(frappe.db.exists("Patch Log", {"patch": DRIVE_MIGRATION_LAST_PATCH}))


def execute() -> None:
    if not drive_migration_done():
        raise DriveMigrationPending(
            f"The old Sheets tables stay until `{DRIVE_MIGRATION_LAST_PATCH}` has run on this site."
        )
    frappe.db.delete("DocShare", {"share_doctype": ("in", DEAD_DOCTYPES)})
    for doctype in DEAD_DOCTYPES:
        frappe.delete_doc(
            "DocType",
            doctype,
            force=True,
            ignore_permissions=True,
            ignore_missing=True,
            delete_permanently=True,
        )
        frappe.db.sql_ddl(f"DROP TABLE IF EXISTS `tab{doctype}`")
