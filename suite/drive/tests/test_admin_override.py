"""A Suite Admin administers Drive but reads and edits only through grants (ADR 0001)."""

from io import BytesIO
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite import drive
from suite.drive._core import comments
from suite.drive._core.access import describe, grant
from suite.drive._core.nodes import _node, child_path, create_folder, get, purge, store_file, update
from suite.drive._core.roots import usage_for
from suite.drive.framework import principals_for
from suite.drive.patches import drop_admin_creator_edit_under_wider_grants, grant_admin_creators_edit
from suite.suite_core.administration import update_user
from suite.tests.utils import ensure_user


class TestSuiteAdminOverride(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        self.addCleanup(frappe.set_user, "Administrator")
        suffix = frappe.generate_hash(length=8)
        self.owner = f"override-owner-{suffix}@example.test"
        self.admin = f"override-admin-{suffix}@example.test"
        self.other = f"override-other-{suffix}@example.test"
        for user in (self.owner, self.admin, self.other):
            ensure_user(user)
        frappe.get_doc("User", self.admin).add_roles("Suite Admin")
        self.owner_root = self._root_node(self.owner)
        self.other_root = self._root_node(self.other)

    def _root_node(self, user: str) -> str:
        root = frappe.db.get_value("Drive Root", {"kind": "Personal", "user": user}, "name")
        return frappe.db.get_value("Drive Root", root, "node")

    def _as(self, user: str):
        frappe.set_user(user)
        return principals_for(user)

    def _document(self, doctype: str, title: str) -> str:
        owner = self._as(self.owner)
        node = drive.create_document(self.owner_root, title, content_doctype=doctype)
        grant(node, self.admin, drive.COMMENT, owner)
        return node

    def test_a_commenting_admin_can_comment_and_manage_each_document_type(self):
        sheet = self._document("Sheet", "Budget")
        writer = self._document("Writer Document", "Plan")
        deck = self._document("Presentation", "Pitch")

        admin = self._as(self.admin)
        for node in (sheet, writer, deck):
            access = describe(_node(node), admin)
            self.assertEqual(access["role"], drive.COMMENT)
            self.assertTrue(access["can_manage"])
        comments.create_thread(admin, sheet, "A1", "Looks off by one")

    def test_a_commenting_admin_still_shares_and_restores_what_others_trashed(self):
        node = self._document("Sheet", "Shared budget")
        update(self._as(self.owner), node, state="Trashed")

        admin = self._as(self.admin)
        update(admin, node, state="Active")
        self.assertEqual(_node(node).state, "Active")
        grant(node, self.other, drive.READ, admin)
        self.assertEqual(describe(_node(node), principals_for(self.other))["role"], drive.READ)

    def test_an_admin_restores_what_they_trashed_after_their_grant_was_lowered(self):
        node = self._document("Sheet", "Own trash")
        grant(node, self.admin, drive.EDIT, self._as(self.owner))
        admin = self._as(self.admin)
        update(admin, node, state="Trashed")
        frappe.db.set_value("Drive Grant", {"node": node, "principal": self.admin}, "role", drive.COMMENT)

        update(admin, node, state="Active")
        self.assertEqual(_node(node).state, "Active")

    def test_an_admin_without_a_grant_administers_what_they_cannot_open(self):
        owner = self._as(self.owner)
        private = store_file(owner, self.owner_root, "private.txt", BytesIO(b"secret"))
        trashed = store_file(owner, self.owner_root, "old.txt", BytesIO(b"old"))
        update(owner, trashed, state="Trashed")

        admin = self._as(self.admin)
        with self.assertRaises(drive.DriveNotFound):
            get(admin, private)
        root = frappe.db.get_value("Drive Root", {"kind": "Personal", "user": self.owner}, "name")
        self.assertIn("largest", usage_for(root, admin, breakdown=True))
        grant(private, self.other, drive.READ, admin)
        self.assertEqual(purge(admin, trashed), 1)

    def test_an_admin_transfers_a_departed_users_content_without_any_grant(self):
        private = store_file(self._as(self.owner), self.owner_root, "handover.txt", BytesIO(b"notes"))
        frappe.set_user("Administrator")
        update_user(self.owner, enabled=False)

        self._as(self.admin)
        with (
            patch("suite.suite_core.utils.is_suite_cloud_configured", return_value=False),
            patch("suite.drive._core.offboarding.is_suite_cloud_configured", return_value=False),
        ):
            preview = drive.preview_user_transfer(self.owner, self.other)
            result = drive.transfer_user_drive(
                self.owner, self.other, None, preview["fingerprint"], confirm_access=True
            )
        self.assertTrue(result["complete"], result)
        self.assertEqual(_node(_node(private).parent_node).parent_node, self.other_root)
        self.assertFalse(frappe.db.exists("Drive Grant", {"node": private, "principal": self.admin}))

    def test_the_patch_gives_an_admin_the_creator_grant_the_override_skipped(self):
        owner = self._as(self.owner)
        grant(self.owner_root, self.admin, drive.UPLOAD, owner)
        created = store_file(self._as(self.admin), self.owner_root, "admin.txt", BytesIO(b"mine"))
        creator_grant = {"node": created, "principal": self.admin, "role": drive.EDIT}
        self.assertTrue(frappe.db.exists("Drive Grant", creator_grant))

        frappe.db.delete("Drive Grant", creator_grant)
        frappe.set_user("Administrator")
        grant_admin_creators_edit.execute()
        grant_admin_creators_edit.execute()
        self.assertEqual(frappe.db.count("Drive Grant", creator_grant), 1)

    def test_the_patches_remove_only_the_edit_rows_that_hide_an_admins_manage(self):
        """The file's row is dated before its folder's, so only the tree gives the right order."""
        owner = self._as(self.owner)
        outer = create_folder(owner, self.owner_root, "Outer")
        for node in (self.owner_root, outer):
            grant(node, self.admin, drive.UPLOAD, owner)
        admin = self._as(self.admin)
        unmigrated = store_file(admin, self.owner_root, "unmigrated.txt", BytesIO(b"mine"))
        migrated = store_file(admin, self.owner_root, "migrated.txt", BytesIO(b"mine"))
        repeated = store_file(admin, self.owner_root, "repeated.txt", BytesIO(b"mine"))
        folder = create_folder(admin, outer, "Nested")
        inside = store_file(admin, folder, "inside.txt", BytesIO(b"mine"))

        owner = self._as(self.owner)
        grant(unmigrated, "$GENERAL", drive.MANAGE, owner)
        grant(migrated, "$GENERAL", drive.MANAGE, owner)
        grant(repeated, "$GENERAL", drive.EDIT, owner)
        grant(outer, self.admin, drive.MANAGE, owner)
        grant(inside, self.admin, drive.EDIT, owner)
        frappe.db.delete("Drive Grant", {"node": unmigrated, "principal": self.admin})
        for node, creation in (
            (inside, "2026-01-01"),
            (folder, "2026-01-02"),
            (migrated, "2026-01-03"),
            (repeated, "2026-01-04"),
        ):
            frappe.db.set_value(
                "Drive Grant",
                {"node": node, "principal": self.admin, "role": drive.EDIT},
                {"owner": "Administrator", "creation": creation},
            )

        frappe.set_user("Administrator")
        nodes = (unmigrated, migrated, repeated, folder, inside)
        for run in ("first", "second"):
            grant_admin_creators_edit.execute()
            drop_admin_creator_edit_under_wider_grants.execute()
            with self.subTest(run=run):
                self.assertEqual(
                    frappe.get_all(
                        "Drive Grant", {"node": ("in", nodes), "principal": self.admin}, pluck="node"
                    ),
                    [repeated],
                )
                roles = {node: describe(_node(node), principals_for(self.admin))["role"] for node in nodes}
                self.assertEqual(roles, {**dict.fromkeys(nodes, drive.MANAGE), repeated: drive.EDIT})

    def test_the_patch_leaves_an_admins_picture_to_the_presentation(self):
        other = self._as(self.other)
        deck = drive.create_document(self.other_root, "Pitch", content_doctype="Presentation")
        grant(deck, self.admin, drive.READ, other)
        grant(self.owner_root, self.admin, drive.UPLOAD, self._as(self.owner))
        admin = self._as(self.admin)
        picture = store_file(admin, self.owner_root, "chart.png", BytesIO(b"png"))
        ordinary = store_file(admin, self.owner_root, "notes.txt", BytesIO(b"mine"))
        deck_row = _node(deck)
        frappe.db.set_value(
            "Drive Node",
            picture,
            {"parent_node": deck, "root": deck_row.root, "path": child_path(deck_row)},
        )
        frappe.db.delete("Drive Grant", {"node": ("in", (picture, ordinary)), "principal": self.admin})

        frappe.set_user("Administrator")
        grant_admin_creators_edit.execute()
        grant_admin_creators_edit.execute()
        self.assertFalse(frappe.db.exists("Drive Grant", {"node": picture, "principal": self.admin}))
        self.assertEqual(frappe.db.count("Drive Grant", {"node": ordinary, "principal": self.admin}), 1)
        self.assertEqual(describe(_node(picture), principals_for(self.admin))["role"], drive.READ)
