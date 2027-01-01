"""Who may move an item, what a move changes, and what a drive's owner always keeps."""

from collections.abc import Callable
from dataclasses import replace
from datetime import timedelta
from io import BytesIO
from unittest.mock import patch

import frappe
from frappe.storage.blob import put_blob
from frappe.tests import IntegrationTestCase
from frappe.utils import now_datetime

from suite.drive._core.access import effective_role, grant, revoke, revoke_below
from suite.drive._core.errors import DriveForbidden
from suite.drive._core.nodes import (
    children,
    create_document,
    create_file,
    create_folder,
    preview_move,
    update,
    views,
)
from suite.drive._core.principals import Principals
from suite.drive._core.roles import COMMENT, EDIT, MANAGE, NONE, READ, UPLOAD
from suite.drive._core.roots import create_root
from suite.drive.framework import principals_for
from suite.drive.tests.fixtures import drop_root, ensure_rootless_user, set_public_links

ALICE = "drive-move-alice@example.com"
BOB = "drive-move-bob@example.com"
CAROL = "drive-move-carol@example.com"
DAN = "drive-move-dan@example.com"


class MoveAccessTestCase(IntegrationTestCase):
    """Alice and Bob each have a drive; Alice shares `team` in hers with Bob at Edit."""

    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        ensure_rootless_user(ALICE, BOB, CAROL, DAN)
        set_public_links(self, True)
        self.today = now_datetime()
        self.admin = principals_for("Administrator")
        self.alice_drive = create_root(kind="Personal", title="Alice", user=ALICE).name
        self.bob_drive = create_root(kind="Personal", title="Bob", user=BOB).name
        self.alice, self.bob, self.carol = principals_for(ALICE), principals_for(BOB), principals_for(CAROL)
        self.team = create_folder(self.alice, self.alice_drive, "Team")
        self.contracts = create_folder(self.alice, self.team, "Contracts")
        self.share(self.team, BOB, EDIT)

    def tearDown(self):
        frappe.db.rollback()
        frappe.set_user("Administrator")
        for user in (ALICE, BOB):
            root = frappe.db.get_value("Drive Root", {"kind": "Personal", "user": user}, "name")
            if root:
                drop_root(root)
        frappe.db.commit()
        super().tearDown()

    def share(self, node: str, principal: str, role: int, *, days: int | None = None) -> str:
        """Set one grant as Drive's own account and answer the principal it names."""
        expires_on = self.today + timedelta(days=days) if days else None
        return grant(node, principal, role, self.admin, expires_on=expires_on)["principal"]

    def expire(self, node: str, principal: str) -> None:
        past = now_datetime() - timedelta(minutes=1)
        frappe.db.set_value("Drive Grant", {"node": node, "principal": principal}, "expires_on", past)

    def group(self, *users: str) -> str:
        name = f"drive-move-{frappe.generate_hash(length=8)}"
        members = [{"user": user} for user in users]
        frappe.get_doc({"doctype": "User Group", "name": name, "user_group_members": members}).insert()
        return f"$GROUP:{name}"

    def shared_drive(self) -> str:
        existing = frappe.db.get_value("Drive Root", {"kind": "Shared", "state": "Active"}, "name")
        return existing or create_root(kind="Shared", title="Shared").name

    def box(self) -> str:
        """Put a folder Bob manages inside `team`."""
        box = create_folder(self.alice, self.team, "Box")
        self.share(box, BOB, MANAGE)
        return box

    def role(self, node: str, principals: Principals) -> int:
        return effective_role(frappe.db.get_value("Drive Node", node, "*", as_dict=True), principals)

    def recorded_shares(self, node: str, principal: str) -> list[tuple[str, int | None, int]]:
        """Answer the action, and the role before and after, of each grant change `node` has for `principal`."""
        rows = frappe.get_all(
            "Drive Activity",
            filters={"node": node, "action": ("like", "share_%")},
            fields=["action", "detail"],
            order_by="creation asc",
        )
        changes = [(row.action, frappe.parse_json(row.detail)) for row in rows]
        return [
            (action, detail["old_role"], detail["new_role"])
            for action, detail in changes
            if detail["principal"] == principal
        ]

    def preview_queries(self, principals: Principals, node: str, destination: str) -> int:
        with patch.object(frappe.db, "sql", wraps=frappe.db.sql) as sql:
            preview_move(principals, node, destination)
        return sql.call_count

    def assert_refused(self, message: str, principals: Principals, node: str, destination: str) -> None:
        """The move and its preview are both refused with `message`, and the item stays."""
        parent = frappe.db.get_value("Drive Node", node, "parent_node")
        for ask in (
            lambda: preview_move(principals, node, destination),
            lambda: update(principals, node, parent_node=destination),
        ):
            with self.assertRaises(DriveForbidden) as refused:
                ask()
            self.assertIn(message, str(refused.exception))
        self.assertEqual(frappe.db.get_value("Drive Node", node, "parent_node"), parent)


