from datetime import timedelta
from unittest import skipIf
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import now_datetime

from suite import drive
from suite.content.http.tests.limits import requested
from suite.meet import content_share, guest_access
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

    def _user_role(self, node: str, user: str) -> int | None:
        return frappe.db.get_value("Drive Grant", {"node": node, "principal": user}, "role")

    def _join_guest(self) -> tuple[str, dict[str, str]]:
        frappe.set_user("Guest")
        lease, proof = guest_access.create_lease(self.room.name, "Visitor", admitted=True)
        return lease.guest_id, {"guest_id": lease.guest_id, "guest_session_token": proof}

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
        self.assertTrue(node.title.startswith(self.room.title or "Meeting spreadsheet"))
        self.assertEqual(node.content_doctype, "Sheet")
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

    def test_a_link_past_its_expiry_is_no_longer_handed_out_even_after_a_role_change(self):
        started = self._start(role="view")
        frappe.db.set_value(
            content_share.DOCTYPE, started["name"], "link_expires_on", now_datetime() - timedelta(minutes=1)
        )

        seen = self._current(MEMBER)
        self.assertEqual((seen["name"], seen["token"]), (started["name"], None))

        frappe.set_user(SHARER)
        changed = content_share.set_role(self.room.name, started["name"], "edit")
        self.assertEqual((changed["role"], changed["token"]), ("edit", None))
        self.assertEqual(self._user_role(self.document, MEMBER), drive.EDIT)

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

    def test_stopping_revokes_the_link_and_clears_the_stage_while_members_keep_drive_access(self):
        started = self._start(role="edit")
        self.assertEqual(self._user_role(self.document, MEMBER), drive.EDIT)

        late_member = "content-share-late@example.com"
        ensure_user(late_member)
        self.room.add_user_to_table("members", late_member, save=True, ignore_permissions=True)
        self.assertEqual(self._current(late_member)["name"], started["name"])
        self.assertEqual(self._user_role(self.document, late_member), drive.EDIT)

        frappe.set_user(MEMBER)
        with self.assertRaises(frappe.PermissionError):
            content_share.stop(self.room.name, started["name"])
        frappe.set_user(SHARER)
        content_share.stop(self.room.name, started["name"])

        self.assertIsNone(self._link_role(started["token"]))
        self.assertIsNone(self._current(MEMBER))
        self.assertEqual(self._user_role(self.document, MEMBER), drive.EDIT)
        self.assertEqual(self._user_role(self.document, late_member), drive.EDIT)

    def test_lowering_role_to_view_downgrades_call_granted_members_but_keeps_prior_editors(self):
        prior_editor = "content-share-prior-editor@example.com"
        ensure_user(prior_editor)
        self.room.add_user_to_table("members", prior_editor, save=True, ignore_permissions=True)
        frappe.set_user(SHARER)
        drive.share_with_users(self.document, [prior_editor], drive.EDIT)

        started = self._start(role="edit")
        self.assertEqual(self._user_role(self.document, MEMBER), drive.EDIT)

        frappe.set_user(SHARER)
        content_share.set_role(self.room.name, started["name"], "view")

        self.assertEqual(self._user_role(self.document, MEMBER), drive.READ)
        self.assertEqual(self._user_role(self.document, prior_editor), drive.EDIT)

    def test_members_opening_a_share_at_once_are_all_downgraded_with_it(self):
        started = self._start(role="edit")
        first, second, third = (f"content-share-late-{n}@example.com" for n in range(3))
        frappe.set_user(HOST)
        self.room.reload()
        for user in (first, second, third):
            ensure_user(user)
            self.room.add_user_to_table("members", user, save=True, ignore_permissions=True)

        def lower_the_role():
            frappe.set_user(SHARER)
            content_share.set_role(self.room.name, started["name"], "view")

        locked = [self._open_while(first, lambda: self._current(second))]
        self.assertEqual(self._user_role(self.document, first), drive.EDIT)
        locked.append(self._open_while(third, lower_the_role))

        self.assertEqual(
            [self._user_role(self.document, user) for user in (first, second, third)], [drive.READ] * 3
        )
        self.assertEqual(locked, [True, True])

    @skipIf(frappe.conf.db_type == "sqlite", "Requires a REPEATABLE READ snapshot")
    def test_a_member_opening_a_share_while_its_role_is_lowered_is_downgraded_too(self):
        started, late = self._committed_share_with_a_late_member()
        frappe.db.get_value("Meet Room", self.room.name, "name")
        with self.secondary_connection():
            self._current(late)
            frappe.db.commit()

        frappe.set_user(SHARER)
        content_share.set_role(self.room.name, started["name"], "view")

        self.assertEqual(self._user_role(self.document, late), drive.READ)

    def test_a_member_opening_a_share_whose_role_just_changed_gets_the_new_link(self):
        started, late = self._committed_share_with_a_late_member()
        look_up = content_share._active

        def look_up_then_lower(*args, **kwargs):
            share = look_up(*args, **kwargs)
            if not kwargs.get("lock"):
                with self.secondary_connection():
                    frappe.set_user(SHARER)
                    content_share.set_role(self.room.name, started["name"], "view")
                    frappe.db.commit()
                frappe.set_user(late)
            return share

        with patch.object(content_share, "_active", side_effect=look_up_then_lower):
            seen = self._current(late)

        self.assertEqual((seen["role"], self._link_role(seen["token"])), ("view", drive.READ))
        self.assertEqual(self._user_role(self.document, late), drive.READ)

    def _committed_share_with_a_late_member(self):
        started = self._start(role="edit")
        late = "content-share-late@example.com"
        ensure_user(late)
        frappe.set_user(HOST)
        self.room.reload()
        self.room.add_user_to_table("members", late, save=True, ignore_permissions=True)
        frappe.db.commit()
        self.addCleanup(frappe.db.commit)
        self.addCleanup(frappe.delete_doc, "Meet Room", self.room.name, force=True)
        self.addCleanup(frappe.delete_doc, content_share.DOCTYPE, started["name"], force=True)
        self.addCleanup(frappe.set_user, "Administrator")
        self.addCleanup(frappe.db.rollback)
        return started, late

    def _open_while(self, user, meanwhile):
        """Open the share as `user`, running `meanwhile` right after their first look at it; answer whether the last look locked it."""
        look_up = content_share._active
        pending = [meanwhile]

        def look_up_then_run(*args, **kwargs):
            share = look_up(*args, **kwargs)
            if pending:
                pending.pop()()
                frappe.set_user(user)
            return share

        with patch.object(content_share, "_active", side_effect=look_up_then_run) as active:
            self._current(user)
        return active.call_args.kwargs.get("lock")

    def test_active_share_lookups_lock_when_the_room_is_locked(self):
        started = self._start()
        with patch.object(frappe.db, "get_value", wraps=frappe.db.get_value) as get_value:
            self.assertEqual(content_share._active(self.room.name, lock=True).name, started["name"])
        self.assertEqual(get_value.call_args.kwargs.get("for_update"), True)
        frappe.set_user(SHARER)
        with patch.object(content_share, "_active", wraps=content_share._active) as active:
            content_share.start_new(self.room.name, "Sheet", "edit", replace=True)
        self.assertEqual([call.kwargs.get("lock") for call in active.call_args_list], [True, True])

    def test_keep_alive_preserves_a_share_until_lapsed_and_ignores_ended_shares(self):
        started = self._start()
        self.assertTrue(content_share.keep_alive(self.room.name, started["name"]))
        content_share.end_lapsed()
        self.assertEqual(self._current(MEMBER)["name"], started["name"])

        frappe.set_user(MEMBER)
        self.assertFalse(content_share.keep_alive(self.room.name, started["name"]))

        frappe.db.set_value(
            content_share.DOCTYPE, started["name"], "kept_alive_at", now_datetime() - timedelta(minutes=2)
        )
        content_share.end_lapsed()
        self.assertIsNone(self._link_role(started["token"]))
        self.assertIsNone(self._current(MEMBER))

        told = []
        frappe.set_user(SHARER)
        with patch.object(content_share.recorder_card, "tell", lambda room, card: told.append(card)):
            self.assertFalse(content_share.keep_alive(self.room.name, started["name"]))
        self.assertEqual(told, [])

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

    def test_current_reads_bucket_each_signed_in_user_and_guest_separately_behind_one_address(self):
        started = self._start()
        _, proof = self._join_guest()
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

            self.assertEqual(self._current(SHARER)["name"], started["name"])
            self.assertEqual(self._current("Guest", **proof)["name"], started["name"])

    def test_with_public_links_off_signed_in_members_still_get_drive_grants_without_a_link(self):
        previous = frappe.db.get_single_value("Suite Settings", "allow_public_links")
        frappe.db.set_single_value("Suite Settings", "allow_public_links", 0)
        self.addCleanup(frappe.db.set_single_value, "Suite Settings", "allow_public_links", previous)

        self._start(role="edit")
        seen = self._current(MEMBER)

        self.assertEqual((seen["granted"], seen["token"]), (True, None))
        self.assertEqual(self._user_role(self.document, MEMBER), drive.EDIT)

    def test_banning_a_guest_rotates_the_link_and_refuses_the_guest(self):
        guest_id, proof = self._join_guest()
        self._start()
        held = self._current("Guest", **proof)["token"]

        frappe.set_user(HOST)
        self.room.ban_guest(guest_id)

        self.assertIsNone(self._link_role(held))
        self.assertEqual(self._link_role(self._current(MEMBER)["token"]), drive.READ)
        with self.assertRaises(frappe.PermissionError):
            self._current("Guest", **proof)

    def test_a_ban_ends_the_share_when_its_link_cannot_be_rotated(self):
        guest_id, _ = self._join_guest()
        started = self._start()
        frappe.set_user(HOST)

        with patch.object(drive, "rotate_link", side_effect=drive.DriveForbidden("no")):
            self.room.ban_guest(guest_id)

        self.assertEqual(frappe.db.get_value(content_share.DOCTYPE, started["name"], "status"), "Ended")
        self.assertIsNone(self._current(MEMBER))

    def test_guests_hear_about_new_shares_only_when_allowed_but_still_receive_stop(self):
        self.addCleanup(frappe.db.set_single_value, "Meet Settings", "allow_guest", 1)
        self.addCleanup(frappe.clear_cache, doctype="Meet Settings")
        guest_id, proof = self._join_guest()
        guest_room = f"guest:{guest_id}"
        sent = []

        with patch.object(frappe, "publish_realtime", lambda *args, **kwargs: sent.append((args, kwargs))):
            started = self._start()
            self.assertTrue(self._current("Guest", **proof)["token"])
            self.assertIn(guest_room, [kw.get("room") for _, kw in sent])

            sent.clear()
            frappe.db.set_value("Meet Room", self.room.name, "allow_guest", 0)
            with self.assertRaises(frappe.PermissionError):
                self._current("Guest", **proof)
            frappe.db.set_single_value("Meet Settings", "allow_guest", 0)
            frappe.clear_cache(doctype="Meet Settings")
            frappe.set_user(SHARER)
            content_share.stop(self.room.name, started["name"])
            guest_stops = [args for args, kw in sent if kw.get("room") == guest_room]
            self.assertEqual(len(guest_stops), 1)
            self.assertIsNone(guest_stops[0][1]["share"])

            sent.clear()
            started = self._start()
            self.assertNotIn(guest_room, [kw.get("room") for _, kw in sent])
            frappe.set_user(SHARER)
            content_share.stop(self.room.name, started["name"])

            sent.clear()
            frappe.db.set_value("Meet Room", self.room.name, "allow_guest", 1)
            self._start()
            self.assertNotIn(guest_room, [kw.get("room") for _, kw in sent])

    def test_a_member_whose_id_starts_like_a_guest_is_told_as_a_member(self):
        lookalike = "guest_speaker@example.com"
        ensure_user(lookalike)
        self.room.add_user_to_table("members", lookalike, save=True, ignore_permissions=True)
        sent = []

        with patch.object(frappe, "publish_realtime", lambda *args, **kwargs: sent.append(kwargs)):
            self._start()

        self.assertIn(lookalike, [message.get("user") for message in sent])
