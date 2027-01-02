import dataclasses
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from threading import Event
from unittest.mock import patch

import frappe
import redis.lock
import requests
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime
from frappe.utils.password import passlibctx

from suite import drive
from suite.drive import node_url
from suite.drive._core.access import (
    UNLOCK_WINDOW_SECONDS,
    _verify_link_password,
    effective_role,
    explain,
    grant,
    grants_for,
    require,
    resolve_link,
    revoke,
    revoke_below,
    revoke_grant,
    rotate_link,
    unlock_link,
    update_grant,
)
from suite.drive._core.content import registry
from suite.drive._core.errors import (
    DriveForbidden,
    DriveLinkExpired,
    DriveLocked,
    DriveNotFound,
)
from suite.drive._core.nodes import children, create_empty_file, create_folder
from suite.drive._core.principals import Principals, ticket_ok
from suite.drive._core.roles import COMMENT, EDIT, MANAGE, NONE, READ, UPLOAD
from suite.drive._core.roots import create_root, personal_root_for, provision_personal_root
from suite.drive.framework import principals_for
from suite.drive.tests.fixtures import drop_personal_root, set_public_links
from suite.tests.utils import ensure_user

TARGET = "drive-grant-target@example.com"
MANAGER = "drive-grant-manager@example.com"
UNHELD = "drive-grant-unheld@example.com"