def presenting(principals: Principals, *links: str) -> Principals:
    return replace(principals, open=("$PUBLIC", *links))


ANYONE = Principals("Guest", (), ("$PUBLIC",))
OWNER_ONLY = "Only the drive's owner or an admin"
CHANGES_ACCESS = "would change who has access"
CONTAINS_UNMOVABLE = "contains something you can't move"


class TestLeavingADrive(MoveAccessTestCase):
    def test_only_the_owner_or_an_admin_takes_an_item_out_of_a_personal_drive(self):
        link = self.share(self.team, "$LINK", EDIT)
        self.share(self.bob_drive, CAROL, UPLOAD)
        inbox = create_folder(self.bob, self.bob_drive, "Inbox")
        inbox_link = self.share(inbox, "$LINK", EDIT)
        self.share(self.contracts, BOB, MANAGE)
        movers = (
            ("editor", self.bob, self.team, self.bob_drive),
            ("manager", self.bob, self.contracts, self.bob_drive),
            ("signed in by link", presenting(self.carol, link), self.contracts, self.bob_drive),
            ("signed out by two links", presenting(ANYONE, link, inbox_link), self.contracts, inbox),
        )
        for label, mover, node, destination in movers:
            with self.subTest(label):
                self.assert_refused(OWNER_ONLY, mover, node, destination)

        self.share(self.bob_drive, ALICE, UPLOAD)
        update(self.alice, self.contracts, parent_node=self.bob_drive)
        self.assertEqual(self.role(self.contracts, self.bob), MANAGE)
        self.assertEqual(self.role(self.contracts, self.alice), UPLOAD)
        self.assertFalse(frappe.db.exists("Drive Grant", {"node": self.contracts, "principal": ALICE}))
        self.share(self.contracts, ALICE, EDIT)
        self.assert_refused(OWNER_ONLY, self.alice, self.contracts, self.alice_drive)

    def test_leaving_the_shared_drive_takes_manage_on_everything_inside(self):
        project = create_folder(self.admin, self.shared_drive(), "Project")
        plan = create_folder(self.admin, project, "Salaries")
        self.share(project, BOB, EDIT)
        self.assert_refused("full access", self.bob, project, self.bob_drive)

        self.share(project, BOB, MANAGE)
        self.share(plan, BOB, NONE)
        self.assert_refused(CONTAINS_UNMOVABLE, self.bob, project, self.bob_drive)
        update(self.admin, plan, state="Trashed")
        self.assert_refused(CONTAINS_UNMOVABLE, self.bob, project, self.bob_drive)

        update(self.admin, plan, state="Active")
        self.share(plan, BOB, MANAGE)
        update(self.bob, project, parent_node=self.bob_drive)
        self.assertEqual(self.role(project, self.bob), MANAGE)


