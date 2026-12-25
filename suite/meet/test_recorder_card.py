import json
from unittest.mock import MagicMock, patch

import frappe
from frappe.tests import IntegrationTestCase

from suite import drive
from suite.meet import content_share, flock, recorder_card
from suite.tests.utils import ensure_user

SHARER = "recorder-card-sharer@example.com"


class TestRecorderCard(IntegrationTestCase):
    def test_a_card_is_cut_to_what_flock_takes_and_names_something(self):
        made = recorder_card.card("  ", "x" * 300, "Sheet")
        self.assertEqual(
            (made["title"], len(made["sharer_name"]), made["kind"]), ("Untitled", 140, "spreadsheet")
        )

    def test_a_card_goes_to_the_session_of_the_call(self):
        room = frappe._dict(
            name="room-1", media_call=json.dumps({"project": "p-1", "session": "s-1", "state": "active"})
        )
        card = recorder_card.card("Plan", "Ana", "Drawing")
        settings = frappe._dict(enable_recording=1)
        with (
            patch.object(frappe, "get_cached_doc", return_value=settings),
            patch.object(frappe, "enqueue") as enqueue,
        ):
            recorder_card.tell(room, card)
            settings.enable_recording = 0
            recorder_card.tell(room, card)
            recorder_card.tell(room, None)
            room.media_call = json.dumps({"project": "p-1", "state": "starting"})
            recorder_card.tell(room, None)
            room.media_call = None
            recorder_card.tell(room, card)
        shown, cleared = enqueue.call_args_list

        client = MagicMock(connection={"flock_project": "p-1"})
        with patch.object(flock, "get_client", return_value=client):
            for queued, share in ((shown, card), (cleared, None)):
                self.assertEqual(queued.args[0], "suite.meet.recorder_card.send_to_flock")
                job = dict(queued.kwargs)
                self.assertEqual((job.pop("queue"), job.pop("enqueue_after_commit")), ("short", True))
                client.call.reset_mock()
                self.assertTrue(recorder_card.send_to_flock(**job))
                client.call.assert_called_once_with(
                    "recording/content-share",
                    {"session": "s-1", "share": share, "sequence": job["sequence"]},
                )
            self.assertFalse(recorder_card.send_to_flock("another-project", "s-1", card, 43))
            client.call.assert_called_once()
            for error in (flock.FlockRefusedError("not_found", 404), flock.FlockUnavailableError()):
                client.call.side_effect = error
                self.assertFalse(recorder_card.send_to_flock("p-1", "s-1", card, 44))

    def test_starting_and_stopping_a_share_tell_the_card_then_clear_it(self):
        ensure_user(SHARER)
        frappe.set_user(SHARER)
        self.addCleanup(frappe.set_user, "Administrator")
        room = frappe.get_doc({"doctype": "Meet Room", "meeting_type": "open"}).insert(
            ignore_permissions=True
        )
        root = drive.personal_root_for(SHARER) or drive.ensure_personal_root(SHARER)
        node = drive.create_document(root, "Board", content_doctype="Drawing")
        told: list = []
        with patch.object(recorder_card, "tell", lambda room, card: told.append(card)):
            started = content_share.start(room.name, node, "edit")
            content_share.stop(room.name, started["name"])

        self.assertEqual(
            told[0],
            {
                "title": "Board",
                "sharer_name": frappe.get_value("User", SHARER, "full_name") or SHARER,
                "kind": "whiteboard",
            },
        )
        self.assertIsNone(told[-1])
