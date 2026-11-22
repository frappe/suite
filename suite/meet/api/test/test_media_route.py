import json
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.meet.api.meeting import create, get_sfu_connection_details
from suite.meet.api.media import route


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
            json.dumps({"id": "a" * 32, "state": "active", "sdk_url": "/files/test-sdk.js"}),
        )
        self.assertEqual(
            route(meeting_id),
            {
                "backend": "alternate",
                "call": "a" * 32,
                "sdk_url": "/files/test-sdk.js",
                "end_to_end_encrypted": False,
                "e2ee_pending": True,
                "transport": "direct-or-relay",
            },
        )
        with self.assertRaises(frappe.PermissionError):
            get_sfu_connection_details(meeting_id)

    def test_encrypted_room_uses_meet_even_when_it_is_opted_in(self):
        meeting_id = create()
        room = frappe.get_doc("Meet Room", meeting_id)
        room.enable_e2ee()
        with patch.dict(frappe.conf, {"meet_media_platform": {"rooms": [meeting_id]}}):
            self.assertEqual(route(meeting_id), {"backend": "meet"})