class TestMovingInsideADrive(MoveAccessTestCase):
    def test_a_move_that_gives_someone_more_access_takes_manage(self):
        box = self.box()
        link = self.share(self.team, "$LINK", EDIT)
        self.share(self.team, CAROL, EDIT)
        for label, mover in (
            ("the mover gains", self.bob),
            ("someone else gains, moved by link", presenting(ANYONE, link)),
            ("someone else gains, moved by an editor", self.carol),
        ):
            with self.subTest(label):
                self.assert_refused(CHANGES_ACCESS, mover, self.contracts, box)

        self.share(self.contracts, BOB, MANAGE)
        update(self.bob, self.contracts, parent_node=box)
        self.assertEqual(self.role(self.contracts, self.alice), MANAGE)

    def test_a_gain_through_a_group_counts(self):
        folder = create_folder(self.alice, self.team, "Leads")
        self.share(folder, self.group(BOB), MANAGE)
        self.assert_refused(CHANGES_ACCESS, principals_for(BOB), self.contracts, folder)

    def test_a_move_that_takes_access_from_someone_else_takes_manage(self):
        inner = create_folder(self.alice, self.team, "Inner")
        self.share(self.contracts, CAROL, READ)
        closed = create_folder(self.alice, self.team, "Closed to Carol")
        self.share(self.team, CAROL, COMMENT)
        self.share(closed, CAROL, NONE)
        self.assert_refused(CHANGES_ACCESS, self.bob, create_folder(self.bob, self.team, "Mine"), closed)

        update(self.bob, self.contracts, parent_node=inner)
        self.assertEqual(self.role(self.contracts, self.bob), EDIT)

    def test_a_mover_may_give_up_their_own_access(self):
        source = create_folder(self.alice, self.alice_drive, "Source")
        destination = create_folder(self.alice, self.alice_drive, "Destination")
        item = create_folder(self.alice, source, "Item")
        self.share(source, BOB, EDIT, days=1)
        self.share(destination, BOB, UPLOAD, days=1)

        preview = preview_move(self.bob, item, destination)
        update(self.bob, item, parent_node=destination)

        self.assertEqual((preview["mover"]["role_before"], preview["mover"]["role_after"]), (EDIT, UPLOAD))
        self.assertTrue(preview["mover"]["loses"])
        self.assertEqual(self.role(item, self.bob), UPLOAD)
        self.expire(destination, BOB)
        self.assertEqual(self.role(item, self.bob), NONE)

    def test_a_mover_keeps_a_lower_role_after_their_access_expires(self):
        source = create_folder(self.alice, self.alice_drive, "Source")
        upload = create_folder(self.alice, self.alice_drive, "Upload")
        edit = create_folder(self.alice, self.alice_drive, "Edit")
        item = create_folder(self.alice, source, "Item")
        self.share(source, BOB, EDIT, days=1)
        self.share(upload, BOB, UPLOAD)
        self.share(edit, BOB, EDIT)

        self.assert_refused(CHANGES_ACCESS, self.bob, item, edit)
        self.share(self.alice_drive, CAROL, NONE)
        self.share(source, "$GENERAL", NONE)
        self.assert_refused(CHANGES_ACCESS, self.bob, item, upload)
        revoke(source, "$GENERAL", self.admin)
        self.assertTrue(preview_move(self.bob, item, upload)["mover"]["loses"])
        update(self.bob, item, parent_node=upload)
        self.expire(source, BOB)
        self.assertEqual(self.role(item, self.bob), UPLOAD)

    def test_a_group_counts_for_the_people_in_it(self):
        source = create_folder(self.alice, self.alice_drive, "Source")
        destination = create_folder(self.alice, self.alice_drive, "Destination")
        item = create_folder(self.alice, source, "Item")
        self.share(destination, BOB, UPLOAD)
        self.share(source, self.group(BOB, CAROL), EDIT)
        self.assert_refused(CHANGES_ACCESS, principals_for(BOB), item, destination)

        self.share(destination, CAROL, EDIT)
        update(principals_for(BOB), item, parent_node=destination)
        self.assertEqual(self.role(item, principals_for(BOB)), UPLOAD)

    def test_a_different_expiry_is_a_different_access(self):
        soon = create_folder(self.alice, self.alice_drive, "Soon")
        later = create_folder(self.alice, self.alice_drive, "Later")
        item = create_folder(self.alice, soon, "Item")
        for folder, days in ((soon, 1), (later, 9)):
            self.share(folder, BOB, EDIT)
            self.share(folder, CAROL, READ, days=days)

        self.assert_refused(CHANGES_ACCESS, self.bob, item, later)
        gains = preview_move(self.alice, item, later)["gains"]
        self.assertEqual(gains, [{"principal": CAROL, "role_before": READ, "role_after": READ}])
        update(self.alice, item, parent_node=later)
        self.assert_refused(CHANGES_ACCESS, self.bob, item, soon)
        self.assertEqual(preview_move(self.alice, item, soon)["losses"][0]["principal"], CAROL)

    def test_an_item_does_not_leave_a_folder_closed_to_the_mover_for_now(self):
        self.share(self.team, BOB, MANAGE)
        closed = create_folder(self.alice, self.team, "Closed")
        item = create_folder(self.alice, closed, "Item")
        self.share(closed, "$GENERAL", NONE, days=2)
        self.share(closed, BOB, EDIT)
        self.assert_refused(CHANGES_ACCESS, self.bob, item, self.team)

    def test_a_block_on_the_public_or_a_link_holds_for_link_visitors(self):
        link = self.share(self.team, "$LINK", READ)
        for index, blocked in enumerate(("$PUBLIC", link)):
            closed = create_folder(self.alice, self.team, f"Closed {index}")
            item = create_folder(self.alice, closed, f"Item {index}")
            self.share(closed, blocked, NONE)
            for allowed in (True, False):
                with self.subTest(blocked=blocked, public_links=allowed):
                    set_public_links(self, allowed)
                    self.assert_refused(CHANGES_ACCESS, self.bob, item, self.team)
            set_public_links(self, True)
            self.assertIn(
                "$LINK", [row["principal"] for row in preview_move(self.alice, item, self.team)["gains"]]
            )

    def test_an_item_the_mover_does_not_manage_is_not_opened_by_moving_its_folder(self):
        self.share(self.contracts, BOB, MANAGE)
        secret = create_folder(self.alice, self.contracts, "Secret")
        self.share(secret, BOB, NONE)
        destination = create_folder(self.alice, self.team, "Destination")
        self.share(destination, CAROL, READ)
        self.assert_refused(CONTAINS_UNMOVABLE, self.bob, self.contracts, destination)

    def test_a_move_by_link_writes_no_grant_and_opens_nothing(self):
        folder = create_folder(self.alice, self.alice_drive, "Folder")
        child = create_folder(self.alice, folder, "Child")
        link = self.share(folder, "$LINK", EDIT)
        self.share(child, link, NONE)
        destination = create_folder(self.alice, self.alice_drive, "Destination")
        self.share(destination, BOB, UPLOAD)
        self.share(folder, BOB, UPLOAD)
        mover = presenting(self.bob, link)

        update(mover, folder, parent_node=destination)

        self.assertEqual(self.role(folder, self.bob), UPLOAD)
        self.assertLess(self.role(child, mover), EDIT)

    def test_restoring_into_another_folder_follows_the_same_rules(self):
        box = self.box()
        gone = create_folder(self.bob, self.team, "Gone")
        plain = create_folder(self.alice, self.team, "Plain")
        update(self.bob, self.contracts, parent_node=gone)
        update(self.bob, self.contracts, state="Trashed")
        update(self.bob, gone, state="Trashed")

        for ask in (
            lambda: preview_move(self.bob, self.contracts, box),
            lambda: update(self.bob, self.contracts, parent_node=box, state="Active"),
        ):
            with self.assertRaisesRegex(DriveForbidden, CHANGES_ACCESS):
                ask()

        preview = preview_move(self.bob, self.contracts, plain)
        self.assertEqual((preview["gains"], preview["can_move_back"]), ([], False))
        update(self.bob, self.contracts, parent_node=plain, state="Active")
        self.assertEqual(self.role(self.contracts, self.bob), EDIT)

    def test_the_check_costs_the_same_queries_however_many_items_have_grants(self):
        destination = create_folder(self.alice, self.team, "Destination")
        self.share(destination, CAROL, READ)
        self.share(self.contracts, BOB, MANAGE)
        create_folder(self.alice, self.contracts, "First")
        counts = []
        for size in (1, 12):
            for index in range(size):
                child = create_folder(self.alice, self.contracts, f"Child {size} {index}")
                self.share(child, DAN, READ)
                self.share(child, CAROL, COMMENT)
            counts.append(self.preview_queries(self.bob, self.contracts, destination))
        self.assertEqual(counts[0], counts[1])


