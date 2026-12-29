# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""A host makes and changes their own booking pages from Calendar's settings
(specs/calendar/003-booking-pages.md, "The page" and "The link").

Each test calls the host routes as a signed-in host who is a normal user. The host's default
calendar is the faked boundary, since finding it asks the mail server.
"""

from datetime import UTC, datetime, timedelta
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.calendar import booking
from suite.calendar.http import routes
from suite.tests.utils import ensure_user

HOST = "settings-host@example.com"
OTHER = "settings-other@example.com"
CALENDAR_OF = {HOST: "settings-host-account|work", OTHER: "settings-other-account|work"}


class TestBookingPageSettings(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        for user, calendar in CALENDAR_OF.items():
            ensure_user(user)
            frappe.get_doc("User", user).add_roles("Suite User")
            frappe.db.set_value("User", user, "time_zone", "Asia/Kolkata")
            account = calendar.partition("|")[0]
            if not frappe.db.exists("JMAP Account", account):
                frappe.get_doc(
                    {
                        "doctype": "JMAP Account",
                        "name": account,
                        "account_id": account,
                        "_name": user,
                        "is_personal": 1,
                    }
                ).db_insert()
            if not frappe.db.exists("User Account", {"account": account, "user": user}):
                frappe.get_doc(
                    {"doctype": "User Account", "name": account, "account": account, "user": user}
                ).db_insert()

    def setUp(self):
        default = patch(
            "suite.calendar.doctype.booking_page.booking_page._default_calendar",
            side_effect=lambda account: f"{account}|work",
        )
        default.start()
        self.addCleanup(default.stop)

    def create(self, user: str = HOST, **fields) -> dict:
        with self.set_user(user):
            page = routes.booking_page_create(**{"title": "Intro call", **fields})
        self.addCleanup(frappe.delete_doc, "Booking Page", page["name"], force=True, ignore_permissions=True)
        return page

    def test_a_new_page_is_the_hosts_and_starts_from_the_spec_defaults(self):
        page = self.create(title="Intro Call: 2027")
        self.assertEqual(
            {key: value for key, value in page.items() if key != "name"},
            {
                "title": "Intro Call: 2027",
                "slug": "intro-call-2027",
                "enabled": True,
                "description": None,
                "event_title": None,
                "length": 30,
                "slot_interval": "Length",
                "buffer": 0,
                "minimum_notice": 240,
                "days_ahead": 30,
                "time_zone": "Asia/Kolkata",
                "weekly_hours": [
                    {"weekday": day, "start_time": "09:00", "end_time": "17:00"}
                    for day in ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday")
                ],
                "questions": [],
                "meet": "New room",
                "meet_room": None,
                "verify_email": False,
                "calendar": CALENDAR_OF[HOST],
            },
        )
        hosts = frappe.get_all(
            "Booking Page Host", filters={"parent": page["name"]}, fields=["user", "calendar"]
        )
        self.assertEqual(hosts, [{"user": HOST, "calendar": CALENDAR_OF[HOST]}])

    def test_a_host_lists_only_their_own_pages(self):
        mine = self.create(slug="mine")
        self.create(OTHER, slug="theirs")
        with self.set_user(HOST):
            self.assertEqual([page["name"] for page in routes.booking_pages_list()], [mine["name"]])

    def test_a_host_lists_a_pages_bookings_upcoming_first_then_past(self):
        page = self.create(slug="listed")
        other_page = self.create(slug="not-listed")
        now = datetime.now(UTC).replace(microsecond=0)

        def booked(page_name: str, days: int, **fields) -> str:
            start = now + timedelta(days=days)
            doc = frappe.get_doc(
                {
                    "doctype": "Booking",
                    "booking_page": page_name,
                    "host": HOST,
                    "status": "Booked",
                    "booker_name": "Ada",
                    "booker_email": "ada@example.com",
                    "calendar": CALENDAR_OF[HOST],
                    "start": start.replace(tzinfo=None),
                    "end": (start + timedelta(minutes=30)).replace(tzinfo=None),
                    **fields,
                }
            ).insert(ignore_permissions=True)
            self.addCleanup(frappe.delete_doc, "Booking", doc.name, force=True, ignore_permissions=True)
            return doc.name

        later = booked(page["name"], 3)
        soon = booked(
            page["name"],
            1,
            status="Cancelled",
            cancel_reason="Ill",
            answers='[{"question": "Topic", "answer": "Pricing"}]',
        )
        long_ago = booked(page["name"], -7)
        yesterday = booked(page["name"], -1)
        booked(other_page["name"], 2)

        deleted = booked(page["name"], 2, event_id="deleted-event")
        moved = booked(page["name"], 4, event_id="moved-event")
        past_deleted = booked(page["name"], -2, event_id="past-deleted-event")
        past_moved = booked(page["name"], -3, event_id="past-moved-event")
        moved_to = now + timedelta(days=5)
        past_moved_to = now + timedelta(days=6)
        still_there = {
            event_id: {
                "id": event_id,
                "start": at.strftime("%Y-%m-%dT%H:%M:%S"),
                "timeZone": "UTC",
                "duration": "PT30M",
            }
            for event_id, at in (("moved-event", moved_to), ("past-moved-event", past_moved_to))
        }
        with patch("suite.calendar.booking.host_calendar.read_events", return_value=still_there):
            with self.set_user(HOST):
                found = routes.booked_event_get(event="past-moved-event")
                self.assertEqual(
                    [(row["page"], row["booking"]["name"], row["booking"]["start"]) for row in found],
                    [(page["name"], past_moved, past_moved_to.strftime("%Y-%m-%dT%H:%M:%SZ"))],
                )
                self.assertEqual(routes.booked_event_get(event="not-a-booking"), [])
                listed = routes.booking_page_bookings(page=page["name"])
            with self.set_user(OTHER):
                self.assertEqual(routes.booked_event_get(event="moved-event"), [])
        self.assertEqual(
            [row["name"] for row in listed],
            [soon, deleted, later, moved, past_moved, yesterday, past_deleted, long_ago],
        )
        by_name = {row["name"]: row for row in listed}
        self.assertTrue(by_name[deleted]["cancelled"])
        self.assertTrue(by_name[past_deleted]["cancelled"])
        self.assertEqual(by_name[moved]["start"], moved_to.strftime("%Y-%m-%dT%H:%M:%SZ"))
        self.assertEqual(
            frappe.db.get_value("Booking", moved, ["start", "status"]),
            (moved_to.replace(tzinfo=None), "Booked"),
        )
        self.assertEqual(frappe.db.get_value("Booking", past_deleted, "status"), "Cancelled")
        start = now + timedelta(days=1)
        self.assertEqual(
            listed[0],
            {
                "name": soon,
                "booker_name": "Ada",
                "booker_email": "ada@example.com",
                "start": start.strftime("%Y-%m-%dT%H:%M:%SZ"),
                "end": (start + timedelta(minutes=30)).strftime("%Y-%m-%dT%H:%M:%SZ"),
                "cancelled": True,
                "cancel_reason": "Ill",
                "answers": [{"question": "Topic", "answer": "Pricing"}],
                "account": "settings-host-account",
                "event_id": None,
            },
        )

    def test_a_host_cancels_an_upcoming_booking_and_only_the_booker_is_mailed(self):
        page = self.create(slug="cancelled-by-host")
        start = datetime.now(UTC).replace(microsecond=0, tzinfo=None) + timedelta(days=2)
        doc = frappe.get_doc(
            {
                "doctype": "Booking",
                "booking_page": page["name"],
                "host": HOST,
                "status": "Booked",
                "booker_name": "Ada",
                "booker_email": "ada@example.com",
                "start": start,
                "end": start + timedelta(minutes=30),
                "event_id": "the-event",
            }
        ).insert(ignore_permissions=True)
        self.addCleanup(frappe.delete_doc, "Booking", doc.name, force=True, ignore_permissions=True)

        with (
            patch("suite.calendar.booking.host_calendar.patch_event", return_value=True) as patched,
            patch("suite.calendar.booking.mails.enqueue") as mailed,
        ):
            with self.set_user(OTHER), self.assertRaises(frappe.DoesNotExistError):
                routes.booking_page_booking_cancel(page=page["name"], booking=doc.name)
            patched.assert_not_called()

            with self.set_user(HOST):
                cancelled = routes.booking_page_booking_cancel(
                    page=page["name"], booking=doc.name, reason="  Out   sick "
                )
                self.assertEqual((cancelled["cancelled"], cancelled["cancel_reason"]), (True, "Out sick"))
                self.assertEqual(patched.call_args.args[1:], ("the-event", {"status": "cancelled"}))
                mailed.assert_called_once_with(doc.name, "host_cancelled")
                with self.assertRaises(booking.BookingClosed):
                    routes.booking_page_booking_cancel(page=page["name"], booking=doc.name)

    def test_a_host_cancels_a_booking_by_the_time_its_event_was_moved_to(self):
        page = self.create(slug="moved-then-cancelled")
        stored = datetime.now(UTC).replace(microsecond=0, tzinfo=None) - timedelta(days=1)
        doc = frappe.get_doc(
            {
                "doctype": "Booking",
                "booking_page": page["name"],
                "host": HOST,
                "status": "Booked",
                "booker_name": "Ada",
                "booker_email": "ada@example.com",
                "start": stored,
                "end": stored + timedelta(minutes=30),
                "calendar": CALENDAR_OF[HOST],
                "event_id": "the-event",
            }
        ).insert(ignore_permissions=True)
        self.addCleanup(frappe.delete_doc, "Booking", doc.name, force=True, ignore_permissions=True)
        moved_to = stored + timedelta(days=3)
        event = {"id": "the-event", "start": moved_to.isoformat(), "timeZone": "UTC", "duration": "PT30M"}

        with (
            patch("suite.calendar.booking.host_calendar.read_events", return_value={"the-event": event}),
            patch("suite.calendar.booking.host_calendar.patch_event", return_value=True),
            patch("suite.calendar.booking.mails.enqueue"),
            self.set_user(HOST),
        ):
            cancelled = routes.booking_page_booking_cancel(page=page["name"], booking=doc.name)
        self.assertEqual(
            (cancelled["cancelled"], cancelled["start"]), (True, moved_to.strftime("%Y-%m-%dT%H:%M:%SZ"))
        )

    def test_a_change_writes_only_what_was_sent_and_replaces_the_weekly_hours(self):
        page = self.create(description="Say hello.")
        with self.set_user(HOST):
            changed = routes.booking_page_patch(
                page=page["name"],
                enabled=False,
                slug="hello",
                event_title="{Phone number}: {page}",
                questions=[{"label": "Phone number", "kind": "Phone", "required": False}],
                weekly_hours=[
                    {"weekday": "Saturday", "start_time": "10:00", "end_time": "12:30"},
                    {"weekday": "Saturday", "start_time": "22:00", "end_time": "00:00"},
                ],
            )
        self.assertEqual(
            {
                key: changed[key]
                for key in (
                    "enabled",
                    "slug",
                    "title",
                    "description",
                    "event_title",
                    "weekly_hours",
                    "questions",
                )
            },
            {
                "enabled": False,
                "slug": "hello",
                "title": "Intro call",
                "description": "Say hello.",
                "event_title": "{Phone number}: {page}",
                "questions": [
                    {
                        "id": changed["questions"][0]["id"],
                        "label": "Phone number",
                        "kind": "Phone",
                        "required": False,
                    }
                ],
                "weekly_hours": [
                    {"weekday": "Saturday", "start_time": "10:00", "end_time": "12:30"},
                    {"weekday": "Saturday", "start_time": "22:00", "end_time": "00:00"},
                ],
            },
        )
        with self.assertRaises(frappe.DoesNotExistError):
            booking.public_page("hello")

    def test_bookings_go_to_a_calendar_the_host_owns_and_can_add_events_to(self):
        account = CALENDAR_OF[HOST].partition("|")[0]
        own = [
            {"name": f"{account}|work", "default": 1, "may_write_all": 1},
            {"name": f"{account}|team", "default": 0, "may_write_all": 1},
            {"name": f"{account}|holidays", "default": 0, "may_write_all": 0},
        ]
        page = self.create()
        with (
            patch("suite.calendar.doctype.booking_page.booking_page._own_calendars", return_value=own),
            self.set_user(HOST),
        ):
            changed = routes.booking_page_patch(page=page["name"], calendar=f"{account}|team")
            self.assertEqual(changed["calendar"], f"{account}|team")
            for calendar in (f"{account}|holidays", CALENDAR_OF[OTHER]):
                with self.subTest(calendar=calendar):
                    with self.assertRaises(frappe.ValidationError):
                        routes.booking_page_patch(page=page["name"], calendar=calendar)
        hosts = frappe.get_all("Booking Page Host", filters={"parent": page["name"]}, pluck="calendar")
        self.assertEqual(hosts, [f"{account}|team"])

    def test_a_page_someone_else_hosts_answers_as_missing_and_stays_as_it_was(self):
        page = self.create()
        with self.set_user(OTHER):
            with self.assertRaises(frappe.DoesNotExistError):
                routes.booking_page_patch(page=page["name"], title="Taken over")
            with self.assertRaises(frappe.DoesNotExistError):
                routes.booking_page_delete(page=page["name"])
            with self.assertRaises(frappe.DoesNotExistError):
                routes.booking_page_bookings(page=page["name"])
        self.assertEqual(frappe.db.get_value("Booking Page", page["name"], "title"), "Intro call")

    def test_a_host_deletes_their_page(self):
        page = self.create()
        with self.set_user(HOST):
            self.assertEqual(routes.booking_page_delete(page=page["name"]), {"count": 1})
        self.assertFalse(frappe.db.exists("Booking Page", page["name"]))

    def test_a_taken_slug_and_overlapping_hours_are_refused_by_type(self):
        self.create(OTHER, slug="taken")
        page = self.create()
        overlapping = [
            {"weekday": "Monday", "start_time": "09:00", "end_time": "12:00"},
            {"weekday": "Monday", "start_time": "11:00", "end_time": "13:00"},
        ]
        cases = (
            ({"slug": "taken"}, booking.BookingSlugRefused),
            ({"weekly_hours": overlapping}, booking.BookingHoursRefused),
        )
        with self.set_user(HOST):
            for fields, refusal in cases:
                with self.subTest(refusal=refusal.__name__):
                    with self.assertRaises(refusal) as refused:
                        routes.booking_page_patch(page=page["name"], **fields)
                    self.assertEqual(refused.exception.http_status_code, 400)
