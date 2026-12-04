import hashlib
from unittest.mock import patch

import frappe
from frappe.tests import UnitTestCase
from werkzeug.wrappers import Request

from suite.meet.api import recording, transcription


class UnitTestCallbackAuthentication(UnitTestCase):
    def setUp(self):
        frappe.set_user("Guest")
        self.addCleanup(frappe.set_user, "Administrator")

    def test_recording_handlers_refuse_missing_recorder_credentials(self):
        timestamp = "2026-01-01T00:00:00.000Z"
        interruption_id = "04bb31f1-3c9b-4410-9720-2249c3ed9ac7"
        identity = ("recording", "recorder-job")
        chunk = b"chunk"
        digest = hashlib.sha256(chunk).hexdigest()
        cases = (
            (
                recording.recorder_startup_progress,
                (1, "configured", timestamp, 1),
                recording,
                "_apply_startup_milestone",
            ),
            (
                recording.recorder_interrupted,
                (
                    1,
                    "capture_interrupted",
                    interruption_id,
                    timestamp,
                    "2026-01-01T00:01:00.000Z",
                    timestamp,
                    1,
                ),
                recording,
                "_apply_interruption",
            ),
            (recording.recorder_segment_progress, (5, 1), recording, "_apply_segment_progress"),
            (
                recording.recorder_replacement_ready,
                (1, interruption_id, 1, {}, timestamp, 1),
                recording,
                "_client",
            ),
            (
                recording.recorder_recovered,
                (1, interruption_id, timestamp, timestamp, 1),
                recording,
                "_apply_recovery",
            ),
            (
                recording.recorder_stopped,
                (1, 5, 5, digest, 1000, timestamp, "host_stop", 1, []),
                frappe,
                "get_doc",
            ),
            (recording.recorder_upload_chunk, ("0", digest, "1"), recording, "append_chunk"),
            (recording.recorder_complete_upload, (1, 1), recording, "complete_upload"),
            (recording.recorder_failed, (1, 1), recording, "_locked_recording"),
        )
        for handler, args, module, downstream in cases:
            request = Request.from_values(
                method="POST",
                data=chunk if handler is recording.recorder_upload_chunk else b"{}",
                content_type="application/octet-stream"
                if handler is recording.recorder_upload_chunk
                else "application/json",
            )
            with (
                self.subTest(handler=handler.__name__),
                patch.object(frappe.local, "request", request, create=True),
                patch.object(module, downstream, side_effect=AssertionError("Reached recording workflow")),
                self.assertRaisesRegex(frappe.AuthenticationError, "Missing recorder callback authorization"),
            ):
                handler(*identity, *args)

    def test_transcription_handlers_refuse_missing_worker_credentials(self):
        lease = ("transcription-job", "lease-token", "worker")
        cases = (
            (transcription.queue_status, (), "queue_stats"),
            (transcription.heartbeat, lease, "_locked"),
            (transcription.complete, (*lease, []), "_locked"),
            (transcription.fail, (*lease, "processing_failed"), "_locked"),
        )
        for handler, args, downstream in cases:
            with (
                self.subTest(handler=handler.__name__),
                patch.object(frappe.local, "request", Request.from_values(method="POST"), create=True),
                patch.dict(frappe.conf, {"transcription_worker_secret": "test-worker-secret-" * 3}),
                patch.object(
                    transcription, downstream, side_effect=AssertionError("Reached transcription workflow")
                ),
                self.assertRaisesRegex(
                    frappe.AuthenticationError, "Invalid transcription worker credentials"
                ),
            ):
                handler(*args)
