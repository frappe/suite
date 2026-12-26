import hashlib
import hmac
import json
import time
from datetime import datetime, timedelta
from unittest.mock import MagicMock, patch
from uuid import uuid4
from zoneinfo import ZoneInfo

import frappe
from frappe.core.doctype.system_settings.system_settings import clear_system_settings_cache
from frappe.tests import IntegrationTestCase

from suite import drive
from suite.meet import flock, media_recording

OWNER = "media-recording-owner@example.com"
VIDEO = b"\x00\x00\x00\x18ftypmp42" + b"recorded-call" * 64


def artifact_response(body=VIDEO, state="complete"):
    response = MagicMock()
    response.__enter__.return_value = response
    response.status_code = 200
    response.headers = {
        "Content-Type": "video/mp4",
        "Content-Length": str(len(body)),
        "X-Flock-Recording-State": state,
    }
    response.iter_content.return_value = [body[:100], body[100:]]
    return response


class TestMediaPlatformRecording(IntegrationTestCase):
    def setUp(self):
        if not frappe.db.exists("User", OWNER):
            frappe.get_doc(
                {"doctype": "User", "email": OWNER, "first_name": "Room Owner", "enabled": 1}
            ).insert(ignore_permissions=True)
        drive.personal_root_for(OWNER) or drive.ensure_personal_root(OWNER)
        frappe.set_user(OWNER)
        self.room = frappe.get_doc(
            {"doctype": "Meet Room", "meeting_type": "open", "title": "Weekly sync"}
        ).insert()
        frappe.set_user("Administrator")
        self.capture = uuid4().hex
        self.secret = b"s" * 40
        self.config = patch.dict(frappe.conf, {"meet_media_platform": {}})
        self.config.start()
        connection = {
            "flock_url": "http://127.0.0.1:9",
            "flock_project": "suite-project",
            "flock_secret": "project-secret",
            "flock_connection_source": "tenant at https://cloud.example.com",
        }
        self.credential = patch(
            "suite.meet.flock.get_client", side_effect=lambda: flock.FlockClient(dict(connection))
        )
        self.credential.start()
        self.webhook = patch("suite.meet.flock.webhook_secret", return_value=self.secret.decode())
        self.webhook.start()
        self.commit = patch.object(frappe.db, "commit")
        self.commit.start()
        self.isolation = patch.object(drive, "begin_drive_write")
        self.begin_drive_write = self.isolation.start()

    def tearDown(self):
        self.isolation.stop()
        self.commit.stop()
        self.webhook.stop()
        self.credential.stop()
        self.config.stop()
        frappe.set_user("Administrator")

    def deliver(self, event, *, secret=None, response=None, transcript=None):
        body = json.dumps(event).encode()
        timestamp = str(int(time.time()))
        signature = hmac.new(
            secret or self.secret, timestamp.encode() + b"." + body, hashlib.sha256
        ).hexdigest()
        headers = {"X-Flock-Timestamp": timestamp, "X-Flock-Signature": signature}

        def run_enqueued(method, **kwargs):
            self.assertEqual(method, "suite.meet.media_recording.deliver_event")
            self.assertEqual(kwargs.get("queue"), "long")
            self.assertTrue(kwargs.get("deduplicate"))
            self.assertIn("payload", kwargs)
            self.assertNotIn("event", kwargs)
            media_recording.deliver_event(payload=kwargs["payload"])

        with (
            patch("suite.meet.media_recording.frappe.enqueue", side_effect=run_enqueued),
            patch(
                "suite.meet.media_recording.requests.post", return_value=response or artifact_response()
            ) as download,
            patch.object(
                flock.FlockClient,
                "send",
                autospec=True,
                side_effect=lambda _client, operation, _payload: (
                    200,
                    transcript if operation == "transcription/artifact" else {"acknowledged": True},
                ),
            ) as platform,
        ):
            result = media_recording.receive(body, headers.get)
        return result, download, platform

    def event(self, **changes):
        return {
            "type": "recording_completed",
            "project": "suite-project",
            "room": self.room.name,
            "capture": self.capture,
            "outcome": "complete",
            "title": "Weekly sync",
            "started_ms": 1_780_000_000_000,
            "artifact": "a" * 32,
            **changes,
        }

    def files(self, title):
        folders = frappe.get_all(
            "Drive Node",
            filters={"title": ["like", f"% - {self.capture[:10]}"], "owner": OWNER},
            pluck="name",
        )
        return frappe.get_all(
            "Drive Node",
            filters={"title": title, "parent_node": ["in", folders or [""]]},
            fields=["name", "size", "parent_node", "read_only"],
        )

    def use_site_zone(self, zone):
        original = frappe.db.get_single_value("System Settings", "time_zone")
        self.addCleanup(clear_system_settings_cache)
        self.addCleanup(frappe.db.set_single_value, "System Settings", "time_zone", original)
        frappe.db.set_single_value("System Settings", "time_zone", zone)
        clear_system_settings_cache()

    def recordings(self):
        folders = frappe.get_all(
            "Drive Node",
            filters={"title": ["like", f"% - {self.capture[:10]}"], "owner": OWNER},
            pluck="name",
        )
        return frappe.get_all(
            "Drive Node",
            filters={"title": "Recording.mp4", "parent_node": ["in", folders or [""]]},
            fields=["name", "size", "parent_node"],
        )

    def test_completed_recording_is_saved_once_to_the_owner_drive_and_acknowledged(self):
        result, download, platform = self.deliver(self.event())

        self.assertEqual(result, {"ok": True})
        self.begin_drive_write.assert_called_once()
        [recording] = self.recordings()
        self.assertEqual(recording.size, len(VIDEO))
        folder = frappe.db.get_value(
            "Drive Node", recording.parent_node, ["title", "parent_node"], as_dict=True
        )
        self.assertTrue(folder.title.startswith("Weekly sync - "))
        self.assertEqual(frappe.db.get_value("Drive Node", folder.parent_node, "title"), "Meet")
        self.assertEqual(download.call_args.kwargs["json"], {"capture": self.capture})
        self.assertEqual(platform.call_args.args[1], "recording/ack")

        _, download, platform = self.deliver(self.event())
        self.assertEqual(len(self.recordings()), 1)
        download.assert_not_called()
        self.assertEqual(platform.call_args.args[1], "recording/ack")

    def test_failed_recording_is_acknowledged_without_a_drive_file(self):
        _, download, platform = self.deliver(self.event(outcome="failed", artifact=None))

        self.assertEqual(self.recordings(), [])
        download.assert_not_called()
        self.assertEqual(platform.call_args.args[1], "recording/ack")

    def test_unsigned_or_foreign_events_are_refused_before_any_platform_call(self):
        for event, secret in (
            (self.event(), b"x" * 40),
            (self.event(project="another-project"), None),
        ):
            with self.subTest(event=event["project"], forged=bool(secret)):
                with self.assertRaises(frappe.PermissionError):
                    self.deliver(event, secret=secret)
        self.assertEqual(self.recordings(), [])

    def test_recording_is_offered_only_where_the_owner_can_receive_it(self):
        frappe.db.set_single_value("Meet Settings", "enable_recording", 1)
        frappe.clear_cache(doctype="Meet Settings")
        self.assertTrue(media_recording.allowed(self.room))
        self.room.e2ee_enabled = 1
        self.assertFalse(media_recording.allowed(self.room))
        self.room.e2ee_enabled = 0
        frappe.db.set_single_value("Meet Settings", "enable_recording", 0)
        frappe.clear_cache(doctype="Meet Settings")
        self.assertFalse(media_recording.allowed(self.room))

    def test_recording_budget_and_drive_errors(self):
        frappe.db.set_single_value("Meet Settings", "enable_recording", 1)
        frappe.clear_cache(doctype="Meet Settings")
        frappe.conf.meet_media_platform["transcription"] = True
        min_bytes = media_recording.MINIMUM_FREE_BYTES
        for usage, expected_video in (
            ({"effective_quota": min_bytes, "used_bytes": 1}, False),
            ({"effective_quota": min_bytes, "used_bytes": 0}, True),
            ({"effective_quota": 0, "used_bytes": min_bytes}, True),
        ):
            with patch("suite.meet.media_recording.drive.get_storage_usage", return_value=usage):
                self.assertEqual(media_recording.allowed(self.room), expected_video)
                self.assertTrue(media_recording.transcription_allowed(self.room))
        with patch(
            "suite.meet.media_recording.drive.get_storage_usage", side_effect=drive.DriveError("down")
        ):
            self.assertFalse(media_recording.allowed(self.room))

    def test_grant_capture_actions_follow_room_policy_and_role(self):
        from suite.meet.api import media

        frappe.db.set_single_value("Meet Settings", "enable_recording", 1)
        frappe.clear_cache(doctype="Meet Settings")
        frappe.conf.meet_media_platform["transcription"] = True
        call = {
            "id": "c1",
            "project": "suite-project",
            "room": self.room.name,
            "session": "s1",
            "incarnation": 1,
            "signaling_url": "wss://f/s",
            "connections": {},
        }
        fake_grant = {
            "protocol": 1,
            "project": "suite-project",
            "room": self.room.name,
            "session": "s1",
            "incarnation": 1,
            "token": "t",
        }
        with (
            patch("suite.meet.api.media.media_route.platform", return_value=fake_grant) as platform,
            patch("suite.meet.api.media.chat_access", return_value={}),
            patch("suite.meet.api.media.media_route.public_route", return_value={}),
        ):
            self.assertEqual(
                media.issue(self.room, call, OWNER, None, {"endpoint": "ep-1"})["signaling_url"], "wss://f/s"
            )
            with patch.dict(fake_grant, {"signaling_url": "wss://node-2/signal"}):
                self.assertEqual(
                    media.issue(self.room, call, OWNER, None, {"endpoint": "ep-1"})["signaling_url"],
                    "wss://node-2/signal",
                )
            self.assertTrue(
                {"capture_video", "capture_transcription"} <= set(platform.call_args.kwargs["actions"])
            )
            self.assertNotIn("use_captions", platform.call_args.kwargs["actions"])
            with patch.dict(frappe.conf.meet_media_platform, {"captions": True}):
                media.issue(self.room, call, OWNER, None, {"endpoint": "ep-1"})
                self.assertIn("use_captions", platform.call_args.kwargs["actions"])
                media.issue(
                    self.room,
                    call,
                    "guest-1",
                    frappe._dict(guest_name="G", expires_at=int(time.time()) + 300),
                    {"endpoint": "ep-2"},
                )
                self.assertFalse(
                    {"capture_video", "capture_transcription"} & set(platform.call_args.kwargs["actions"])
                )
                self.assertIn("use_captions", platform.call_args.kwargs["actions"])
                with patch.object(self.room, "e2ee_enabled", 1):
                    media.issue(self.room, call, OWNER, None, {"endpoint": "ep-1"})
                    self.assertNotIn("use_captions", platform.call_args.kwargs["actions"])
            frappe.db.set_single_value("Meet Settings", "enable_recording", 0)
            frappe.clear_cache(doctype="Meet Settings")
            media.issue(self.room, call, OWNER, None, {"endpoint": "ep-1"})
            self.assertFalse(
                {"capture_video", "capture_transcription"} & set(platform.call_args.kwargs["actions"])
            )

    def test_transcription_is_offered_only_where_the_site_attached_it_and_recording_is_allowed(self):
        frappe.db.set_single_value("Meet Settings", "enable_recording", 1)
        frappe.clear_cache(doctype="Meet Settings")
        self.assertFalse(media_recording.transcription_allowed(self.room))
        frappe.conf.meet_media_platform["transcription"] = True
        self.assertTrue(media_recording.transcription_allowed(self.room))
        self.room.e2ee_enabled = 1
        self.assertFalse(media_recording.transcription_allowed(self.room))

    def test_transcript_lands_read_only_beside_the_recording_of_the_same_capture(self):
        text = "Transcript\n\n[00:00:01 - 00:00:04] Avery: The morning train leaves at seven.\n"
        self.deliver(self.event())
        _, _, platform = self.deliver(
            self.event(type="transcription_completed"),
            transcript={"text": text, "state": "complete", "segments": [], "gaps": []},
        )

        [recording] = self.files("Recording.mp4")
        [transcript] = self.files("Original Transcript.txt")
        self.assertEqual(transcript.parent_node, recording.parent_node)
        self.assertEqual(transcript.size, len(text.encode()))
        self.assertTrue(transcript.read_only)
        self.assertEqual(platform.call_args.args[1], "transcription/ack")

        _, _, platform = self.deliver(
            self.event(type="transcription_completed"),
            transcript={"text": text, "state": "complete", "segments": [], "gaps": []},
        )
        self.assertEqual(len(self.files("Original Transcript.txt")), 1)
        self.assertEqual([c.args[1] for c in platform.call_args_list], ["transcription/ack"])

    def test_saved_captures_carry_the_start_time_on_a_site_outside_utc(self):
        started_ms = 1_798_147_800_000
        for zone, local_start in (
            ("Asia/Kolkata", "2026-12-25 03-00"),
            ("America/New_York", "2026-12-24 16-30"),
        ):
            with self.subTest(zone=zone):
                self.use_site_zone(zone)
                self.capture = uuid4().hex
                self.deliver(self.event(started_ms=started_ms))
                self.deliver(
                    self.event(type="transcription_completed", started_ms=started_ms),
                    transcript={"text": "Avery: Good morning.", "state": "complete"},
                )

                for title in ("Recording.mp4", "Original Transcript.txt"):
                    [file] = self.files(title)
                    folder = frappe.db.get_value("Drive Node", file.parent_node, "title")
                    self.assertEqual(folder, f"Weekly sync - {local_start} - {self.capture[:10]}")
                    with self.set_user(OWNER):
                        self.assertEqual(
                            drive.get_node(file.name)["content_modified"], "2026-12-24T21:30:00Z"
                        )

    def test_only_deliveries_stalled_for_two_minutes_are_retried_on_a_site_outside_utc(self):
        for zone in ("Asia/Kolkata", "America/New_York"):
            with self.subTest(zone=zone):
                self.use_site_zone(zone)
                site_now = datetime.now(ZoneInfo(zone)).replace(tzinfo=None)
                stalled, recent = uuid4().hex, uuid4().hex
                for capture, minutes in ((stalled, 3), (recent, 1)):
                    receipt = frappe.get_doc(
                        {
                            "doctype": "Integration Request",
                            "integration_request_service": media_recording.RECEIPT_SERVICE,
                            "status": "Queued",
                            "request_id": capture,
                            "data": json.dumps(self.event(capture=capture)),
                        }
                    ).insert(ignore_permissions=True)
                    receipt.db_set("modified", site_now - timedelta(minutes=minutes), update_modified=False)

                with patch("suite.meet.media_recording.frappe.enqueue") as enqueue:
                    media_recording.retry_queued_deliveries()

                retried = {call.kwargs["payload"]["capture"] for call in enqueue.call_args_list}
                self.assertEqual(retried & {stalled, recent}, {stalled})

    def test_a_transcript_that_can_never_be_stored_is_recorded_as_failed_and_acknowledged(self):
        for transcript in (
            {"text": "  ", "state": "complete"},
            {"text": "x" * (media_recording.MAX_TRANSCRIPT_CHARS + 1), "state": "complete"},
            {"text": "Transcript", "state": "partial"},
        ):
            with self.subTest(state=transcript["state"], size=len(transcript["text"])):
                self.capture = uuid4().hex
                with patch("suite.meet.media_recording.frappe.log_error"):
                    result, _, platform = self.deliver(
                        self.event(type="transcription_completed"), transcript=transcript
                    )
                self.assertEqual(result, {"ok": True})
                self.assertEqual(self.files("Original Transcript.txt"), [])
                self.assertEqual(
                    frappe.db.get_value(
                        "Integration Request", f"meet-media-transcript-{self.capture}", "status"
                    ),
                    "Failed",
                )
                self.assertEqual(platform.call_args.args[1], "transcription/ack")

    def test_a_recording_that_can_never_be_stored_is_recorded_as_failed_and_acknowledged(self):
        cases = (
            (
                "wrong-content-type",
                {
                    "Content-Type": "text/plain",
                    "Content-Length": str(len(VIDEO)),
                    "X-Flock-Recording-State": "complete",
                },
            ),
            (
                "state-mismatch",
                {
                    "Content-Type": "video/mp4",
                    "Content-Length": str(len(VIDEO)),
                    "X-Flock-Recording-State": "partial",
                },
            ),
            (
                "oversized",
                {
                    "Content-Type": "video/mp4",
                    "Content-Length": str(media_recording.MAX_RECORDING_BYTES + 1),
                    "X-Flock-Recording-State": "complete",
                },
            ),
        )
        for label, headers in cases:
            with self.subTest(case=label):
                self.capture = uuid4().hex
                response = artifact_response()
                response.headers = headers
                with patch("suite.meet.media_recording.frappe.log_error"):
                    result, _, platform = self.deliver(self.event(), response=response)
                self.assertEqual(result, {"ok": True})
                self.assertEqual(self.recordings(), [])
                self.assertEqual(
                    frappe.db.get_value(
                        "Integration Request", f"meet-media-recording-{self.capture}", "status"
                    ),
                    "Failed",
                )
                self.assertEqual(platform.call_args.args[1], "recording/ack")
