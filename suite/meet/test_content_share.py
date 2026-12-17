from datetime import timedelta
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import now_datetime

from suite import drive
from suite.content.http.tests.limits import requested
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
        self.assertEqual(
            (node.title, node.content_doctype),
            (self.room.title or "Meeting spreadsheet", "Sheet"),
        )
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

    def test_a_role_change_keeps_the_link_when_it_cannot_be_revoked_and_keeps_the_first_expiry(self):
        started = self._start(role="view")
        first_expiry = frappe.db.get_value(content_share.DOCTYPE, started["name"], "link_expires_on")
        frappe.set_user(SHARER)
        with (
            patch.object(drive, "revoke_link", side_effect=drive.DriveForbidden("no")),
            self.assertRaises(content_share.LinkStuck),
        ):
            content_share.set_role(self.room.name, started["name"], "edit")
        self.assertEqual(self._current(MEMBER)["token"], started["token"])

        frappe.set_user(SHARER)
        changed = content_share.set_role(self.room.name, started["name"], "edit")
        new_expiry = frappe.db.get_value(
            "Drive Grant", {"principal": f"$LINK:{changed['token']}"}, "expires_on"
        )
        self.assertEqual(new_expiry, first_expiry)

    def test_a_link_past_its_expiry_is_no_longer_handed_out(self):
        started = self._start()
        frappe.db.set_value(
            content_share.DOCTYPE, started["name"], "link_expires_on", now_datetime() - timedelta(minutes=1)
        )

        seen = self._current(MEMBER)

        self.assertEqual((seen["name"], seen["granted"], seen["token"]), (started["name"], False, None))

    def test_a_second_share_is_refused_and_only_the_sharer_or_a_host_may_replace_it(self):
        first = self._start()
        other = self._document(MEMBER)

        with self.assertRaises(content_share.ContentShareActive):
            self._start(MEMBER, node=other)
        with self.assertRaises(frappe.PermissionError):
            self._start(MEMBER, node=other, replace=True)
        meet_documents = frappe.db.count("Drive Node", {"owner": MEMBER, "kind": "document"})
        with self.assertRaises(frappe.PermissionError):
            content_share.start_new(self.room.name, "Sheet", "edit", replace=True)
        self.assertEqual(frappe.db.count("Drive Node", {"owner": MEMBER, "kind": "document"}), meet_documents)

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

    def test_active_share_lookups_lock_when_the_room_is_locked(self):
        started = self._start()
        with patch.object(frappe.db, "get_value", wraps=frappe.db.get_value) as get_value:
            self.assertEqual(content_share._active(self.room.name, lock=True).name, started["name"])
        self.assertEqual(get_value.call_args.kwargs.get("for_update"), True)
        frappe.set_user(SHARER)
        with patch.object(content_share, "_active", wraps=content_share._active) as active:
            content_share.start_new(self.room.name, "Sheet", "edit", replace=True)
        self.assertEqual([call.kwargs.get("lock") for call in active.call_args_list], [True, True])

    def test_a_share_its_sharer_stops_keeping_alive_ends_and_its_link_is_revoked(self):
        started = self._start()
        frappe.db.set_value(
            content_share.DOCTYPE, started["name"], "kept_alive_at", now_datetime() - timedelta(minutes=2)
        )

        content_share.end_lapsed()

        self.assertIsNone(self._link_role(started["token"]))
        self.assertIsNone(self._current(MEMBER))

    def test_a_lapsed_share_ends_even_when_another_fails_or_its_room_is_gone(self):
        started = self._start()
        frappe.db.set_value(
            content_share.DOCTYPE, started["name"], "kept_alive_at", now_datetime() - timedelta(minutes=2)
        )
        orphan = frappe.copy_doc(frappe.get_doc(content_share.DOCTYPE, started["name"]))
        orphan.link_grant = None
        orphan.insert(ignore_permissions=True)
        frappe.db.set_value(
            content_share.DOCTYPE,
            orphan.name,
            {"meet_room": "no-such-room", "kept_alive_at": now_datetime() - timedelta(minutes=2)},
        )
        broken = frappe.copy_doc(orphan)
        broken.insert(ignore_permissions=True)
        frappe.db.set_value(
            content_share.DOCTYPE, broken.name, "kept_alive_at", now_datetime() - timedelta(minutes=2)
        )
        real_end = content_share._end

        def end(room, share, reason, **kwargs):
            if share.name == broken.name:
                raise RuntimeError("Drive is down")
            return real_end(room, share, reason, **kwargs)

        with patch.object(content_share, "_end", end):
            content_share.end_lapsed()

        statuses = [
            frappe.db.get_value(content_share.DOCTYPE, name, "status")
            for name in (started["name"], orphan.name, broken.name)
        ]
        self.assertEqual(statuses, ["Ended", "Ended", "Active"])

    def test_keeping_alive_a_share_that_ended_does_nothing_and_tells_no_card(self):
        started = self._start()
        frappe.set_user(SHARER)
        content_share.stop(self.room.name, started["name"])
        told = []

        with patch.object(content_share.recorder_card, "tell", lambda room, card: told.append(card)):
            self.assertFalse(content_share.keep_alive(self.room.name, started["name"]))

        self.assertEqual(told, [])

    def test_keep_alive_is_limited_per_user_and_checks_the_sharer_before_locking(self):
        started = self._start()
        frappe.cache.delete_keys("rl:suite.meet.content_share.keep_alive")
        self.addCleanup(frappe.cache.delete_keys, "rl:suite.meet.content_share.keep_alive")
        frappe.set_user(SHARER)

        with requested():
            for _ in range(content_share.KEEP_ALIVES_A_MINUTE):
                self.assertTrue(content_share.keep_alive(self.room.name, started["name"]))
            with self.assertRaises(frappe.RateLimitExceededError):
                content_share.keep_alive(self.room.name, started["name"])

            frappe.set_user(MEMBER)
            with patch.object(content_share, "_locked_room", side_effect=AssertionError("locked")):
                self.assertFalse(content_share.keep_alive(self.room.name, started["name"]))

    def test_current_reads_turn_a_user_away_without_limiting_another_behind_the_same_address(self):
        started = self._start()
        frappe.cache.delete_keys("rl:suite.meet.content_share.current")
        self.addCleanup(frappe.cache.delete_keys, "rl:suite.meet.content_share.current")
        self.addCleanup(setattr, frappe.local, "request_ip", getattr(frappe.local, "request_ip", None))
        with requested():
            frappe.local.request_ip = "198.51.100.20"
            frappe.set_user(MEMBER)
            for _ in range(content_share.READS_A_MINUTE):
                self._current(MEMBER)
            with self.assertRaises(frappe.RateLimitExceededError):
                self._current(MEMBER)

            frappe.set_user(SHARER)
            self.assertEqual(self._current(SHARER)["name"], started["name"])

    def test_current_reads_keep_a_guest_on_its_address_bucket_separate_from_signed_in_users(self):
        started = self._start()
        frappe.set_user("Guest")
        guest = join_meeting_as_guest(self.room.name, "Visitor")
        proof = {"guest_id": guest["guest_id"], "guest_session_token": guest["guest_session_token"]}
        frappe.cache.delete_keys("rl:suite.meet.content_share.current")
        self.addCleanup(frappe.cache.delete_keys, "rl:suite.meet.content_share.current")
        self.addCleanup(setattr, frappe.local, "request_ip", getattr(frappe.local, "request_ip", None))
        with requested():
            frappe.local.request_ip = "198.51.100.21"
            frappe.set_user(MEMBER)
            for _ in range(content_share.READS_A_MINUTE):
                self._current(MEMBER)

            frappe.set_user("Guest")
            self.assertEqual(self._current("Guest", **proof)["name"], started["name"])

    def test_stopping_reaches_admitted_guests_even_after_guest_access_is_turned_off(self):
        self.addCleanup(frappe.db.set_single_value, "Meet Settings", "allow_guest", 1)
        self.addCleanup(frappe.clear_cache, doctype="Meet Settings")
        frappe.set_user("Guest")
        guest = join_meeting_as_guest(self.room.name, "Visitor")
        guest_room = f"guest:{guest['guest_id']}"
        started = self._start()
        frappe.db.set_value("Meet Room", self.room.name, "allow_guest", 0)
        frappe.db.set_single_value("Meet Settings", "allow_guest", 0)
        frappe.clear_cache(doctype="Meet Settings")
        sent = []

        with patch.object(frappe, "publish_realtime", lambda *args, **kwargs: sent.append((args, kwargs))):
            frappe.set_user(SHARER)
            content_share.stop(self.room.name, started["name"])

        guest_messages = [args for args, kwargs in sent if kwargs.get("room") == guest_room]
        self.assertEqual(len(guest_messages), 1)
        self.assertIsNone(guest_messages[0][1]["share"])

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

    def test_a_guest_gets_no_link_once_guests_are_turned_off_in_the_room(self):
        frappe.set_user("Guest")
        guest = join_meeting_as_guest(self.room.name, "Visitor")
        proof = {"guest_id": guest["guest_id"], "guest_session_token": guest["guest_session_token"]}
        self._start()
        self.assertTrue(self._current("Guest", **proof)["token"])

        frappe.db.set_value("Meet Room", self.room.name, "allow_guest", 0)

        with self.assertRaises(frappe.PermissionError):
            self._current("Guest", **proof)

    def test_a_role_change_past_the_link_expiry_goes_on_without_a_link(self):
        started = self._start(role="view")
        frappe.db.set_value(
            content_share.DOCTYPE, started["name"], "link_expires_on", now_datetime() - timedelta(minutes=1)
        )
        frappe.set_user(SHARER)

        changed = content_share.set_role(self.room.name, started["name"], "edit")

        self.assertEqual((changed["role"], changed["granted"], changed["token"]), ("edit", False, None))

    def test_a_ban_ends_the_share_when_its_link_cannot_be_rotated(self):
        frappe.set_user("Guest")
        guest = join_meeting_as_guest(self.room.name, "Visitor")
        started = self._start()
        frappe.set_user(HOST)

        with patch.object(drive, "rotate_link", side_effect=drive.DriveForbidden("no")):
            self.room.ban_guest(guest["guest_id"])

        self.assertEqual(frappe.db.get_value(content_share.DOCTYPE, started["name"], "status"), "Ended")
        self.assertIsNone(self._current(MEMBER))

    def test_guests_hear_about_a_share_only_while_guests_are_allowed(self):
        self.addCleanup(frappe.db.set_single_value, "Meet Settings", "allow_guest", 1)
        self.addCleanup(frappe.clear_cache, doctype="Meet Settings")
        frappe.set_user("Guest")
        guest = join_meeting_as_guest(self.room.name, "Visitor")
        guest_room = f"guest:{guest['guest_id']}"
        sent = []

        with patch.object(frappe, "publish_realtime", lambda *args, **kwargs: sent.append(kwargs)):
            started = self._start()
            self.assertIn(guest_room, [message.get("room") for message in sent])
            frappe.set_user(SHARER)
            content_share.stop(self.room.name, started["name"])

            sent.clear()
            frappe.db.set_value("Meet Room", self.room.name, "allow_guest", 0)
            started = self._start()
            self.assertNotIn(guest_room, [message.get("room") for message in sent])
            frappe.set_user(SHARER)
            content_share.stop(self.room.name, started["name"])

            sent.clear()
            frappe.db.set_value("Meet Room", self.room.name, "allow_guest", 1)
            frappe.db.set_single_value("Meet Settings", "allow_guest", 0)
            frappe.clear_cache(doctype="Meet Settings")
            self._start()
            self.assertNotIn(guest_room, [message.get("room") for message in sent])

    def test_a_member_whose_id_starts_like_a_guest_is_told_as_a_member(self):
        lookalike = "guest_speaker@example.com"
        ensure_user(lookalike)
        self.room.add_user_to_table("members", lookalike, save=True, ignore_permissions=True)
        sent = []

        with patch.object(frappe, "publish_realtime", lambda *args, **kwargs: sent.append(kwargs)):
            self._start()

        self.assertIn(lookalike, [message.get("user") for message in sent])
