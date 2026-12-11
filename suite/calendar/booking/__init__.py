"""Booking pages: the free slots a page offers, and what a booker may see of a page
(specs/calendar/003-booking-pages.md).

`free_slots` works out slot starts from a page's settings, its hosts and a rule for combining
their free time; v1 has one rule, "every host is free". A host's busy time is read from their own
events on the mail server and follows the busy rules of specs/calendar/002-availability.md.
Each call reads every host's events for the window once, so its cost is one mail-server round
trip per host.

`public_page` and `public_slots` are what the public page asks for, without signing in. A page
that is switched off answers as one that does not exist: both raise `frappe.DoesNotExistError`
with the same message. Nothing about what a host is doing leaves this module, only when slots
start.

`own_pages`, `create_page`, `change_page`, `delete_page`, `page_bookings` and
`cancel_page_booking` are what a signed-in host asks for from Calendar's settings. They write through the Booking Page DocType, so its validation and its
rule that only a page's hosts change it decide; a page the caller does not host raises
`frappe.DoesNotExistError`. A refused slug raises `BookingSlugRefused` and refused weekly hours
`BookingHoursRefused`, both `frappe.ValidationError`s; any other refused setting raises a plain
`frappe.ValidationError`. None of them commits.

`free_slots`, `public_page` and `public_slots` write nothing.

`book`, `send_code`, `booking_view`, `booking_slots`, `move_booking` and `cancel_booking` are
what a booker asks for, without signing in: making a booking, the emailed code a page may ask
for first, and the signed link in their email that shows the booking and moves or cancels it.
A refused booking raises `BookingRefused`, a slot taken meanwhile `BookingSlotTaken`, a wrong
code `BookingCodeRefused`, and a change the booking no longer allows online `BookingClosed`
(too close to its start, its page off or gone, which still allows a cancel, or its host unable to
sign in); a link that no longer works raises `frappe.DoesNotExistError`.
"""

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, TypedDict

import frappe
from frappe import _

from suite.calendar.booking.bookings import (
    BookingClosed,
    BookingRefused,
    BookingSlotTaken,
    BookingView,
    Made,
)
from suite.calendar.booking.codes import BookingCodeRefused
from suite.calendar.booking.slots import EVERY_HOST_FREE, CombiningRule, Host, Schedule
from suite.calendar.doctype.booking_page.booking_page import BookingHoursRefused, BookingSlugRefused

if TYPE_CHECKING:
    from frappe.model.document import Document

__all__ = [
    "EVERY_HOST_FREE",
    "MAX_RANGE",
    "BookingClosed",
    "BookingCodeRefused",
    "BookingHoursRefused",
    "BookingRefused",
    "BookingSlotTaken",
    "BookingSlugRefused",
    "BookingView",
    "CombiningRule",
    "Host",
    "Made",
    "PublicHost",
    "PublicPage",
    "PublicQuestion",
    "PublicSlots",
    "Schedule",
    "book",
    "booking_slots",
    "booking_view",
    "cancel_booking",
    "cancel_page_booking",
    "change_page",
    "create_page",
    "delete_page",
    "event_booking",
    "free_slots",
    "move_booking",
    "own_pages",
    "page_bookings",
    "public_page",
    "public_slots",
    "send_code",
]

MAX_RANGE = timedelta(days=42)


class PublicHost(TypedDict):
    full_name: str
    user_image: str | None


class PublicQuestion(TypedDict):
    id: str
    label: str
    kind: str
    required: bool


class PublicPage(TypedDict):
    slug: str
    title: str
    description: str | None
    length_minutes: int
    hosts: list[PublicHost]
    questions: list[PublicQuestion]
    verify_email: bool


class PublicSlots(TypedDict):
    slots: list[datetime]
    bookable_until: datetime


def free_slots(
    hosts: list[Host],
    rule: CombiningRule,
    start: datetime,
    end: datetime,
    *,
    schedule: Schedule,
    now: datetime | None = None,
    ignoring: str | None = None,
) -> list[datetime]:
    """The slot starts in [start, end) the page offers, earliest first, as UTC instants.

    A slot is offered when it lies inside the weekly hours, starts on the page's grid, meets the
    minimum notice and how far ahead (counted in the page's zone), and the hosts are free for it,
    by `rule`, with the buffer on each side (003 §Free time). `ignoring` names an event whose time
    stays free, as a booking's own while it is moved.
    """

    from suite.calendar.booking import busy, slots

    now = now or datetime.now(UTC)
    found = slots.candidates(schedule, start, end, now)
    if not found or not hosts:
        return []

    window_start = found[0] - schedule.buffer
    window_end = found[-1] + schedule.length + schedule.buffer
    busy_by_host = [busy.busy_spans(host, window_start, window_end, ignoring=ignoring) for host in hosts]
    return [
        slot
        for slot in found
        if slots.combine(rule, [slots.is_free(slot, schedule, spans) for spans in busy_by_host])
    ]


