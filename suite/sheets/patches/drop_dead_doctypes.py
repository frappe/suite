"""Drop the four Sheets tables nothing reads or writes any more.

`Sheet Op Log`, `Sheet Collab State`, `Sheet Seq` and `Sheet Cell` belonged to
the old save path. This patch deletes their DocType records, any `DocShare`
rows on them, and their tables.

Drive's migration (`suite.drive.patches.build`, since removed) was the last reader: it took
the fallback author and time of a sheet comment with no stamp from
`Sheet Op Log`, and dropped the shares on the op log and the collaborative state.
`suite.drive.patches.require_v0_1_0` keeps a site that has not finished it from
upgrading, and this patch still refuses until the Patch Log holds both as run,
not skipped. A refused patch is logged as skipped and tried again on the next
`migrate`.
"""

import frappe
from frappe.modules.patch_handler import executed

DEAD_DOCTYPES = ("Sheet Op Log", "Sheet Collab State", "Sheet Seq", "Sheet Cell")
DRIVE_MIGRATION_PATCHES = ("suite.drive.patches.build", "suite.drive.patches.cleanup")


class DriveMigrationPending(frappe.ValidationError):
    """Drive's migration has not run here yet and still reads the old tables."""


def drive_migration_done() -> bool:
    return all(executed(patch) for patch in DRIVE_MIGRATION_PATCHES)


def execute() -> None:
    if not drive_migration_done():
        raise DriveMigrationPending(
            "The old Sheets tables stay until Drive's migration has run on this site."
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