class TestMovingIntoTheSharedDrive(MoveAccessTestCase):
    """The owner of a drive gets on what they move here what uploading it here gives."""

    def setUp(self):
        super().setUp()
        self.space = create_folder(self.admin, self.shared_drive(), "Space")
        self.item = create_folder(self.bob, self.bob_drive, "Item")

    def held(self, node: str, user: str = BOB) -> tuple | None:
        return frappe.db.get_value("Drive Grant", {"node": node, "principal": user}, ["role", "expires_on"])

    def test_an_owner_has_edit_on_what_they_move_where_they_can_upload(self):
        named = create_folder(self.bob, self.bob_drive, "Named")
        self.share(named, BOB, READ, days=1)
        for_a_group = create_folder(self.bob, self.bob_drive, "For a group")
        self.share(for_a_group, self.group(BOB), EDIT, days=1)
        bob = principals_for(BOB)
        for item, recorded in (
            (self.item, ("share_add", None, EDIT)),
            (for_a_group, ("share_add", None, EDIT)),
            (named, ("share_edit", READ, EDIT)),
        ):
            with self.subTest(item=item):
                preview = preview_move(bob, item, self.space)
                update(bob, item, parent_node=self.space)
                self.assertEqual(
                    preview["mover"],
                    {"role_before": MANAGE, "role_after": EDIT, "gains": False, "loses": True},
                )
                self.assertEqual(self.role(item, self.bob), EDIT)
                self.assertEqual(self.held(item), (EDIT, None))
                self.assertEqual(self.recorded_shares(item, BOB)[-1], recorded)
                self.assertEqual(self.role(self.space, self.bob), UPLOAD)

    def test_an_owner_keeps_edit_on_what_a_deny_closes_to_everyone(self):
        leads = self.group(BOB)
        for space_role in (UPLOAD, EDIT):
            for closed_to in ("$GENERAL", leads):
                with self.subTest(space_role=space_role, closed_to=closed_to):
                    label = f"{space_role} {closed_to}"
                    space = create_folder(self.admin, self.space, f"Space {label}")
                    self.share(space, BOB, space_role)
                    self.share(space, CAROL, EDIT)
                    item = create_folder(self.bob, self.bob_drive, f"Item {label}")
                    inside = create_folder(self.bob, item, "Inside")
                    deep = create_folder(self.bob, create_folder(self.bob, inside, "Between"), "Deep")
                    for node in (item, inside, deep):
                        self.share(node, closed_to, NONE)
                    bob = principals_for(BOB)

                    preview = preview_move(bob, item, space)
                    update(bob, item, parent_node=space)

                    self.assertEqual(preview["mover"]["role_after"], EDIT)
                    for node in (item, inside, deep):
                        self.assertEqual(self.role(node, bob), EDIT)
                        self.assertEqual(self.recorded_shares(node, BOB), [("share_add", None, EDIT)])
                        self.assertEqual(
                            self.role(node, self.carol), NONE if closed_to == "$GENERAL" else EDIT
                        )

    def test_an_owner_gets_no_grant_where_the_destination_or_the_item_gives_edit(self):
        kept = create_folder(self.bob, self.bob_drive, "Kept")
        self.share(kept, BOB, MANAGE)
        update(self.bob, kept, parent_node=self.space)
        self.assertEqual(self.held(kept), (MANAGE, None))

        self.share(self.space, BOB, EDIT)
        update(self.bob, self.item, parent_node=self.space)
        self.assertIsNone(self.held(self.item))

    def test_an_owner_keeps_edit_after_their_access_to_the_destination_expires(self):
        self.share(self.space, BOB, EDIT, days=1)

        update(self.bob, self.item, parent_node=self.space)
        self.expire(self.space, BOB)

        self.assertEqual(self.role(self.item, self.bob), EDIT)

    def test_another_mover_gets_no_grant(self):
        mover = replace(self.carol, is_admin=True)
        self.share(self.item, CAROL, EDIT, days=1)
        granted = self.held(self.item, CAROL)
        update(mover, self.item, parent_node=self.space)
        self.assertEqual(self.held(self.item, CAROL), granted)
        self.assertIsNone(self.held(self.item))

    def test_an_owner_who_can_upload_keeps_edit_when_they_also_opened_a_link(self):
        inbox = create_folder(self.admin, self.space, "Inbox")
        self.share(self.item, "$GENERAL", NONE)
        mover = presenting(self.bob, self.share(inbox, "$LINK", EDIT))

        update(mover, self.item, parent_node=inbox)

        self.assertEqual(self.role(self.item, self.bob), EDIT)

    def test_a_destination_reached_by_link_gives_no_grant(self):
        self.share(self.space, "$GENERAL", NONE)
        inbox = create_folder(self.admin, self.space, "Inbox")
        mover = presenting(self.bob, self.share(inbox, "$LINK", UPLOAD))

        preview = preview_move(mover, self.item, inbox)
        update(mover, self.item, parent_node=inbox)

        self.assertEqual(preview["mover"]["role_after"], UPLOAD)
        self.assertIsNone(self.held(self.item))
        self.assertEqual(self.role(self.item, self.bob), NONE)


