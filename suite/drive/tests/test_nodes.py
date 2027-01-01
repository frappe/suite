import ast
import io
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from threading import Barrier, Event, local
from unittest import skipIf
from unittest.mock import Mock, call, patch

import frappe
from frappe.storage.blob import put_blob
from frappe.tests import IntegrationTestCase, UnitTestCase
from frappe.utils import now_datetime, set_request

from suite import drive
from suite.drive._core import nodes as node_workflows
from suite.drive._core.access import effective_role, grant
from suite.drive._core.errors import (
    DriveConflict,
    DriveForbidden,
    DriveMoved,
    DriveNotFound,
    DriveOverQuota,
    DriveRestoreDestinationRequired,
)
from suite.drive._core.nodes import (
    _content_purge_callbacks,
    _purge_locked,
    _require_restore_actor,
    _subtree_charge,
    copy,
    create_file,
    create_folder,
    create_link,
    empty_trash,
    purge,
    update,
)
from suite.drive._core.principals import Principals
from suite.drive._core.roles import COMMENT, EDIT, MANAGE, NONE, READ, UPLOAD
from suite.drive._core.roots import create_root
from suite.drive.framework import principals_for
from suite.drive.jobs import purge_trashed_nodes
from suite.drive.tests.fixtures import ensure_rootless_user, skip_if_shared_root_exists
from suite.drive.tests.test_content import registered as registered_content
from suite.drive.tests.test_content import spec as content_spec

USER = "drive-lifecycle-user@example.com"
OTHER = "drive-lifecycle-other@example.com"
LINK_A = "$LINK:" + "A" * 22
LINK_B = "$LINK:" + "B" * 22


