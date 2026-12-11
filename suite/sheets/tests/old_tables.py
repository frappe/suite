"""The four dropped Sheets tables, as a site that ran the old Sheets code still has them."""

import frappe

from suite.sheets.patches.drop_dead_doctypes import DEAD_DOCTYPES


def make_old_tables() -> None:
    """Each table with one row, and no DocType record, as Frappe's orphan sweep leaves them."""
    for doctype in DEAD_DOCTYPES:
        frappe.db.sql_ddl(
            f"CREATE TABLE IF NOT EXISTS `tab{doctype}` (`name` varchar(140) PRIMARY KEY, `sheet` varchar(140))"
        )
        frappe.db.sql(f"INSERT INTO `tab{doctype}` (`name`, `sheet`) VALUES ('old-row', 'old-sheet')")


def point_old_rows_at(docname: str) -> None:
    for doctype in DEAD_DOCTYPES:
        frappe.db.sql(f"UPDATE `tab{doctype}` SET `sheet` = %s", docname)


def drop_old_tables() -> None:
    for doctype in DEAD_DOCTYPES:
        frappe.db.sql_ddl(f"DROP TABLE IF EXISTS `tab{doctype}`")
