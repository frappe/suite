# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""Which of the people invited are busy (specs/calendar/002-availability.md, §Who is invited).

The mail server is the faked boundary: each test says which addresses it knows and which
events each colleague holds. Busy time itself follows the rules the booking tests cover.
"""

from unittest.mock import MagicMock, patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.calendar.api import get_participant_availability
from suite.calendar.booking.busy import HostEvents
from suite.tests.utils import ensure_user

WRITER = "availability-writer@example.com"
WRITER_ACCOUNT = "availability-writer-account"
WRITER_EMAIL = "writer@mail.example"
COLLEAGUE = "availability-colleague@example.com"
COLLEAGUE_ACCOUNT = "availability-colleague-account"
COLLEAGUE_EMAIL = "colleague@mail.example"
OUTSIDER_EMAIL = "someone@elsewhere.example"
PLANNED_UID = "planned-event-uid"

MEETING = ("2027-03-01T10:00:00Z", "2027-03-01T11:00:00Z")


def event(start: str, uid: str = "other-uid", **fields) -> dict:
    """An event on the colleague's own calendar, as the calendar read hands it over."""

    return {
        "account": COLLEAGUE_ACCOUNT,
        "uid": uid,
        "title": "Dentist",
        "start": start,
        "duration": "PT1H",
        "time_zone": "UTC",
        "show_without_time": 0,
        "status": "Confirmed",
        "free_busy_status": "Busy",
        "organizer": "",
        "participants": [],
        "calendars": [{"calendar": f"{COLLEAGUE_ACCOUNT}|work"}],
        **fields,
    }


class TestParticipantAvailability(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        for user, account in ((WRITER, WRITER_ACCOUNT), (COLLEAGUE, COLLEAGUE_ACCOUNT)):
            ensure_user(user)
            frappe.db.set_value("User", user, "time_zone", "UTC")
            if not frappe.db.exists("JMAP Account", account):
                frappe.get_doc(
                    {"doctype": "JMAP Account", "name": account, "account_id": account, "is_personal": 1}
                ).db_insert()
            if not frappe.db.exists("User Account", {"account": account, "user": user}):
                frappe.get_doc(
                    {"doctype": "User Account", "name": account, "account": account, "user": user}
                ).db_insert()

    def setUp(self):
        self.events: list[dict] = []
        for target, kwargs in (
            ("suite.calendar.api.get_account_client", {"return_value": MagicMock()}),
            ("suite.calendar.api._own_emails", {"return_value": {WRITER_EMAIL}}),
            (
                "suite.calendar.jmap_events.principal_ids_by_email",
                {"side_effect": self.principals},
            ),
            ("suite.calendar.booking.busy.read_host_events", {"side_effect": self.held}),
        ):
            patcher = patch(target, **kwargs)
            patcher.start()
            self.addCleanup(patcher.stop)

    def principals(self, client, emails: list[str]) -> dict[str, str]:
        known = {WRITER_EMAIL: WRITER_ACCOUNT, COLLEAGUE_EMAIL: COLLEAGUE_ACCOUNT}
        return {email: known[email] for email in emails if email in known}

    def held(self, host, start, end) -> HostEvents:
        return HostEvents(
            account=COLLEAGUE_ACCOUNT,
            events=self.events,
            include_in_availability={f"{COLLEAGUE_ACCOUNT}|work": "All"},
            own_emails=frozenset({COLLEAGUE_EMAIL}),
        )

    def ask(self, emails: list[str], uid: str | None = None) -> list[dict]:
        with self.set_user(WRITER):
            return get_participant_availability(WRITER_ACCOUNT, emails, *MEETING, uid=uid)

    def test_only_colleagues_on_this_site_are_answered_and_only_with_busy_or_not(self):
        self.events = [event("2027-03-01T10:30:00")]
        answer = self.ask([WRITER_EMAIL, OUTSIDER_EMAIL, f"mailto:{COLLEAGUE_EMAIL.upper()}"])
        self.assertEqual(answer, [{"email": COLLEAGUE_EMAIL, "busy": True}])

    def test_the_event_being_planned_does_not_make_its_invitees_busy(self):
        """Once invited, each invitee holds a copy of the event, with the same uid."""

        self.events = [event("2027-03-01T10:00:00", uid=PLANNED_UID)]
        self.assertEqual(
            self.ask([COLLEAGUE_EMAIL], uid=PLANNED_UID), [{"email": COLLEAGUE_EMAIL, "busy": False}]
        )
