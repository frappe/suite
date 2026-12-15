"""Calendar puts invites, and the changes that matter, in the reader's bell, by the rules the phone
pushes for invites and changes follow. Answering an invite marks its message read."""

import json
from unittest import mock
from uuid import uuid4

import frappe
from frappe.tests import IntegrationTestCase

from suite.calendar import notices
from suite.calendar.doctype.event_notification import event_notification

READER = "calendar-notices-reader@example.com"
ORGANIZER = "priya@example.com"
ACCOUNT = "notices-account"
EVENT = "ev1"


def event(**fields) -> dict:
    return {
        "title": "Design review",
        "start": "2099-07-02T15:00:00",
        "timeZone": "Asia/Kolkata",
        "duration": "PT1H",
        "status": "confirmed",
        "organizerCalendarAddress": f"mailto:{ORGANIZER}",
        "participants": {
            "o": {"calendarAddress": f"mailto:{ORGANIZER}", "participationStatus": "accepted"},
            "r": {"calendarAddress": f"mailto:{READER}", "participationStatus": "needs-action"},
        },
        "locations": {"l": {"name": "Room 1"}},
        **fields,
    }


def notification(kind: str, snapshot: dict, *, by: str = ORGANIZER, comment: str | None = None) -> dict:
    return {
        "id": uuid4().hex,
        "created": "2099-06-01T10:00:00Z",
        "type": kind,
        "calendarEventId": EVENT,
        "changedBy": {"name": "Priya Shah", "email": by},
        "comment": comment,
        "isDraft": False,
        ("event" if kind == "created" else "eventPatch"): snapshot,
    }


class FakeReader:
    def __init__(self, user: str, account: str, *, new: list[dict]) -> None:
        self._new = new

    def new(self) -> list[dict]:
        return self._new

    def earlier(self, notification: dict) -> list[dict]:
        return []

    def addresses(self) -> set[str]:
        return {READER}


class TestCalendarNotices(IntegrationTestCase):
    def setUp(self):
        frappe.set_user("Administrator")
        if not frappe.db.exists("User", READER):
            frappe.get_doc(
                {"doctype": "User", "email": READER, "first_name": "Reader", "send_welcome_email": 0}
            ).insert(ignore_permissions=True)
        frappe.db.set_value("User", READER, "time_zone", "America/New_York")

    def messages(self) -> list[dict]:
        rows = frappe.get_all(
            "Drive Notification", filters={"to_user": READER}, fields=["inbox_message", "read"]
        )
        return [{**json.loads(row.inbox_message), "read": row.read} for row in rows]

    def test_an_invite_reaches_the_bell_in_the_readers_time_zone_and_answering_it_marks_it_read(self):
        invite = notification("created", event())
        reader = lambda user, account: FakeReader(user, account, new=[invite])  # noqa: E731
        with mock.patch.object(event_notification, "NotificationReader", reader):
            notices.add_notices(READER, ACCOUNT)
            notices.add_notices(READER, ACCOUNT)

        (message,) = self.messages()
        self.assertEqual(
            {key: message[key] for key in ("subject", "names", "detail", "path", "read")},
            {
                "subject": "{0} invited you to {1}",
                "names": ["Priya Shah", "Design review"],
                "detail": "Thu 2 Jul 2099, 5:30 AM",
                "path": f"/calendar/account/{ACCOUNT}/day/2099/7/2?event={EVENT}",
                "read": 0,
            },
        )

        notices.mark_answered(READER, ACCOUNT, EVENT)

        self.assertEqual([message["read"] for message in self.messages()], [1])

    def test_a_guest_hears_of_the_changes_that_matter_and_an_organiser_of_declines_and_notes(self):
        before = notification("created", event())

        def reply(status: str, comment: str | None = None) -> dict:
            snapshot = event(
                organizerCalendarAddress=f"mailto:{READER}",
                participants={
                    "o": {"calendarAddress": f"mailto:{READER}"},
                    "g": {"calendarAddress": f"mailto:{ORGANIZER}", "participationStatus": status},
                },
            )
            return notification("updated", snapshot, comment=comment)

        cases = [
            ("a new invite", notification("created", event()), [], "invited"),
            ("an invite still a draft", {**notification("created", event()), "isDraft": True}, [], None),
            ("a new title", notification("updated", event(title="Design sync")), [before], None),
            ("a new description", notification("updated", event(description="Agenda")), [before], None),
            ("a new time", notification("updated", event(start="2099-07-02T16:00:00")), [before], "moved"),
            (
                "the same time under the zone's old name",
                notification("updated", event(timeZone="Asia/Calcutta")),
                [before],
                None,
            ),
            (
                "a new place",
                notification("updated", event(locations={"l": {"name": "Room 2"}})),
                [before],
                "new_place",
            ),
            ("a cancellation", notification("updated", event(status="cancelled")), [before], "cancelled"),
            (
                "the same cancellation again",
                notification("updated", event(status="cancelled")),
                [notification("updated", event(status="cancelled")), before],
                None,
            ),
            (
                "being removed",
                notification("updated", event(status="cancelled", participants={"o": {}})),
                [before],
                "removed",
            ),
            ("a decline", reply("declined"), [], "declined"),
            ("a plain yes", reply("accepted"), [], None),
            ("a plain maybe", reply("tentative"), [], None),
            ("a yes with a note", reply("accepted", "Running 5 min late"), [], "accepted"),
        ]
        for case, received, earlier, expected in cases:
            with self.subTest(case):
                notice = notices.decide(received, {READER}, lambda earlier=earlier: earlier)
                self.assertEqual(notice.kind if notice else None, expected)