class TestMovingOwnItemsInTheSharedDrive(MoveAccessTestCase):
    """Carol has Edit in `open_to_carol` and only the drive's own access in `plain`."""

    def setUp(self):
        super().setUp()
        space = create_folder(self.admin, self.shared_drive(), "Space")
        self.plain = create_folder(self.admin, space, "Plain")
        self.open_to_carol = create_folder(self.admin, space, "Open to Carol")
        self.share(self.open_to_carol, CAROL, EDIT)
        self.item = create_folder(self.bob, self.plain, "Item")

    def test_a_creator_moves_their_own_item_whoever_gains_or_loses_access(self):
        create_folder(self.bob, self.item, "Inside")
        self.assertEqual(self.role(self.item, self.bob), EDIT)

        gains = preview_move(self.bob, self.item, self.open_to_carol)["gains"]
        update(self.bob, self.item, parent_node=self.open_to_carol)
        self.assertEqual(gains, [{"principal": CAROL, "role_before": UPLOAD, "role_after": EDIT}])
        self.assertEqual(self.role(self.item, self.carol), EDIT)

        losses = preview_move(self.bob, self.item, self.plain)["losses"]
        update(self.bob, self.item, parent_node=self.plain)
        self.assertEqual(losses, [{"principal": CAROL, "role_before": EDIT, "role_after": UPLOAD}])
        self.assertEqual(self.role(self.item, self.carol), UPLOAD)

    def test_a_creator_restores_their_own_item_into_another_folder(self):
        for creator, allowed in ((self.bob, True), (self.admin, False)):
            with self.subTest(allowed=allowed):
                gone = create_folder(self.bob, self.plain, f"Gone {allowed}")
                item = create_folder(creator, gone, "Item")
                update(self.bob, item, state="Trashed")
                update(self.bob, gone, state="Trashed")
                if allowed:
                    self.assertTrue(preview_move(self.bob, item, self.open_to_carol)["gains"])
                    update(self.bob, item, parent_node=self.open_to_carol, state="Active")
                    self.assertEqual(self.role(item, self.carol), EDIT)
                    continue
                with self.assertRaisesRegex(DriveForbidden, CHANGES_ACCESS):
                    preview_move(self.bob, item, self.open_to_carol)
                with self.assertRaisesRegex(DriveForbidden, CHANGES_ACCESS):
                    update(self.bob, item, parent_node=self.open_to_carol, state="Active")

    def test_an_item_someone_else_created_takes_manage(self):
        theirs = create_folder(self.admin, self.plain, "Theirs")
        self.share(theirs, BOB, EDIT)
        self.assert_refused(CHANGES_ACCESS, self.bob, theirs, self.open_to_carol)

        self.share(self.item, CAROL, UPLOAD)
        deep = create_folder(self.bob, self.item, "Deep")
        inside = create_folder(self.carol, deep, "Inside")
        self.assert_refused(CHANGES_ACCESS, self.bob, self.item, self.open_to_carol)
        update(self.carol, inside, state="Trashed")
        self.assert_refused(CHANGES_ACCESS, self.bob, self.item, self.open_to_carol)

    def test_a_picture_someone_else_added_moves_with_its_document(self):
        blob = put_blob(BytesIO(b"picture"), is_private=True, filename="picture.png")

        def document(creator: Principals, parent: str) -> str:
            return create_document(creator, parent, "Notes", content_doctype="Writer Document")

        def picture(creator: Principals, parent: str) -> str:
            return create_file(
                creator, parent, "picture.png", blob=blob.name, size=blob.file_size, mime=blob.mime_type
            )

        alone, inside = document(self.bob, self.plain), document(self.bob, self.item)
        for notes, moved in ((alone, alone), (inside, self.item)):
            picture(self.carol, notes)
            update(self.bob, moved, parent_node=self.open_to_carol)
            self.assertEqual(self.role(notes, self.carol), EDIT)

        for add in (document, picture):
            with self.subTest(add=add.__name__):
                folder = create_folder(self.bob, self.plain, add.__name__)
                add(self.carol, folder)
                self.assert_refused(CHANGES_ACCESS, self.bob, folder, self.open_to_carol)

    def test_a_closed_item_takes_manage(self):
        inside = create_folder(self.bob, self.item, "Inside")
        for closed in (self.item, inside):
            with self.subTest(closed=closed):
                self.share(closed, DAN, NONE)
                self.assert_refused(CHANGES_ACCESS, self.bob, self.item, self.open_to_carol)
                revoke(closed, DAN, self.admin)
        update(self.bob, self.item, parent_node=self.open_to_carol)

    def test_a_folder_closed_to_someone_keeps_its_items_closed_to_them(self):
        self.share(self.plain, CAROL, NONE)
        self.assert_refused(CHANGES_ACCESS, self.bob, self.item, self.open_to_carol)

        closed_to_all = create_folder(self.admin, self.plain, "Closed to all")
        self.share(closed_to_all, "$GENERAL", NONE)
        self.share(closed_to_all, BOB, UPLOAD)
        item = create_folder(self.bob, closed_to_all, "Item")
        self.assert_refused(CHANGES_ACCESS, self.bob, item, self.open_to_carol)

        reopened = create_folder(self.admin, closed_to_all, "Reopened")
        self.share(reopened, "$GENERAL", UPLOAD)
        item = create_folder(self.bob, reopened, "Item")
        update(self.bob, item, parent_node=self.open_to_carol)
        self.assertEqual(self.role(item, self.carol), EDIT)

    def test_access_from_a_link_does_not_count(self):
        revoke(self.item, BOB, self.admin)
        by_link = presenting(self.bob, self.share(self.item, "$LINK", EDIT))
        self.assertEqual(self.role(self.item, by_link), EDIT)
        self.assert_refused(CHANGES_ACCESS, by_link, self.item, self.open_to_carol)

        self.share(self.item, BOB, EDIT)
        self.share(self.open_to_carol, BOB, READ)
        self.share(self.open_to_carol, "$GENERAL", READ)
        shut = create_folder(self.admin, self.open_to_carol, "Shut")
        self.share(shut, "$GENERAL", NONE)
        inbox = create_folder(self.admin, shut, "Inbox")
        self.share(inbox, CAROL, EDIT)
        by_link = presenting(self.bob, self.share(inbox, "$LINK", UPLOAD))
        self.assert_refused(CHANGES_ACCESS, by_link, self.item, inbox)

    def test_a_creator_takes_nothing_out_of_the_drive_or_past_an_owner(self):
        self.assert_refused("full access", self.bob, self.item, self.bob_drive)

        mine = create_folder(self.bob, self.team, "Mine")
        self.share(self.contracts, CAROL, READ)
        self.assert_refused(CHANGES_ACCESS, self.bob, mine, self.contracts)

    def test_the_check_costs_the_same_queries_however_much_moves(self):
        create_folder(self.bob, self.item, "First")
        few = self.preview_queries(self.bob, self.item, self.open_to_carol)
        for index in range(12):
            create_folder(self.bob, self.item, f"Child {index}")
        self.assertEqual(self.preview_queries(self.bob, self.item, self.open_to_carol), few)