class TestNodeLifecycle(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        ensure_rootless_user(USER, OTHER)
        self._blobs_before = set(frappe.get_all("File Blob", pluck="name"))
        self.root = create_root(kind="Personal", title="Lifecycle A", user=USER)
        self.other_root = create_root(kind="Personal", title="Lifecycle B", user=OTHER)
        self.root_ids = (self.root.name, self.other_root.name)
        self.admin = Principals("Administrator", ("Administrator",), (), is_admin=True, is_system=True)

    def tearDown(self):
        frappe.set_user("Administrator")
        placeholders = ", ".join(["%s"] * len(self.root_ids))
        node_ids = tuple(
            frappe.db.sql(
                f"SELECT name FROM `tabDrive Node` WHERE name IN ({placeholders}) "
                f"OR root IN ({placeholders})",
                self.root_ids * 2,
                pluck=True,
            )
        )
        if node_ids:
            for doctype in ("Drive Node Version", "Drive Grant", "Drive Activity"):
                frappe.db.delete(doctype, {"node": ["in", node_ids]})
            frappe.db.delete("Drive Node", {"name": ["in", node_ids]})
        frappe.db.delete("Drive Root", {"name": ["in", self.root_ids]})
        for blob in set(frappe.get_all("File Blob", pluck="name")) - self._blobs_before:
            frappe.delete_doc("File Blob", blob, force=1, ignore_permissions=True, ignore_missing=True)
        frappe.db.commit()
        super().tearDown()

    def _blob(self, content: bytes = b"bytes"):
        return put_blob(io.BytesIO(content), is_private=True, filename="node.bin")

    def _file(self, parent: str, title: str = "node.bin", content: bytes = b"bytes") -> str:
        blob = self._blob(content)
        return create_file(
            self.admin,
            parent,
            title,
            blob=blob.name,
            size=blob.file_size,
            mime=blob.mime_type,
        )

    def test_a_read_only_file_refuses_content_replacement(self):
        frappe.set_user(USER)
        owner = Principals(USER, (USER,), ("$PUBLIC",))
        node = drive.store_file(self.root.name, "Original.txt", io.BytesIO(b"original"), read_only=True)
        replacement = self._blob(b"replacement")

        with self.assertRaises(DriveForbidden):
            update(
                owner,
                node,
                blob=replacement.name,
                size=replacement.file_size,
                mime=replacement.mime_type,
            )

        stream, _mime = drive.read_file(node)
        with stream:
            self.assertEqual(stream.read(), b"original")

    def test_a_read_only_file_can_be_moved_trashed_restored_and_shared(self):
        frappe.set_user(USER)
        owner = Principals(USER, (USER,), ("$PUBLIC",))
        node = drive.store_file(self.root.name, "Original.txt", io.BytesIO(b"original"), read_only=True)
        folder = create_folder(owner, self.root.name, "Archive")

        self.assertEqual(update(owner, node, parent_node=folder).parent_node, folder)
        self.assertEqual(update(owner, node, state="Trashed").state, "Trashed")
        restored = update(owner, node, state="Active")
        self.assertEqual((restored.state, restored.parent_node), ("Active", folder))
        grant(node, OTHER, READ, owner)

        frappe.set_user(OTHER)
        stream, _mime = drive.read_file(node)
        with stream:
            self.assertEqual(stream.read(), b"original")

    def test_create_folder_and_link_enforce_shapes_and_document_leaf_boundary(self):
        folder = create_folder(self.admin, self.root.name, "Folder")
        link = create_link(self.admin, folder, "Guide", url="https://example.test/guide")
        folder_row = frappe.db.get_value("Drive Node", folder, "*", as_dict=True)
        link_row = frappe.db.get_value("Drive Node", link, "*", as_dict=True)
        self.assertEqual((folder_row.kind, folder_row.path, folder_row.size), ("folder", "", 0))
        self.assertEqual(
            (link_row.kind, link_row.url, link_row.size), ("link", "https://example.test/guide", 0)
        )

        document = self._raw_document(folder)
        before = frappe.db.count("Drive Node", {"root": self.root.name})
        with self.assertRaises(DriveConflict):
            create_folder(self.admin, document, "Hidden folder")
        with self.assertRaises(DriveConflict):
            create_link(self.admin, document, "Hidden link", url="https://example.test")
        self.assertEqual(frappe.db.count("Drive Node", {"root": self.root.name}), before)

    def test_create_refuses_level_41(self):
        parent = self.root.name
        for depth in range(1, 41):
            parent = create_folder(self.admin, parent, f"Level {depth}")
        with self.assertRaises(DriveConflict):
            create_folder(self.admin, parent, "Level 41")

    def test_rename_refuses_active_collision_but_ignores_trashed_sibling(self):
        first = create_folder(self.admin, self.root.name, "One")
        second = create_folder(self.admin, self.root.name, "Two")
        with self.assertRaises(DriveConflict):
            update(self.admin, second, title="One")
        update(self.admin, first, state="Trashed")
        renamed = update(self.admin, second, title="One")
        self.assertEqual(renamed.title, "One")
        self.assertEqual(frappe.db.count("Drive Activity", {"node": second, "action": "rename"}), 1)

    def test_unicode_case_variants_collide_as_sibling_titles(self):
        create_folder(self.admin, self.root.name, "Résumé")
        with self.assertRaises(DriveConflict):
            create_folder(self.admin, self.root.name, "RÉSUMÉ")

    def test_titles_with_distinct_unicode_vowels_can_be_siblings(self):
        first = create_folder(self.admin, self.root.name, "क")
        second = create_folder(self.admin, self.root.name, "कि")
        self.assertNotEqual(first, second)

    def test_titles_are_stored_as_typed_and_collide_as_typed(self):
        title = "X & y <draft>"
        folder = create_folder(self.admin, self.root.name, title)
        self.assertEqual(frappe.db.get_value("Drive Node", folder, "title"), title)
        with self.assertRaises(DriveConflict):
            create_folder(self.admin, self.root.name, title)

        other = create_folder(self.admin, self.root.name, "Other")
        self.assertEqual(update(self.admin, other, title="<b>A</b> &amp; B").title, "<b>A</b> &amp; B")

    def test_file_rename_keeps_the_extension(self):
        cases = (
            ("Report.pdf", "Report", "Keep the .pdf extension."),
            ("Report.pdf", "Report.txt", "Keep the .pdf extension."),
            ("Report.pdf", "Report.pdf.bak", "Keep the .pdf extension."),
            ("Scan.PDF", "Scan.pdf", None),
            ("Report.pdf", "Q3 summary.pdf", None),
            ("archive.tar.gz", "backup.tar.gz", None),
            ("archive.tar.gz", "archive.tar", "Keep the .gz extension."),
            ("README", "README.md", None),
            (".env", "env", None),
            ("v1.2 notes", "notes", None),
        )
        for index, (title, new_title, refusal) in enumerate(cases):
            with self.subTest(title=title, new_title=new_title):
                folder = create_folder(self.admin, self.root.name, f"Case {index}")
                node = self._file(folder, title)
                if refusal is None:
                    self.assertEqual(update(self.admin, node, title=new_title).title, new_title)
                    continue
                with self.assertRaisesRegex(frappe.ValidationError, f"^{refusal}$"):
                    update(self.admin, node, title=new_title)
                self.assertEqual(frappe.db.get_value("Drive Node", node, "title"), title)
                self.assertFalse(frappe.db.exists("Drive Activity", {"node": node, "action": "rename"}))

        folder = create_folder(self.admin, self.root.name, "Photos.2024")
        self.assertEqual(update(self.admin, folder, title="Photos").title, "Photos")

        node = self._file(self.root.name, "Draft.docx")
        self.assertEqual(
            update(self.admin, node, title="~WRL0001.tmp", _keep_extension=False).title, "~WRL0001.tmp"
        )

    def test_every_create_kind_refuses_a_taken_title_and_names_the_free_one(self):
        create_folder(self.admin, self.root.name, "Plan.txt")
        taken = create_folder(self.admin, self.root.name, "Plan (2).txt")
        update(self.admin, taken, state="Trashed")
        blob = self._blob(b"plan")
        creates = {
            "folder": lambda: create_folder(self.admin, self.root.name, "Plan.txt"),
            "link": lambda: create_link(self.admin, self.root.name, "Plan.txt", url="https://example.test"),
            "file": lambda: create_file(
                self.admin,
                self.root.name,
                "Plan.txt",
                blob=blob.name,
                size=blob.file_size,
                mime=blob.mime_type,
            ),
        }
        for kind, attempt in creates.items():
            with self.subTest(kind=kind), self.assertRaises(DriveConflict) as refused:
                attempt()
            self.assertEqual(refused.exception.free_title, "Plan (2).txt")
        self.assertEqual(
            frappe.db.count("Drive Node", {"parent_node": self.root.name, "title": "Plan.txt"}), 1
        )

        create_folder(self.admin, self.root.name, "Plan (2).txt")
        with self.assertRaises(DriveConflict) as refused:
            create_folder(self.admin, self.root.name, "Plan.txt")
        self.assertEqual(refused.exception.free_title, "Plan (3).txt")

    def test_move_rewrites_active_and_independently_trashed_descendants(self):
        source = create_folder(self.admin, self.root.name, "Source")
        inner = create_folder(self.admin, source, "Inner")
        leaf = create_folder(self.admin, inner, "Leaf")
        destination = create_folder(self.admin, self.root.name, "Destination")
        update(self.admin, inner, state="Trashed")
        before_stamp = frappe.db.get_value("Drive Node", inner, ["trash_root", "trashed_at"], as_dict=True)

        update(self.admin, source, parent_node=destination)

        moved = frappe.db.get_value("Drive Node", source, ["parent_node", "path"], as_dict=True)
        inner_row = frappe.db.get_value(
            "Drive Node", inner, ["path", "state", "trash_root", "trashed_at"], as_dict=True
        )
        leaf_row = frappe.db.get_value("Drive Node", leaf, ["path", "state", "trash_root"], as_dict=True)
        self.assertEqual(moved.parent_node, destination)
        self.assertIn(f"/{destination}/{source}/", inner_row.path)
        self.assertEqual(
            (inner_row.state, inner_row.trash_root, inner_row.trashed_at),
            ("Trashed", inner, before_stamp.trashed_at),
        )
        self.assertEqual((leaf_row.state, leaf_row.trash_root), ("Trashed", inner))

    def test_a_move_naming_the_folder_it_expects_is_refused_once_the_node_moved_on(self):
        source = create_folder(self.admin, self.root.name, "Source")
        first = create_folder(self.admin, self.root.name, "First")
        second = create_folder(self.admin, self.root.name, "Second")

        update(self.admin, source, parent_node=first, expect_parent_node=self.root.name)
        self.assertEqual(frappe.db.get_value("Drive Node", source, "parent_node"), first)

        update(self.admin, source, parent_node=second)
        before = frappe.db.get_value("Drive Node", source, ["parent_node", "path", "modified"], as_dict=True)
        with self.assertRaises(DriveMoved) as refused:
            update(self.admin, source, parent_node=self.root.name, expect_parent_node=first)
        self.assertIsInstance(refused.exception, DriveConflict)
        after = frappe.db.get_value("Drive Node", source, ["parent_node", "path", "modified"], as_dict=True)
        self.assertEqual(after, before)

        with self.assertRaises(frappe.ValidationError):
            update(self.admin, source, state="Trashed", expect_parent_node=second)
        self.assertEqual(frappe.db.get_value("Drive Node", source, "state"), "Active")

    def test_move_refuses_cycle_and_quota_failure_rolls_back_every_write(self):
        source = create_folder(self.admin, self.root.name, "Source")
        child = create_folder(self.admin, source, "Child")
        with self.assertRaises(DriveConflict):
            update(self.admin, source, parent_node=child)
        self.assertEqual(frappe.db.get_value("Drive Node", source, "parent_node"), self.root.name)

        self._file(source, content=b"12345")
        frappe.db.set_value("Drive Root", self.other_root.name, "quota_bytes", 4)
        source_before = frappe.db.get_value("Drive Root", self.root.name, "used_bytes")
        activities_before = frappe.db.count("Drive Activity", {"node": source, "action": "move"})
        with self.assertRaises(DriveOverQuota):
            update(self.admin, source, parent_node=self.other_root.name)
        self.assertEqual(frappe.db.get_value("Drive Node", source, "parent_node"), self.root.name)
        self.assertEqual(frappe.db.get_value("Drive Root", self.root.name, "used_bytes"), source_before)
        self.assertEqual(frappe.db.get_value("Drive Root", self.other_root.name, "used_bytes"), 0)
        self.assertEqual(
            frappe.db.count("Drive Activity", {"node": source, "action": "move"}), activities_before
        )

    def test_root_guards_refuse_ordinary_lifecycle_but_allow_rename(self):
        renamed = update(self.admin, self.root.name, title="Renamed root")
        self.assertEqual(renamed.title, "Renamed root")
        with self.assertRaises(DriveForbidden):
            update(self.admin, self.root.name, parent_node=self.other_root.name)
        with self.assertRaises(DriveForbidden):
            update(self.admin, self.root.name, state="Trashed")
        with self.assertRaises(DriveForbidden):
            copy(self.admin, self.root.name, self.other_root.name)
        with self.assertRaises(DriveForbidden):
            purge(self.admin, self.root.name)

    def test_move_keeps_direct_edit_grant_without_duplicate(self):
        skip_if_shared_root_exists(self)
        shared = create_root(kind="Shared", title="Shared lifecycle")
        self.root_ids += (shared.name,)
        source = create_folder(self.admin, shared.name, "Source")
        destination = create_folder(self.admin, shared.name, "Destination")
        frappe.get_doc({"doctype": "Drive Grant", "node": source, "principal": USER, "role": EDIT}).insert(
            ignore_permissions=True
        )
        user = Principals(USER, (USER, "$GENERAL"), ("$PUBLIC",))

        update(user, source, parent_node=destination)

        self.assertEqual(frappe.db.count("Drive Grant", {"node": source, "principal": USER}), 1)
        self.assertEqual(
            frappe.db.get_value("Drive Grant", {"node": source, "principal": USER}, "role"), EDIT
        )

    def test_moving_into_another_drive_leaves_the_mover_the_access_that_drive_gives(self):
        source = create_folder(self.admin, self.root.name, "Source")
        destination = create_folder(self.admin, self.other_root.name, "Destination")
        grant(self.other_root.name, USER, UPLOAD, self.admin)
        user = principals_for(USER)

        update(user, source, parent_node=destination)

        moved = frappe.db.get_value("Drive Node", source, "*", as_dict=True)
        self.assertEqual(effective_role(moved, user), UPLOAD)
        self.assertEqual(effective_role(moved, principals_for(OTHER)), MANAGE)
        self.assertFalse(frappe.db.exists("Drive Grant", {"node": source}))

    def test_a_move_preview_names_whose_access_changes(self):
        from suite.drive.http import routes

        plans = create_folder(self.admin, self.root.name, "Plans")
        document = create_folder(self.admin, plans, "Roadmap")
        team = create_folder(self.admin, self.other_root.name, "Team")
        for node, principal, role in (
            (document, OTHER, READ),
            (plans, "$PUBLIC", READ),
            (self.other_root.name, USER, UPLOAD),
            (self.other_root.name, "$GENERAL", COMMENT),
            (team, "$LINK", COMMENT),
        ):
            grant(node, principal, role, self.admin)

        frappe.set_user(USER)
        preview = routes.node_move_preview(node=document, parent_node=team)
        nowhere_new = routes.node_move_preview(
            node=document, parent_node=create_folder(self.admin, plans, "Next")
        )

        self.assertEqual(
            preview["gains"],
            [
                {"principal": "$GENERAL", "role_before": READ, "role_after": COMMENT},
                {"principal": "$LINK", "role_before": READ, "role_after": COMMENT},
            ],
        )
        self.assertEqual(
            preview["losses"], [{"principal": "$PUBLIC", "role_before": READ, "role_after": NONE}]
        )
        self.assertEqual(preview["new_owner"]["id"], OTHER)
        self.assertEqual(
            preview["mover"], {"role_before": MANAGE, "role_after": UPLOAD, "gains": False, "loses": True}
        )
        self.assertEqual((nowhere_new["gains"], nowhere_new["losses"]), ([], []))
        self.assertIsNone(nowhere_new["new_owner"])

    def test_a_move_preview_is_refused_to_a_caller_who_cannot_upload_there(self):
        from suite.drive.http import routes

        document = create_folder(self.admin, self.root.name, "Roadmap")
        frappe.set_user(USER)
        with self.assertRaises(DriveNotFound):
            routes.node_move_preview(node=document, parent_node=self.other_root.name)

    def test_move_and_descendant_create_serialize_without_tree_drift(self):
        source = create_folder(self.admin, self.root.name, "Source")
        descendant = create_folder(self.admin, source, "Descendant")
        destination = create_folder(self.admin, self.other_root.name, "Destination")
        frappe.db.commit()
        site = frappe.local.site
        barrier = Barrier(2)

        def move_tree():
            frappe.init(site, force=True)
            frappe.connect()
            frappe.set_user("Administrator")
            try:
                barrier.wait(timeout=10)
                if frappe.db.db_type == "sqlite":
                    set_request(method="POST")
                    frappe.db.commit()
                update(self.admin, source, parent_node=destination)
                frappe.local.request = None
                frappe.db.commit()
            finally:
                frappe.destroy()

        def create_child():
            frappe.init(site, force=True)
            frappe.connect()
            frappe.set_user("Administrator")
            try:
                barrier.wait(timeout=10)
                if frappe.db.db_type == "sqlite":
                    set_request(method="POST")
                    frappe.db.commit()
                try:
                    child = create_folder(self.admin, descendant, "Concurrent child")
                except DriveConflict as error:
                    self.assertEqual(str(error), frappe._("The Drive tree changed; retry the operation"))
                    frappe.db.rollback()
                    child = create_folder(self.admin, descendant, "Concurrent child")
                frappe.local.request = None
                frappe.db.commit()
                return child
            finally:
                frappe.destroy()

        with ThreadPoolExecutor(max_workers=2) as pool:
            moved = pool.submit(move_tree)
            created = pool.submit(create_child)
            moved.result(timeout=30)
            child = created.result(timeout=30)

        frappe.db.rollback()
        child_row = frappe.db.get_value("Drive Node", child, ["root", "path"], as_dict=True)
        self.assertEqual(child_row.root, self.other_root.name)
        self.assertIn(f"/{destination}/{source}/{descendant}/", child_row.path)

    @skipIf(frappe.conf.db_type == "sqlite", "Requires overlapping row locks")
    def test_move_and_descendant_create_do_not_reverse_node_lock_order(self):
        source = create_folder(self.admin, self.root.name, "Source")
        descendant = create_folder(self.admin, source, "Descendant")
        destination = create_folder(self.admin, self.other_root.name, "Destination")
        frappe.db.commit()
        site = frappe.local.site
        operation = local()
        create_parent_locked = Event()
        allow_create_ancestry = Event()
        original_node = node_workflows._node
        original_subtree = node_workflows._subtree

        def coordinated_node(node_id, *, for_update=False):
            row = original_node(node_id, for_update=for_update)
            if for_update and node_id == descendant and getattr(operation, "name", None) == "create":
                create_parent_locked.set()
                allow_create_ancestry.wait(timeout=1)
            return row

        def coordinated_subtree(node):
            if node.get("name") == source and getattr(operation, "name", None) == "move":
                create_parent_locked.wait(timeout=1)
                allow_create_ancestry.set()
            return original_subtree(node)

        def move_tree():
            frappe.init(site, force=True)
            frappe.connect()
            frappe.set_user("Administrator")
            operation.name = "move"
            try:
                update(self.admin, source, parent_node=destination)
                frappe.db.commit()
            finally:
                frappe.destroy()

        def create_child():
            frappe.init(site, force=True)
            frappe.connect()
            frappe.set_user("Administrator")
            operation.name = "create"
            try:
                child = create_folder(self.admin, descendant, "Concurrent child")
                frappe.db.commit()
                return child
            finally:
                frappe.destroy()

        with (
            patch.object(node_workflows, "_node", side_effect=coordinated_node),
            patch.object(node_workflows, "_subtree", side_effect=coordinated_subtree),
            ThreadPoolExecutor(max_workers=2) as pool,
        ):
            created = pool.submit(create_child)
            self.assertTrue(
                create_parent_locked.wait(timeout=10), "descendant create did not lock its parent"
            )
            moved = pool.submit(move_tree)
            moved.result(timeout=30)
            child = created.result(timeout=30)

        frappe.db.rollback()
        child_row = frappe.db.get_value("Drive Node", child, ["root", "path"], as_dict=True)
        self.assertEqual(child_row.root, self.other_root.name)
        self.assertIn(f"/{destination}/{source}/{descendant}/", child_row.path)

    @skipIf(frappe.conf.db_type == "sqlite", "Requires overlapping row locks")
    def test_move_and_destination_create_do_not_reverse_node_lock_order(self):
        source = create_folder(self.admin, self.root.name, "Source")
        destination_ancestor = create_folder(self.admin, self.other_root.name, "Destination ancestor")
        destination = create_folder(self.admin, destination_ancestor, "Destination")
        frappe.db.commit()
        site = frappe.local.site
        operation = local()
        create_ancestor_locked = Event()
        move_destination_locked = Event()
        original_node = node_workflows._node

        def coordinated_node(node_id, *, for_update=False):
            row = original_node(node_id, for_update=for_update)
            if not for_update:
                return row
            if node_id == destination_ancestor and getattr(operation, "name", None) == "create":
                create_ancestor_locked.set()
                move_destination_locked.wait(timeout=1)
            elif node_id == destination and getattr(operation, "name", None) == "move":
                move_destination_locked.set()
                if not create_ancestor_locked.wait(timeout=10):
                    raise AssertionError("destination create did not reach its ancestor lock")
            return row

        def move_tree():
            frappe.init(site, force=True)
            frappe.connect()
            frappe.set_user("Administrator")
            operation.name = "move"
            try:
                update(self.admin, source, parent_node=destination)
                frappe.db.commit()
            finally:
                frappe.destroy()

        def create_child():
            frappe.init(site, force=True)
            frappe.connect()
            frappe.set_user("Administrator")
            operation.name = "create"
            try:
                child = create_folder(self.admin, destination, "Concurrent child")
                frappe.db.commit()
                return child
            finally:
                frappe.destroy()

        with (
            patch.object(node_workflows, "_node", side_effect=coordinated_node),
            ThreadPoolExecutor(max_workers=2) as pool,
        ):
            created = pool.submit(create_child)
            self.assertTrue(
                create_ancestor_locked.wait(timeout=10), "destination create did not lock its ancestor"
            )
            moved = pool.submit(move_tree)
            moved.result(timeout=30)
            child = created.result(timeout=30)

        frappe.db.rollback()
        self.assertEqual(frappe.db.get_value("Drive Node", source, "parent_node"), destination)
        child_row = frappe.db.get_value("Drive Node", child, ["root", "path"], as_dict=True)
        self.assertEqual(child_row.root, self.other_root.name)
        self.assertIn(f"/{destination_ancestor}/{destination}/", child_row.path)

    def test_cross_root_move_transfers_head_and_version_charge_once(self):
        source = create_folder(self.admin, self.root.name, "Source")
        file_node = self._file(source, content=b"12345")
        blob = frappe.db.get_value("Drive Node", file_node, "blob")
        frappe.get_doc(
            {
                "doctype": "Drive Node Version",
                "node": file_node,
                "seq": 1,
                "kind": "auto",
                "actor": "Administrator",
                "size": 5,
                "blob": blob,
            }
        ).insert(ignore_permissions=True)
        frappe.db.set_value("Drive Root", self.root.name, "used_bytes", 10)

        update(self.admin, source, parent_node=self.other_root.name)

        self.assertEqual(frappe.db.get_value("Drive Root", self.root.name, "used_bytes"), 0)
        self.assertEqual(frappe.db.get_value("Drive Root", self.other_root.name, "used_bytes"), 10)
        rows = frappe.get_all("Drive Node", filters={"name": ["in", (source, file_node)]}, fields=["root"])
        self.assertEqual({row.root for row in rows}, {self.other_root.name})

    @skipIf(frappe.conf.db_type == "sqlite", "Requires a REPEATABLE READ snapshot")
    def test_cross_root_move_transfers_bytes_written_after_its_snapshot(self):
        """Issue #1025: a file committed into the subtree while the move waits moves its charge too."""
        source = create_folder(self.admin, self.root.name, "Source")
        destination = create_folder(self.admin, self.other_root.name, "Destination")

        def used(root):
            return frappe.db.get_value("Drive Root", root, "used_bytes")

        source_before, destination_before = used(self.root.name), used(self.other_root.name)
        frappe.db.commit()
        site = frappe.local.site
        operation = local()
        move_read_source = Event()
        file_committed = Event()
        original_node = node_workflows._node

        def coordinated_node(node_id, *, for_update=False):
            row = original_node(node_id, for_update=for_update)
            if (
                node_id == source
                and not for_update
                and getattr(operation, "name", None) == "move"
                and not move_read_source.is_set()
            ):
                move_read_source.set()
                if not file_committed.wait(timeout=10):
                    raise AssertionError("the concurrent file write did not commit")
            return row

        def move_tree():
            frappe.init(site, force=True)
            frappe.connect()
            frappe.set_user("Administrator")
            operation.name = "move"
            try:
                update(self.admin, source, parent_node=destination)
                frappe.db.commit()
            finally:
                frappe.destroy()

        def write_file():
            frappe.init(site, force=True)
            frappe.connect()
            frappe.set_user("Administrator")
            operation.name = "write"
            try:
                if not move_read_source.wait(timeout=10):
                    raise AssertionError("the move did not read its source")
                node = self._file(source, content=b"12345")
                frappe.db.commit()
                return node
            finally:
                file_committed.set()
                frappe.destroy()

        with (
            patch.object(node_workflows, "_node", side_effect=coordinated_node),
            ThreadPoolExecutor(max_workers=2) as pool,
        ):
            moved = pool.submit(move_tree)
            written = pool.submit(write_file)
            file_node = written.result(timeout=30)
            moved.result(timeout=30)

        frappe.db.rollback()
        self.assertEqual(frappe.db.get_value("Drive Node", file_node, "root"), self.other_root.name)
        self.assertEqual(used(self.root.name), source_before)
        self.assertEqual(used(self.other_root.name), destination_before + 5)

    def test_a_copy_charges_the_destination_for_the_head_only_not_the_source_versions(self):
        source = create_folder(self.admin, self.root.name, "Source")
        file_node = self._file(source, content=b"12345")
        frappe.get_doc(
            {
                "doctype": "Drive Node Version",
                "node": file_node,
                "seq": 1,
                "kind": "auto",
                "actor": "Administrator",
                "size": 5,
                "blob": frappe.db.get_value("Drive Node", file_node, "blob"),
            }
        ).insert(ignore_permissions=True)
        frappe.db.set_value("Drive Root", self.root.name, "used_bytes", 10)

        copy(self.admin, source, self.other_root.name)

        self.assertEqual(frappe.db.get_value("Drive Root", self.other_root.name, "used_bytes"), 5)
        self.assertEqual(frappe.db.get_value("Drive Root", self.root.name, "used_bytes"), 10)

    def test_nested_trash_restore_preserves_earlier_independent_stamp(self):
        outer = create_folder(self.admin, self.root.name, "Outer")
        inner = create_folder(self.admin, outer, "Inner")
        inner_leaf = create_folder(self.admin, inner, "Inner leaf")
        outer_leaf = create_folder(self.admin, outer, "Outer leaf")
        update(self.admin, inner, state="Trashed")
        inner_stamp = frappe.db.get_value("Drive Node", inner, "trashed_at")
        update(self.admin, outer, state="Trashed")

        update(self.admin, outer, state="Active")

        self.assertEqual(frappe.db.get_value("Drive Node", outer, "state"), "Active")
        self.assertEqual(frappe.db.get_value("Drive Node", outer_leaf, "state"), "Active")
        inner_row = frappe.db.get_value(
            "Drive Node", inner, ["state", "trash_root", "trashed_at"], as_dict=True
        )
        self.assertEqual(
            (inner_row.state, inner_row.trash_root, inner_row.trashed_at), ("Trashed", inner, inner_stamp)
        )
        self.assertEqual(frappe.db.get_value("Drive Node", inner_leaf, "state"), "Trashed")

    def test_a_folder_listing_costs_the_same_queries_for_one_row_or_many_owners(self):
        from suite.drive.http import routes

        third = "drive-lifecycle-third@example.com"
        ensure_rootless_user(third)
        owners = [Principals(user, (user,), ("$PUBLIC",)) for user in (USER, OTHER, third)]
        single = create_folder(owners[0], self.root.name, "One row")
        create_folder(owners[0], single, "Only child")
        many = create_folder(owners[0], self.root.name, "Many owners")
        grant(many, OTHER, EDIT, self.admin)
        grant(many, third, EDIT, self.admin)
        for index, owner in enumerate([*owners, owners[1]]):
            create_folder(owner, many, f"Child {index}")

        def queries(folder: str) -> tuple[int, set[str]]:
            database = frappe.db.__class__
            with patch.object(database, "sql", autospec=True, side_effect=database.sql) as spy:
                rows = routes.node_children(node=folder, expand="access")["rows"]
            return spy.call_count, {row["owner"]["id"] for row in rows}

        frappe.set_user(USER)
        queries(single)
        single_count, single_owners = queries(single)
        many_count, many_owners = queries(many)

        self.assertEqual((single_owners, many_owners), ({USER}, {USER, OTHER, third}))
        self.assertEqual(many_count, single_count)

    def test_a_trashed_folder_opens_read_only_on_what_was_trashed_with_it(self):
        from suite.drive.http import routes

        user = Principals(USER, (USER,), ("$PUBLIC",))
        outer = create_folder(user, self.root.name, "Outer")
        sub = create_folder(user, outer, "Sub")
        create_folder(user, sub, "Leaf")
        earlier = create_folder(user, outer, "Trashed earlier")
        update(user, earlier, state="Trashed")
        update(user, outer, state="Trashed")

        def listed(folder):
            return {row["title"]: row["trash_root"] for row in routes.node_children(node=folder)["rows"]}

        frappe.set_user(USER)
        self.assertEqual(routes.node_get(node=outer)["trash_root"], outer)
        self.assertEqual(listed(outer), {"Sub": outer})
        self.assertEqual(listed(sub), {"Leaf": outer})
        self.assertEqual(node_workflows.readable_child_counts(user, [outer, sub]), {outer: 1, sub: 1})

        with self.assertRaises(DriveConflict):
            update(user, sub, state="Active")
        update(user, outer, state="Active")
        self.assertEqual(listed(outer), {"Sub": None})
        self.assertEqual(listed(sub), {"Leaf": None})
        self.assertEqual(routes.node_get(node=earlier)["trash_root"], earlier)

    def test_only_a_trash_root_is_deleted_forever(self):
        outer = create_folder(self.admin, self.root.name, "Outer")
        sub = create_folder(self.admin, outer, "Sub")
        with self.assertRaises(DriveConflict):
            purge(self.admin, outer)

        update(self.admin, outer, state="Trashed")
        with self.assertRaises(DriveConflict):
            purge(self.admin, sub)
        self.assertTrue(frappe.db.exists("Drive Node", sub))

        self.assertEqual(purge(self.admin, outer), 2)
        self.assertFalse(frappe.db.exists("Drive Node", sub))

    def test_original_trasher_with_direct_edit_restores_in_place_without_parent_upload(self):
        skip_if_shared_root_exists(self)
        shared = create_root(kind="Shared", title="Shared lifecycle")
        self.root_ids += (shared.name,)
        child = create_folder(self.admin, shared.name, "Child")
        frappe.get_doc({"doctype": "Drive Grant", "node": child, "principal": USER, "role": EDIT}).insert(
            ignore_permissions=True
        )
        user = Principals(USER, (USER,), ("$PUBLIC",))
        parent_row = frappe.db.get_value("Drive Node", shared.name, "*", as_dict=True)
        self.assertLess(effective_role(parent_row, user), UPLOAD)

        update(user, child, state="Trashed")
        restored = update(user, child, state="Active")

        self.assertEqual((restored.parent_node, restored.state), (shared.name, "Active"))
        self.assertEqual(
            frappe.db.count("Drive Activity", {"node": child, "action": "restore", "actor": USER}), 1
        )

    def test_missing_restore_destination_changes_nothing_then_selected_restore_reparents_and_dedupes(self):
        parent = create_folder(self.admin, self.root.name, "Parent")
        child = create_folder(self.admin, parent, "Report.txt")
        descendant = create_folder(self.admin, child, "Descendant")
        destination = create_folder(self.admin, self.root.name, "Destination")
        create_folder(self.admin, destination, "REPORT.TXT")
        create_folder(self.admin, destination, "report (2).TXT")
        update(self.admin, child, state="Trashed")
        update(self.admin, parent, state="Trashed")
        before = frappe.db.get_value(
            "Drive Node",
            child,
            ["parent_node", "path", "title", "state", "trash_root", "trashed_at"],
            as_dict=True,
        )
        activity_count = frappe.db.count("Drive Activity", {"node": child})

        with self.assertRaises(DriveRestoreDestinationRequired):
            update(self.admin, child, state="Active")
        self.assertTrue(issubclass(DriveRestoreDestinationRequired, DriveConflict))
        self.assertEqual(DriveRestoreDestinationRequired.http_status_code, 409)
        self.assertEqual(
            frappe.db.get_value(
                "Drive Node",
                child,
                ["parent_node", "path", "title", "state", "trash_root", "trashed_at"],
                as_dict=True,
            ),
            before,
        )
        self.assertEqual(frappe.db.count("Drive Activity", {"node": child}), activity_count)

        restored = update(self.admin, child, parent_node=destination, state="Active")
        self.assertEqual(
            (restored.parent_node, restored.title, restored.state), (destination, "Report (3).txt", "Active")
        )
        self.assertIn(f"/{destination}/{child}/", frappe.db.get_value("Drive Node", descendant, "path"))
        self.assertEqual(frappe.db.get_value("Drive Node", parent, "state"), "Trashed")

    def test_restoring_in_place_beside_a_newer_namesake_gives_the_restored_node_a_free_title(self):
        folder = create_folder(self.admin, self.root.name, "Folder")
        old = create_folder(self.admin, folder, "Plan")
        update(self.admin, old, state="Trashed")
        newer = create_folder(self.admin, folder, "Plan")

        restored = update(self.admin, old, state="Active")

        self.assertEqual(
            (restored.parent_node, restored.title, restored.state), (folder, "Plan (2)", "Active")
        )
        self.assertEqual(frappe.db.get_value("Drive Node", newer, ["title", "state"]), ("Plan", "Active"))

    def test_restore_rejects_cross_root_destination_and_move_cannot_bypass_restore(self):
        parent = create_folder(self.admin, self.root.name, "Parent")
        child = create_folder(self.admin, parent, "Child")
        update(self.admin, child, state="Trashed")
        update(self.admin, parent, state="Trashed")
        snapshot = frappe.db.get_value("Drive Node", child, ["parent_node", "path", "state"], as_dict=True)
        with self.assertRaises(DriveConflict):
            update(self.admin, child, parent_node=self.other_root.name, state="Active")
        with self.assertRaises(DriveForbidden):
            update(self.admin, child, parent_node=self.root.name)
        self.assertEqual(
            frappe.db.get_value("Drive Node", child, ["parent_node", "path", "state"], as_dict=True), snapshot
        )

    def test_a_refused_restore_keeps_the_title_from_a_link_that_only_reads(self):
        file = self._file(self.root.name, "Payroll.txt")
        edit_link = grant(file, "$LINK", EDIT, self.admin)["principal"]
        read_link = grant(file, "$LINK", READ, self.admin)["principal"]
        editor = Principals("Guest", (), ("$PUBLIC", edit_link))
        reader = Principals("Guest", (), ("$PUBLIC", read_link))
        update(editor, file, state="Trashed")

        with self.assertRaises((DriveForbidden, DriveNotFound)) as refused:
            update(reader, file, state="Active")

        self.assertNotIn("Payroll", str(refused.exception))

    def test_restore_by_another_edit_actor_requires_manage(self):
        skip_if_shared_root_exists(self)
        shared = create_root(kind="Shared", title="Shared lifecycle")
        self.root_ids += (shared.name,)
        child = create_folder(self.admin, shared.name, "Child")
        for user in (USER, OTHER):
            frappe.get_doc({"doctype": "Drive Grant", "node": child, "principal": user, "role": EDIT}).insert(
                ignore_permissions=True
            )
        other = Principals(OTHER, (OTHER, "$GENERAL"), ("$PUBLIC",))
        user = Principals(USER, (USER, "$GENERAL"), ("$PUBLIC",))
        update(other, child, state="Trashed")
        with self.assertRaises(DriveForbidden):
            update(user, child, state="Active")
        self.assertEqual(frappe.db.get_value("Drive Node", child, "state"), "Trashed")

    def test_copy_skips_denied_subtree_and_copies_no_source_grants_or_versions(self):
        skip_if_shared_root_exists(self)
        shared = create_root(kind="Shared", title="Shared lifecycle")
        self.root_ids += (shared.name,)
        source = create_folder(self.admin, shared.name, "Source")
        visible = create_folder(self.admin, source, "Visible")
        denied = create_folder(self.admin, source, "Denied")
        create_folder(self.admin, denied, "Denied child")
        frappe.get_doc({"doctype": "Drive Grant", "node": denied, "principal": USER, "role": 0}).insert(
            ignore_permissions=True
        )
        user = Principals(USER, (USER, "$GENERAL"), ("$PUBLIC",))

        copied = copy(user, source, shared.name)

        copied_rows = frappe.get_all("Drive Node", filters={"path": ["like", f"%/{copied}/%"]}, pluck="title")
        self.assertIn("Visible", copied_rows)
        self.assertNotIn("Denied", copied_rows)
        self.assertFalse(
            frappe.db.exists("Drive Grant", {"node": copied, "principal": ["in", ("Administrator",)]})
        )
        self.assertTrue(frappe.db.exists("Drive Grant", {"node": copied, "principal": USER, "role": EDIT}))
        self.assertEqual(frappe.db.count("Drive Node Version", {"node": copied}), 0)
        self.assertTrue(visible)

    def test_copy_shares_file_blob_and_rolls_back_destination_quota_refusal(self):
        source = create_folder(self.admin, self.root.name, "Source")
        source_file = self._file(source, "data.bin", b"12345")
        create_link(self.admin, source, "Link", url="https://example.test")
        source_blob = frappe.db.get_value("Drive Node", source_file, "blob")
        frappe.db.set_value("Drive Root", self.other_root.name, "quota_bytes", 4)
        before_nodes = frappe.db.count("Drive Node", {"root": self.other_root.name})
        with self.assertRaises(DriveOverQuota):
            copy(self.admin, source, self.other_root.name)
        self.assertEqual(frappe.db.count("Drive Node", {"root": self.other_root.name}), before_nodes)
        self.assertEqual(frappe.db.get_value("Drive Root", self.other_root.name, "used_bytes"), 0)

        frappe.db.set_value("Drive Root", self.other_root.name, "quota_bytes", 5)
        copied = copy(self.admin, source, self.other_root.name)
        copied_file = frappe.db.get_value(
            "Drive Node", {"parent_node": copied, "title": "data.bin"}, ["blob", "owner"], as_dict=True
        )
        copied_link = frappe.db.get_value(
            "Drive Node", {"parent_node": copied, "title": "Link"}, ["url", "owner"], as_dict=True
        )
        self.assertEqual((copied_file.blob, copied_file.owner), (source_blob, "Administrator"))
        self.assertEqual((copied_link.url, copied_link.owner), ("https://example.test", "Administrator"))
        self.assertEqual(frappe.db.get_value("Drive Root", self.other_root.name, "used_bytes"), 5)

    def test_copy_preflights_document_and_media_boundaries_without_mutation(self):
        source = create_folder(self.admin, self.root.name, "Source")
        document = self._raw_document(source)
        media = self._file(document, "media.bin")
        hidden_folder = self._raw_folder(document, "Hidden media folder")
        ordinary = create_folder(self.admin, self.root.name, "Ordinary")
        before_nodes = frappe.db.count("Drive Node", {"root": self.root.name})
        before_usage = frappe.db.get_value("Drive Root", self.root.name, "used_bytes")
        with self.assertRaises(DriveConflict):
            copy(self.admin, source, self.root.name)
        with self.assertRaises(DriveConflict):
            update(self.admin, media, parent_node=self.root.name)
        with self.assertRaises(DriveConflict):
            update(self.admin, ordinary, parent_node=hidden_folder)
        self.assertEqual(frappe.db.count("Drive Node", {"root": self.root.name}), before_nodes)
        self.assertEqual(frappe.db.get_value("Drive Root", self.root.name, "used_bytes"), before_usage)

    def test_purge_removes_references_releases_quota_and_leaves_blob(self):
        folder = create_folder(self.admin, self.root.name, "Purge")
        file_node = self._file(folder, content=b"charged")
        blob = frappe.db.get_value("Drive Node", file_node, "blob")
        size = frappe.db.get_value("Drive Node", file_node, "size")
        frappe.get_doc(
            {
                "doctype": "Drive Node Version",
                "node": file_node,
                "seq": 1,
                "kind": "auto",
                "actor": "Administrator",
                "size": size,
                "blob": blob,
            }
        ).insert(ignore_permissions=True)
        frappe.db.set_value("Drive Root", self.root.name, "used_bytes", size * 2)
        update(self.admin, folder, state="Trashed")
        self.assertEqual(purge(self.admin, folder), 2)
        self.assertFalse(frappe.db.exists("Drive Node", folder))
        self.assertFalse(frappe.db.exists("Drive Node", file_node))
        self.assertFalse(frappe.db.exists("Drive Grant", {"node": ["in", (folder, file_node)]}))
        self.assertEqual(frappe.db.get_value("Drive Root", self.root.name, "used_bytes"), 0)
        self.assertTrue(frappe.db.exists("File Blob", blob))
        self.assertEqual(size, len(b"charged"))

    def test_empty_trash_purges_every_trashed_tree_in_one_root_only(self):
        outer = create_folder(self.admin, self.root.name, "Outer")
        inner = create_folder(self.admin, outer, "Inner")
        inner_file = self._file(inner, "inner.bin", b"inner bytes")
        loose = self._file(self.root.name, "loose.bin", b"loose")
        kept = self._file(self.root.name, "kept.bin", b"kept bytes")
        elsewhere = create_folder(self.admin, self.other_root.name, "Elsewhere")
        update(self.admin, inner, state="Trashed")
        frappe.db.set_value("Drive Node", inner, "trashed_at", "2026-01-01 00:00:00", update_modified=False)
        frappe.db.set_value(
            "Drive Node", inner_file, "trashed_at", "2026-01-01 00:00:00", update_modified=False
        )
        update(self.admin, outer, state="Trashed")
        update(self.admin, loose, state="Trashed")
        update(self.admin, elsewhere, state="Trashed")
        owner = Principals(USER, (USER,), ("$PUBLIC",))

        self.assertEqual(empty_trash(owner, self.root.name), 4)

        for gone in (outer, inner, inner_file, loose):
            self.assertFalse(frappe.db.exists("Drive Node", gone))
        self.assertEqual(frappe.db.get_value("Drive Node", kept, "state"), "Active")
        self.assertEqual(frappe.db.get_value("Drive Node", elsewhere, "state"), "Trashed")
        self.assertEqual(frappe.db.get_value("Drive Root", self.root.name, "used_bytes"), len(b"kept bytes"))
        self.assertEqual(empty_trash(owner, self.root.name), 0)

    def test_empty_trash_needs_manage_on_the_root(self):
        doomed = create_folder(self.admin, self.root.name, "Doomed")
        update(self.admin, doomed, state="Trashed")
        stranger = Principals(OTHER, (OTHER,), ("$PUBLIC",))
        with self.assertRaises(DriveNotFound):
            empty_trash(stranger, self.root.name)
        grant(self.root.name, OTHER, EDIT, self.admin)
        with self.assertRaises(DriveForbidden):
            empty_trash(stranger, self.root.name)
        with self.assertRaises(DriveConflict):
            empty_trash(self.admin, doomed)
        self.assertEqual(frappe.db.get_value("Drive Node", doomed, "state"), "Trashed")

    def test_malformed_subtree_and_callback_failure_roll_back_without_drift(self):
        folder = create_folder(self.admin, self.root.name, "Malformed")
        child = create_folder(self.admin, folder, "Escaped")
        frappe.db.set_value("Drive Node", child, "path", "/escaped/", update_modified=False)
        with self.assertRaises(DriveConflict):
            update(self.admin, folder, state="Trashed")
        self.assertEqual(frappe.db.get_value("Drive Node", folder, "state"), "Active")
        self.assertEqual(frappe.db.get_value("Drive Node", child, "state"), "Active")

        frappe.db.set_value("Drive Node", child, "path", f"/{folder}/", update_modified=False)
        document = self._raw_document(folder)
        update(self.admin, folder, state="Trashed")
        before_nodes = frappe.db.count("Drive Node", {"root": self.root.name})
        before_activity = frappe.db.count("Drive Activity", {"node": folder})

        def fail_callback(_name):
            raise RuntimeError("boom")

        with (
            patch(
                "suite.drive._core.nodes._content_purge_callbacks",
                return_value=[(fail_callback, "fake-content")],
            ),
            self.assertRaises(RuntimeError),
        ):
            purge(self.admin, folder)
        self.assertTrue(frappe.db.exists("Drive Node", document))
        self.assertEqual(frappe.db.count("Drive Node", {"root": self.root.name}), before_nodes)
        self.assertEqual(frappe.db.count("Drive Activity", {"node": folder}), before_activity)

    def test_doctype_rejects_invalid_template_kind_and_incomplete_trash_stamp(self):
        empty_file = frappe.get_doc(
            {
                "doctype": "Drive Node",
                "title": "Missing bytes",
                "parent_node": self.root.name,
                "root": self.root.name,
                "path": "",
                "kind": "file",
                "size": 0,
                "state": "Active",
            }
        ).insert(ignore_permissions=True)
        self.assertFalse(empty_file.blob)
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc(
                {
                    "doctype": "Drive Node",
                    "title": "Partial bytes",
                    "parent_node": self.root.name,
                    "root": self.root.name,
                    "path": "",
                    "kind": "file",
                    "size": 1,
                    "state": "Active",
                }
            ).insert(ignore_permissions=True)
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc(
                {
                    "doctype": "Drive Node",
                    "title": "Bad template",
                    "parent_node": self.root.name,
                    "root": self.root.name,
                    "path": "",
                    "kind": "folder",
                    "is_template": 1,
                    "state": "Active",
                }
            ).insert(ignore_permissions=True)
        with self.assertRaises(frappe.ValidationError):
            frappe.get_doc(
                {
                    "doctype": "Drive Node",
                    "title": "Bad trash",
                    "parent_node": self.root.name,
                    "root": self.root.name,
                    "path": "",
                    "kind": "folder",
                    "state": "Trashed",
                    "trashed_at": now_datetime(),
                }
            ).insert(ignore_permissions=True)

    def _raw_document(self, parent: str) -> str:
        parent_row = frappe.db.get_value("Drive Node", parent, ["name", "kind", "root", "path"], as_dict=True)
        root = parent_row.name if parent_row.kind == "root" else parent_row.root
        path = "" if parent_row.kind == "root" else f"{parent_row.path or '/'}{parent_row.name}/"
        doc = frappe.get_doc(
            {
                "doctype": "Drive Node",
                "title": "Document",
                "parent_node": parent,
                "root": root,
                "path": path,
                "kind": "document",
                "content_doctype": "ToDo",
                "content_docname": "fake-content",
                "mime": "frappe/fake",
                "state": "Active",
            }
        ).insert(ignore_permissions=True, ignore_links=True)
        return doc.name

    def _raw_folder(self, parent: str, title: str) -> str:
        parent_row = frappe.db.get_value("Drive Node", parent, ["name", "root", "path"], as_dict=True)
        return (
            frappe.get_doc(
                {
                    "doctype": "Drive Node",
                    "title": title,
                    "parent_node": parent,
                    "root": parent_row.root,
                    "path": f"{parent_row.path or '/'}{parent_row.name}/",
                    "kind": "folder",
                    "state": "Active",
                }
            )
            .insert(ignore_permissions=True)
            .name
        )

    def test_child_counts_leave_out_the_children_the_caller_cannot_read(self):
        other = Principals(OTHER, (OTHER,), ())
        folder = create_folder(self.admin, self.root.name, "Team")
        plain = create_folder(self.admin, folder, "Plain")
        denied = create_folder(self.admin, folder, "Denied")
        elsewhere = create_folder(self.admin, folder, "Elsewhere")
        grant(folder, OTHER, READ, self.admin)
        grant(denied, OTHER, 0, self.admin)
        grant(elsewhere, USER, READ, self.admin)

        counts = node_workflows.readable_child_counts(other, [folder])

        self.assertEqual(counts, {folder: 2})
        self.assertEqual(effective_role(_row(plain), other), READ)
        self.assertEqual(effective_role(_row(denied), other), 0)

    def test_child_counts_answer_every_named_folder_and_ignore_the_trash_and_templates(self):
        other = Principals(OTHER, (OTHER,), ())
        left = create_folder(self.admin, self.root.name, "Left")
        right = create_folder(self.admin, self.root.name, "Right")
        create_folder(self.admin, left, "Kept")
        trashed = create_folder(self.admin, left, "Trashed")
        template = create_folder(self.admin, right, "Template")
        create_folder(self.admin, right, "Only")
        frappe.db.set_value("Drive Node", trashed, "state", "Trashed")
        frappe.db.set_value("Drive Node", template, "is_template", 1)
        grant(left, OTHER, READ, self.admin)
        grant(right, OTHER, READ, self.admin)

        self.assertEqual(
            node_workflows.readable_child_counts(other, [left, right]),
            {left: 1, right: 1},
        )
        self.assertEqual(node_workflows.readable_child_counts(other, []), {})

    def test_the_owner_of_a_missing_node_is_not_found(self):
        with self.assertRaises(DriveNotFound):
            drive.node_owner("drive-node-that-does-not-exist")

    def test_the_title_of_a_missing_node_is_not_found(self):
        with self.assertRaises(DriveNotFound):
            drive.node_title("drive-node-that-does-not-exist")


def _row(node_id: str):
    return frappe.db.get_value("Drive Node", node_id, "*", as_dict=True)


class TestLifecyclePolicy(UnitTestCase):
    def test_optional_reference_without_doctype_metadata_is_ignored(self):
        with (
            patch("suite.drive._core.nodes.frappe.db.exists", return_value=False) as exists,
            patch("suite.drive._core.nodes.frappe.db.table_exists") as table_exists,
            patch("suite.drive._core.nodes.frappe.get_meta") as get_meta,
        ):
            node_workflows._delete_if_field("Drive Node Preview", "node", ("node",))

        exists.assert_called_once_with("DocType", "Drive Node Preview")
        table_exists.assert_not_called()
        get_meta.assert_not_called()

    def test_create_parent_locks_the_tree_then_source_to_descendant_then_refreshes(self):
        snapshot = frappe._dict(name="descendant", root="root", path="/source/", kind="folder")
        refreshed = frappe._dict(name="descendant", root="root", path="/source/", kind="folder")
        order = Mock()
        with (
            patch(
                "suite.drive._core.nodes._node",
                side_effect=[snapshot, frappe._dict(), frappe._dict(), refreshed],
            ) as node,
            patch("suite.drive._core.nodes.lock_trees") as lock_trees,
        ):
            order.attach_mock(node, "node")
            order.attach_mock(lock_trees, "lock_trees")
            self.assertIs(node_workflows._lock_create_parent("descendant"), refreshed)

        self.assertEqual(
            order.mock_calls,
            [
                call.node("descendant"),
                call.lock_trees("root"),
                call.node("source", for_update=True),
                call.node("descendant", for_update=True),
                call.node("descendant", for_update=True),
            ],
        )

    def test_create_parent_refuses_a_changed_snapshot_before_locking_new_ancestry(self):
        snapshot = frappe._dict(name="descendant", root="root", path="/source/", kind="folder")
        refreshed = frappe._dict(
            name="descendant", root="other-root", path="/destination/source/", kind="folder"
        )
        with (
            patch(
                "suite.drive._core.nodes._node",
                side_effect=[snapshot, frappe._dict(), frappe._dict(), refreshed],
            ),
            patch("suite.drive._core.nodes.lock_trees"),
            self.assertRaises(DriveConflict),
        ):
            node_workflows._lock_create_parent("descendant")

    def test_create_parent_refuses_a_path_ancestor_that_no_longer_exists(self):
        snapshot = frappe._dict(name="descendant", root="root", path="/gone/", kind="folder")
        with (
            patch(
                "suite.drive._core.nodes._node",
                side_effect=[snapshot, DriveNotFound("Drive node gone was not found")],
            ),
            patch("suite.drive._core.nodes.lock_trees"),
            self.assertRaises(DriveConflict),
        ):
            node_workflows._lock_create_parent("descendant")

    def test_create_parent_still_reports_a_missing_parent_as_not_found(self):
        with (
            patch(
                "suite.drive._core.nodes._node",
                side_effect=DriveNotFound("Drive node ghost was not found"),
            ),
            self.assertRaises(DriveNotFound),
        ):
            node_workflows._lock_create_parent("ghost")

    def test_stored_position_refuses_a_parent_row_that_no_longer_exists(self):
        orphan = frappe._dict(name="orphan", root="root", path="", parent_node="ghost", kind="folder")
        with (
            patch(
                "suite.drive._core.nodes._node",
                side_effect=DriveNotFound("Drive node ghost was not found"),
            ),
            self.assertRaises(DriveConflict) as refused,
        ):
            node_workflows._validate_stored_position(orphan, for_update=True)
        self.assertIsInstance(refused.exception.__cause__, DriveNotFound)

    def test_purge_root_refuses_a_parent_row_that_no_longer_exists(self):
        orphan = frappe._dict(name="orphan", root="root", path="", parent_node="ghost", kind="folder")
        with (
            patch("suite.drive._core.nodes.root_for_node"),
            patch(
                "suite.drive._core.nodes._node",
                side_effect=DriveNotFound("Drive node ghost was not found"),
            ),
            self.assertRaises(DriveConflict),
        ):
            node_workflows._validate_purge_root(orphan)

    def test_deadlock_cleanup_preserves_the_original_error(self):
        deadlock = frappe.QueryDeadlockError("deadlock")

        def operation():
            try:
                raise deadlock
            except Exception as exc:
                node_workflows._rollback_savepoint("drive_create", exc)
                raise

        with (
            patch(
                "suite.drive._core.nodes.frappe.db.rollback",
                side_effect=[RuntimeError("savepoint no longer exists"), None],
            ) as rollback,
            self.assertRaises(frappe.QueryDeadlockError) as raised,
        ):
            operation()

        self.assertIs(raised.exception, deadlock)
        self.assertEqual(rollback.call_args_list, [call(save_point="drive_create"), call()])

    def test_every_core_savepoint_rolls_back_through_the_deadlock_helper(self):
        """No `_core` module may issue a bare `ROLLBACK TO SAVEPOINT`.

        A deadlock victim's savepoints are already gone when the `except` arm
        runs, so a bare rollback raises "SAVEPOINT does not exist" and hides
        the deadlock the caller has to retry on. `errors.rollback_savepoint` is
        the one place allowed to make that call.
        """
        core = Path(node_workflows.__file__).parent
        offenders = []
        for module in sorted(core.glob("*.py")):
            tree = ast.parse(module.read_text())
            for node in ast.walk(tree):
                if not isinstance(node, ast.Call):
                    continue
                if not any(keyword.arg == "save_point" for keyword in node.keywords):
                    continue
                if module.name == "errors.py":
                    continue
                offenders.append(f"{module.name}:{node.lineno}")
        self.assertEqual(offenders, [])

    def test_every_locking_workflow_reports_the_deadlock_not_the_lost_savepoint(self):
        """Drive the six lock-taking workflows into a deadlock and read the error.

        Each one opens a savepoint and then takes `FOR UPDATE` locks inside it,
        so each one can be the victim. The caller has to see
        `QueryDeadlockError` to know the work is retryable.
        """
        deadlock = frappe.QueryDeadlockError("deadlock")
        principals = Principals(USER, (USER,), ())
        workflows = {
            "trash": lambda: node_workflows._trash(principals, "node"),
            "restore": lambda: node_workflows._restore(principals, "node", parent_node=None),
            "purge": lambda: node_workflows.purge(principals, "node"),
            "expired purge": lambda: node_workflows.purge_expired_trash_root("node", now_datetime()),
            "rename": lambda: node_workflows._rename(principals, "node", "title"),
            "replace": lambda: node_workflows._replace_file(
                principals, "node", blob="blob", size=1, mime="text/plain"
            ),
        }
        for label, workflow in workflows.items():
            with self.subTest(workflow=label):
                with (
                    patch("suite.drive._core.nodes._node", side_effect=deadlock),
                    patch(
                        "suite.drive._core.errors.frappe.db.rollback",
                        side_effect=[RuntimeError("savepoint no longer exists"), None],
                    ) as rollback,
                    patch("suite.drive._core.nodes.frappe.db.savepoint"),
                    self.assertRaises(frappe.QueryDeadlockError) as raised,
                ):
                    workflow()
                self.assertIs(raised.exception, deadlock)
                self.assertEqual(rollback.call_args_list[-1], call())

    def test_subtree_charge_reads_heads_and_versions_by_root_and_path(self):
        source = frappe._dict(name="folder", root="root", path="/ancestor/")
        with patch("suite.drive._core.nodes.frappe.db.sql", side_effect=[[[12]], [[5]]]) as sql:
            self.assertEqual(_subtree_charge(source, for_update=True), 17)

        self.assertEqual(sql.call_count, 2)
        queries = [" ".join(query.split()) for query, _params in (c.args for c in sql.call_args_list)]
        self.assertIn("FROM `tabDrive Node` n", queries[0])
        self.assertIn("FROM `tabDrive Node Version` v", queries[1])
        for query, (_query, params) in zip(queries, (c.args for c in sql.call_args_list), strict=True):
            self.assertIn("WHERE n.root = %(root)s", query)
            self.assertNotIn("IN %(nodes)s", query)
            self.assertTrue(query.endswith("FOR UPDATE"))
            self.assertEqual(params, {"root": "root", "node": "folder", "prefix": "/ancestor/folder/%"})

    def test_guest_restore_privilege_requires_the_same_deciding_link(self):
        node = frappe._dict(name="node", trashed_at=now_datetime())
        activity = frappe._dict(actor="Guest", via_link=LINK_A)
        with (
            patch("suite.drive._core.nodes.frappe.db.get_value", return_value=activity),
            patch(
                "suite.drive._core.nodes.require", side_effect=lambda _node, _need, p: p.open[0]
            ) as require,
        ):
            before_trash = frappe._dict(node, state="Active")
            guest_a = Principals("Guest", (), (LINK_A,))
            self.assertEqual(_require_restore_actor(node, guest_a), LINK_A)
            require.assert_called_once_with(before_trash, 40, guest_a)
            require.reset_mock()
            guest_b = Principals("Guest", (), (LINK_B,))
            _require_restore_actor(node, guest_b)
            self.assertEqual(
                require.call_args_list, [call(before_trash, 40, guest_b), call(node, 50, guest_b)]
            )

    def test_content_callbacks_are_all_validated_before_purge(self):
        called = []
        valid = content_spec(doctype="Doc A", on_purge=called.append)
        rows = [
            frappe._dict(name="a", kind="document", path="", content_doctype="Doc A", content_docname="A"),
            frappe._dict(
                name="b", kind="document", path="/a/", content_doctype="Missing", content_docname="B"
            ),
        ]
        with registered_content(valid), self.assertRaises(DriveConflict):
            _content_purge_callbacks(rows)
        self.assertEqual(called, [])

    def test_purge_orders_notifications_before_activity_callbacks_and_nodes(self):
        events = []
        current = frappe._dict(name="rooted", root="root", kind="folder", path="")
        subtree = [
            current,
            frappe._dict(name="doc", parent_node="rooted", root="root", kind="document", path="/rooted/"),
        ]

        def callback(name):
            events.append(("callback", name))

        def deleted(doctype, field, values, **kwargs):
            events.append(("delete", doctype))

        with (
            patch("suite.drive._core.nodes._subtree", return_value=subtree),
            patch("suite.drive._core.nodes._validate_subtree"),
            patch("suite.drive._core.nodes._subtree_charge", return_value=12),
            patch("suite.drive._core.nodes._content_purge_callbacks", return_value=[(callback, "content")]),
            patch("suite.drive._core.nodes._record_activity"),
            patch("suite.drive._core.nodes.frappe.get_all", return_value=["activity"]),
            patch("suite.drive._core.nodes._delete_if_field", side_effect=deleted),
            patch(
                "suite.drive._core.nodes.frappe.db.delete",
                side_effect=lambda *args: events.append(("nodes", args[0])),
            ),
            patch(
                "suite.drive._core.nodes.release", side_effect=lambda *args: events.append(("release", args))
            ),
        ):
            self.assertEqual(_purge_locked(current, Principals("u", ("u",), ()), via_link=None), 2)

        self.assertLess(
            events.index(("delete", "Drive Notification")), events.index(("delete", "Drive Activity"))
        )
        self.assertLess(events.index(("delete", "Drive Activity")), events.index(("callback", "content")))
        self.assertLess(events.index(("callback", "content")), events.index(("nodes", "Drive Node")))
        self.assertEqual(events[-1], ("release", ("root", 12)))

    @patch("suite.drive.jobs.frappe.log_error")
    @patch("suite.drive.jobs.frappe.db.rollback")
    @patch("suite.drive.jobs.frappe.db.commit")
    @patch("suite.drive.jobs.purge_expired_trash_root", side_effect=[2, RuntimeError("boom"), 0])
    @patch("suite.drive.jobs.frappe.db.sql", return_value=["old-a", "old-b", "restored"])
    @patch("suite.drive.jobs.now_datetime", return_value=now_datetime())
    def test_daily_job_processes_each_trash_root_once_and_isolates_failures(
        self, _now, _sql, purge_one, commit, rollback, log_error
    ):
        self.assertEqual(purge_trashed_nodes(), {"roots": 1, "nodes": 2, "failed": 1})
        self.assertEqual(purge_one.call_count, 3)
        self.assertEqual(commit.call_count, 2)
        rollback.assert_called_once_with()
        log_error.assert_called_once()
