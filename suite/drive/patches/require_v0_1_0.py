"""Refuse a site that skipped Suite v0.1.0, the last release line able to move the old Drive's files.

Suite once kept Drive's files in `File` rows. The patches that moved them to
`Drive Node` ended with `suite.drive.patches.cleanup` and have been removed. A
new site records every patch at install without running it, so this only runs on
a site that existed before the removal. `suite/hooks.py` lists it in
`never_skip_patches`, so `--skip-failing` cannot step over it.
"""

import frappe
from frappe.modules.patch_handler import executed

LAST_MIGRATION_PATCH = "suite.drive.patches.cleanup"


class UpgradeThroughV010(frappe.ValidationError):
    """The site has not moved its Drive files, and this release no longer can."""


def execute() -> None:
    if not executed(LAST_MIGRATION_PATCH):
        raise UpgradeThroughV010(
            "This site has not finished the Drive migration, which this release no longer carries. "
            "Nothing was changed. Install Suite v0.1.0, migrate, then upgrade to this release."
        )