class TestOwnerAccess(MoveAccessTestCase):
    def test_no_access_change_takes_a_drive_owner_below_manage(self):
        leads = self.group(ALICE)

        def close(node: str) -> None:
            grant(node, "$GENERAL", NONE, self.bob)

        steps: dict[str, Callable[[str], object]] = {
            "remove": lambda node: revoke(node, ALICE, self.bob),
            "remove below": lambda node: revoke_below(node, ALICE, self.bob),
            "lower": lambda node: grant(node, ALICE, EDIT, self.bob),
            "expire": lambda node: (self.share(node, ALICE, MANAGE, days=1), self.expire(node, ALICE)),
            "leave the group": lambda node: (self.share(node, leads, MANAGE), revoke(node, leads, self.bob)),
        }
        for label, step in steps.items():
            for closes_first in (True, False):
                with self.subTest(label, closes_first=closes_first):
                    node = create_folder(self.alice, self.team, f"{label} {closes_first}")
                    self.share(node, BOB, MANAGE)
                    for change in (close, step) if closes_first else (step, close):
                        change(node)
                    alice = principals_for(ALICE)
                    self.assertEqual(self.role(node, alice), MANAGE)
                    self.assertIn(node, [row["name"] for row in children(alice, self.team)["rows"]])
                    update(alice, node, parent_node=self.alice_drive)

    def test_a_closed_folder_moved_into_a_drive_is_its_owners(self):
        box = create_folder(self.bob, self.bob_drive, "Box")
        inner = create_folder(self.bob, box, "Inner")
        grant(box, "$GENERAL", NONE, self.bob)
        grant(inner, ALICE, NONE, self.bob)

        preview = preview_move(self.bob, box, self.team)
        update(self.bob, box, parent_node=self.team)

        self.assertEqual(preview["new_owner"], ALICE)
        self.assertTrue(preview["changes_closed_items"])
        self.assertTrue(preview["mover"]["loses"])
        self.assertNotIn(ALICE, [row["principal"] for row in preview["gains"]])
        for node in (box, inner):
            self.assertEqual(self.role(node, self.alice), MANAGE)
        self.assertEqual(self.role(box, self.bob), NONE)
        update(self.alice, inner, parent_node=self.alice_drive)

    def test_an_owner_does_not_see_their_own_items_as_shared_with_them(self):
        self.share(self.contracts, "$GENERAL", NONE)
        self.share(self.contracts, ALICE, READ)
        self.assertNotIn(self.contracts, [row["name"] for row in views(self.alice, "shared")["rows"]])
        self.assertIn(self.team, [row["name"] for row in views(self.bob, "shared")["rows"]])


