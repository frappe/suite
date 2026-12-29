# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""A booker books a time and later moves or cancels it through the link in their email
(specs/calendar/003-booking-pages.md, "A booking", "Reschedule and cancel" and "Abuse").

Every booker call goes through the public routes as a guest. The host's calendar on the mail
server is the faked boundary: a fake keeps the events bookings make and serves them back as
the host's busy time, as the mail server would.
"""

import email
from datetime import UTC, datetime
from email.header import decode_header, make_header
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite import mail
from suite.calendar import booking
from suite.calendar.booking import links, mails
from suite.calendar.booking.busy import HostEvents
from suite.calendar.http import routes
from suite.tests.utils import ensure_user

HOST = "booking-host@example.com"
ACCOUNT = "booking-host-account"
CALENDAR = f"{ACCOUNT}|work"
HOST_EMAIL = "host@mail.example"
BOOKER = "ada@booker.example"

MONDAY = datetime(2027, 3, 1, 6, 0, tzinfo=UTC)


def utc(day: int, hour: int, minute: int = 0) -> datetime:
    return datetime(2027, 3, day, hour, minute, tzinfo=UTC)


def iso(instant: datetime) -> str:
    return instant.strftime("%Y-%m-%dT%H:%M:%SZ")


class Clock(datetime):
    """The clock the routes read, stopped where a test puts it."""

    at = MONDAY

    @classmethod
    def now(cls, tz=None):
        return cls.at


class FakeCalendar:
    """The host's calendar on the mail server, as JSCalendar, and as the busy read sees it."""

    def __init__(self):
        self.events: dict[str, dict] = {}

    def make(self, host, **fields) -> str:
        event_id = f"event-{len(self.events) + 1}"
        self.events[event_id] = {
            "id": event_id,
            "uid": f"uid-{event_id}",
            "title": fields["title"],
            "start": fields["start"],
            "timeZone": fields["time_zone"],
            "duration": fields["duration"],
            "status": "confirmed",
            "sequence": 0,
            "description": fields["description"],
            "participants": fields["participants"],
            "links": {str(i): {"href": link["href"]} for i, link in enumerate(fields["links"] or [])},
        }
        return event_id

    def read(self, host, event_id):
        return self.events.get(event_id)

    def read_many(self, host, event_ids):
        return {event_id: self.events[event_id] for event_id in event_ids if event_id in self.events}

    def patch(self, host, event_id, changes) -> bool:
        if event_id not in self.events:
            return False
        self.events[event_id].update(changes)
        self.events[event_id]["sequence"] += 1
        return True

    def delete(self, host, event_id) -> None:
        self.events.pop(event_id, None)

    def busy_rows(self) -> list[dict]:
        return [
            {
                "id": event["id"],
                "account": ACCOUNT,
                "start": event["start"],
                "duration": event["duration"],
                "time_zone": event["timeZone"],
                "show_without_time": 0,
                "status": "Cancelled" if event["status"] == "cancelled" else "Confirmed",
                "free_busy_status": "Busy",
                "participants": [],
                "calendars": [{"calendar": CALENDAR}],
            }
            for event in self.events.values()
        ]


