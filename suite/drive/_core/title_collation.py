"""Collation for Drive sibling titles on SQLite."""

from unicodedata import normalize

import frappe


def _title_key(title: str) -> str:
    return normalize("NFC", title.rstrip(" ").casefold())


def _compare_titles(left: str, right: str) -> int:
    left_key, right_key = _title_key(left), _title_key(right)
    return (left_key > right_key) - (left_key < right_key)


def title_collation() -> str:
    """Return the SQL collation suffix for a case-insensitive title comparison."""
    if frappe.db.db_type != "sqlite":
        return ""

    if frappe.db._conn is None:
        frappe.db.connect()
    frappe.db._conn.create_collation("suite_drive_title", _compare_titles)
    return " COLLATE suite_drive_title"
