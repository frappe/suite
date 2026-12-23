import json
from unittest.mock import patch
from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase

from suite.meet import flock, media_route
from suite.meet.api.media import enter, route
from suite.meet.api.meeting import (
    create,
    get_approved_guest_connection_details,
    get_sfu_connection_details,
    get_sfu_presence_preview_token,
    join_meeting,
    join_meeting_as_guest,
)
from suite.meet.doctype.meet_room.meet_room import MeetRoom
from suite.tests.utils import ensure_user

CLIENT = flock.FlockClient(
    {
        "flock_url": "https://flock.example.test",
        "flock_project": "p-acme",
        "flock_secret": "flock-secret",
        "flock_connection_source": "acme at https://cloud.example.test",
    }
)


class TestMeetingMediaRoute(IntegrationTestCase):
    def setUp(self):
        client = patch("suite.meet.flock.get_client", side_effect=flock.FlockUnavailableError)
        client.start()
        self.addCleanup(client.stop)

    def test_rooms_use_meet_while_the_site_has_no_flock_connection(self):
        meeting_id = create()
        self.assertEqual(route(meeting_id), {"backend": "meet"})

    def test_late_joiner_sees_current_call_encryption_after_policy_changes(self):
        meeting_id = create()
        room = frappe.get_doc("Meet Room", meeting_id)
        room.enable_e2ee()
        frappe.db.set_value(
            "Meet Room",
            meeting_id,
            "media_call",
            json.dumps(
                {
                    "id": "a" * 32,
                    "state": "active",
                    "room": meeting_id,
                    "project": "example",
                    "session": "active-session",
                    "incarnation": 1,
                }
            ),
        )
        with patch(
            "suite.meet.media_route.platform",
            return_value={
                "project": "example",
                "room": meeting_id,
                "session": "active-session",
                "incarnation": 1,
                "status": "active",
            },
        ):
            self.assertEqual(
                route(meeting_id),
                {
                    "backend": "alternate",
                    "call": "a" * 32,
                    "end_to_end_encrypted": False,
                    "e2ee_pending": True,
                    "transport": "direct-or-relay",
                    "recording": False,
                    "transcription": False,
                    "captions": False,
                    "participants": [],
                },
            )
        with self.assertRaises(frappe.PermissionError):
            get_sfu_connection_details(meeting_id)

    def test_retired_call_is_released(self):
        meeting_id = create()
        frappe.db.set_value(
            "Meet Room",
            meeting_id,
            "media_call",
            json.dumps(
                {
                    "id": "b" * 32,
                    "state": "active",
                    "room": meeting_id,
                    "project": "example",
                    "session": "old-session",
                    "incarnation": 1,
                }
            ),
        )
        with (
            patch(
                "suite.meet.media_route.platform",
                return_value={
                    "project": "example",
                    "room": meeting_id,
                    "session": "old-session",
                    "incarnation": 1,
                    "status": "ended",
                },
            ) as platform,
        ):
            self.assertEqual(route(meeting_id), {"backend": "meet"})
            platform.assert_called_once()
            self.assertEqual(platform.call_args.kwargs, {"retire_idle": True})
        self.assertIsNone(frappe.db.get_value("Meet Room", meeting_id, "media_call"))

    def test_every_room_of_a_connected_site_calls_flock_with_its_encryption(self):
        room = frappe.get_doc("Meet Room", create())
        with (
            patch("suite.meet.flock.get_client", return_value=CLIENT),
            patch.dict(frappe.conf, {"meet_media_platform": None}),
        ):
            self.assertEqual(
                media_route.configuration(room),
                {
                    "project": "p-acme",
                    "api_url": "https://flock.example.test",
                    "signaling_url": "wss://flock.example.test/signal",
                    "transport": "direct-or-relay",
                    "grant_ttl": 300,
                    "encrypted": False,
                },
            )
            wrong = {"transport": "relay", "grant_ttl": None}
            for options in (True, wrong):
                with patch.dict(frappe.conf, {"meet_media_platform": options}):
                    config = media_route.configuration(room)
                    self.assertEqual((config["transport"], config["grant_ttl"]), ("direct-or-relay", 300))
            for join in (join_meeting, get_sfu_presence_preview_token):
                with self.assertRaisesRegex(frappe.PermissionError, "Reload the page"):
                    join(room.name)
                with (
                    patch.object(MeetRoom, "is_user_banned", return_value=True),
                    self.assertRaisesRegex(frappe.PermissionError, "banned"),
                ):
                    join(room.name)
            frappe.db.set_single_value("Meet Settings", "allow_guest", 1)
            for allowed, answer in ((1, "Reload the page"), (0, "Guests are not allowed")):
                room.db_set("allow_guest", allowed)
                with self.assertRaisesRegex((frappe.PermissionError, frappe.ValidationError), answer):
                    join_meeting_as_guest(room.name, "Ada")
            with self.assertRaisesRegex(frappe.PermissionError, "Reload the page"):
                get_approved_guest_connection_details(room.name, "guest_waiting")
            self.assertFalse(route(room.name)["end_to_end_encrypted"])
            room.enable_e2ee()
            public = route(room.name)
        self.assertEqual(public["backend"], "alternate")
        self.assertTrue(public["end_to_end_encrypted"])
        self.assertFalse(public["e2ee_pending"])

    def test_stale_starting_pin_expires_and_can_be_released_by_system_manager(self):
        meeting_id = create()
        frappe.db.set_value(
            "Meet Room",
            meeting_id,
            "media_call",
            json.dumps(
                {
                    "id": "c" * 32,
                    "state": "starting",
                    "started_at": 1.0,
                    "room": meeting_id,
                    "project": "example",
                }
            ),
        )
        self.assertEqual(route(meeting_id), {"backend": "meet"})
        self.assertIsNone(frappe.db.get_value("Meet Room", meeting_id, "media_call"))

        frappe.db.set_value(
            "Meet Room",
            meeting_id,
            "media_call",
            json.dumps({"id": "d" * 32, "state": "active", "room": meeting_id}),
        )
        from suite.meet.api.media import release_media_pin

        self.assertEqual(release_media_pin(meeting_id), {"released": True})
        self.assertIsNone(frappe.db.get_value("Meet Room", meeting_id, "media_call"))

    def test_route_exposes_active_participants_for_allowed_members_only(self):
        frappe.db.set_single_value("Meet Settings", "allow_guest", 1)
        meeting_id = create(meeting_type="restricted", allow_guest=True)
        call = {
            "id": "f" * 32,
            "state": "active",
            "room": meeting_id,
            "project": "example",
            "session": "s1",
            "incarnation": 1,
            "connections": {
                "Administrator": {"connection": "1" * 32, "endpoint": "e1"},
                "waiting@example.com": {"waiting": "2" * 32},
            },
        }
        frappe.db.set_value("Meet Room", meeting_id, "media_call", json.dumps(call))
        observed = {
            "project": "example",
            "room": meeting_id,
            "session": "s1",
            "incarnation": 1,
            "status": "active",
        }
        with patch("suite.meet.media_route.platform", return_value=observed):
            self.assertEqual(
                [(p["user_id"], p["subject"]) for p in route(meeting_id)["participants"]],
                [("Administrator", media_route.subject("Administrator"))],
            )
            suite_guest = "suite-guest-route@agency.example"
            ensure_user(suite_guest)
            frappe.get_doc("User", suite_guest).remove_roles("Suite User")
            frappe.get_doc("User", suite_guest).add_roles("Suite Guest")
            frappe.get_doc("Meet Room", meeting_id).add_user_to_table(
                "members", suite_guest, save=True, ignore_permissions=True
            )
            for user in ("Guest", "outsider@example.com", suite_guest):
                with patch("suite.meet.api.media.frappe.session", frappe._dict(user=user)):
                    self.assertEqual(route(meeting_id)["participants"], [])
            with (
                patch("suite.meet.api.media.frappe.session", frappe._dict(user="banned@example.com")),
                patch("suite.meet.doctype.meet_room.meet_room.MeetRoom.can_join", return_value=False),
            ):
                self.assertEqual(route(meeting_id), media_route.MEET)

    def test_someone_who_waited_for_the_room_joins_the_call_started_meanwhile(self):
        meeting_id = create()
        frappe.db.commit()
        self.addCleanup(frappe.db.commit)
        self.addCleanup(frappe.delete_doc, "Meet Room", meeting_id, force=True)
        call = {
            "id": "a" * 32,
            "state": "active",
            "room": meeting_id,
            "project": "example",
            "session": "s1",
            "incarnation": 1,
            "connections": {},
        }

        def start_call_elsewhere(room):
            with self.secondary_connection():
                frappe.db.set_value("Meet Room", room.name, "media_call", json.dumps(call))
                frappe.db.commit()

        with (
            patch(
                "suite.meet.doctype.meet_room.meet_room.MeetRoom.recording_policy_lock",
                autospec=True,
                side_effect=start_call_elsewhere,
            ),
            patch("suite.meet.media_route.platform", return_value={**call, "status": "active"}),
            patch("suite.meet.api.media.chat_history_for"),
            patch("suite.meet.api.media.issue", return_value={"status": "joined"}),
        ):
            joined = enter(meeting_id, uuid4().hex)

        self.assertEqual((joined["status"], joined["route"]["call"]), ("joined", call["id"]))
