import json
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.meet import flock, media_route
from suite.meet.api.media import route
from suite.meet.api.meeting import create, get_sfu_connection_details
from suite.tests.utils import ensure_user

PLATFORM = {"meet_sfu_url": "https://sfu.example.test"}


class TestMeetingMediaRoute(IntegrationTestCase):
    def test_existing_rooms_use_meet_with_no_site_configuration(self):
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

    def test_retired_call_releases_exclusion_and_returns_to_meet_for_e2ee(self):
        meeting_id = create()
        room = frappe.get_doc("Meet Room", meeting_id)
        room.enable_e2ee()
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
            patch("suite.meet.media_route.exclusion", return_value="released") as exclusion,
        ):
            self.assertEqual(route(meeting_id), {"backend": "meet"})
            platform.assert_called_once()
            self.assertEqual(platform.call_args.kwargs, {"retire_idle": True})
            self.assertEqual(exclusion.call_args.args[-1], "release")
        self.assertIsNone(frappe.db.get_value("Meet Room", meeting_id, "media_call"))

    def test_encrypted_room_uses_meet_even_when_it_is_opted_in(self):
        meeting_id = create()
        room = frappe.get_doc("Meet Room", meeting_id)
        room.enable_e2ee()
        with (
            patch.dict(frappe.conf, {"meet_media_platform": PLATFORM}),
            patch("suite.meet.media_route.flock_rooms", return_value={meeting_id}),
        ):
            self.assertEqual(route(meeting_id), {"backend": "meet"})

    def test_rooms_listed_in_meet_settings_call_flock_where_suite_cloud_points(self):
        meeting_id = create()
        room = frappe.get_doc("Meet Room", meeting_id)
        client = flock.FlockClient(
            {
                "flock_url": "https://flock.example.test",
                "flock_project": "p-acme",
                "flock_secret": "flock-secret",
                "flock_connection_source": "acme at https://cloud.example.test",
            }
        )
        with (
            patch.dict(frappe.conf, {"meet_media_platform": PLATFORM}),
            patch("suite.meet.flock.get_client", return_value=client),
        ):
            self.assertIsNone(media_route.configuration(room))
            settings = frappe.get_doc("Meet Settings")
            settings.append("flock_rooms", {"room": meeting_id})
            settings.save()
            self.addCleanup(self.clear_flock_rooms)
            self.assertEqual(
                media_route.configuration(frappe.get_doc("Meet Room", meeting_id)),
                {
                    "project": "p-acme",
                    "api_url": "https://flock.example.test",
                    "signaling_url": "wss://flock.example.test/signal",
                    "exclusion_url": "https://sfu.example.test",
                    "transport": "direct-or-relay",
                    "grant_ttl": 300,
                },
            )
            self.assertTrue(media_route.enabled())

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
                    "exclusion_url": "https://sfu.example.test",
                }
            ),
        )
        with patch("suite.meet.media_route.exclusion", return_value="released") as exclusion:
            self.assertEqual(route(meeting_id), {"backend": "meet"})
            exclusion.assert_called_once()
        self.assertIsNone(frappe.db.get_value("Meet Room", meeting_id, "media_call"))

        frappe.db.set_value(
            "Meet Room",
            meeting_id,
            "media_call",
            json.dumps(
                {
                    "id": "e" * 32,
                    "state": "starting",
                    "started_at": 1.0,
                    "room": meeting_id,
                    "project": "example",
                    "exclusion_url": "https://sfu.example.test",
                }
            ),
        )
        with patch("suite.meet.media_route.exclusion", side_effect=frappe.ValidationError):
            with self.assertRaises(frappe.ValidationError):
                route(meeting_id)
        self.assertIsNotNone(frappe.db.get_value("Meet Room", meeting_id, "media_call"))

        frappe.db.set_value(
            "Meet Room",
            meeting_id,
            "media_call",
            json.dumps({"id": "d" * 32, "state": "active", "room": meeting_id}),
        )
        from suite.meet.api.media import release_media_pin

        self.assertEqual(release_media_pin(meeting_id), {"released": True})
        self.assertIsNone(frappe.db.get_value("Meet Room", meeting_id, "media_call"))

    def test_e2e_backend_toggle_requires_allow_tests_and_routes_non_e2ee_rooms(self):
        from suite.meet.api.test_helpers import set_media_backend

        room = frappe.get_doc("Meet Room", create())
        self.addCleanup(lambda: frappe.cache.delete_value(media_route.E2E_ALL_ROOMS_CACHE_KEY))
        client = flock.FlockClient(
            {
                "flock_url": "http://127.0.0.1:7880",
                "flock_project": "e2e-project",
                "flock_secret": "e2e-secret",
                "flock_connection_source": "test",
            }
        )
        with (
            patch.dict(
                frappe.conf,
                {"allow_tests": True, "meet_media_platform": {"meet_sfu_url": "http://localhost:3000"}},
            ),
            patch.object(flock, "get_client", return_value=client),
        ):
            self.assertEqual(set_media_backend("flock"), {"backend": "flock"})
            self.assertTrue(media_route.enabled())
            self.assertIsNotNone(media_route.configuration(room))
            with patch.dict(frappe.conf, {"allow_tests": False}):
                self.assertIsNone(media_route.configuration(room))
            self.assertEqual(set_media_backend("sfu"), {"backend": "sfu"})
            self.assertIsNone(media_route.configuration(room))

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
            self.assertEqual([p["user_id"] for p in route(meeting_id)["participants"]], ["Administrator"])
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

    def clear_flock_rooms(self):
        settings = frappe.get_doc("Meet Settings")
        settings.flock_rooms = []
        settings.save()