class TestRemoveBelow(MoveAccessTestCase):
    def test_removing_below_leaves_what_the_caller_does_not_manage(self):
        self.share(self.contracts, BOB, MANAGE)
        for principal in (BOB, "$GENERAL"):
            with self.subTest(principal):
                secret = create_folder(self.alice, self.contracts, f"Secret {principal}")
                deeper = create_folder(self.alice, secret, "Deeper")
                self.share(secret, principal, NONE)
                self.share(deeper, principal, NONE)
                self.share(self.contracts, principal, MANAGE if principal == BOB else READ)
                shield = self.group(BOB)
                self.share(self.team, shield, MANAGE)

                self.assertEqual(revoke_below(self.contracts, principal, principals_for(BOB)), 1)

                self.assertEqual(self.role(secret, principals_for(BOB)), NONE)
                self.assertEqual(revoke_below(self.contracts, principal, self.alice), 2)


class TestMovePreview(MoveAccessTestCase):
    def test_the_mover_is_told_only_of_access_that_lets_them_in(self):
        space = create_folder(self.admin, self.shared_drive(), "Space")
        for label, allowed, password_hash in (("links off", False, None), ("locked", True, "hash")):
            with self.subTest(label):
                set_public_links(self, True)
                source = create_folder(self.admin, space, f"Source {label}")
                destination = create_folder(self.admin, space, f"Destination {label}")
                self.share(source, BOB, EDIT)
                item = create_folder(self.bob, source, "Item")
                link = self.share(destination, "$LINK", EDIT)
                grant_of_link = {"node": destination, "principal": link}
                frappe.db.set_value("Drive Grant", grant_of_link, "password_hash", password_hash)
                set_public_links(self, allowed)
                mover = presenting(self.bob, link)

                preview = preview_move(mover, item, destination)
                update(mover, item, parent_node=destination)

                self.assertEqual(
                    preview["mover"],
                    {"role_before": EDIT, "role_after": UPLOAD, "gains": False, "loses": True},
                )
                self.assertFalse(preview["can_move_back"])
                self.assertEqual(self.role(item, mover), UPLOAD)

    def test_a_deny_on_a_locked_link_still_shuts_out_another_link(self):
        space = create_folder(self.admin, self.shared_drive(), "Space")
        source, destination = (create_folder(self.admin, space, title) for title in ("Source", "Destination"))
        self.share(source, BOB, MANAGE)
        item = create_folder(self.bob, source, "Item")
        locked = self.share(source, "$LINK", EDIT)
        frappe.db.set_value("Drive Grant", {"node": source, "principal": locked}, "password_hash", "hash")
        self.share(item, locked, NONE)
        mover = presenting(self.bob, locked, self.share(destination, "$LINK", EDIT))

        preview = preview_move(mover, item, destination)
        update(mover, item, parent_node=destination)

        self.assertEqual((preview["mover"]["role_after"], preview["can_move_back"]), (UPLOAD, False))
        self.assertEqual(self.role(item, mover), UPLOAD)

    def test_a_locked_deny_does_not_hide_an_open_one_on_the_same_link(self):
        space = create_folder(self.admin, self.shared_drive(), "Space")
        source, destination = (create_folder(self.admin, space, title) for title in ("Source", "Destination"))
        self.share(source, BOB, MANAGE)
        item = create_folder(self.bob, source, "Item")
        editing = self.share(space, "$LINK", EDIT)
        denied = self.share(create_folder(self.admin, space, "Other"), "$LINK", READ)
        for folder in (source, destination):
            self.share(folder, denied, NONE)
        frappe.db.set_value("Drive Grant", {"node": source, "principal": denied}, "password_hash", "hash")
        mover = presenting(self.bob, editing, denied)

        preview = preview_move(mover, item, destination)
        update(mover, item, parent_node=destination)

        self.assertEqual((preview["mover"]["role_after"], preview["can_move_back"]), (UPLOAD, False))
        self.assertEqual(self.role(item, mover), UPLOAD)

    def test_the_preview_knows_whether_the_move_can_be_undone(self):
        space = create_folder(self.admin, self.shared_drive(), "Space")
        opened = create_folder(self.admin, space, "Open")
        also_open = create_folder(self.admin, space, "Also open")
        closed = create_folder(self.admin, space, "Closed to Dan")
        readable = create_folder(self.admin, space, "Readable")
        for folder in (opened, also_open, closed):
            self.share(folder, BOB, EDIT)
        self.share(closed, DAN, NONE)
        item = create_folder(self.bob, opened, "Item")
        fixed = create_folder(self.admin, readable, "Fixed")
        self.share(readable, "$GENERAL", NONE)
        self.share(readable, BOB, READ)
        self.share(fixed, BOB, MANAGE)
        mine = create_folder(self.bob, self.bob_drive, "Mine")
        for label, mover, node, destination, expected in (
            ("between open folders", self.bob, item, also_open, True),
            ("out of a folder closed to someone", self.bob, item, closed, False),
            ("into a folder the mover cannot add to", self.bob, fixed, also_open, False),
            ("out of the Shared drive without Manage", self.bob, mine, space, False),
            ("inside the mover's own drive", self.alice, self.contracts, self.alice_drive, True),
        ):
            with self.subTest(label):
                origin = frappe.db.get_value("Drive Node", node, "parent_node")
                self.assertEqual(preview_move(mover, node, destination)["can_move_back"], expected)
                update(mover, node, parent_node=destination)
                if expected:
                    update(mover, node, parent_node=origin)
                else:
                    with self.assertRaises(DriveForbidden):
                        update(mover, node, parent_node=origin)

    def test_the_preview_tells_of_real_gains_and_losses(self):
        blocked, dropping, leaving = self.group(CAROL), self.group(DAN), self.group(BOB)
        source = create_folder(self.alice, self.alice_drive, "Source")
        destination = create_folder(self.alice, self.alice_drive, "Destination")
        item = create_folder(self.alice, source, "Item")
        self.share(source, CAROL, EDIT)
        self.share(source, dropping, EDIT)
        self.share(source, leaving, EDIT)
        self.share(destination, CAROL, EDIT)
        self.share(destination, DAN, READ)
        closed = create_folder(self.alice, source, "Closed")
        secret = create_folder(self.alice, closed, "Secret")
        self.share(closed, blocked, NONE)

        rows = preview_move(self.alice, item, destination)
        self.assertEqual(rows["gains"], [])
        self.assertEqual(
            rows["losses"],
            [
                {"principal": leaving, "role_before": EDIT, "role_after": NONE},
                {"principal": DAN, "role_before": EDIT, "role_after": READ},
            ],
        )
        self.assertEqual(
            rows["mover"], {"role_before": MANAGE, "role_after": MANAGE, "gains": False, "loses": False}
        )
        self.assertIsNone(rows["new_owner"])
        self.assertFalse(rows["changes_closed_items"])

        opened = preview_move(self.alice, secret, source)["gains"]
        self.assertIn(CAROL, [row["principal"] for row in opened])
