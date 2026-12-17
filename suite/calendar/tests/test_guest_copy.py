# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import json
from contextlib import contextmanager
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.calendar.api import (
    delete_calendar_event_series_from,
    edit_calendar_event,
    split_calendar_event_series,
)
from suite.calendar.doctype.calendar_event.calendar_event import (
    update_calendar_event,
    update_calendar_event_instance,
)

ME = "akash@example.test"
ORGANISER = "organiser@example.test"
EVENT_MODULE = "suite.calendar.doctype.calendar_event.calendar_event"


def stored_event(organizer: str) -> dict:
    """An event as `get_calendar_events` formats it, with the account's own address as a guest."""

    return {
        "id": "series",
        "uid": "uid-1",
        "organizer": organizer,
        "calendars": [{"calendar_id": "personal"}],
        "status": "Confirmed",
        "draft": 0,
        "title": "Planning",
        "start": "2027-04-05T10:00:00",
        "duration": "PT1H",
        "time_zone": "Asia/Kolkata",
        "recurrence_rule": json.dumps({"@type": "RecurrenceRule", "frequency": "weekly"}),
        "show_without_time": 0,
        "privacy": "",
        "free_busy_status": "Busy",
        "description": "Agenda",
        "locations": [{"uid": "l1", "_name": "Room A"}],
        "links": [{"uid": "k1", "href": "https://example.test/meet/abc", "content_type": "text/html"}],
        "participants": [
            {"uid": "p1", "email": ORGANISER, "_name": "Organiser", "participation_status": "ACCEPTED"},
            {"uid": "p2", "email": ME, "_name": "Me", "participation_status": "NEEDS-ACTION"},
        ],
        "alerts": [],
        "use_default_alerts": 0,
        "keywords": [],
    }


def full_write(event: dict, **changes) -> dict:
    """The arguments of a whole-event write that sends `event` back, with `changes` laid over it."""

    return {
        "account": "account",
        "id": event["id"],
        "uid": event["uid"],
        "organizer": event["organizer"],
        "calendar_ids": [calendar["calendar_id"] for calendar in event["calendars"]],
        "status": event["status"],
        "draft": bool(event["draft"]),
        "title": event["title"],
        "start": event["start"],
        "duration": event["duration"],
        "time_zone": event["time_zone"],
        "recurrence_rule": json.loads(event["recurrence_rule"]),
        "show_without_time": bool(event["show_without_time"]),
        "free_busy_status": event["free_busy_status"],
        "description": event["description"],
        "locations": [{"uid": loc["uid"], "name": loc["_name"]} for loc in event["locations"]],
        "links": event["links"],
        "participants": event["participants"],
        **changes,
    }


class TestGuestCopy(IntegrationTestCase):
    """On an event someone else organises, the server keeps the organiser's part out of reach.

    The mail server is faked: the stored event, the account's own address and the write.
    """

    @contextmanager
    def stored(self, organizer: str = ORGANISER):
        event = stored_event(organizer)
        with (
            patch(
                "suite.calendar.doctype.calendar_event.invitations.get_participant_identities",
                return_value=[{"email": ME}],
            ),
            patch(f"{EVENT_MODULE}.get_calendar_events", return_value=[event]),
            patch("suite.calendar.api.get_calendar_events_by_ids", return_value=[event]),
        ):
            yield event

    def test_a_guest_cannot_retitle_their_copy_through_the_api(self):
        with self.stored() as event, patch(f"{EVENT_MODULE}.write_calendar_event") as written:
            with self.assertRaisesRegex(frappe.PermissionError, f"Organised by {ORGANISER}"):
                update_calendar_event(**full_write(event, title="Mine now"))
            with self.assertRaises(frappe.PermissionError):
                edit_calendar_event("account", event["id"], title="Mine now")

        written.assert_not_called()

    def test_a_guest_keeps_their_own_settings(self):
        """A write that sends the organiser's part back as stored, with new reminders and free/busy."""

        reminder = [{"type": "OffsetTrigger", "action": "Display", "offset": "-PT30M"}]
        with self.stored() as event, patch(f"{EVENT_MODULE}.write_calendar_event") as written:
            update_calendar_event(**full_write(event, alerts=reminder, free_busy_status="Free"))

        fields = written.call_args.args[3]
        self.assertEqual(fields.free_busy_status, "Free")
        self.assertEqual(fields.alerts[0].offset, "-PT30M")
        self.assertEqual(fields.title, "Planning")

    def test_the_organiser_still_changes_everything(self):
        with self.stored(organizer=ME) as event, patch(f"{EVENT_MODULE}.write_calendar_event") as written:
            update_calendar_event(**full_write(event, title="Planning, moved", start="2027-04-05T15:00:00"))

        self.assertEqual(written.call_args.args[3].title, "Planning, moved")

    def test_a_guest_cannot_change_one_date_or_split_the_series(self):
        with self.stored() as event, patch(f"{EVENT_MODULE}.jmap_events.update_instance") as written:
            with self.assertRaises(frappe.PermissionError):
                update_calendar_event_instance("account", event["id"], "2027-04-12T10:00:00", {"title": "x"})
            with self.assertRaises(frappe.PermissionError):
                split_calendar_event_series(
                    "account", event["id"], "2027-04-12T10:00:00", free_busy_status="Free"
                )

        written.assert_not_called()

    def test_a_guest_removes_this_and_following_from_their_calendar(self):
        """Removing is the attendee's to do, even though it ends the repeat rule on their copy."""

        with (
            self.stored() as event,
            patch("suite.calendar.api.write_calendar_event") as written,
            patch("suite.calendar.api.get_account_client"),
            patch("suite.calendar.api.jmap_events.get_events", return_value=[{}]),
        ):
            delete_calendar_event_series_from("account", event["id"], "2027-04-19T10:00:00")

        self.assertEqual(written.call_args.args[3].recurrence_rule["until"], "2027-04-19T09:59:59")
