import io
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime

from suite import drive
from suite.meet.api.media import _caption_title
from suite.meet.api.recordings import delete_leftovers, get_recordings
from suite.meet.patches import remove_old_call_service
from suite.tests.utils import ensure_user

OWNER = "old-recordings-owner@example.com"


class TestOldRecordings(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        ensure_user(OWNER)
        self.root = drive.personal_root_for(OWNER) or drive.ensure_personal_root(OWNER)
        frappe.set_user(OWNER)
        self.addCleanup(frappe.set_user, "Administrator")
        commit = patch.object(frappe.db, "commit")
        commit.start()
        self.addCleanup(commit.stop)
        self.room = frappe.get_doc({"doctype": "Meet Room", "meeting_type": "open"}).insert()

    def _recording(self, status: str, artifact: str | None = None) -> str:
        recording = frappe.get_doc(
            {
                "doctype": "Meet Recording",
                "meet_room": self.room.name,
                "room_owner": OWNER,
                "initiated_by": OWNER,
                "status": "Starting",
                "recorder_job_id": frappe.generate_hash(length=32),
                "request_id": frappe.generate_hash(length=32),
                "budget_bytes": 100,
                "drive_home_folder": self.root,
            }
        ).insert(ignore_permissions=True)
        recording.db_set({"status": status, "artifact": artifact}, update_modified=False)
        return recording.name

    def _transcript(self, capture: str, artifact: str) -> str:
        values = {"doctype": "Meet Transcription Job", "status": "Ready", "capture": capture}
        job = frappe.get_doc(values).insert(ignore_permissions=True)
        job.db_set("artifact", artifact)
        return job.name

    def test_purged_and_long_failed_recordings_are_forgotten_and_the_others_stay_listed(self):
        file = drive.store_file(self.root, "Kept.mp4", io.BytesIO(b"video"))
        kept = self._recording("Ready", file)
        purged, broken = self._recording("Ready", "missing-node"), self._recording("Ready", "missing-node")
        transcript_only, purged_transcript_only = self._recording("Captured"), self._recording("Captured")
        transcript = self._transcript(transcript_only, file)
        purged_transcript = self._transcript(purged_transcript_only, "missing-node")
        failed, long_failed = self._recording("Failed"), self._recording("Failed")
        frappe.db.set_value(
            "Meet Recording",
            long_failed,
            "modified",
            add_to_date(now_datetime(), days=-31),
            update_modified=False,
        )
        self.assertEqual([row.name for row in get_recordings()], [kept])

        delete = frappe.delete_doc

        def fail_on_broken(doctype, name, **kwargs):
            if name == broken:
                raise frappe.LinkExistsError
            delete(doctype, name, **kwargs)

        with (
            patch.object(frappe, "delete_doc", side_effect=fail_on_broken),
            patch.object(frappe.db, "rollback") as rollback,
        ):
            delete_leftovers()

        rollback.assert_called_once()
        left = frappe.get_all("Meet Recording", {"room_owner": OWNER}, pluck="name")
        self.assertCountEqual(left, [kept, failed, broken, transcript_only])
        self.assertFalse(frappe.db.exists("Meet Recording", purged))
        self.assertTrue(frappe.db.exists("Meet Transcription Job", transcript))
        self.assertFalse(frappe.db.exists("Meet Transcription Job", purged_transcript))

    def test_removing_the_old_call_service_closes_only_unfinished_recordings(self):
        ready, live = self._recording("Ready"), self._recording("Recording")
        key = f"meet-recording:{live}"
        drive.bind_legacy_storage_reservation(self.root, key, 100)
        jobs = {
            status: frappe.get_doc({"doctype": "Meet Transcription Job", "status": status})
            .insert(ignore_permissions=True)
            .name
            for status in ("Queued", "Ready")
        }

        remove_old_call_service.close_unfinished()
        remove_old_call_service.close_unfinished()

        self.assertEqual(frappe.db.get_value("Meet Transcription Job", jobs["Queued"], "status"), "Failed")
        self.assertEqual(frappe.db.get_value("Meet Transcription Job", jobs["Ready"], "status"), "Ready")

        self.assertEqual(frappe.db.get_value("Meet Recording", ready, "status"), "Ready")
        self.assertEqual(
            frappe.db.get_value("Meet Recording", live, ["status", "failure_code"]),
            ("Failed", "recorder_unavailable"),
        )
        self.assertIsNone(drive.get_storage_reservation(key))

    def test_a_caption_title_is_cleaned_or_dropped(self):
        self.assertEqual(_caption_title(" Atlas ﬁnal "), "Atlas final")
        for title in (None, "bad\nname", "<|en|>", "x" * 161):
            self.assertEqual(_caption_title(title), "")
