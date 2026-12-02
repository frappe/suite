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

`own_pages`, `create_page`, `change_page` and `delete_page` are what a signed-in host asks for
from Calendar's settings. They write through the Booking Page DocType, so its validation and its
rule that only a page's hosts change it decide; a page the caller does not host raises
`frappe.DoesNotExistError`. A refused slug raises `BookingSlugRefused` and refused weekly hours
`BookingHoursRefused`, both `frappe.ValidationError`s; any other refused setting raises a plain
`frappe.ValidationError`. None of them commits.

`free_slots`, `public_page` and `public_slots` write nothing.
"""

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime, timedelta
from typing import TYPE_CHECKING, TypedDict

import frappe
from frappe import _

from suite.calendar.booking.slots import EVERY_HOST_FREE, CombiningRule, Host, Schedule
from suite.calendar.doctype.booking_page.booking_page import BookingHoursRefused, BookingSlugRefused

if TYPE_CHECKING:
    from frappe.model.document import Document

__all__ = [
    "EVERY_HOST_FREE",
    "MAX_RANGE",
    "BookingHoursRefused",
    "BookingSlugRefused",
    "CombiningRule",
    "Host",
    "PublicHost",
    "PublicPage",
    "PublicSlots",
    "Schedule",
    "change_page",
    "create_page",
    "delete_page",
    "free_slots",
    "own_pages",
    "public_page",
    "public_slots",
]

MAX_RANGE = timedelta(days=42)


class PublicHost(TypedDict):
    full_name: str
    user_image: str | None


class PublicPage(TypedDict):
    slug: str
    title: str
    description: str | None
    length_minutes: int
    hosts: list[PublicHost]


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
) -> list[datetime]:
    """The slot starts in [start, end) the page offers, earliest first, as UTC instants.

    A slot is offered when it lies inside the weekly hours, starts on the page's grid, meets the
    minimum notice and how far ahead (counted in the page's zone), and the hosts are free for it,
    by `rule`, with the buffer on each side (003 §Free time).
    """

    from suite.calendar.booking import busy, slots

    now = now or datetime.now(UTC)
    found = slots.candidates(schedule, start, end, now)
    if not found or not hosts:
        return []

    window_start = found[0] - schedule.buffer
    window_end = found[-1] + schedule.length + schedule.buffer
    busy_by_host = [busy.busy_spans(host, window_start, window_end) for host in hosts]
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
        "slots": free_slots(list(page.hosts), EVERY_HOST_FREE, start, end, schedule=page.schedule, now=now),
        "bookable_until": slots.horizon(page.schedule, now),
    }


def own_pages() -> list[Document]:
    """The session user's own booking pages, newest first."""

    from suite.calendar.booking import hosting

    return hosting.own_pages(frappe.session.user)


def create_page(settings: Mapping[str, object], weekly_hours: Sequence[Mapping] | None = None) -> Document:
    """Make a booking page with the session user as its host, and return it.

    `settings` holds the page's own fields by their DocType names; anything else is ignored.
    Without `weekly_hours` the page starts with Monday to Friday, 9:00 to 17:00. Bookings go to
    the host's default calendar.
    """

    from suite.calendar.booking import hosting

    return hosting.create_page(frappe.session.user, settings, weekly_hours)


def change_page(
    name: str, settings: Mapping[str, object], weekly_hours: Sequence[Mapping] | None = None
) -> Document:
    """Change the fields in `settings` on a page the session user hosts, and return it.

    `weekly_hours`, when given, replaces every range the page had.
    """

    from suite.calendar.booking import hosting

    return hosting.change_page(frappe.session.user, name, settings, weekly_hours)


def delete_page(name: str) -> None:
    """Delete a page the session user hosts. Its link stops working."""

    from suite.calendar.booking import hosting

    hosting.delete_page(frappe.session.user, name)
