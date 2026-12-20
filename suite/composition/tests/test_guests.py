"""Guests: people from outside the company, invited at their own email (ADMIN-06).

Each case runs the real invitation, acceptance, role and Drive code on the
test site, as an Admin, a Member and the Guest themselves.
"""

from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite import drive
from suite.api import people
from suite.api.routes import account_get, invitations_get, invitations_post, users_get, users_patch
from suite.composition.http import BadRequest
from suite.drive._core.access import effective_role, grant, grants_for, revoke, revoke_below
from suite.drive._core.comments import create_thread
from suite.drive._core.errors import DriveForbidden
from suite.drive._core.nodes import _node, create_document, create_folder
from suite.drive._core.roles import EDIT, MANAGE, NONE, READ, UPLOAD
from suite.drive._core.roots import discover, personal_root_for
from suite.drive.framework import principals_for
from suite.drive.webdav import settings as webdav_settings
from suite.sheets.api import create_sheet
from suite.suite_core.storage import state
from suite.tests.utils import ensure_user

GB = 1024**3


class TestGuests(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        self.enterContext(patch("suite.mail.mailroom.is_configured", return_value=False))
        self.enterContext(
            patch("frappe.core.doctype.user_invitation.user_invitation.UserInvitation.send_invitation_mail")
        )
        tag = frappe.generate_hash(length=8)
        self.member = f"member-{tag}@example.com"
        self.guest = f"guest-{tag}@agency.example"
        ensure_user(self.member)

    def invite_and_accept(self, email: str, drive_bytes: int | None = None) -> None:
        invitations_post(email, guest=True, drive_bytes=drive_bytes)
        invitation = frappe.get_doc("User Invitation", {"email": email, "status": "Pending"})
        invitation.accept(ignore_permissions=True)

    def member_folder(self, title: str):
        member = principals_for(self.member)
        home = frappe.db.get_value("Drive Root", personal_root_for(self.member), "node")
        return _node(create_folder(member, home, title)), member

    def test_an_invited_guest_has_no_mailbox_no_my_drive_and_is_listed_as_a_guest(self):
        self.invite_and_accept(self.guest)

        roles = frappe.get_roles(self.guest)
        self.assertIn("Suite Guest", roles)
        self.assertNotIn("Suite User", roles)
        self.assertIsNone(personal_root_for(self.guest))
        self.assertFalse(frappe.db.exists("User Settings", {"user": self.guest}))
        listed = next(user for user in users_get() if user["name"] == self.guest)
        self.assertTrue(listed["is_guest"])
        self.assertFalse(listed["is_admin"])
        with self.set_user(self.guest):
            self.assertEqual(discover(principals_for(self.guest)), {"personal": None, "organization": None})
            self.assertTrue(account_get()["roles"]["suite_guest"])
            self.assertFalse(account_get()["setup_required"])
            with self.assertRaisesRegex(frappe.ValidationError, "Drive folder is required"):
                create_sheet("Their own sheet")
            self.assertEqual(webdav_settings.webdav_access(), {})
            with self.assertRaisesRegex(DriveForbidden, "WebDAV needs a My Drive"):
                webdav_settings.set_user_webdav_enabled(self.guest, True)
        self.assertIsNone(personal_root_for(self.guest), "only an Admin gives a Guest a My Drive")

    def test_a_guest_invited_with_a_my_drive_gets_one_with_the_chosen_limit(self):
        invitations_post(self.guest, guest=True, drive_bytes=2 * GB)
        pending = next(invite for invite in invitations_get() if invite["email"] == self.guest)
        self.assertEqual((pending["is_guest"], pending["drive_bytes"]), (True, 2 * GB))

        frappe.get_doc("User Invitation", pending["name"]).accept(ignore_permissions=True)

        root = personal_root_for(self.guest)
        self.assertIsNotNone(root)
        _doc, policy, _measurements = state()
        self.assertEqual(policy["users"][self.guest], {"cap": 2 * GB})
        self.assertEqual(drive.get_storage_usage(root)["effective_quota"], 2 * GB)
        with self.set_user(self.guest):
            self.assertIsNotNone(discover(principals_for(self.guest))["personal"])
            webdav_settings.set_user_webdav_enabled(self.guest, True)
        self.assertTrue(webdav_settings.user_webdav_enabled(self.guest))

    def test_a_guest_invitation_refuses_a_bad_limit_and_existing_people(self):
        for drive_bytes in (0, -1):
            with self.subTest(drive_bytes=drive_bytes), self.assertRaises(frappe.ValidationError):
                invitations_post(self.guest, guest=True, drive_bytes=drive_bytes)
        with self.assertRaises(BadRequest):
            invitations_post(self.guest, drive_bytes=GB)
        with self.assertRaisesRegex(frappe.ValidationError, "Change them to Guest"):
            invitations_post(self.member, guest=True)

    def test_a_member_invitation_still_makes_a_member(self):
        invitations_post(self.guest)
        frappe.get_doc("User Invitation", {"email": self.guest, "status": "Pending"}).accept(
            ignore_permissions=True
        )
        self.assertIn("Suite User", frappe.get_roles(self.guest))
        self.assertNotIn("Suite Guest", frappe.get_roles(self.guest))
        self.assertIsNotNone(personal_root_for(self.guest))

    def test_a_guest_reaches_only_what_is_shared_with_them_and_never_more_than_edit(self):
        self.invite_and_accept(self.guest)
        everyone, member = self.member_folder("Shared with everyone")
        grant(everyone.name, "$GENERAL", UPLOAD, member)
        named, _member = self.member_folder("Shared with the guest")
        grant(named.name, self.guest, EDIT, member)
        group = frappe.get_doc(
            {
                "doctype": "User Group",
                "__newname": f"Agency {self.guest}",
                "user_group_members": [{"user": self.guest}],
            }
        ).insert(ignore_permissions=True)
        managed, _member = self.member_folder("Managed by the agency group")
        grant(managed.name, f"$GROUP:{group.name}", MANAGE, member)

        guest = principals_for(self.guest)
        self.assertNotIn("$GENERAL", guest.own)
        self.assertEqual(effective_role(everyone, guest), NONE)
        self.assertEqual(effective_role(named, guest), EDIT)
        self.assertEqual(effective_role(managed, guest), EDIT)
        self.assertEqual(effective_role(everyone, principals_for(self.member)), MANAGE)

        with self.assertRaisesRegex(DriveForbidden, "Edit access at most"):
            grant(named.name, self.guest, MANAGE, member)
        with self.assertRaises(DriveForbidden):
            grant(managed.name, self.member, READ, guest)

    def test_a_guest_can_manage_what_is_in_their_own_my_drive_but_not_share_it(self):
        self.invite_and_accept(self.guest, drive_bytes=GB)
        guest = principals_for(self.guest)
        home = frappe.db.get_value("Drive Root", personal_root_for(self.guest), "node")
        folder = _node(create_folder(guest, home, "Agency drafts"))
        inner = _node(create_folder(guest, folder.name, "Run by the agency"))
        group = frappe.get_doc(
            {
                "doctype": "User Group",
                "__newname": f"Agency {self.guest}",
                "user_group_members": [{"user": self.guest}],
            }
        ).insert(ignore_permissions=True)
        grant(inner.name, f"$GROUP:{group.name}", MANAGE, principals_for("Administrator"))

        self.assertEqual(effective_role(folder, guest), MANAGE)
        self.assertEqual(effective_role(inner, guest), MANAGE)
        for share in (
            lambda: grant(folder.name, self.member, READ, guest),
            lambda: revoke(folder.name, self.member, guest),
            lambda: revoke_below(folder.name, self.member, guest),
            lambda: grants_for(folder.name, guest, resolve_subject=lambda: principals_for(self.member)),
        ):
            with self.subTest(share=share), self.assertRaisesRegex(DriveForbidden, "cannot share"):
                share()

        document = create_document(guest, home, "Brief", content_doctype="Writer Document")
        create_thread(guest, document, "anchor", f"Over to @[{self.member}]")
        self.assertEqual(effective_role(_node(document), principals_for(self.member)), NONE)

    def test_members_find_guests_and_guests_cannot_search_people(self):
        self.invite_and_accept(self.guest)
        with self.set_user(self.member):
            found = people.search(self.guest)["rows"]
        self.assertEqual([(row["name"], row["is_guest"]) for row in found], [(self.guest, True)])
        with self.set_user(self.guest), self.assertRaises(frappe.PermissionError):
            people.search(self.member)

    def test_a_member_without_a_mailbox_changes_to_guest_and_back(self):
        folder, member = self.member_folder("Company folder")
        other = f"other-{self.member}"
        ensure_user(other)
        grant(folder.name, "$GENERAL", READ, member)

        users_patch(other, is_guest=True)
        self.assertEqual(frappe.get_roles(other).count("Suite Guest"), 1)
        self.assertNotIn("Suite User", frappe.get_roles(other))
        self.assertIsNotNone(personal_root_for(other), "their My Drive stays theirs")
        self.assertEqual(effective_role(folder, principals_for(other)), NONE)

        listed = users_patch(other, is_guest=False)
        self.assertFalse(next(user for user in listed if user["name"] == other)["is_guest"])
        self.assertIn("Suite User", frappe.get_roles(other))
        self.assertEqual(effective_role(folder, principals_for(other)), READ)

    def test_admins_people_with_a_mailbox_and_role_profiles_block_a_guest_change(self):
        admin = f"admin-{self.member}"
        ensure_user(admin)
        frappe.get_doc("User", admin).add_roles("Suite Admin")
        with self.assertRaisesRegex(BadRequest, "Demote this Admin"):
            users_patch(admin, is_guest=True)
        manager = f"manager-{self.member}"
        ensure_user(manager)
        frappe.get_doc("User", manager).add_roles("System Manager")
        with self.assertRaisesRegex(BadRequest, "Demote this Admin"):
            users_patch(manager, is_guest=True)
        self.invite_and_accept(self.guest)
        with self.assertRaisesRegex(BadRequest, "A Guest cannot be an Admin"):
            users_patch(self.guest, is_admin=True)
        self.assertNotIn("Suite Admin", frappe.get_roles(self.guest))

        for user, role, is_guest in ((self.guest, "Suite Guest", False), (self.member, "Suite User", True)):
            profile = frappe.get_doc(
                {"doctype": "Role Profile", "role_profile": f"{role} {user}", "roles": [{"role": role}]}
            ).insert(ignore_permissions=True)
            user_doc = frappe.get_doc("User", user)
            user_doc.append("role_profiles", {"role_profile": profile.name})
            user_doc.save(ignore_permissions=True)
            with self.assertRaisesRegex(BadRequest, "role profile"):
                users_patch(user, is_guest=is_guest)
            self.assertIn(role, frappe.get_roles(user))
            user_doc.reload()
            user_doc.set("role_profiles", [])
            user_doc.save(ignore_permissions=True)

        frappe.db.set_value("User Settings", {"user": self.member}, "username", self.member)
        with self.assertRaisesRegex(BadRequest, "business mailbox"):
            users_patch(self.member, is_guest=True)
        with self.assertRaises(BadRequest):
            users_patch(self.member, is_guest=True, enabled=False)

    def test_an_admin_disables_and_re_enables_a_guest(self):
        self.invite_and_accept(self.guest)
        users_patch(self.guest, enabled=False)
        with patch("suite.mail.is_directory_configured", return_value=True):
            users_patch(self.guest, enabled=True)
        self.assertTrue(frappe.db.get_value("User", self.guest, "enabled"))
        self.assertIsNone(personal_root_for(self.guest))

        other = f"other-{self.member}"
        ensure_user(other)
        users_patch(other, is_guest=True)
        users_patch(other, enabled=False)
        users_patch(other, is_guest=False)
        users_patch(other, enabled=True)
        self.assertEqual(frappe.db.count("Drive Root", {"kind": "Personal", "user": other}), 1)
        self.assertIsNotNone(personal_root_for(other))
