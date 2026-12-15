from datetime import timedelta

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import now_datetime

from suite import drive
from suite.meet import content_share
from suite.meet.api.meeting import join_meeting_as_guest
from suite.tests.utils import ensure_user

HOST = "content-share-host@example.com"
SHARER = "content-share-sharer@example.com"
MEMBER = "content-share-member@example.com"
OUTSIDER = "content-share-outsider@example.com"


class TestContentShare(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        for user in (HOST, SHARER, MEMBER, OUTSIDER):
            ensure_user(user)

    def setUp(self):
        super().setUp()
        frappe.conf.sfu_secret = "test-sfu-secret"
        frappe.db.set_single_value("Meet Settings", "allow_guest", 1)
        frappe.clear_cache(doctype="Meet Settings")
        self.addCleanup(frappe.set_user, "Administrator")
        frappe.set_user(HOST)
        self.room = frappe.get_doc({"doctype": "Meet Room", "meeting_type": "open", "allow_guest": 1}).insert(
            ignore_permissions=True
        )
        for user in (SHARER, MEMBER):
            self.room.add_user_to_table("members", user, save=True, ignore_permissions=True)
        self.document = self._document(SHARER)

    def _document(self, owner: str) -> str:
        frappe.set_user(owner)
        root = drive.personal_root_for(owner) or drive.ensure_personal_root(owner)
        return drive.create_document(
            root, f"Agenda {frappe.generate_hash(length=6)}", content_doctype="Writer Document"
        )

    def _start(self, user=SHARER, node=None, role="view", replace=False):
        frappe.set_user(user)
        return content_share.start(self.room.name, node or self.document, role, replace)

    def _current(self, user, **guest):
        frappe.set_user(user)
        return content_share.current(self.room.name, **guest)

    def _link_role(self, token: str) -> int | None:
        return frappe.db.get_value("Drive Grant", {"principal": f"$LINK:{token}"}, "role")

    def test_an_admitted_member_gets_the_link_the_sharer_minted_at_the_chosen_role(self):
        started = self._start(role="view")

        seen = self._current(MEMBER)

        self.assertEqual((seen["name"], seen["role"], seen["granted"]), (started["name"], "view", True))
        self.assertEqual(self._link_role(seen["token"]), drive.READ)
        with self.assertRaises(frappe.PermissionError):
            self._current(OUTSIDER)

    def test_a_new_document_is_made_in_the_sharers_meet_folder_titled_after_the_room_and_shared(self):
        frappe.set_user(SHARER)
        started = content_share.start_new(self.room.name, "Sheet", "edit")

        node = frappe.db.get_value(
            "Drive Node", started["node"], ["title", "content_doctype", "parent_node"], as_dict=True
        )
        self.assertEqual((node.title, node.content_doctype), (self.room.title or self.room.name, "Sheet"))
        self.assertEqual(frappe.db.get_value("Drive Node", node.parent_node, "title"), "Meet")
        self.assertEqual(self._current(MEMBER)["name"], started["name"])

        frappe.set_user(SHARER)
        board = content_share.start_new(self.room.name, "Drawing", "edit", replace=True)
        self.assertEqual(frappe.db.get_value("Drive Node", board["node"], "content_doctype"), "Drawing")
        self.assertEqual(self._current(MEMBER)["name"], board["name"])

    def test_changing_the_role_hands_out_a_new_token_at_that_role(self):
        started = self._start(role="view")

        changed = content_share.set_role(self.room.name, started["name"], "edit")

        self.assertEqual(changed["version"], started["version"] + 1)
        self.assertIsNone(self._link_role(started["token"]))
        self.assertEqual(self._link_role(self._current(MEMBER)["token"]), drive.EDIT)

    def test_a_second_share_is_refused_and_only_the_sharer_or_a_host_may_replace_it(self):
        first = self._start()
        other = self._document(MEMBER)

        with self.assertRaises(content_share.ContentShareActive):
            self._start(MEMBER, node=other)
        with self.assertRaises(frappe.PermissionError):
            self._start(MEMBER, node=other, replace=True)

        self.room.add_user_to_table("members", HOST, save=True, ignore_permissions=True)
        replacement = self._start(HOST, node=self._document(HOST), replace=True)

        self.assertIsNone(self._link_role(first["token"]))
        self.assertEqual(self._current(MEMBER)["name"], replacement["name"])

    def test_stopping_revokes_the_link_and_clears_the_stage_but_only_for_the_sharer_or_a_host(self):
        started = self._start()

        frappe.set_user(MEMBER)
        with self.assertRaises(frappe.PermissionError):
            content_share.stop(self.room.name, started["name"])
        frappe.set_user(SHARER)
        content_share.stop(self.room.name, started["name"])

        self.assertIsNone(self._link_role(started["token"]))
        self.assertIsNone(self._current(MEMBER))

    def test_a_share_its_sharer_stops_keeping_alive_ends_and_its_link_is_revoked(self):
        started = self._start()
        frappe.db.set_value(
            content_share.DOCTYPE, started["name"], "kept_alive_at", now_datetime() - timedelta(minutes=2)
        )

        content_share.end_lapsed()

        self.assertIsNone(self._link_role(started["token"]))
        self.assertIsNone(self._current(MEMBER))

    def test_a_share_kept_alive_stays_on_the_stage(self):
        started = self._start()
        self.assertTrue(content_share.keep_alive(self.room.name, started["name"]))

        content_share.end_lapsed()

        self.assertEqual(self._current(MEMBER)["name"], started["name"])
        frappe.set_user(MEMBER)
        self.assertFalse(content_share.keep_alive(self.room.name, started["name"]))

    def test_with_public_links_off_the_share_goes_on_without_a_link(self):
        previous = frappe.db.get_single_value("Suite Settings", "allow_public_links")
        frappe.db.set_single_value("Suite Settings", "allow_public_links", 0)
        self.addCleanup(frappe.db.set_single_value, "Suite Settings", "allow_public_links", previous)

        self._start()
        seen = self._current(MEMBER)

        self.assertEqual((seen["granted"], seen["token"]), (False, None))

    def test_banning_a_guest_rotates_the_link_and_refuses_the_guest(self):
        frappe.set_user("Guest")
        guest = join_meeting_as_guest(self.room.name, "Visitor")
        proof = {"guest_id": guest["guest_id"], "guest_session_token": guest["guest_session_token"]}
        self._start()
        held = self._current("Guest", **proof)["token"]

        frappe.set_user(HOST)
        self.room.ban_guest(guest["guest_id"])

        self.assertIsNone(self._link_role(held))
        self.assertEqual(self._link_role(self._current(MEMBER)["token"]), drive.READ)
        with self.assertRaises(frappe.PermissionError):
            self._current("Guest", **proof)
