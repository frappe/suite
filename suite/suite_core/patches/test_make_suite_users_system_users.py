# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import json
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.core.doctype.data_import.data_import import import_doc
from frappe.tests import IntegrationTestCase

from suite.suite_core.patches.make_suite_users_system_users import execute

SUITE_ROLES = ("Suite User", "Suite Admin")
SESSION_DATA = {"user_type": "Website User", "csrf_token": "kept"}


class Interrupted(Exception):
    """The migrate died."""


def make_user(*roles: str, sessions: int = 0) -> str:
    user = frappe.new_doc("User")
    user.email = f"system-user-{uuid4().hex[:8]}@example.com"
    user.first_name = "System User Test"
    for role in roles:
        user.append("roles", {"role": role})

    user.insert(ignore_permissions=True)

    table = frappe.qb.DocType("Sessions")
    for _ in range(sessions):
        (
            frappe.qb.into(table)
            .columns(table.user, table.sid, table.sessiondata, table.status)
            .insert(user.name, uuid4().hex, json.dumps(SESSION_DATA), "Active")
        ).run()

    return user.name


def session_types(user: str) -> list[str]:
    """The user type each session of the user holds, and proof that the rest of it is still there."""
    table = frappe.qb.DocType("Sessions")
    stored = frappe.qb.from_(table).select(table.sessiondata).where(table.user == user).run(pluck=True)
    data = [json.loads(row) for row in stored]
    assert all(row["csrf_token"] == "kept" for row in data)
    return [row["user_type"] for row in data]


def user_type(user: str) -> str:
    return frappe.db.get_value("User", user, "user_type")


class MakeSuiteUsersSystemUsers(IntegrationTestCase):
    """Holders of the Suite roles on an existing site move to System User without being saved."""

    def setUp(self) -> None:
        self.enterContext(patch.object(frappe.db, "commit"))
        for role in SUITE_ROLES:
            frappe.db.set_value("Role", role, "desk_access", 0)

    def test_suite_role_holders_become_system_users_without_being_saved(self) -> None:
        member = make_user(sessions=1)
        admin = make_user("Suite Admin", sessions=1)
        outsider = make_user(sessions=1)
        frappe.db.delete("Has Role", {"parent": ("in", (admin, outsider)), "role": "Suite User"})
        unsaveable = make_user()
        frappe.db.set_value("User", unsaveable, "first_name", "")
        disabled = make_user(sessions=1)
        frappe.db.set_value("User", disabled, "enabled", 0)
        on_custom_type = make_user(sessions=1)
        frappe.get_doc({"doctype": "User Type", "name": "Custom Type"}).db_insert()
        frappe.db.set_value("User", on_custom_type, "user_type", "Custom Type")
        system_manager = make_user("System Manager", sessions=1)
        modified = frappe.db.get_value("User", member, "modified")
        self.assertEqual(user_type(member), "Website User")
        self.assertNotIn("Desk User", frappe.get_roles(member))

        execute()

        for user in (member, admin, unsaveable, disabled):
            self.assertEqual(user_type(user), "System User")

        for user in (member, admin, disabled):
            self.assertEqual(session_types(user), ["System User"])

        self.assertIn("Desk User", frappe.get_roles(member))
        frappe.get_doc("User", admin).save(ignore_permissions=True)
        self.assertEqual(user_type(admin), "System User")

        import_doc(frappe.get_app_path("suite", "fixtures", "role.json"))

        self.assertEqual(user_type(admin), "System User")
        self.assertEqual(frappe.db.get_value("User", member, "modified"), modified)
        self.assertEqual(session_types(system_manager), ["Website User"])
        for user, kept_type in ((outsider, "Website User"), (on_custom_type, "Custom Type")):
            self.assertEqual(user_type(user), kept_type)
            self.assertEqual(session_types(user), ["Website User"])

    def test_a_session_in_the_cache_gets_the_new_type_too(self) -> None:
        member = make_user(sessions=1)
        table = frappe.qb.DocType("Sessions")
        sid = frappe.qb.from_(table).select(table.sid).where(table.user == member).run(pluck=True)[0]
        frappe.cache.hset("session", sid, {"user": member, "user_type": "Website User"})
        self.addCleanup(frappe.cache.hdel, "session", sid)

        execute()

        self.assertEqual(frappe.cache.hget("session", sid), {"user": member, "user_type": "System User"})

    def test_a_session_that_cannot_be_read_does_not_stop_the_others(self) -> None:
        damaged = ["{'user_type': 'Website User'}", '{"user_type": "Web', "[]", "null"]
        member = make_user(sessions=len(damaged) + 1)
        table = frappe.qb.DocType("Sessions")
        sids = frappe.qb.from_(table).select(table.sid).where(table.user == member).run(pluck=True)
        for sid, stored in zip(sids, damaged, strict=False):
            frappe.qb.update(table).set(table.sessiondata, stored).where(table.sid == sid).run()

        execute()

        self.assertEqual(user_type(member), "System User")
        kept = frappe.qb.from_(table).select(table.sessiondata).where(table.user == member).run(pluck=True)
        self.assertCountEqual([row for row in kept if row in damaged], damaged)
        self.assertEqual(
            [json.loads(row)["user_type"] for row in kept if row not in damaged], ["System User"]
        )

    def test_retry_finishes_a_run_that_died_between_users(self) -> None:
        members = [make_user(sessions=1) for _ in range(2)]

        with patch.object(frappe, "clear_cache", side_effect=Interrupted):
            self.assertRaises(Interrupted, execute)

        execute()

        for member in members:
            self.assertEqual(user_type(member), "System User")
            self.assertEqual(session_types(member), ["System User"])