class TestBookings(IntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(HOST)
        frappe.get_doc("User", HOST).add_roles("Suite User")
        frappe.db.set_value("User", HOST, {"time_zone": "UTC", "full_name": "Grace Host"})
        if not frappe.db.exists("JMAP Account", ACCOUNT):
            frappe.get_doc(
                {
                    "doctype": "JMAP Account",
                    "name": ACCOUNT,
                    "account_id": ACCOUNT,
                    "_name": HOST,
                    "is_personal": 1,
                }
            ).db_insert()
        if not frappe.db.exists("User Account", {"account": ACCOUNT, "user": HOST}):
            frappe.get_doc(
                {"doctype": "User Account", "name": ACCOUNT, "account": ACCOUNT, "user": HOST}
            ).db_insert()

    def setUp(self):
        self.addCleanup(frappe.db.commit)
        self.addCleanup(frappe.db.delete, "Booking", {"host": HOST})
        self.addCleanup(frappe.db.delete, "Meet Room", {"owner": HOST})
        Clock.at = MONDAY
        self.calendar = FakeCalendar()
        self.mailed: list[tuple] = []
        self.codes: list[str] = []
        for target, fake in (
            ("suite.calendar.booking.busy.read_host_events", self.held),
            ("suite.calendar.booking.host_calendar.make_event", self.calendar.make),
            ("suite.calendar.booking.host_calendar.read_event", self.calendar.read),
            ("suite.calendar.booking.host_calendar.read_events", self.calendar.read_many),
            ("suite.calendar.booking.host_calendar.patch_event", self.calendar.patch),
            ("suite.calendar.booking.host_calendar.delete_event", self.calendar.delete),
            ("suite.calendar.booking.host_calendar.organizer", lambda host: HOST_EMAIL),
            (
                "suite.calendar.doctype.booking_page.booking_page._own_calendars",
                lambda account: [{"name": CALENDAR, "default": 1, "may_write_all": 1}],
            ),
            (
                "suite.calendar.booking.mails.enqueue",
                lambda *args, **kwargs: self.mailed.append((args, kwargs)),
            ),
            (
                "suite.calendar.booking.mails.enqueue_code",
                lambda page, address, code: self.codes.append(code),
            ),
        ):
            self.start(patch(target, side_effect=fake))
        for module in ("suite.calendar.booking.bookings", "suite.calendar.booking"):
            self.start(patch(f"{module}.datetime", Clock))

    def start(self, patcher) -> None:
        patcher.start()
        self.addCleanup(patcher.stop)

    def held(self, host, start, end) -> HostEvents:
        return HostEvents(
            account=ACCOUNT,
            events=self.calendar.busy_rows(),
            include_in_availability={CALENDAR: "All"},
            own_emails=frozenset({HOST_EMAIL}),
        )

    def make_page(self, slug: str = "intro-call", **settings) -> str:
        with self.set_user(HOST):
            page = frappe.get_doc(
                {
                    "doctype": "Booking Page",
                    "title": "Intro call",
                    "slug": slug,
                    "length": 60,
                    "minimum_notice": 0,
                    "time_zone": "UTC",
                    "hosts": [{"user": HOST, "calendar": CALENDAR}],
                    **settings,
                }
            ).insert()
        frappe.db.commit()
        self.addCleanup(frappe.delete_doc, "Booking Page", page.name, force=True, ignore_permissions=True)
        return slug

    def book(self, start: datetime, slug: str = "intro-call", address: str = BOOKER, **fields) -> dict:
        with self.set_user("Guest"):
            made = routes.booking_page_book(
                slug=slug,
                start=iso(start),
                time_zone="Asia/Kolkata",
                name="Ada Lovelace",
                email=address,
                **fields,
            )
        frappe.db.commit()
        return made

    def question(self, slug: str, index: int = 0) -> str:
        return frappe.get_doc("Booking Page", {"slug": slug}).questions[index].name

    def booking(self, address: str = BOOKER):
        return frappe.get_doc("Booking", {"booker_email": address})

    def token(self, address: str = BOOKER) -> str:
        return links.sign(self.booking(address).name)

    def free(self, day: int, slug: str = "intro-call") -> list[datetime]:
        with self.set_user("Guest"):
            found = routes.booking_page_slots(
                slug=slug, **{"from": iso(utc(day, 0))}, to=iso(utc(day + 1, 0))
            )
        return [datetime.fromisoformat(slot.replace("Z", "+00:00")) for slot in found["slots"]]

    def test_a_booking_puts_an_accepted_event_on_the_hosts_calendar_and_keeps_a_record(self):
        slug = self.make_page(
            meet="New room",
            questions=[
                {"label": "Your site", "kind": "Short text", "required": 1},
                {"label": "Phone number", "kind": "Phone", "required": 1},
            ],
        )
        site, phone = self.question(slug), self.question(slug, 1)
        with self.assertRaises(booking.BookingRefused):
            self.book(utc(1, 9), slug=slug, answers={site: "ada.frappe.cloud"})

        made = self.book(
            utc(1, 9), slug=slug, answers={site: "ada.frappe.cloud", phone: " +91  98765\n43210 "}
        )

        self.assertEqual(
            made,
            {"start": "2027-03-01T09:00:00Z", "end": "2027-03-01T10:00:00Z", "time_zone": "Asia/Kolkata"},
        )
        [event] = self.calendar.events.values()
        self.assertEqual(event["title"], "Intro call with Ada Lovelace")
        self.assertEqual(
            (event["start"], event["timeZone"], event["duration"]), ("2027-03-01T09:00:00", "UTC", "PT1H")
        )
        self.assertIn("Your site\nada.frappe.cloud", event["description"])
        self.assertIn("Phone number\n+91 98765 43210", event["description"])
        self.assertIn(
            {
                "email": BOOKER,
                "name": "Ada Lovelace",
                "participation_status": "accepted",
                "expect_reply": True,
            },
            event["participants"],
        )
        self.assertIn("/meet/", next(iter(event["links"].values()))["href"])
        record = self.booking()
        self.assertEqual(
            (record.status, record.event_id, record.time_zone), ("Booked", event["id"], "Asia/Kolkata")
        )
        self.assertEqual(
            frappe.parse_json(record.answers),
            [
                {"question": "Your site", "answer": "ada.frappe.cloud"},
                {"question": "Phone number", "answer": "+91 98765 43210"},
            ],
        )
        self.assertEqual([args for args, kwargs in self.mailed], [(record.name, "booked")])

    def test_a_pages_event_title_fills_in_the_answers_and_drops_what_has_no_value(self):
        slug = self.make_page(questions=[{"label": "Company Name", "kind": "Short text"}])
        company = self.question(slug)
        cases = [
            ("{Company Name}: {page} with {name}", "VVKI", "VVKI: Intro call with Ada Lovelace"),
            ("{Company Name}: {page} with {name}", "", "Intro call with Ada Lovelace"),
            ("{page} with {name} ({Referral})", "VVKI", "Intro call with Ada Lovelace"),
            ("{Referral} - {company  name} | {email}", "VVKI", "VVKI | ada-3@booker.example"),
            ("{page}: {Company Name} with {name}", "", "Intro call with Ada Lovelace"),
            ("{Referral}", "VVKI", "Intro call with Ada Lovelace"),
        ]
        for hour, (template, answer, title) in enumerate(cases, start=9):
            with self.subTest(template, answer=answer):
                frappe.db.set_value("Booking Page", {"slug": slug}, "event_title", template)
                address = f"ada-{hour - 9}@booker.example"
                self.book(utc(1, hour), slug=slug, address=address, answers={company: answer})
                self.assertEqual(self.calendar.events[self.booking(address).event_id]["title"], title)

        frappe.db.set_value("Booking Page", {"slug": slug}, "event_title", cases[0][0])
        record = self.booking("ada-0@booker.example")
        for kind, subject in (("booked", "New booking"), ("cancelled", "Cancelled")):
            with self.subTest(kind):
                sent = []
                with (
                    patch.object(mail, "queue_raw_message", side_effect=lambda **kw: sent.append(kw)),
                    patch.object(mails, "log_error", side_effect=_reraise),
                ):
                    mails.send(record.name, kind)
                to_host = next(m for m in sent if m["to"] == HOST_EMAIL)
                to_booker = next(m for m in sent if m["to"] == record.booker_email)
                self.assertEqual(
                    _subject_of(to_host["raw_message"]), f"{subject}: VVKI: Intro call with Ada Lovelace"
                )
                self.assertNotIn("VVKI", _subject_of(to_booker["raw_message"]))
                self.assertNotIn("VVKI", _text_of(to_booker["raw_message"]))

    def test_a_slot_already_booked_is_refused_to_the_next_booker(self):
        self.make_page()
        self.book(utc(1, 9))
        self.assertNotIn(utc(1, 9), self.free(1))
        with self.assertRaises(booking.BookingSlotTaken):
            self.book(utc(1, 9), address="someone@else.example")
        self.assertEqual(len(self.calendar.events), 1)

    def test_one_email_holds_at_most_two_upcoming_bookings_on_a_page(self):
        self.make_page()
        self.book(utc(1, 9))
        self.book(utc(1, 10), address=BOOKER.upper())
        with self.assertRaises(booking.BookingRefused):
            self.book(utc(1, 11))
        self.book(utc(1, 11), address="someone@else.example")

        del self.calendar.events[self.booking().event_id]
        self.book(utc(1, 12))

    def test_a_booking_that_fails_after_its_event_is_made_leaves_no_event(self):
        self.make_page()
        with (
            patch("suite.calendar.booking.mails.enqueue", side_effect=frappe.ValidationError),
            self.assertRaises(frappe.ValidationError),
        ):
            self.book(utc(1, 9))
        self.assertEqual(self.calendar.events, {})
        self.assertIn(utc(1, 9), self.free(1))

    def test_the_booker_gives_one_bare_email_address(self):
        self.make_page()
        for typed in (
            "Ada <ada@booker.example>",
            "ada@booker.example,victim@other.example",
            "ada@booker.example victim@other.example",
            "a" * 150 + "@booker.example",
        ):
            with self.subTest(typed), self.assertRaises(booking.BookingRefused):
                self.book(utc(1, 9), address=typed)
        self.assertEqual(self.calendar.events, {})

        self.book(utc(1, 9), address="  Ada@Booker.Example ")
        self.assertEqual(self.booking().booker_email, BOOKER)

    def test_a_booking_that_fills_the_hidden_field_is_dropped_as_if_it_were_made(self):
        self.make_page()
        made = self.book(utc(1, 9), slot_hint="https://spam.example")
        self.assertEqual(made["start"], "2027-03-01T09:00:00Z")
        self.assertEqual(self.calendar.events, {})
        self.assertFalse(frappe.db.exists("Booking", {"booker_email": BOOKER}))
        self.assertEqual(self.mailed, [])

    def test_a_page_that_verifies_email_books_only_with_the_code_it_mailed(self):
        slug = self.make_page(verify_email=1)
        with self.assertRaises(booking.BookingCodeRefused):
            self.book(utc(1, 9), slug=slug)

        with self.set_user("Guest"):
            routes.booking_page_code(slug=slug, email=BOOKER)
        [code] = self.codes
        wrong = f"{(int(code) + 1) % 10**6:06d}"
        with self.assertRaises(booking.BookingCodeRefused):
            self.book(utc(1, 9), slug=slug, code=wrong)

        self.calendar.make(
            None,
            title="Busy",
            start="2027-03-01T08:00:00",
            time_zone="UTC",
            duration="PT1H",
            description="",
            participants=[],
            links=None,
        )
        with self.assertRaises(booking.BookingSlotTaken):
            self.book(utc(1, 8), slug=slug, code=code)

        self.book(utc(1, 9), slug=slug, code=code)
        with self.assertRaises(booking.BookingCodeRefused):
            self.book(utc(1, 10), slug=slug, code=code)
        self.assertEqual(len(self.calendar.events), 2)

    def test_a_page_that_verifies_email_asks_for_the_code_before_saying_anything_of_the_cap(self):
        slug = self.make_page(verify_email=1)
        for hour in (9, 10):
            with self.set_user("Guest"):
                routes.booking_page_code(slug=slug, email=BOOKER)
            self.book(utc(1, hour), slug=slug, code=self.codes[-1])

        with self.assertRaises(booking.BookingCodeRefused):
            self.book(utc(1, 11), slug=slug)
        with self.set_user("Guest"):
            routes.booking_page_code(slug=slug, email=BOOKER)
        with self.assertRaises(booking.BookingRefused) as refused:
            self.book(utc(1, 11), slug=slug, code=self.codes[-1])
        self.assertNotIn("booking", str(refused.exception))

    def test_the_link_moves_the_booking_and_its_own_time_counts_as_free(self):
        self.make_page(slot_interval="30")
        self.book(utc(1, 9))
        token = self.token()

        with self.set_user("Guest"):
            offered = routes.booking_slots(token=token, **{"from": iso(utc(1, 0))}, to=iso(utc(2, 0)))[
                "slots"
            ]
            self.assertIn("2027-03-01T09:30:00Z", offered)
            moved = routes.booking_move(token=token, start="2027-03-01T09:30:00Z")

        self.assertEqual(
            (moved["start"], moved["end"], moved["cancelled"]),
            ("2027-03-01T09:30:00Z", "2027-03-01T10:30:00Z", False),
        )
        [event] = self.calendar.events.values()
        self.assertEqual((event["start"], event["sequence"]), ("2027-03-01T09:30:00", 1))
        self.assertEqual(
            self.mailed[-1], ((self.booking().name, "moved"), {"previous_start": "2027-03-01T09:00:00+00:00"})
        )

    def test_the_link_cancels_until_the_minimum_notice_and_then_stops_working(self):
        self.make_page(minimum_notice=120)
        self.book(utc(1, 10))
        token = self.token()

        Clock.at = utc(1, 8, 30)
        with self.set_user("Guest"):
            shown = routes.booking_get(token=token)
            self.assertEqual(
                (shown["can_move"], shown["can_cancel"], shown["closed"]), (False, False, "too_late")
            )
            with self.assertRaises(booking.BookingClosed):
                routes.booking_cancel(token=token)

        Clock.at = MONDAY
        with self.set_user("Guest"):
            cancelled = routes.booking_cancel(token=token, reason="Something came up")
            self.assertTrue(cancelled["cancelled"])
            with self.assertRaises(frappe.DoesNotExistError):
                routes.booking_get(token=token)

        [event] = self.calendar.events.values()
        self.assertEqual(event["status"], "cancelled")
        record = self.booking()
        self.assertEqual((record.status, record.cancel_reason), ("Cancelled", "Something came up"))
        self.assertIn(utc(1, 10), self.free(1))

    def test_the_link_still_cancels_once_the_page_is_off_or_gone_but_not_once_the_host_is(self):
        slug = self.make_page()
        self.book(utc(1, 9))
        token = self.token()
        page = frappe.db.get_value("Booking Page", {"slug": slug})

        frappe.db.set_value("Booking Page", page, "enabled", 0)
        with self.set_user("Guest"):
            shown = routes.booking_get(token=token)
            self.assertEqual(
                (shown["can_move"], shown["can_cancel"], shown["closed"]), (False, True, "page_off")
            )
            with self.assertRaises(booking.BookingClosed):
                routes.booking_move(token=token, start="2027-03-01T11:00:00Z")

        frappe.db.set_value("User", HOST, "enabled", 0)
        self.addCleanup(frappe.db.set_value, "User", HOST, "enabled", 1)
        with self.set_user("Guest"):
            shown = routes.booking_get(token=token)
            self.assertEqual(
                (shown["cancelled"], shown["can_cancel"], shown["closed"]),
                (False, False, "host_unavailable"),
            )
            with self.assertRaises(booking.BookingClosed):
                routes.booking_cancel(token=token)
        frappe.db.set_value("User", HOST, "enabled", 1)

        frappe.delete_doc("Booking Page", page, force=True, ignore_permissions=True)
        with self.set_user("Guest"):
            self.assertTrue(routes.booking_cancel(token=token)["cancelled"])
        [event] = self.calendar.events.values()
        self.assertEqual(event["status"], "cancelled")

    def test_the_link_shows_the_time_the_host_moved_the_event_to_and_ends_when_they_delete_it(self):
        self.make_page()
        self.book(utc(1, 9))
        token = self.token()
        [event] = self.calendar.events.values()

        event["start"] = "2027-03-01T15:00:00"
        with self.set_user("Guest"):
            self.assertEqual(routes.booking_get(token=token)["start"], "2027-03-01T15:00:00Z")

        del self.calendar.events[event["id"]]
        with self.set_user("Guest"), self.assertRaises(frappe.DoesNotExistError):
            routes.booking_get(token=token)

    def test_a_page_without_a_video_call_books_an_event_with_no_meet_room(self):
        slug = self.make_page(meet="No room")

        self.book(utc(1, 9), slug=slug)

        [event] = self.calendar.events.values()
        self.assertFalse(event.get("links"))
        self.assertIsNone(self.booking().meet_room)
        self.assertFalse(frappe.db.exists("Meet Room", {"owner": HOST}))

    def test_the_bookers_email_carries_only_the_page_host_and_time_and_the_host_gets_the_answers_once(self):
        slug = self.make_page(
            questions=[
                {"label": "Your site", "kind": "Short text"},
                {"label": "Phone number", "kind": "Phone"},
            ]
        )
        answers = {self.question(slug): "<b>buy now</b>", self.question(slug, 1): "+91 98765 43210"}
        self.book(utc(1, 9), slug=slug, answers=answers)
        record = self.booking()

        sent = []
        with (
            patch.object(mail, "queue_raw_message", side_effect=lambda **kw: sent.append(kw)),
            patch.object(mails, "log_error", side_effect=_reraise),
        ):
            mails.send(record.name, "booked")

        to_booker = next(mail for mail in sent if mail["to"] == BOOKER)
        to_host = next(mail for mail in sent if mail["to"] == HOST_EMAIL)
        self.assertEqual(to_booker["from_email"], HOST_EMAIL)

        booker_text = _text_of(to_booker["raw_message"])
        self.assertIn("Intro call with Grace Host", booker_text)
        self.assertIn("Monday, 01 Mar 2027, 02:30 PM", booker_text)
        self.assertIn(links.sign(record.name), booker_text)
        for typed in ("Ada", "Lovelace", "98765", "buy now", "Your site"):
            self.assertNotIn(typed, booker_text)

        host_text = _text_of(to_host["raw_message"])
        for shown in ("Ada Lovelace", BOOKER, "+91 98765 43210", "Your site", "&lt;b&gt;buy now&lt;/b&gt;"):
            self.assertIn(shown, host_text)

        for kind in ("moved", "cancelled"):
            with self.subTest(kind):
                sent.clear()
                with (
                    patch.object(mail, "queue_raw_message", side_effect=lambda **kw: sent.append(kw)),
                    patch.object(mails, "log_error", side_effect=_reraise),
                ):
                    mails.send(record.name, kind, previous_start=utc(1, 8).isoformat())
                later = _text_of(next(m for m in sent if m["to"] == HOST_EMAIL)["raw_message"])
                self.assertIn("Ada Lovelace", later)
                for answer in ("98765", "buy now", "Your site"):
                    self.assertNotIn(answer, later)

        with self.subTest("host_cancelled"):
            sent.clear()
            frappe.db.set_value("Booking", record.name, "cancel_reason", "Out <i>sick</i>")
            with (
                patch.object(mail, "queue_raw_message", side_effect=lambda **kw: sent.append(kw)),
                patch.object(mails, "log_error", side_effect=_reraise),
            ):
                mails.send(record.name, "host_cancelled")
            self.assertEqual([m["to"] for m in sent], [BOOKER])
            told = _text_of(sent[0]["raw_message"])
            self.assertIn("Grace Host cancelled this booking", told)
            self.assertIn("Out &lt;i&gt;sick&lt;/i&gt;", told)

            sent.clear()
            frappe.db.set_value("Booking", record.name, "cancel_reason", None)
            with (
                patch.object(mail, "queue_raw_message", side_effect=lambda **kw: sent.append(kw)),
                patch.object(mails, "log_error", side_effect=_reraise),
            ):
                mails.send(record.name, "host_cancelled")
            self.assertIn("Grace Host cancelled this booking", _text_of(sent[0]["raw_message"]))


def _reraise(*args, **kwargs):
    raise


def _subject_of(raw: str) -> str:
    return str(make_header(decode_header(email.message_from_string(raw)["Subject"])))


def _text_of(raw: str) -> str:
    """Every text part of a message, decoded, the .ics included."""

    message = email.message_from_string(raw)
    return "\n".join(
        part.get_payload(decode=True).decode()
        for part in message.walk()
        if part.get_content_maintype() == "text"
    )
