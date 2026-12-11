# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""Which of the people invited are busy (specs/calendar/002-availability.md, §Who is invited).

The mail server is the faked boundary: each test says which addresses it knows and which
events each user on the site sees when the server is read as them. Busy time itself follows
the rules the booking tests cover.
"""

from contextlib import contextmanager
from unittest.mock import MagicMock, patch

import frappe
from frappe.tests import IntegrationTestCase
from werkzeug.test import EnvironBuilder
from werkzeug.wrappers import Request

from suite.calendar.api import get_participant_availability
from suite.calendar.booking.busy import HostEvents
from suite.calendar.patches import add_participant_availability_rate_limit
from suite.tests.utils import ensure_user

WRITER = "availability-writer@example.com"
WRITER_ACCOUNT = "availability-writer-account"
WRITER_EMAIL = "writer@mail.example"
COLLEAGUE = "availability-colleague@example.com"
COLLEAGUE_ACCOUNT = "availability-colleague-account"
COLLEAGUE_EMAIL = "colleague@mail.example"
SHAREE = "availability-sharee@example.com"
SHAREE_ACCOUNT = "availability-sharee-account"
SHAREE_EMAIL = "sharee@mail.example"
TEAM_ACCOUNT = "availability-team-account"
TEAM_EMAIL = "team@mail.example"
OUTSIDER_EMAIL = "someone@elsewhere.example"
PLANNED_UID = "planned-event-uid"

KNOWN = {
    WRITER_EMAIL: WRITER_ACCOUNT,
    COLLEAGUE_EMAIL: COLLEAGUE_ACCOUNT,
    SHAREE_EMAIL: SHAREE_ACCOUNT,
    TEAM_EMAIL: TEAM_ACCOUNT,
}
MEETING = ("2027-03-01T10:00:00Z", "2027-03-01T11:00:00Z")
METHOD = "suite.calendar.api.get_participant_availability"


def event(start: str, uid: str = "other-uid", **fields) -> dict:
    """A busy event on a calendar, as the calendar read hands it over."""

    return {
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
        "calendars": [{"calendar": "work"}],
        **fields,
    }


def link(user: str, account: str, *, creation: str) -> None:
    if not frappe.db.exists("User Account", {"account": account, "user": user}):
        frappe.get_doc(
            {
                "doctype": "User Account",
                "name": f"{account}-{user}",
                "account": account,
                "user": user,
                "creation": creation,
                "modified": creation,
            }
        ).db_insert()


class TestParticipantAvailability(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        for user, account, login in (
            (WRITER, WRITER_ACCOUNT, "writer"),
            (COLLEAGUE, COLLEAGUE_ACCOUNT, "colleague"),
            (SHAREE, SHAREE_ACCOUNT, "sharee"),
        ):
            ensure_user(user)
            frappe.db.set_value("User", user, "time_zone", "UTC")
            frappe.db.set_value("User Settings", {"user": user}, "username", login)
            if not frappe.db.exists("JMAP Account", account):
                frappe.get_doc(
                    {
                        "doctype": "JMAP Account",
                        "name": account,
                        "account_id": account,
                        "_name": login,
                        "is_personal": 1,
                    }
                ).db_insert()
            link(user, account, creation="2026-01-01 00:00:00")
        if not frappe.db.exists("JMAP Account", TEAM_ACCOUNT):
            frappe.get_doc(
                {"doctype": "JMAP Account", "name": TEAM_ACCOUNT, "account_id": TEAM_ACCOUNT, "_name": "team"}
            ).db_insert()
        link(COLLEAGUE, TEAM_ACCOUNT, creation="2026-01-01 00:00:00")
        link(SHAREE, COLLEAGUE_ACCOUNT, creation="2026-06-01 00:00:00")

    def setUp(self):
        self.seen_by: dict[str, list[dict]] = {}
        self.unreadable: set[str] = set()
        for target, kwargs in (
            ("suite.calendar.api.get_account_client", {"return_value": MagicMock()}),
            ("suite.calendar.api._own_emails", {"return_value": {WRITER_EMAIL}}),
            (
                "suite.calendar.jmap_events.principal_ids_by_email",
                {"side_effect": lambda client, emails: {e: KNOWN[e] for e in emails if e in KNOWN}},
            ),
            ("suite.calendar.booking.busy.read_host_events", {"side_effect": self.held}),
        ):
            patcher = patch(target, **kwargs)
            patcher.start()
            self.addCleanup(patcher.stop)

    def held(self, host, start, end) -> HostEvents:
        """What the mail server shows when read as `host.user`: their own view, not anyone's."""

        if host.user in self.unreadable:
            frappe.throw(f"User {host.user} does not have JMAP settings configured.")
        account = host.calendar.split("|")[0]
        return HostEvents(
            account=account,
            events=[{**e, "account": account} for e in self.seen_by.get(host.user, [])],
            include_in_availability={"work": "All"},
            own_emails=frozenset(),
        )

    def ask(self, emails: list[str], window: tuple[str, str] = MEETING, uid: str | None = None) -> list[dict]:
        with self.set_user(WRITER):
            return get_participant_availability(WRITER_ACCOUNT, emails, *window, uid=uid)

    def test_only_colleagues_on_this_site_are_answered_and_only_with_busy_or_not(self):
        self.seen_by = {COLLEAGUE: [event("2027-03-01T10:30:00")]}
        answer = self.ask([WRITER_EMAIL, OUTSIDER_EMAIL, TEAM_EMAIL, f"mailto:{COLLEAGUE_EMAIL.upper()}"])
        self.assertEqual(answer, [{"email": COLLEAGUE_EMAIL, "busy": True, "away": False}])

    def test_the_event_being_planned_does_not_make_its_invitees_busy(self):
        """Once invited, each invitee holds a copy of the event, with the same uid."""

        self.seen_by = {COLLEAGUE: [event("2027-03-01T10:00:00", uid=PLANNED_UID)]}
        self.assertEqual(
            self.ask([COLLEAGUE_EMAIL], uid=PLANNED_UID),
            [{"email": COLLEAGUE_EMAIL, "busy": False, "away": False}],
        )

    def test_an_account_shared_with_someone_is_read_as_its_owner(self):
        """The sharee is linked to the colleague's account last, and sees none of their meetings."""

        self.seen_by = {COLLEAGUE: [event("2027-03-01T10:30:00")]}
        self.assertEqual(
            self.ask([COLLEAGUE_EMAIL]), [{"email": COLLEAGUE_EMAIL, "busy": True, "away": False}]
        )

    def test_whole_day_time_off_makes_a_colleague_away_and_hours_off_only_busy(self):
        day_off = event("2027-03-01T00:00:00", duration="P1D", show_without_time=1, keywords=["time-off"])
        hours_off = event("2027-03-01T10:00:00", keywords=["time-off"])

        self.seen_by = {COLLEAGUE: [day_off]}
        self.assertEqual(
            self.ask([COLLEAGUE_EMAIL]), [{"email": COLLEAGUE_EMAIL, "busy": True, "away": True}]
        )
        self.seen_by = {COLLEAGUE: [hours_off]}
        self.assertEqual(
            self.ask([COLLEAGUE_EMAIL]), [{"email": COLLEAGUE_EMAIL, "busy": True, "away": False}]
        )

    def test_the_window_is_widened_to_whole_quarter_hours(self):
        self.seen_by = {COLLEAGUE: [event("2027-03-01T10:14:00", duration="PT1M")]}
        answer = self.ask([COLLEAGUE_EMAIL], window=("2027-03-01T10:05:00Z", "2027-03-01T10:06:00Z"))
        self.assertEqual(answer, [{"email": COLLEAGUE_EMAIL, "busy": True, "away": False}])

    def test_a_window_that_is_not_one_is_refused(self):
        for window in (("2027-03-01T10:05:00Z", "2027-03-01T10:05:00Z"), ("soon", "later")):
            with self.subTest(window=window), self.assertRaises(frappe.ValidationError):
                self.ask([COLLEAGUE_EMAIL], window=window)

    def test_a_colleague_whose_calendar_cannot_be_read_is_left_out_unnamed(self):
        self.seen_by = {COLLEAGUE: [event("2027-03-01T10:30:00")]}
        self.unreadable = {SHAREE}
        frappe.clear_messages()

        with patch("suite.calendar.api.log_error") as logged:
            answer = self.ask([SHAREE_EMAIL, COLLEAGUE_EMAIL])

        self.assertEqual(answer, [{"email": COLLEAGUE_EMAIL, "busy": True, "away": False}])
        self.assertNotIn(SHAREE, " ".join(m.get("message", "") for m in frappe.get_message_log()))
        logged.assert_called_once()

    def test_each_user_may_look_up_availability_thirty_times_a_minute(self):
        """Counted per user, not per address: an office shares one."""

        frappe.db.delete("Rate Limit", {"method_path": METHOD})
        frappe.cache.hdel("rate_limits", METHOD)
        add_participant_availability_rate_limit.execute()
        self.addCleanup(frappe.cache.hdel, "rate_limits", METHOD)
        self.addCleanup(self.reset_counters)
        self.reset_counters()

        with self.request_from("198.51.100.4"), patch.dict(frappe.local.conf, {"developer_mode": 0}):
            for _ in range(30):
                self.ask([COLLEAGUE_EMAIL])
            with self.assertRaises(frappe.RateLimitExceededError):
                self.ask([COLLEAGUE_EMAIL])
            with self.set_user(COLLEAGUE):
                get_participant_availability(COLLEAGUE_ACCOUNT, [SHAREE_EMAIL], *MEETING)

    @contextmanager
    def request_from(self, ip: str):
        previous = getattr(frappe.local, "request", None)
        frappe.local.request = Request(
            EnvironBuilder(path=f"/api/method/{METHOD}", method="POST").get_environ()
        )
        frappe.local.request_ip = ip
        try:
            yield
        finally:
            if previous is None:
                del frappe.local.request
            else:
                frappe.local.request = previous

    def reset_counters(self) -> None:
        for user in (WRITER, COLLEAGUE):
            frappe.cache.delete(frappe.cache.make_key(f"rl:{METHOD}:{user}") + b":60")
