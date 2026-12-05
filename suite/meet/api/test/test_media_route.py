import json
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.meet.api.media import route
from suite.meet.api.meeting import create, get_sfu_connection_details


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
                    "sdk_url": "/files/test-sdk.js",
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
                    "sdk_url": "/files/test-sdk.js",
                    "end_to_end_encrypted": False,
                    "e2ee_pending": True,
                    "transport": "direct-or-relay",
                    "recording": False,
                    "transcription": False,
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
                    "sdk_url": "/files/test-sdk.js",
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
        with patch.dict(frappe.conf, {"meet_media_platform": {"rooms": [meeting_id]}}):
            self.assertEqual(route(meeting_id), {"backend": "meet"})
