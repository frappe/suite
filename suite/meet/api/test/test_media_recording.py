import hashlib
import hmac
import json
import tempfile
import time
from pathlib import Path
from unittest.mock import MagicMock, patch
from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase

from suite import drive
from suite.meet import media_recording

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
        self.directory = tempfile.TemporaryDirectory()
        self.secret = b"s" * 40
        secret_file = Path(self.directory.name) / "webhook-secret"
        secret_file.write_bytes(self.secret)
        self.config = patch.dict(
            frappe.conf,
            {
                "meet_media_platform": {
                    "project": "suite-project",
                    "api_url": "http://127.0.0.1:9",
                    "credential_file": str(Path(self.directory.name) / "credential.json"),
                    "webhook_secret_file": str(secret_file),
                }
            },
        )
        self.config.start()
        self.credential = patch("suite.meet.media_route.read_credential", return_value="project-secret")
        self.credential.start()
        self.commit = patch.object(frappe.db, "commit")
        self.commit.start()
        # It commits for real; the test transaction must stay open to roll back.
        self.isolation = patch("suite.meet.media_recording.begin_drive_write")
        self.begin_drive_write = self.isolation.start()

    def tearDown(self):
        self.isolation.stop()
        self.commit.stop()
        self.credential.stop()
        self.config.stop()
        self.directory.cleanup()
        frappe.set_user("Administrator")

    def deliver(self, event, *, secret=None, response=None, transcript=None):
        body = json.dumps(event).encode()
        timestamp = str(int(time.time()))
        signature = hmac.new(
            secret or self.secret, timestamp.encode() + b"." + body, hashlib.sha256
        ).hexdigest()
        headers = {"X-Flock-Timestamp": timestamp, "X-Flock-Signature": signature}
        with (
            patch(
                "suite.meet.media_recording.requests.post", return_value=response or artifact_response()
            ) as download,
            patch(
                "suite.meet.media_route.authority_request",
                side_effect=lambda url, *_: (
                    transcript if url.endswith("/v1/transcription/artifact") else {"acknowledged": True}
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
        self.assertEqual(platform.call_args.args[0], "http://127.0.0.1:9/v1/recording/ack")

        # The platform retries until it sees an acknowledgement; a retry adds nothing.
        _, download, platform = self.deliver(self.event())
        self.assertEqual(len(self.recordings()), 1)
        download.assert_not_called()
        self.assertEqual(platform.call_args.args[0], "http://127.0.0.1:9/v1/recording/ack")

    def test_failed_recording_is_acknowledged_without_a_drive_file(self):
        _, download, platform = self.deliver(self.event(outcome="failed", artifact=None))

        self.assertEqual(self.recordings(), [])
        download.assert_not_called()
        self.assertEqual(platform.call_args.args[0], "http://127.0.0.1:9/v1/recording/ack")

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
        self.assertEqual(platform.call_args.args[0], "http://127.0.0.1:9/v1/transcription/ack")

        _, _, platform = self.deliver(
            self.event(type="transcription_completed"),
            transcript={"text": text, "state": "complete", "segments": [], "gaps": []},
        )
        self.assertEqual(len(self.files("Original Transcript.txt")), 1)
        self.assertEqual(
            [c.args[0] for c in platform.call_args_list], ["http://127.0.0.1:9/v1/transcription/ack"]
        )

    def test_a_transcript_that_can_never_be_stored_is_recorded_as_failed_and_acknowledged(self):
        # An unacknowledged event would hold back every later event of the room.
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
                self.assertEqual(platform.call_args.args[0], "http://127.0.0.1:9/v1/transcription/ack")