class _GrantFixture(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(TARGET)
        ensure_user(MANAGER)
        drop_personal_root(TARGET)
        drop_personal_root(MANAGER)
        frappe.db.commit()

    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        drop_personal_root(TARGET)
        frappe.db.commit()
        self._root_nodes_before = set(frappe.get_all("Drive Node", filters={"kind": "root"}, pluck="name"))
        self._root_metadata_before = set(frappe.get_all("Drive Root", pluck="name"))
        self.root = create_root(
            kind="Personal",
            title="Grant test root",
            user=TARGET,
        )
        self.folder = self._child(self.root.name, "Folder")
        self.admin = Principals(
            "Administrator",
            ("Administrator",),
            ("$PUBLIC",),
            is_admin=True,
        )

    def tearDown(self):
        frappe.set_user("Administrator")
        root_nodes = (
            set(frappe.get_all("Drive Node", filters={"kind": "root"}, pluck="name"))
            - self._root_nodes_before
        )
        root_metadata = set(frappe.get_all("Drive Root", pluck="name")) - self._root_metadata_before
        node_names = set(root_nodes)
        if root_nodes:
            node_names.update(
                frappe.get_all(
                    "Drive Node",
                    filters={"root": ["in", tuple(root_nodes)]},
                    pluck="name",
                )
            )
        if node_names:
            activity_ids = tuple(
                frappe.get_all(
                    "Drive Activity",
                    filters={"node": ["in", tuple(node_names)]},
                    pluck="name",
                )
            )
            if activity_ids:
                frappe.db.delete("Drive Notification", {"activity": ["in", activity_ids]})
            frappe.db.delete("Drive Grant", {"node": ["in", tuple(node_names)]})
            frappe.db.delete("Drive Activity", {"node": ["in", tuple(node_names)]})
            frappe.db.delete("Drive Node", {"name": ["in", tuple(node_names)]})
        if root_metadata:
            frappe.db.delete("Drive Root", {"name": ["in", tuple(root_metadata)]})
        super().tearDown()

    def _child(self, parent_id: str, title: str):
        parent = frappe.db.get_value("Drive Node", parent_id, ["name", "kind", "root", "path"], as_dict=True)
        root = parent.name if parent.kind == "root" else parent.root
        path = "" if parent.kind == "root" else f"{parent.path or '/'}{parent.name}/"
        child = frappe.get_doc(
            {
                "doctype": "Drive Node",
                "title": title,
                "parent_node": parent.name,
                "root": root,
                "path": path,
                "kind": "folder",
                "state": "Active",
                "size": 0,
                "is_template": 0,
            }
        )
        if parent.kind == "root":
            return child.insert(ignore_permissions=True)

        child.db_insert()
        return child

    def _activity(self, node: str):
        rows = frappe.get_all(
            "Drive Activity",
            filters={"node": node},
            fields=["name", "action", "actor", "at", "detail"],
            order_by="creation",
        )
        for row in rows:
            row.detail = frappe.parse_json(row.detail)
        return rows

    def _assert_no_mutation(self, operation, exception):
        before = {
            "grants": frappe.db.count("Drive Grant"),
            "activity": frappe.db.count("Drive Activity"),
        }
        with self.assertRaises(exception):
            operation()
        self.assertEqual(frappe.db.count("Drive Grant"), before["grants"])
        self.assertEqual(frappe.db.count("Drive Activity"), before["activity"])


class TestGrantWorkflows(_GrantFixture):
    def test_a_grant_change_on_a_folder_tells_each_document_below_it_once_committed(self):
        inside = self._child(self.folder.name, "Inside")
        outside = self._child(self.root.name, "Outside")
        for document in (inside, outside):
            frappe.db.set_value("Drive Node", document.name, "content_doctype", "Writer Document")
        told = []
        spec = dataclasses.replace(registry()["Writer Document"], access_changed=told.append)

        with patch("suite.drive._core.content.registry", return_value={"Writer Document": spec}):
            grant(self.folder.name, "$PUBLIC", READ, self.admin)
            revoke(self.folder.name, "$PUBLIC", self.admin)
            before_commit = list(told)
            frappe.db.commit()

        self.assertEqual(before_commit, [])
        self.assertEqual(told, [inside.name, inside.name])

    def test_all_twelve_refusals_use_the_specified_errors_and_mutate_nothing(self):
        outsider = Principals(MANAGER, (MANAGER,), ("$PUBLIC",))
        cases = (
            (
                "missing node precedes malformed role",
                lambda: grant("missing-node", "bad", 99, outsider),
                DriveNotFound,
            ),
            (
                "insufficient access precedes malformed role",
                lambda: grant(self.folder.name, "bad", 99, outsider),
                DriveForbidden,
            ),
            (
                "malformed role",
                lambda: grant(self.folder.name, TARGET, "10", self.admin),
                frappe.ValidationError,
            ),
            (
                "malformed principal",
                lambda: grant(self.folder.name, "$UNKNOWN", READ, self.admin),
                frappe.ValidationError,
            ),
            (
                "missing principal target",
                lambda: grant(
                    self.folder.name,
                    "missing-drive-grant-user@example.com",
                    READ,
                    self.admin,
                ),
                frappe.ValidationError,
            ),
            (
                "public above read",
                lambda: grant(self.folder.name, "$PUBLIC", EDIT, self.admin),
                DriveForbidden,
            ),
            (
                "public root",
                lambda: grant(self.root.name, "$PUBLIC", READ, self.admin),
                DriveForbidden,
            ),
            (
                "link root",
                lambda: grant(self.root.name, "$LINK", READ, self.admin),
                DriveForbidden,
            ),
            (
                "link above edit",
                lambda: grant(self.folder.name, "$LINK", MANAGE, self.admin),
                DriveForbidden,
            ),
            (
                "password on a non-link",
                lambda: grant(self.folder.name, TARGET, READ, self.admin, password="secret"),
                DriveForbidden,
            ),
            (
                "personal owner deny",
                lambda: grant(self.folder.name, TARGET, NONE, self.admin),
                DriveForbidden,
            ),
            (
                "past expiry",
                lambda: grant(
                    self.folder.name,
                    TARGET,
                    READ,
                    self.admin,
                    expires_on="2000-01-01 00:00:00",
                ),
                frappe.ValidationError,
            ),
        )
        for label, operation, exception in cases:
            with self.subTest(label=label):
                self._assert_no_mutation(operation, exception)

    def test_a_public_folder_publishes_its_descendants_until_a_nearer_public_deny(self):
        child = self._child(self.folder.name, "Child")
        grand = self._child(child.name, "Grand")
        sibling = self._child(self.folder.name, "Sibling")
        grant(self.folder.name, "$PUBLIC", READ, self.admin)
        grant(child.name, "$PUBLIC", NONE, self.admin)
        guest = Principals("Guest", (), ("$PUBLIC",))

        require(self.folder, READ, guest)
        require(sibling, READ, guest)
        for hidden in (child, grand):
            with self.subTest(node=hidden.title), self.assertRaises(DriveNotFound):
                require(hidden, READ, guest)

    def test_missing_group_is_a_validation_error(self):
        self._assert_no_mutation(
            lambda: grant(self.folder.name, "$GROUP:missing-grant-group", READ, self.admin),
            frappe.ValidationError,
        )

    def test_malformed_and_timezone_aware_expiries_are_validation_errors(self):
        for expires_on in (
            "",
            "not-a-date",
            datetime.now(UTC) + timedelta(days=1),
        ):
            with self.subTest(expires_on=expires_on):
                self._assert_no_mutation(
                    lambda value=expires_on: grant(
                        self.folder.name,
                        MANAGER,
                        READ,
                        self.admin,
                        expires_on=value,
                    ),
                    frappe.ValidationError,
                )

    def test_activity_failure_rolls_back_the_grant_write(self):
        with patch("suite.drive._core.access._write_activity", side_effect=RuntimeError("stop")):
            self._assert_no_mutation(
                lambda: grant(self.folder.name, TARGET, READ, self.admin),
                RuntimeError,
            )

    def test_a_run_of_access_changes_from_one_person_tells_the_target_only_where_it_landed(self):
        def notices():
            return frappe.get_all(
                "Drive Notification",
                filters={
                    "to_user": TARGET,
                    "activity": ["in", [row.name for row in self._activity(self.folder.name)]],
                },
                pluck="activity",
            )

        grant(self.folder.name, TARGET, READ, self.admin)
        grant(self.folder.name, TARGET, COMMENT, self.admin)
        grant(self.folder.name, TARGET, EDIT, self.admin)
        latest = self._activity(self.folder.name)[-1]
        self.assertEqual(notices(), [latest.name])
        self.assertEqual(latest.detail["new_role"], EDIT)

        manager_identity = Principals(MANAGER, (MANAGER,), ("$PUBLIC",), is_admin=True)
        grant(self.folder.name, TARGET, READ, manager_identity)
        self.assertEqual(len(notices()), 2)

    def test_insert_update_and_root_target_each_write_one_exact_activity(self):
        manager_identity = Principals(MANAGER, (MANAGER,), ("$PUBLIC",), is_admin=True)
        created = grant(self.folder.name, TARGET, READ, manager_identity)
        updated = grant(self.folder.name, TARGET, EDIT, self.admin)
        root_grant = grant(self.root.name, "$GENERAL", READ, self.admin)

        self.assertEqual(created["name"], updated["name"])
        rows = self._activity(self.folder.name)
        self.assertEqual([row.action for row in rows], ["share_add", "share_edit"])
        self.assertEqual(rows[0].actor, MANAGER)
        self.assertEqual(rows[1].actor, "Administrator")
        self.assertEqual(
            rows[0].detail,
            {
                "principal": TARGET,
                "old_role": None,
                "new_role": READ,
                "expires_on": None,
                "has_password": False,
            },
        )
        self.assertEqual(rows[1].detail["old_role"], READ)
        self.assertEqual(rows[1].detail["new_role"], EDIT)
        self.assertEqual(len(self._activity(self.root.name)), 1)
        self.assertEqual(root_grant["node"], self.root.name)

    def test_explicit_deny_is_stored_while_revoke_only_removes_the_local_row(self):
        grant(self.root.name, MANAGER, READ, self.admin)
        grant(self.folder.name, MANAGER, EDIT, self.admin)
        target = Principals(MANAGER, (MANAGER,), ("$PUBLIC",))
        self.assertEqual(effective_role(self.folder, target), EDIT)

        before = len(self._activity(self.folder.name))
        revoke(self.folder.name, MANAGER, self.admin)

        self.assertFalse(frappe.db.exists("Drive Grant", {"node": self.folder.name, "principal": MANAGER}))
        self.assertEqual(effective_role(self.folder, target), READ)
        rows = self._activity(self.folder.name)
        self.assertEqual(len(rows), before + 1)
        self.assertEqual(rows[-1].action, "share_remove")
        self.assertEqual(rows[-1].detail["old_role"], EDIT)
        self.assertIsNone(rows[-1].detail["new_role"])

        grant(self.folder.name, MANAGER, NONE, self.admin)
        self.assertEqual(
            frappe.db.get_value("Drive Grant", {"node": self.folder.name, "principal": MANAGER}, "role"),
            NONE,
        )
        self.assertEqual(effective_role(self.folder, target), NONE)

    def test_revoke_below_includes_origin_and_descendants_without_sibling_leakage(self):
        origin = self._child(self.folder.name, "Nested origin")
        descendant = self._child(origin.name, "Descendant")
        sibling = self._child(self.folder.name, "Nested sibling")
        for node in (origin, descendant, sibling):
            frappe.get_doc(
                {
                    "doctype": "Drive Grant",
                    "node": node.name,
                    "principal": TARGET,
                    "role": READ,
                }
            ).insert(ignore_permissions=True)

        deleted = revoke_below(origin.name, TARGET, self.admin)

        self.assertEqual(deleted, 2)
        self.assertFalse(
            frappe.db.exists(
                "Drive Grant",
                {"node": ["in", (origin.name, descendant.name)], "principal": TARGET},
            )
        )
        self.assertTrue(frappe.db.exists("Drive Grant", {"node": sibling.name, "principal": TARGET}))
        activity = self._activity(origin.name)
        self.assertEqual(len(activity), 1)
        self.assertEqual(
            activity[0].detail,
            {"principal": TARGET, "scope": "below", "rows": 2},
        )

    def test_revoke_below_root_includes_the_root_and_every_descendant(self):
        descendant = self._child(self.folder.name, "Descendant")
        other_root = create_root(kind="Personal", title="Other root", user=MANAGER)
        for node in (self.root, self.folder, descendant):
            frappe.get_doc(
                {
                    "doctype": "Drive Grant",
                    "node": node.name,
                    "principal": MANAGER,
                    "role": READ,
                }
            ).insert(ignore_permissions=True)

        self.assertEqual(revoke_below(self.root.name, MANAGER, self.admin), 3)
        self.assertTrue(frappe.db.exists("Drive Grant", {"node": other_root.name, "principal": MANAGER}))
        self.assertEqual(self._activity(self.root.name)[0].detail["rows"], 3)

    def test_the_personal_root_owner_keeps_manage_on_their_root(self):
        tomorrow = add_to_date(now_datetime(), days=1)
        cases = (
            ("remove", lambda: revoke(self.root.name, TARGET, self.admin)),
            ("remove below", lambda: revoke_below(self.root.name, TARGET, self.admin)),
            ("lower", lambda: grant(self.root.name, TARGET, EDIT, self.admin)),
            ("expire", lambda: grant(self.root.name, TARGET, MANAGE, self.admin, expires_on=tomorrow)),
        )
        for label, operation in cases:
            with self.subTest(label=label):
                self._assert_no_mutation(operation, DriveForbidden)
        self.assertEqual(effective_role(self.root, Principals(TARGET, (TARGET,), ("$PUBLIC",))), MANAGE)

        self.assertEqual(grant(self.root.name, TARGET, MANAGE, self.admin)["role"], MANAGE)

    def test_the_personal_root_owner_keeps_manage_after_sharing_with_everyone_or_a_group(self):
        frappe.set_user("Administrator")
        group = frappe.get_doc(
            {
                "doctype": "User Group",
                "name": f"drive-owner-team-{frappe.generate_hash(length=6)}",
                "user_group_members": [{"user": TARGET}, {"user": MANAGER}],
            }
        ).insert()
        team = f"$GROUP:{group.name}"
        owner = principals_for(TARGET)
        colleague = principals_for(MANAGER)
        cases = (
            ("owner", "$GENERAL", READ),
            ("owner", "$GENERAL", COMMENT),
            ("owner", "$GENERAL", EDIT),
            ("owner", "$GENERAL", NONE),
            ("owner", team, READ),
            ("admin", "$GENERAL", NONE),
        )
        for sharer, principal, role in cases:
            with self.subTest(sharer=sharer, principal=principal, role=role):
                file = create_empty_file(owner, self.folder.name, f"notes-{sharer}-{principal}-{role}.txt")
                grant(file, principal, role, owner if sharer == "owner" else self.admin)

                node = frappe.db.get_value("Drive Node", file, ["name", "root", "path", "kind"], as_dict=True)
                self.assertEqual(effective_role(node, owner), MANAGE)
                self.assertEqual(effective_role(node, colleague), role)
                grant(file, principal, READ, owner)

    def test_the_personal_root_owner_keeps_manage_while_changing_the_level_for_everyone(self):
        owner = principals_for(TARGET)
        colleague = principals_for(MANAGER)
        file = create_empty_file(owner, self.folder.name, "video-plan.sheet")
        node = frappe.db.get_value("Drive Node", file, ["name", "root", "path", "kind"], as_dict=True)

        for role in (EDIT, COMMENT, READ, NONE, COMMENT):
            with self.subTest(role=role):
                grant(file, "$GENERAL", role, owner)
                self.assertEqual(effective_role(node, owner), MANAGE)
                self.assertEqual(effective_role(node, colleague), role)

        revoke(file, "$GENERAL", owner)
        self.assertEqual(effective_role(node, owner), MANAGE)

    def test_denying_everyone_or_a_group_leaves_the_owner_in_full_control(self):
        frappe.set_user("Administrator")
        group = frappe.get_doc(
            {
                "doctype": "User Group",
                "name": f"drive-owner-row-{frappe.generate_hash(length=6)}",
                "user_group_members": [{"user": TARGET}],
            }
        ).insert()
        owner = principals_for(TARGET)
        yesterday = add_to_date(now_datetime(), days=-1)
        cases = (
            (EDIT, None),
            (MANAGE, yesterday),
        )
        for own_role, own_expiry in cases:
            for principal in ("$GENERAL", f"$GROUP:{group.name}"):
                with self.subTest(own_role=own_role, own_expiry=own_expiry, principal=principal):
                    file = create_empty_file(owner, self.folder.name, f"carried-{own_role}-{principal}.doc")
                    frappe.get_doc(
                        {
                            "doctype": "Drive Grant",
                            "node": file,
                            "principal": TARGET,
                            "role": own_role,
                            "expires_on": own_expiry,
                        }
                    ).insert(ignore_permissions=True)

                    grant(file, principal, NONE, self.admin)

                    node = frappe.db.get_value(
                        "Drive Node", file, ["name", "root", "path", "kind"], as_dict=True
                    )
                    self.assertEqual(effective_role(node, owner), MANAGE)
                    rows = frappe.get_all(
                        "Drive Grant",
                        filters={"node": file, "principal": TARGET},
                        fields=["role", "expires_on"],
                    )
                    self.assertEqual([(row.role, row.expires_on) for row in rows], [(own_role, own_expiry)])

    def test_explain_is_authorized_ordered_fresh_and_includes_unheld_rows(self):
        for principal, role in (
            ("$GROUP:manage", MANAGE),
            ("$GROUP:read", READ),
            (UNHELD, EDIT),
        ):
            frappe.get_doc(
                {
                    "doctype": "Drive Grant",
                    "node": self.root.name,
                    "principal": principal,
                    "role": role,
                }
            ).insert(ignore_permissions=True)
        manager = Principals(
            MANAGER,
            (MANAGER, "$GROUP:manage", "$GROUP:read"),
            ("$PUBLIC",),
        )

        first = explain(self.folder, manager)
        frappe.db.set_value(
            "Drive Grant",
            {"node": self.root.name, "principal": "$GROUP:read"},
            "role",
            EDIT,
        )
        second = explain(self.folder, manager)

        self.assertEqual(first["role"], MANAGE)
        self.assertEqual(first["source"], "grant")
        self.assertEqual(first["rows"][0]["depth"], 0)
        self.assertEqual(
            next(row for row in first["rows"] if row["principal"] == UNHELD)["held"],
            False,
        )
        self.assertTrue(next(row for row in first["rows"] if row["principal"] == "$GROUP:manage")["winner"])
        self.assertEqual(
            next(row for row in second["rows"] if row["principal"] == "$GROUP:read")["role"],
            EDIT,
        )

        outsider = Principals(UNHELD, (UNHELD,), ("$PUBLIC",))
        with self.assertRaises(DriveForbidden):
            explain(self.folder, outsider)
        explained_admin = explain(self.folder, self.admin)
        self.assertEqual((explained_admin["role"], explained_admin["source"]), (NONE, "none"))
        system = dataclasses.replace(self.admin, is_system=True)
        self.assertEqual(explain(self.folder, system), {"role": MANAGE, "source": "system", "rows": []})

    def test_public_deny_without_expiry_still_blocks_inherited_read_after_the_old_expiry(self):
        child = self._child(self.folder.name, "Published child")
        manager = Principals(TARGET, (TARGET,), ("$PUBLIC",))
        guest = Principals("Guest", (), ("$PUBLIC",))
        expiry = add_to_date(now_datetime(), days=1)
        grant(self.folder.name, "$PUBLIC", READ, manager)
        grant(child.name, "$PUBLIC", READ, manager, expires_on=expiry)
        self.assertEqual(effective_role(child, guest), READ)

        grant(child.name, "$PUBLIC", NONE, manager, expires_on=None)

        stored = frappe.db.get_value(
            "Drive Grant", {"node": child.name, "principal": "$PUBLIC"}, ["role", "expires_on"]
        )
        self.assertEqual(stored, (NONE, None))
        self.assertEqual(effective_role(child, guest), NONE)
        with patch("suite.drive._core.access.now", return_value=add_to_date(expiry, seconds=1)):
            self.assertEqual(effective_role(self.folder, guest), READ)
            self.assertEqual(effective_role(child, guest), NONE)

    def test_expired_positive_deny_and_link_rows_are_retained_but_inert(self):
        principals = (MANAGER, "$GENERAL", "$PUBLIC", "$LINK:AbCdEfGhIjKlMnOpQrSt12")
        for principal in principals:
            row = frappe.get_doc(
                {
                    "doctype": "Drive Grant",
                    "node": self.folder.name,
                    "principal": principal,
                    "role": READ,
                    "expires_on": "2000-01-01 00:00:00",
                }
            ).insert(ignore_permissions=True)
            self.assertTrue(frappe.db.exists("Drive Grant", row.name))
        deny = frappe.get_doc(
            {
                "doctype": "Drive Grant",
                "node": self.folder.name,
                "principal": "$GROUP:expired-deny",
                "role": NONE,
                "expires_on": "2000-01-01 00:00:00",
            }
        ).insert(ignore_permissions=True)

        holder = Principals(
            MANAGER,
            (MANAGER, "$GROUP:expired-deny", "$GENERAL"),
            ("$PUBLIC",),
        )
        self.assertEqual(effective_role(self.folder, holder), NONE)
        self.assertTrue(frappe.db.exists("Drive Grant", deny.name))


class TestShareLinks(_GrantFixture):
    def _create_password_link(self, password="correct horse", expires_on=None):
        return grant(
            self.folder.name,
            "$LINK",
            EDIT,
            self.admin,
            password=password,
            expires_on=expires_on,
        )

    def _link_principals(self, principal, ticket=None):
        proof = ()
        if ticket:
            exp, mac = ticket.split(".")
            proof = ((principal, exp, mac),)
        return Principals("Guest", (), ("$PUBLIC", principal), link_tickets=proof)

    def test_mint_stores_clear_base62_token_and_only_a_password_hash(self):
        result = self._create_password_link()
        token = result["principal"].removeprefix("$LINK:")
        stored = frappe.db.get_value(
            "Drive Grant",
            result["name"],
            ["principal", "password_hash"],
            as_dict=True,
        )

        self.assertEqual(len(token), 22)
        self.assertTrue(token.isascii() and token.isalnum())
        self.assertEqual(stored.principal, result["principal"])
        self.assertNotEqual(stored.password_hash, "correct horse")
        self.assertTrue(passlibctx.verify("correct horse", stored.password_hash))
        self.assertNotIn("password_hash", result)
        self.assertEqual(result["url"], f"/l/{token}")
        self.assertEqual(len(self._activity(self.folder.name)), 1)

    def test_bare_password_link_is_locked_and_a_current_ticket_authorizes(self):
        result = self._create_password_link()
        token = result["principal"].removeprefix("$LINK:")
        bare = self._link_principals(result["principal"])
        with self.assertRaises(DriveLocked):
            require(self.folder, READ, bare)

        unlocked = unlock_link(token, "correct horse")
        proved = self._link_principals(result["principal"], unlocked["ticket"])
        self.assertEqual(effective_role(self.folder, proved), EDIT)
        require(self.folder, EDIT, proved)
        self.assertEqual(unlocked["ticket"].split(".")[0], str(unlocked["expires"]))

    def test_each_protected_link_ticket_is_checked_once_per_require(self):
        result = self._create_password_link()
        invalid = self._link_principals(
            result["principal"],
            f"{int(datetime.now().timestamp()) + 3600}.{'0' * 64}",
        )
        with patch("suite.drive._core.access.ticket_ok", wraps=ticket_ok) as checked:
            with self.assertRaises(DriveLocked):
                require(self.folder, READ, invalid)
            self.assertEqual(checked.call_count, 1)

        token = result["principal"].removeprefix("$LINK:")
        proved = self._link_principals(result["principal"], unlock_link(token, "correct horse")["ticket"])
        with patch("suite.drive._core.access.ticket_ok", wraps=ticket_ok) as checked:
            with self.assertRaises(DriveForbidden):
                require(self.folder, MANAGE, proved)
            self.assertEqual(checked.call_count, 1)

    def test_a_refusal_names_the_item_only_to_people_who_can_see_it(self):
        grant(self.folder.name, MANAGER, READ, self.admin)
        reader = Principals(MANAGER, (MANAGER,), ("$PUBLIC",))
        stranger = Principals(UNHELD, (UNHELD,), ("$PUBLIC",))
        row = frappe._dict(name=self.folder.name, root=self.root.name, path="", kind="folder")
        with self.assertRaisesRegex(DriveForbidden, "access to Folder$"):
            require(row, EDIT, reader)
        with self.assertRaisesRegex(DriveForbidden, f"access to {self.folder.name}$"):
            grant(self.folder.name, TARGET, READ, stranger)

    def test_unlock_uses_the_password_capability_row_when_a_descendant_deny_exists(self):
        result = self._create_password_link()
        descendant = self._child(self.folder.name, "Denied descendant")
        grant(descendant.name, result["principal"], NONE, self.admin)
        token = result["principal"].removeprefix("$LINK:")

        unlocked = unlock_link(token, "correct horse")
        proved = self._link_principals(result["principal"], unlocked["ticket"])

        require(self.folder, EDIT, proved)
        with self.assertRaises(DriveNotFound):
            require(descendant, READ, proved)

    def test_unlock_rejects_multiple_password_capability_rows_as_ambiguous(self):
        result = self._create_password_link()
        descendant = self._child(self.folder.name, "Duplicate capability")
        frappe.get_doc(
            {
                "doctype": "Drive Grant",
                "node": descendant.name,
                "principal": result["principal"],
                "role": READ,
                "password_hash": passlibctx.hash("other password"),
            }
        ).insert(ignore_permissions=True)

        with self.assertRaises(DriveForbidden):
            unlock_link(result["principal"].removeprefix("$LINK:"), "correct horse")

    def test_locked_and_expired_links_raise_above_inherited_read_but_not_through_own_deny(self):
        result = self._create_password_link()
        bare = self._link_principals(result["principal"])
        grant(self.folder.name, "$PUBLIC", READ, self.admin)

        with self.assertRaises(DriveLocked):
            require(self.folder, EDIT, bare)

        frappe.db.set_value("Drive Grant", result["name"], "expires_on", "2000-01-01 00:00:00")
        with self.assertRaises(DriveLinkExpired):
            require(self.folder, EDIT, bare)

        grant(self.folder.name, MANAGER, NONE, self.admin)
        denied = Principals(
            MANAGER,
            (MANAGER,),
            ("$PUBLIC", result["principal"]),
        )
        with self.assertRaises(DriveNotFound):
            require(self.folder, READ, denied)

    def test_password_change_invalidates_old_ticket_without_deleting_the_row(self):
        result = self._create_password_link()
        token = result["principal"].removeprefix("$LINK:")
        ticket = unlock_link(token, "correct horse")["ticket"]
        grant(
            self.folder.name,
            result["principal"],
            EDIT,
            self.admin,
            password="new password",
        )

        with self.assertRaises(DriveLocked):
            require(self.folder, READ, self._link_principals(result["principal"], ticket))
        self.assertTrue(frappe.db.exists("Drive Grant", result["name"]))

    def test_rotate_keeps_the_same_row_and_settings_but_invalidates_old_credentials(self):
        expiry = add_to_date(now_datetime(), days=1)
        created = self._create_password_link(expires_on=expiry)
        old_principal = created["principal"]
        old_token = old_principal.removeprefix("$LINK:")
        old_ticket = unlock_link(old_token, "correct horse")["ticket"]
        old_hash = frappe.db.get_value("Drive Grant", created["name"], "password_hash")
        before_activity = len(self._activity(self.folder.name))

        rotated = rotate_link(created["name"], self.admin)

        self.assertEqual(rotated["name"], created["name"])
        self.assertNotEqual(rotated["principal"], old_principal)
        self.assertEqual(rotated["role"], EDIT)
        self.assertEqual(getattr(rotated["expires_on"], "date", lambda: None)(), expiry.date())
        self.assertEqual(frappe.db.get_value("Drive Grant", created["name"], "password_hash"), old_hash)
        self.assertFalse(frappe.db.exists("Drive Grant", {"principal": old_principal}))
        with self.assertRaises(DriveNotFound):
            require(self.folder, READ, self._link_principals(old_principal, old_ticket))

        new_principal = rotated["principal"]
        with self.assertRaises(DriveLocked):
            require(self.folder, READ, self._link_principals(new_principal, old_ticket))
        rows = self._activity(self.folder.name)
        self.assertEqual(len(rows), before_activity + 1)
        self.assertEqual(rows[-1].action, "share_edit")
        self.assertEqual(rows[-1].detail["old_principal"], old_principal)
        self.assertEqual(rows[-1].detail["new_principal"], new_principal)

    def test_unlock_fifth_failure_sets_the_lockout_and_sixth_skips_verification(self):
        created = self._create_password_link()
        token = created["principal"].removeprefix("$LINK:")
        cache_key = f"drive:link_unlock:{token}"
        frappe.cache.delete_value(cache_key)
        self.addCleanup(frappe.cache.delete_value, cache_key)

        with patch("suite.drive._core.access.passlibctx.verify", return_value=False) as verify:
            for _ in range(4):
                with self.assertRaises(DriveLocked):
                    unlock_link(token, "wrong")
            with self.assertRaises(frappe.RateLimitExceededError):
                unlock_link(token, "wrong")
            self.assertEqual(verify.call_count, 5)
            with self.assertRaises(frappe.RateLimitExceededError):
                unlock_link(token, "correct horse")
            self.assertEqual(verify.call_count, 5)
        raw_key = frappe.cache.make_key(cache_key)
        self.assertEqual(frappe.cache.get(raw_key), b"locked")
        self.assertGreater(frappe.cache.ttl(raw_key), 0)
        self.assertLessEqual(frappe.cache.ttl(raw_key), UNLOCK_WINDOW_SECONDS)

    def test_the_lockout_seconds_describe_the_bucket_that_refused(self):
        created = self._create_password_link()
        token = created["principal"].removeprefix("$LINK:")
        cache_key = f"drive:link_unlock:{token}"
        raw_key = frappe.cache.make_key(cache_key)
        frappe.cache.set(raw_key, b"locked", ex=300)
        self.addCleanup(frappe.cache.delete_value, cache_key)
        release = redis.lock.Lock.release

        def release_then_replace(lock):
            release(lock)
            frappe.cache.set(raw_key, b"1", ex=UNLOCK_WINDOW_SECONDS)

        with patch.object(redis.lock.Lock, "release", release_then_replace):
            with self.assertRaises(frappe.RateLimitExceededError) as caught:
                unlock_link(token, "correct horse")
        self.assertIn(caught.exception.retry_after, range(299, 301))

    def test_parallel_failures_atomically_exhaust_one_shared_bucket(self):
        token = "AtomicFailureBucket123"
        cache_key = f"drive:link_unlock:{token}"
        raw_key = frappe.cache.make_key(cache_key)
        frappe.cache.delete_value(cache_key)
        self.addCleanup(frappe.cache.delete_value, cache_key)
        cache = frappe.cache()
        raw_lock_key = frappe.cache.make_key(f"drive:link_unlock:lock:{token}")

        with patch("suite.drive._core.access.passlibctx.verify", return_value=False) as verify:
            with ThreadPoolExecutor(max_workers=12) as pool:
                results = list(
                    pool.map(
                        lambda _index: _verify_link_password(
                            cache,
                            raw_key,
                            raw_lock_key,
                            "wrong",
                            "password-hash",
                        ),
                        range(12),
                    )
                )

        kinds = [result.kind for result in results]
        self.assertEqual(kinds.count("failed"), 4)
        self.assertEqual(kinds.count("locked"), 8)
        self.assertEqual(verify.call_count, 5)
        self.assertEqual(frappe.cache.get(raw_key), b"locked")

    def test_fifth_failure_cannot_be_cleared_by_an_interleaved_success(self):
        token = "InterleavedBoundary12"
        cache_key = f"drive:link_unlock:{token}"
        raw_key = frappe.cache.make_key(cache_key)
        raw_lock_key = frappe.cache.make_key(f"drive:link_unlock:lock:{token}")
        cache = frappe.cache()
        cache.set(raw_key, b"4", ex=UNLOCK_WINDOW_SECONDS)
        self.addCleanup(frappe.cache.delete_value, cache_key)
        failure_verifying = Event()
        allow_failure = Event()

        def verify(password, _password_hash):
            if password == "wrong":
                failure_verifying.set()
                allow_failure.wait(timeout=10)
                return False
            return True

        def attempt(password):
            return _verify_link_password(
                cache,
                raw_key,
                raw_lock_key,
                password,
                "password-hash",
            )

        with patch("suite.drive._core.access.passlibctx.verify", side_effect=verify) as mocked:
            with ThreadPoolExecutor(max_workers=2) as pool:
                failure = pool.submit(attempt, "wrong")
                self.assertTrue(failure_verifying.wait(timeout=10))
                success = pool.submit(attempt, "correct")
                allow_failure.set()
                self.assertEqual(failure.result(timeout=10).kind, "locked")
                self.assertEqual(success.result(timeout=10).kind, "locked")

        self.assertEqual(mocked.call_count, 1)
        self.assertEqual(cache.get(raw_key), b"locked")

    def test_successful_unlock_clears_failures(self):
        created = self._create_password_link()
        token = created["principal"].removeprefix("$LINK:")
        cache_key = f"drive:link_unlock:{token}"
        raw_key = frappe.cache.make_key(cache_key)
        frappe.cache.set(raw_key, b"4", ex=900)

        unlock_link(token, "correct horse")

        self.assertIsNone(frappe.cache.get(raw_key))

    def test_expired_link_is_retained_and_returns_expired_not_locked(self):
        created = self._create_password_link(expires_on=add_to_date(now_datetime(), days=1))
        token = created["principal"].removeprefix("$LINK:")
        frappe.db.set_value("Drive Grant", created["name"], "expires_on", "2000-01-01 00:00:00")

        with self.assertRaises(DriveLinkExpired):
            unlock_link(token, "correct horse")
        with self.assertRaises(DriveLinkExpired):
            require(self.folder, READ, self._link_principals(created["principal"]))
        self.assertTrue(frappe.db.exists("Drive Grant", created["name"]))

    def test_expired_unpassworded_link_also_returns_expired(self):
        created = grant(self.folder.name, "$LINK", READ, self.admin)
        token = created["principal"].removeprefix("$LINK:")
        frappe.db.set_value("Drive Grant", created["name"], "expires_on", "2000-01-01 00:00:00")

        with self.assertRaises(DriveLinkExpired):
            unlock_link(token, "unused")

    def test_a_token_that_names_only_deny_rows_is_not_a_link(self):
        created = grant(self.folder.name, "$LINK", READ, self.admin)
        token = created["principal"].removeprefix("$LINK:")
        child = self._child(self.folder.name, "Denied")
        grant(child.name, created["principal"], NONE, self.admin)
        revoke(self.folder.name, created["principal"], self.admin)

        with self.assertRaises(DriveNotFound):
            unlock_link(token, "unused")
        with self.assertRaises(DriveNotFound):
            resolve_link(token)

    def test_a_caller_may_not_invent_a_share_link_token(self):
        with self.assertRaises(frappe.ValidationError):
            grant(self.folder.name, "$LINK:" + "a" * 22, READ, self.admin)
        self.assertFalse(frappe.db.exists("Drive Grant", {"principal": "$LINK:" + "a" * 22}))

    def test_a_token_already_addressing_a_node_cannot_be_borrowed_by_another(self):
        created = grant(self.folder.name, "$LINK", READ, self.admin)
        elsewhere = create_root(kind="Personal", title="Borrower root", user=MANAGER)

        with self.assertRaises(DriveForbidden):
            grant(elsewhere.name, created["principal"], READ, self.admin)
        rows = frappe.get_all("Drive Grant", filters={"principal": created["principal"]}, pluck="node")
        self.assertEqual(rows, [self.folder.name])

    def test_the_owning_node_may_still_update_its_own_link(self):
        created = grant(self.folder.name, "$LINK", READ, self.admin)

        updated = grant(self.folder.name, created["principal"], EDIT, self.admin)

        self.assertEqual(updated["name"], created["name"])
        self.assertEqual(updated["role"], EDIT)

    def test_a_grant_is_rewritten_and_removed_by_its_id(self):
        created = grant(self.folder.name, "$LINK", READ, self.admin)

        updated = update_grant(created["name"], self.admin, role=EDIT)
        self.assertEqual(
            (updated["name"], updated["principal"], updated["role"]),
            (created["name"], created["principal"], EDIT),
        )
        self.assertEqual(frappe.db.get_value("Drive Grant", created["name"], "role"), EDIT)

        self.assertEqual(revoke_grant(created["name"], self.admin), 1)
        self.assertFalse(frappe.db.exists("Drive Grant", created["name"]))
        with self.assertRaises(DriveNotFound):
            update_grant(created["name"], self.admin, role=READ)
        with self.assertRaises(DriveNotFound):
            revoke_grant(created["name"], self.admin)

    def test_a_grant_rewrite_by_id_is_gated_like_the_write_it_repeats(self):
        created = grant(self.folder.name, "$LINK", READ, self.admin)
        outsider = Principals(UNHELD, (UNHELD,), ("$PUBLIC",))
        with self.assertRaises(DriveForbidden):
            update_grant(created["name"], outsider, role=EDIT)
        with self.assertRaises(DriveForbidden):
            revoke_grant(created["name"], outsider)
        self.assertEqual(frappe.db.get_value("Drive Grant", created["name"], "role"), READ)

    def test_revoke_counts_the_row_it_removed_and_zero_when_there_was_none(self):
        grant(self.folder.name, MANAGER, EDIT, self.admin)
        self.assertEqual(revoke(self.folder.name, MANAGER, self.admin), 1)
        self.assertEqual(revoke(self.folder.name, MANAGER, self.admin), 0)

    def test_a_deny_naming_a_link_stays_legal_on_a_descendant(self):
        created = grant(self.folder.name, "$LINK", READ, self.admin)
        child = self._child(self.folder.name, "Cut")

        denied = grant(child.name, created["principal"], NONE, self.admin)

        self.assertEqual(denied["role"], NONE)
        self.assertEqual(resolve_link(created["principal"].removeprefix("$LINK:"))["node"], self.folder.name)


class TestProducerLinks(_GrantFixture):
    """`suite.drive`'s share links for a producer that hands the token out itself."""

    def _holder(self, token: str) -> Principals:
        return Principals("Guest", (), ("$PUBLIC", f"$LINK:{token}"))

    def _later(self):
        return add_to_date(now_datetime(), hours=1)

    def test_a_link_opens_the_node_at_its_role_until_it_is_revoked(self):
        frappe.set_user(TARGET)
        link = drive.create_link(self.folder.name, READ, expires_on=self._later())
        holder = self._holder(link["token"])

        require(self.folder, READ, holder)
        with self.assertRaises(DriveForbidden):
            require(self.folder, EDIT, holder)

        self.assertTrue(drive.revoke_link(link["grant"]))
        with self.assertRaises(DriveNotFound):
            require(self.folder, READ, holder)
        self.assertFalse(drive.revoke_link(link["grant"]))

    def test_revoking_a_link_never_removes_a_persons_grant(self):
        person = grant(self.folder.name, MANAGER, READ, self.admin)
        frappe.set_user(TARGET)

        self.assertFalse(drive.revoke_link(person["name"]))

        self.assertTrue(frappe.db.exists("Drive Grant", person["name"]))

    def test_rotating_a_link_shuts_out_the_old_token_and_keeps_its_role(self):
        frappe.set_user(TARGET)
        link = drive.create_link(self.folder.name, EDIT, expires_on=self._later())

        rotated = drive.rotate_link(link["grant"])

        self.assertEqual(rotated["grant"], link["grant"])
        with self.assertRaises(DriveNotFound):
            require(self.folder, READ, self._holder(link["token"]))
        require(self.folder, EDIT, self._holder(rotated["token"]))

    def test_an_editor_who_cannot_manage_can_neither_mint_nor_revoke_a_link(self):
        grant(self.folder.name, MANAGER, EDIT, self.admin)
        frappe.set_user(TARGET)
        link = drive.create_link(self.folder.name, READ, expires_on=self._later())

        frappe.set_user(MANAGER)
        with self.assertRaises(DriveForbidden):
            drive.create_link(self.folder.name, READ, expires_on=self._later())
        with self.assertRaises(DriveForbidden):
            drive.revoke_link(link["grant"])
        require(self.folder, READ, self._holder(link["token"]))


class TestPublicLinksTurnedOff(_GrantFixture):
    """While the workspace does not allow public links, `$PUBLIC` and share links open nothing and
    cannot be created, but their rows stay and can still be removed."""

    def setUp(self):
        super().setUp()
        self.owner = Principals(TARGET, (TARGET, "$GENERAL"), ("$PUBLIC",))
        self.member = Principals(MANAGER, (MANAGER, "$GENERAL"), ("$PUBLIC",))

    def _holder(self, link: dict) -> Principals:
        return Principals("Guest", (), ("$PUBLIC", link["principal"]))

    def test_links_and_public_access_pause_and_come_back_unchanged(self):
        link = grant(self.folder.name, "$LINK", EDIT, self.admin)
        grant(self.folder.name, "$PUBLIC", READ, self.admin)
        grant(self.folder.name, MANAGER, COMMENT, self.admin)
        token = link["principal"].removeprefix("$LINK:")

        set_public_links(self, False)

        self.assertEqual(effective_role(self.folder, self._holder(link)), NONE)
        with self.assertRaises(DriveNotFound):
            require(self.folder, READ, self._holder(link))
        with self.assertRaises(DriveNotFound):
            require(self.folder, READ, Principals("Guest", (), ("$PUBLIC",)))
        with self.assertRaises(DriveNotFound):
            resolve_link(token)
        self.assertEqual(effective_role(self.folder, self.owner), MANAGE)
        self.assertEqual(effective_role(self.folder, self.member), COMMENT)
        self.assertEqual(frappe.db.count("Drive Grant", {"node": self.folder.name}), 3)

        set_public_links(self, True)

        self.assertEqual(effective_role(self.folder, self._holder(link)), EDIT)
        self.assertEqual(effective_role(self.folder, Principals("Guest", (), ("$PUBLIC",))), READ)
        self.assertEqual(resolve_link(token)["node"], self.folder.name)

    def test_a_password_link_is_not_found_and_its_password_is_never_checked(self):
        link = grant(self.folder.name, "$LINK", READ, self.admin, password="correct horse")
        token = link["principal"].removeprefix("$LINK:")
        set_public_links(self, False)

        with patch("suite.drive._core.access._verify_link_password") as verify:
            for password in ("correct horse", "wrong"):
                with self.subTest(password=password), self.assertRaises(DriveNotFound):
                    unlock_link(token, password)
        verify.assert_not_called()

    def test_nothing_new_opens_to_the_public_but_paused_links_can_be_removed_or_denied(self):
        link = grant(self.folder.name, "$LINK", READ, self.admin)
        grant(self.folder.name, "$PUBLIC", READ, self.admin)
        child = self._child(self.folder.name, "Inside")
        set_public_links(self, False)

        refusals = {
            "a new link": lambda: grant(self.folder.name, "$LINK", READ, self.admin),
            "a new denying link": lambda: grant(self.folder.name, "$LINK", NONE, self.admin),
            "publishing": lambda: grant(child.name, "$PUBLIC", READ, self.admin),
            "a link's new role": lambda: update_grant(link["name"], self.admin, role=EDIT),
            "a link's new expiry": lambda: update_grant(
                link["name"], self.admin, role=READ, expires_on=add_to_date(now_datetime(), days=1)
            ),
            "a link's new URL": lambda: rotate_link(link["name"], self.admin),
        }
        for name, refused in refusals.items():
            with self.subTest(name):
                self._assert_no_mutation(refused, DriveForbidden)
        self.assertEqual(frappe.db.get_value("Drive Grant", link["name"], "principal"), link["principal"])

        self.assertEqual(grant(child.name, "$PUBLIC", NONE, self.admin)["role"], NONE)
        self.assertEqual(grant(child.name, link["principal"], NONE, self.admin)["role"], NONE)
        self.assertEqual(revoke_grant(link["name"], self.admin), 1)
        self.assertEqual(revoke(self.folder.name, "$PUBLIC", self.admin), 1)

    def test_an_explanation_does_not_count_paused_public_access(self):
        grant(self.folder.name, "$PUBLIC", READ, self.admin)
        set_public_links(self, False)

        explained = explain(self.folder, self.admin, subject=Principals("$PUBLIC", (), ("$PUBLIC",)))

        self.assertEqual(explained["role"], NONE)
        self.assertFalse(any(row["held"] for row in explained["rows"]))


class TestGrantFixtureIsolation(_GrantFixture):
    """The fixture, not the `User` insert hook, owns the target root."""

    def test_dropping_a_provisioned_root_removes_the_whole_pair(self):
        ensure_user(UNHELD)
        provisioned = personal_root_for(UNHELD)
        self.assertIsNotNone(provisioned)

        drop_personal_root(UNHELD)

        self.assertIsNone(personal_root_for(UNHELD))
        self.assertFalse(frappe.db.exists("Drive Root", provisioned))
        self.assertFalse(frappe.db.exists("Drive Node", provisioned))
        self.assertFalse(frappe.db.exists("Drive Grant", {"node": provisioned}))

    def test_the_fixture_root_is_the_only_active_personal_root_for_the_target(self):
        self.assertEqual(personal_root_for(TARGET), self.root.name)
        self.assertEqual(frappe.db.count("Drive Root", {"user": TARGET, "state": "Active"}), 1)


SHARED_WITH = "drive-grant-shared-with@example.com"
OUTSIDER = "drive-grant-outsider@example.com"


class TestInheritedGrantsPasswordsAndShareEmail(_GrantFixture):
    """Issue 44: the share dialog's inherited rows, password patching, and share email."""

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(SHARED_WITH)
        drop_personal_root(SHARED_WITH)

    def setUp(self):
        super().setUp()
        self.addCleanup(self._drop_mail, (SHARED_WITH, OUTSIDER))

    def _drop_mail(self, recipients):
        queued = frappe.get_all(
            "Email Queue Recipient", filters={"recipient": ["in", recipients]}, pluck="parent"
        )
        if queued:
            frappe.db.delete("Email Queue Recipient", {"parent": ["in", queued]})
            frappe.db.delete("Email Queue", {"name": ["in", queued]})

    def _committed(self, operation):
        """Run `operation`, then commit's callbacks; answer its result and the mail jobs pushed."""
        with patch("frappe.enqueue") as enqueue:
            result = operation()
            frappe.db.after_commit.run()
        jobs = [
            {key: value for key, value in call.kwargs.items() if key != "queue"}
            for call in enqueue.call_args_list
            if call.args and call.args[0] == "suite.drive._core.activity.send_share_email"
        ]
        return result, jobs

    def _send(self, jobs):
        """Run share-mail jobs as a worker would."""
        from suite.drive._core import activity

        muted = frappe.flags.mute_emails
        frappe.flags.mute_emails = True
        self.addCleanup(setattr, frappe.flags, "mute_emails", muted)
        for job in jobs:
            activity.send_share_email(**job)

    def _mail_to(self, recipient) -> list[str]:
        """Answer the decoded text of every queued email for one address."""
        import email

        bodies = []
        for parent in frappe.get_all(
            "Email Queue Recipient", filters={"recipient": recipient}, pluck="parent", order_by="creation"
        ):
            message = email.message_from_string(frappe.db.get_value("Email Queue", parent, "message"))
            text = str(message["Subject"] or "")
            for part in message.walk():
                payload = part.get_payload(decode=True)
                if payload:
                    text += payload.decode()
            bodies.append(text)
        return bodies

    def _grant_row(self, node, principal):
        return frappe.db.get_value(
            "Drive Grant",
            {"node": node, "principal": principal},
            ["name", "role", "expires_on", "password_hash", "sent_to"],
            as_dict=True,
        )

    def test_inherited_rows_come_from_every_ancestor_nearest_first(self):
        from suite.drive._core.access import grants_for

        frappe.db.set_value("Drive Node", self.folder.name, "title", "Middle folder")
        leaf = self._child(self.folder.name, "Leaf")
        rows = (
            (self.root.name, "$GROUP:root-readers", READ, None),
            (self.root.name, "$GROUP:root-expired", EDIT, "2000-01-01 00:00:00"),
            (self.folder.name, UNHELD, NONE, None),
            (self.folder.name, "$GENERAL", READ, None),
            (leaf.name, "$GROUP:leaf-deny", NONE, None),
        )
        for node, principal, role, expires_on in rows:
            frappe.get_doc(
                {
                    "doctype": "Drive Grant",
                    "node": node,
                    "principal": principal,
                    "role": role,
                    "expires_on": expires_on,
                }
            ).insert(ignore_permissions=True)

        answer = grants_for(leaf.name, self.admin, inherited=True)

        self.assertEqual(
            [(row["node"], row["principal"], row["role"]) for row in answer["grants"]],
            [(leaf.name, "$GROUP:leaf-deny", NONE)],
        )
        listed = [
            (row["source_node"], row["grant"]["principal"], row["grant"]["role"])
            for row in answer["inherited"]
        ]
        root_title = frappe.db.get_value("Drive Node", self.root.name, "title")
        self.assertEqual(
            listed[:2],
            [(self.folder.name, "$GENERAL", READ), (self.folder.name, UNHELD, NONE)],
        )
        self.assertIn((self.root.name, "$GROUP:root-readers", READ), listed[2:])
        self.assertTrue(all(node == self.root.name for node, _, _ in listed[2:]))
        self.assertNotIn("$GROUP:root-expired", [principal for _, principal, _ in listed])
        self.assertEqual(
            {row["source_node"]: row["source_title"] for row in answer["inherited"]},
            {self.folder.name: "Middle folder", self.root.name: root_title},
        )
        self.assertTrue(all("password_hash" not in row["grant"] for row in answer["inherited"]))

        self.assertNotIn("inherited", grants_for(leaf.name, self.admin))
        self.assertEqual(grants_for(self.root.name, self.admin, inherited=True)["inherited"], [])
        outsider = Principals(UNHELD, (UNHELD,), ("$PUBLIC",))
        with self.assertRaises(DriveNotFound):
            grants_for(leaf.name, outsider, inherited=True)

    def test_the_listing_names_the_personal_root_owner(self):
        from suite.drive._core.access import grants_for

        for node in (self.root.name, self.folder.name):
            self.assertEqual(grants_for(node, self.admin)["owner"], TARGET)

    def test_a_link_password_is_kept_cleared_and_set(self):
        created = grant(self.folder.name, "$LINK", READ, self.admin, password="first secret")
        principal = created["principal"]
        first_hash = self._grant_row(self.folder.name, principal).password_hash

        expiry = add_to_date(now_datetime(), days=2)
        kept = grant(self.folder.name, principal, READ, self.admin, expires_on=expiry)
        self.assertTrue(kept["has_password"])
        self.assertEqual(self._grant_row(self.folder.name, principal).password_hash, first_hash)
        self.assertEqual(self._activity(self.folder.name)[-1].detail["has_password"], True)

        grant(self.folder.name, principal, READ, self.admin, password="second secret")
        stored = self._grant_row(self.folder.name, principal).password_hash
        self.assertTrue(passlibctx.verify("second secret", stored))

        cleared = grant(self.folder.name, principal, EDIT, self.admin, password=None)
        row = self._grant_row(self.folder.name, principal)
        self.assertFalse(cleared["has_password"])
        self.assertFalse(row.password_hash)
        self.assertIsNone(row.expires_on)
        self.assertEqual(row.role, EDIT)
        self.assertEqual(self._activity(self.folder.name)[-1].detail["has_password"], False)

        written = grant(self.folder.name, SHARED_WITH, READ, self.admin, password=None)
        self.assertFalse(written["has_password"])
        with self.assertRaises(DriveForbidden):
            grant(self.folder.name, SHARED_WITH, READ, self.admin, password="secret")

    def test_a_link_sent_to_an_address_is_stored_and_mailed_once_per_send(self):
        (first, second), jobs = self._committed(
            lambda: [grant(self.folder.name, "$LINK", READ, self.admin, send_to=OUTSIDER) for _ in range(2)]
        )
        self.assertEqual(len(jobs), 2)
        self._send(jobs)

        self.assertNotEqual(first["principal"], second["principal"])
        for written in (first, second):
            self.assertEqual(written["sent_to"], OUTSIDER)
            self.assertEqual(self._grant_row(self.folder.name, written["principal"]).sent_to, OUTSIDER)
        mail = self._mail_to(OUTSIDER)
        self.assertEqual(len(mail), 2)
        self.assertTrue(any(frappe.utils.get_url(first["url"]) in body for body in mail))
        self.assertTrue(any(frappe.utils.get_url(second["url"]) in body for body in mail))
        self.assertTrue(all("Folder" in body for body in mail))

    def test_send_to_is_refused_on_anything_but_a_new_link(self):
        existing = grant(self.folder.name, "$LINK", READ, self.admin)
        for principal, send_to in (
            (SHARED_WITH, OUTSIDER),
            (existing["principal"], OUTSIDER),
            ("$PUBLIC", OUTSIDER),
            ("$LINK", "not an address"),
            ("$LINK", f"{OUTSIDER}, {SHARED_WITH}"),
            ("$LINK", f"{OUTSIDER},{SHARED_WITH}"),
            ("$LINK", f"{OUTSIDER}\n{SHARED_WITH}"),
            ("$LINK", f"{OUTSIDER}; {SHARED_WITH}"),
            ("$LINK", f"Outsider <{OUTSIDER}>"),
            ("$LINK", f" {OUTSIDER}"),
        ):
            _, jobs = self._committed(
                lambda principal=principal, send_to=send_to: self._assert_no_mutation(
                    lambda: grant(self.folder.name, principal, READ, self.admin, send_to=send_to),
                    frappe.ValidationError,
                )
            )
            self.assertEqual(jobs, [], send_to)

    def test_notify_mails_the_user_once_and_is_never_stored(self):
        _, jobs = self._committed(lambda: grant(self.folder.name, SHARED_WITH, EDIT, self.admin))
        self.assertEqual(jobs, [])

        written, jobs = self._committed(
            lambda: grant(self.folder.name, SHARED_WITH, READ, self.admin, notify=True)
        )
        self.assertEqual(len(jobs), 1)
        self._send(jobs)

        mail = self._mail_to(SHARED_WITH)
        self.assertEqual(len(mail), 1)
        self.assertIn(frappe.utils.get_url(node_url(self.folder.name)), mail[0])
        self.assertIn("Folder", mail[0])
        self.assertNotIn("notify", written)
        self.assertIsNone(written["sent_to"])
        self.assertEqual(
            frappe.get_all(
                "Drive Notification",
                filters={
                    "to_user": SHARED_WITH,
                    "activity": ["in", [row.name for row in self._activity(self.folder.name)]],
                },
                pluck="activity",
            ),
            [self._activity(self.folder.name)[-1].name],
        )

    def test_suite_cloud_sends_the_share_mail_by_type(self):
        from suite.drive._core import activity

        _, jobs = self._committed(lambda: grant(self.folder.name, SHARED_WITH, READ, self.admin, notify=True))
        self.enterContext(patch("requests.Session.request", side_effect=requests.ConnectionError))
        config = {
            "suite_cloud_url": "https://cloud.example.test",
            "suite_cloud_tenant": "tenant",
            "suite_cloud_secret": "secret",
        }
        with patch.dict(frappe.local.conf, config):
            frappe.local.request_cache.clear()
            with patch("frappe.enqueue") as enqueue:
                activity.send_share_email(**jobs[0])
            frappe.local.request_cache.clear()

        kwargs = enqueue.call_args.kwargs
        self.assertEqual(enqueue.call_args.args[0], "suite.suite_core.suite_email.send_in_background")
        self.assertEqual((kwargs["email_type"], kwargs["recipient"]), ("drive-share", SHARED_WITH))
        self.assertEqual(
            kwargs["params"],
            {
                "sharer": frappe.utils.get_fullname(self.admin.user),
                "item_type": "folder",
                "item_name": frappe.db.get_value("Drive Node", self.folder.name, "title"),
                "link": frappe.utils.get_url(node_url(self.folder.name)),
            },
        )
        self.assertEqual(self._mail_to(SHARED_WITH), [])

    def test_notify_on_a_principal_that_is_not_a_user_is_refused(self):
        self._assert_no_mutation(
            lambda: grant(self.folder.name, "$PUBLIC", READ, self.admin, notify=True),
            frappe.ValidationError,
        )

    def test_a_mail_that_cannot_be_queued_never_fails_the_grant(self):
        with patch("frappe.enqueue", side_effect=RuntimeError("redis down")) as enqueue:
            written = grant(self.folder.name, SHARED_WITH, READ, self.admin, notify=True)
            frappe.db.after_commit.run()
        self.assertTrue(enqueue.called)
        self.assertTrue(frappe.db.exists("Drive Grant", written["name"]))

    def test_an_ancestor_link_shows_its_secrets_only_to_a_manager_of_that_ancestor(self):
        from suite.drive._core.access import grants_for

        leaf = self._child(self.folder.name, "Leaf")
        token = "AbCdEfGhIjKlMnOpQrSt34"
        for node, principal, role, sent_to in (
            (self.folder.name, f"$LINK:{token}", READ, OUTSIDER),
            (leaf.name, MANAGER, MANAGE, None),
        ):
            frappe.get_doc(
                {
                    "doctype": "Drive Grant",
                    "node": node,
                    "principal": principal,
                    "role": role,
                    "sent_to": sent_to,
                }
            ).insert(ignore_permissions=True)
        manager = Principals(MANAGER, (MANAGER,), ("$PUBLIC",))
        outsider = Principals(OUTSIDER, (OUTSIDER,), ("$PUBLIC",))

        answer = grants_for(leaf.name, manager, inherited=True, resolve_subject=lambda: outsider)
        link = next(row for row in answer["inherited"] if row["grant"]["principal"].startswith("$LINK"))
        self.assertTrue(link["redacted"])
        self.assertEqual(
            link["grant"],
            {
                "node": self.folder.name,
                "principal": "$LINK",
                "role": READ,
                "expires_on": None,
                "has_password": False,
            },
        )
        self.assertEqual((link["source_node"], link["source_title"]), (self.folder.name, "Folder"))
        explain_link = next(
            row
            for row in answer["explain"]["rows"]
            if row["node"] == self.folder.name and row["role"] == READ
        )
        self.assertEqual(explain_link["principal"], "$LINK")
        self.assertFalse(explain_link["held"])
        self.assertNotIn(token, repr(answer))
        self.assertNotIn(OUTSIDER, repr(answer))

        holder = Principals(OUTSIDER, (OUTSIDER,), ("$PUBLIC", f"$LINK:{token}"))
        explained_holder = explain(leaf, manager, subject=holder)
        holder_link = next(
            row for row in explained_holder["rows"] if row["node"] == self.folder.name and row["role"] == READ
        )
        self.assertEqual(holder_link["principal"], "$LINK")
        self.assertTrue(holder_link["held"])
        self.assertTrue(holder_link["winner"])
        self.assertEqual(explained_holder["role"], READ)
        self.assertNotIn(token, repr(explained_holder))

        frappe.get_doc(
            {"doctype": "Drive Grant", "node": self.folder.name, "principal": MANAGER, "role": MANAGE}
        ).insert(ignore_permissions=True)
        answer = grants_for(leaf.name, manager, inherited=True, resolve_subject=lambda: outsider)
        link = next(row for row in answer["inherited"] if row["grant"]["principal"].startswith("$LINK"))
        self.assertFalse(link["redacted"])
        self.assertEqual(link["grant"]["principal"], f"$LINK:{token}")
        self.assertEqual(link["grant"]["url"], f"/l/{token}")
        self.assertEqual(link["grant"]["sent_to"], OUTSIDER)
        explain_link = next(
            row
            for row in answer["explain"]["rows"]
            if row["node"] == self.folder.name and row["role"] == READ
        )
        self.assertEqual(explain_link["principal"], f"$LINK:{token}")


GROUP_OWNER = "drive-group-owner@example.com"
GROUP_MEMBER = "drive-group-member@example.com"


class TestGroupGrantFollowsMembership(IntegrationTestCase):
    """A `$GROUP` grant reaches whoever is in the group at the moment of asking.

    Each step changes the group the way an admin does in the desk, then asks
    again in the same process, as the next request would.
    """

    def setUp(self):
        super().setUp()
        ensure_user(GROUP_OWNER)
        ensure_user(GROUP_MEMBER)
        self.addCleanup(frappe.set_user, "Administrator")
        frappe.set_user("Administrator")
        self.group = frappe.get_doc(
            {
                "doctype": "User Group",
                "name": f"drive-team-{frappe.generate_hash(length=6)}",
                "user_group_members": [{"user": GROUP_OWNER}],
            }
        )
        self.group.insert()
        frappe.set_user(GROUP_OWNER)
        owner = principals_for(GROUP_OWNER)
        self.folder = create_folder(owner, provision_personal_root(GROUP_OWNER), "Team folder")
        grant(self.folder, f"$GROUP:{self.group.name}", READ, owner)

    def _member_can_read(self) -> bool:
        frappe.set_user(GROUP_MEMBER)
        try:
            drive.check(self.folder, READ)
        except DriveNotFound:
            return False
        finally:
            frappe.set_user("Administrator")
        return True

    def _set_members(self, *users: str) -> None:
        self.group.set("user_group_members", [{"user": user} for user in (GROUP_OWNER, *users)])
        self.group.save()

    def test_adding_removing_and_deleting_decide_the_next_check(self):
        self.assertFalse(self._member_can_read(), "not a member yet")

        self._set_members(GROUP_MEMBER)
        self.assertTrue(self._member_can_read(), "added to the group")

        self._set_members()
        self.assertFalse(self._member_can_read(), "removed from the group")

        self._set_members(GROUP_MEMBER)
        self.assertTrue(self._member_can_read(), "added back")
        self.group.delete()
        self.assertFalse(self._member_can_read(), "the group is deleted")


UPLOADER = "drive-uploader@example.com"
FOLDER_MANAGER = "drive-folder-manager@example.com"


class TestTheFolderManagerDecidesAnUploadersAccess(IntegrationTestCase):
    """An uploader's creator grant is an ordinary grant: the folder's manager may change it.

    `owner` records who uploaded the file. It gives them nothing once the
    manager takes their grants away.
    """

    def setUp(self):
        super().setUp()
        ensure_user(UPLOADER)
        ensure_user(FOLDER_MANAGER)
        self.addCleanup(frappe.set_user, "Administrator")
        frappe.set_user(FOLDER_MANAGER)
        self.manager = principals_for(FOLDER_MANAGER)
        self.folder = create_folder(
            self.manager,
            provision_personal_root(FOLDER_MANAGER),
            f"Drop box {frappe.generate_hash(length=6)}",
        )
        grant(self.folder, UPLOADER, UPLOAD, self.manager)
        frappe.set_user(UPLOADER)
        self.file = create_empty_file(principals_for(UPLOADER), self.folder, "notes.txt")
        frappe.set_user(FOLDER_MANAGER)

    def _uploader_holds(self, role: int) -> bool:
        frappe.set_user(UPLOADER)
        try:
            drive.check(self.file, role)
        except DriveNotFound, DriveForbidden:
            return False
        finally:
            frappe.set_user(FOLDER_MANAGER)
        return True

    def test_the_uploader_starts_with_edit_on_their_file(self):
        self.assertEqual(frappe.db.get_value("Drive Node", self.file, "owner"), UPLOADER)
        self.assertTrue(self._uploader_holds(EDIT))

    def test_a_group_given_manage_on_the_folder_reaches_the_uploaders_own_file(self):
        group = frappe.get_doc(
            {
                "doctype": "User Group",
                "name": f"drive-finance-{frappe.generate_hash(length=6)}",
                "user_group_members": [{"user": UPLOADER}],
            }
        ).insert(ignore_permissions=True)
        team = f"$GROUP:{group.name}"
        grant(self.folder, team, MANAGE, self.manager)

        self.assertTrue(self._uploader_holds(MANAGE))
        page = children(principals_for(UPLOADER), self.folder, with_access=True)
        self.assertEqual([row["access"]["role"] for row in page["rows"]], [MANAGE])

        listed = grants_for(self.file, self.manager, inherited=True)["access"]
        self.assertIn(
            {
                "principal": UPLOADER,
                "role": MANAGE,
                "source_principal": team,
                "source_node": self.folder,
                "source_title": frappe.db.get_value("Drive Node", self.folder, "title"),
            },
            listed,
        )

        grant(self.file, UPLOADER, NONE, self.manager)
        self.assertFalse(self._uploader_holds(READ))

    def test_revoking_below_the_folder_removes_the_uploaders_access_to_their_file(self):
        revoke_below(self.folder, UPLOADER, self.manager)

        self.assertFalse(self._uploader_holds(READ))
        self.assertEqual(frappe.db.get_value("Drive Node", self.file, "owner"), UPLOADER)

    def test_lowering_the_uploaders_grant_leaves_them_able_to_view_but_not_edit(self):
        grant(self.file, UPLOADER, READ, self.manager)

        self.assertTrue(self._uploader_holds(READ))
        self.assertFalse(self._uploader_holds(EDIT))


class TestShareWithUsers(_GrantFixture):
    def test_grants_users_without_downgrading_or_overriding_explicit_deny(self):
        ensure_user(UNHELD)
        file_node = create_empty_file(principals_for(TARGET), self.folder.name, "collab.txt")
        node_row = frappe.db.get_value(
            "Drive Node", file_node, ["name", "kind", "root", "path", "state"], as_dict=True
        )
        frappe.set_user(TARGET)
        grant(file_node, MANAGER, EDIT, principals_for(TARGET))
        grant(file_node, UNHELD, NONE, principals_for(TARGET))

        new_user = "drive-share-new@example.com"
        ensure_user(new_user)

        granted = drive.share_with_users(file_node, [TARGET, MANAGER, UNHELD, new_user, "Guest"], READ)
        self.assertEqual(granted, [new_user])
        self.assertEqual(effective_role(node_row, principals_for(new_user).without_open()), READ)
        self.assertEqual(effective_role(node_row, principals_for(MANAGER).without_open()), EDIT)
        self.assertEqual(effective_role(node_row, principals_for(UNHELD).without_open()), NONE)

        upgraded = drive.share_with_users(file_node, [new_user, MANAGER, UNHELD], EDIT)
        self.assertEqual(upgraded, [new_user])
        self.assertEqual(effective_role(node_row, principals_for(new_user).without_open()), EDIT)

        downgraded = drive.share_with_users(file_node, [new_user], READ, downgrade=True)
        self.assertEqual(downgraded, [new_user])
        self.assertEqual(effective_role(node_row, principals_for(new_user).without_open()), READ)

        grant(self.folder.name, new_user, EDIT, principals_for(TARGET))
        self.assertEqual(drive.share_with_users(file_node, [new_user], READ, downgrade=True), [])
        self.assertEqual(effective_role(node_row, principals_for(new_user).without_open()), EDIT)

        with self.assertRaises(frappe.ValidationError):
            drive.share_with_users(file_node, [new_user], MANAGE)

        frappe.set_user(MANAGER)
        with self.assertRaises(DriveForbidden):
            drive.share_with_users(file_node, [new_user], READ)
