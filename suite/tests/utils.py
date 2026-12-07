# Copyright (c) 2024, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

from contextlib import contextmanager, suppress
from types import SimpleNamespace

import frappe
from frappe.utils.logging import connection_for

ABSENT = object()


def delete_error_logs(filters) -> None:
    log_db = connection_for("Error Log")
    log_db.delete("Error Log", filters)
    log_db.commit()


def ensure_user(email):
    if not frappe.db.exists("User", email):
        frappe.get_doc(
            {
                "doctype": "User",
                "email": email,
                "first_name": email.split("@")[0],
                "send_welcome_email": 0,
            }
        ).insert(ignore_permissions=True)


@contextmanager
def stub_db(db):
    """Bind `frappe.local.db` to `db` and restore the previous binding.

    `frappe.local` keeps its attributes in a thread-local store, not in
    `__dict__`, so `unittest.mock.patch.object` cannot restore them: it deletes
    the attribute on exit and leaves `frappe.db` unbound for every later test.
    """
    previous = getattr(frappe.local, "db", ABSENT)
    frappe.local.db = db
    try:
        yield db
    finally:
        if previous is ABSENT:
            try:
                del frappe.local.db
            except AttributeError:
                pass
        else:
            frappe.local.db = previous


def session_for(user: str) -> str:
    from frappe.auth import CookieManager, LoginManager
    from frappe.utils import set_request

    kept: dict[str, object] = {}
    for name in ("request", "session", "login_manager", "cookie_manager"):
        kept[name] = getattr(frappe.local, name, ABSENT)

    set_request(path="/")
    try:
        frappe.local.cookie_manager = CookieManager()
        frappe.local.login_manager = LoginManager()
        frappe.local.login_manager.login_as(user)
        sid = frappe.session.sid
    finally:
        for name, value in kept.items():
            restore_local(name, value)

    frappe.db.commit()
    return sid


def restore_local(name: str, value: object) -> None:
    if value is not ABSENT:
        setattr(frappe.local, name, value)
        return

    with suppress(AttributeError):
        delattr(frappe.local, name)


def begin_mcp_call(tool: str, arguments: dict) -> None:
    from frappe.utils import set_request

    params = {"name": tool, "arguments": arguments}
    set_request(
        method="POST",
        path="/mcp",
        json={"jsonrpc": "2.0", "id": 1, "method": "tools/call", "params": params},
    )
    frappe.local.mcp_request = SimpleNamespace(method="tools/call")


def end_mcp_call() -> None:
    for name in ("request", "mcp_request"):
        restore_local(name, ABSENT)


def begin_test_write() -> None:
    """Take SQLite's writer lock before a worker simulates an HTTP write."""
    if frappe.db.db_type != "sqlite":
        return

    from frappe.utils import set_request

    previous = getattr(frappe.local, "request", ABSENT)
    set_request(method="POST")
    try:
        frappe.db.commit()
    finally:
        restore_local("request", previous)


@contextmanager
def column_hidden(doctype: str, column: str):
    hidden = f"_hidden_{column}"
    rename_column(doctype, column, hidden)
    try:
        yield
    finally:
        rename_column(doctype, hidden, column)


def rename_column(doctype: str, old: str, new: str) -> None:
    frappe.db.sql_ddl(f"ALTER TABLE `tab{doctype}` RENAME COLUMN `{old}` TO `{new}`")
    frappe.client_cache.delete_value(f"table_columns::tab{doctype}")