def public_page(slug: str) -> PublicPage:
    """What the public page at /book/<slug> shows of the page itself.

    Raises `frappe.DoesNotExistError` for a page that is missing or switched off, alike. Works for
    a guest: the page is read here, not through Desk permissions.
    """

    from suite.calendar.booking.pages import load_public

    page = load_public(slug)
    return {
        "slug": page.slug,
        "title": page.title,
        "description": page.description,
        "length_minutes": int(page.schedule.length.total_seconds() // 60),
        "hosts": page.public_hosts,
        "questions": [
            {"id": q.id, "label": q.label, "kind": q.kind, "required": q.required} for q in page.questions
        ],
        "verify_email": page.verifies_email,
    }


def public_slots(slug: str, start: datetime, end: datetime, *, now: datetime | None = None) -> PublicSlots:
    """The page's free slots in [start, end), and the instant past which it offers none.

    Raises `frappe.DoesNotExistError` as `public_page` does, and `frappe.ValidationError` for a
    window that ends before it starts or is wider than `MAX_RANGE`.
    """

    from suite.calendar.booking import slots
    from suite.calendar.booking.pages import load_public

    if end <= start:
        frappe.throw(_("The end must be after the start."), frappe.ValidationError)
    if end - start > MAX_RANGE:
        frappe.throw(
            _("Free times are looked up for at most {0} days.").format(MAX_RANGE.days), frappe.ValidationError
        )

    page = load_public(slug)
    now = now or datetime.now(UTC)
    return {
        "slots": free_slots(
            list(page.hosts),
            EVERY_HOST_FREE,
            start,
            end,
            schedule=page.schedule,
            now=now,
        ),
        "bookable_until": slots.horizon(page.schedule, now),
    }


def own_pages() -> list[Document]:
    """The session user's own booking pages, newest first."""

    from suite.calendar.booking import hosting

    return hosting.own_pages(frappe.session.user)


def create_page(
    settings: Mapping[str, object], tables: Mapping[str, Sequence[Mapping]] | None = None
) -> Document:
    """Make a booking page with the session user as its host, and return it.

    `settings` holds the page's own fields by their DocType names; anything else is ignored.
    `tables` holds `weekly_hours` and `questions` rows. Without weekly hours the page starts with
    Monday to Friday, 9:00 to 17:00. Bookings go to the host's default calendar.
    """

    from suite.calendar.booking import hosting

    return hosting.create_page(frappe.session.user, settings, tables or {})


def change_page(
    name: str, settings: Mapping[str, object], tables: Mapping[str, Sequence[Mapping]] | None = None
) -> Document:
    """Change the fields in `settings` on a page the session user hosts, and return it.

    A table in `tables`, when given, replaces every row the page had.
    """

    from suite.calendar.booking import hosting

    return hosting.change_page(frappe.session.user, name, settings, tables or {})


def delete_page(name: str) -> None:
    """Delete a page the session user hosts. Its link stops working."""

    from suite.calendar.booking import hosting

    hosting.delete_page(frappe.session.user, name)


def page_bookings(name: str, *, now: datetime | None = None) -> list[dict]:
    """The bookings on a page the session user hosts: those not yet over, soonest first, then
    the latest 50 past ones, newest first. Cancelled ones are included."""

    from suite.calendar.booking import hosting

    return hosting.page_bookings(frappe.session.user, name, now or datetime.now(UTC))


def event_booking(event_id: str) -> tuple | None:
    """The session user's booking behind an event on their calendar, as (booking, page), or None
    when the event did not come from a booking page they host."""

    from suite.calendar.booking import hosting

    return hosting.event_booking(frappe.session.user, event_id)


def cancel_page_booking(name: str, booking: str, reason: str | None = None, *, now: datetime | None = None):
    """Cancel an upcoming booking on a page the session user hosts, cancel its event and mail
    the booker with the reason. Returns the booking. One already cancelled or over raises
    `BookingClosed`."""

    from suite.calendar.booking import hosting

    return hosting.cancel_booking(frappe.session.user, name, booking, reason, now or datetime.now(UTC))


def book(
    slug: str,
    start: datetime,
    time_zone: str,
    fields: Mapping[str, object],
    *,
    code: str | None = None,
    trap: str | None = None,
    now: datetime | None = None,
) -> Made:
    """Book `start` on the page at `slug` for the booker in `fields` (`name`, `email`,
    and `answers` by question id), booked in `time_zone`, and mail both sides (003 §A booking).

    A page that verifies the booker's email needs the `code` `send_code` mailed. A filled
    `trap`, the field people do not see, drops the booking as if it were made.
    """

    from suite.calendar.booking import bookings

    return bookings.book(slug, start, time_zone, fields, code=code, trap=trap, now=now)


def send_code(slug: str, email: str) -> None:
    """Mail a 6-digit code to `email` for a page that verifies the booker's email."""

    from suite.calendar.booking import bookings

    bookings.send_code(slug, email)


def booking_view(token: str, now: datetime | None = None) -> BookingView:
    """The booking a link leads to, with its time as the event now has it."""

    from suite.calendar.booking import bookings

    return bookings.view(token, now)


def booking_slots(token: str, start: datetime, end: datetime, *, now: datetime | None = None) -> PublicSlots:
    """The free slots in [start, end) the booking may move to, and the instant past which the
    page offers none. The booking's own time counts as free."""

    from suite.calendar.booking import bookings

    if end <= start or end - start > MAX_RANGE:
        frappe.throw(
            _("Free times are looked up for at most {0} days.").format(MAX_RANGE.days), frappe.ValidationError
        )
    found, until = bookings.free_times(token, start, end, now)
    return {"slots": found, "bookable_until": until}


def move_booking(token: str, start: datetime, now: datetime | None = None) -> BookingView:
    """Move the booking to `start`, and mail both sides."""

    from suite.calendar.booking import bookings

    return bookings.move(token, start, now)


def cancel_booking(token: str, reason: str | None = None, now: datetime | None = None) -> BookingView:
    """Cancel the booking and its event, with an optional reason, and mail both sides."""

    from suite.calendar.booking import bookings

    return bookings.cancel(token, reason, now)
