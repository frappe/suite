# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from pathlib import Path
from unittest.mock import DEFAULT, patch
from uuid import uuid4

import frappe
from frappe.core.doctype.data_import.data_import import import_doc
from frappe.sessions import delete_session
from frappe.tests import IntegrationTestCase

from suite.suite_core.patches.make_suite_users_system_users import execute

PATCH = "suite.suite_core.patches.make_suite_users_system_users"
ROLE_PATCHES = (
    "suite.meet.patches.switch_meet_user_to_suite_user",
    "suite.mail.patches.create_suite_user_role",
    "suite.mail.patches.rename_mail_admin_to_suite_admin",
)
SUITE_ROLES = ("Suite User", "Suite Admin")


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
            .insert(user.name, uuid4().hex, "{}", "Active")
        ).run()

    return user.name


def session_count(user: str) -> int:
    return frappe.db.count("Sessions", {"user": user})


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
            self.assertEqual(session_count(user), 0)

        self.assertIn("Desk User", frappe.get_roles(member))
        frappe.get_doc("User", admin).save(ignore_permissions=True)
        self.assertEqual(user_type(admin), "System User")

        import_doc(frappe.get_app_path("suite", "fixtures", "role.json"))

        self.assertEqual(user_type(admin), "System User")
        self.assertEqual(frappe.db.get_value("User", member, "modified"), modified)
        self.assertEqual(session_count(system_manager), 1)
        for user, kept_type in ((outsider, "Website User"), (on_custom_type, "Custom Type")):
            self.assertEqual(user_type(user), kept_type)
            self.assertEqual(session_count(user), 1)

    def test_it_runs_after_the_patches_that_give_out_the_suite_roles(self) -> None:
        lines = Path(frappe.get_app_path("suite", "patches.txt")).read_text().splitlines()

        for role_patch in ROLE_PATCHES:
            self.assertGreater(lines.index(PATCH), lines.index(role_patch))

    def test_retry_finishes_a_run_that_died_between_a_users_sessions(self) -> None:
        member = make_user(sessions=2)

        with patch(
            "frappe.sessions.delete_session", wraps=delete_session, side_effect=(DEFAULT, Interrupted)
        ):
            self.assertRaises(Interrupted, execute)

        self.assertEqual(session_count(member), 1)

        execute()

        self.assertEqual(user_type(member), "System User")
        self.assertEqual(session_count(member), 0)
