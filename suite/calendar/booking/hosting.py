"""A host's own booking pages, as Calendar's settings list and change them
(specs/calendar/003-booking-pages.md, "The page").

Every write goes through the Booking Page DocType, so its validation and its rule that only a
page's hosts change it decide. A page the caller does not host answers as one that does not exist.
"""

from collections.abc import Mapping, Sequence
from datetime import UTC, datetime

import frappe
from frappe import _
from frappe.model.document import Document

from suite.calendar.doctype.booking_page.booking_page import host_users

SETTINGS = (
    "title",
    "slug",
    "enabled",
    "description",
    "event_title",
    "length",
    "slot_interval",
    "buffer",
    "minimum_notice",
    "days_ahead",
    "time_zone",
    "meet",
    "meet_room",
    "verify_email",
)

TABLES = ("weekly_hours", "questions")

PAST_SHOWN = 50
BOOKING_FIELDS = (
    "name",
    "status",
    "booker_name",
    "booker_email",
    "start",
    "end",
    "answers",
    "cancel_reason",
    "host",
    "calendar",
    "event_id",
)


def own_pages(user: str) -> list[Document]:
    names = frappe.get_all(
        "Booking Page Host",
        filters={"user": user, "parenttype": "Booking Page", "parentfield": "hosts"},
        pluck="parent",
    )
    pages = [frappe.get_doc("Booking Page", name) for name in set(names)]
    return sorted(pages, key=lambda page: page.creation, reverse=True)


def create_page(
    user: str, settings: Mapping[str, object], tables: Mapping[str, Sequence[Mapping]]
) -> Document:
    host = {"user": user, "calendar": settings.get("calendar") or None}
    page = frappe.get_doc({"doctype": "Booking Page", **_known(settings), "hosts": [host]})
    _set_tables(page, tables)
    return page.insert()


def change_page(
    user: str, name: str, settings: Mapping[str, object], tables: Mapping[str, Sequence[Mapping]]
) -> Document:
    page = _hosted(user, name)
    page.update(_known(settings))
    if "calendar" in settings:
        for host in page.hosts:
            if host.user == user:
                host.calendar = settings["calendar"] or None
    _set_tables(page, tables)
    page.save()
    return page


def delete_page(user: str, name: str) -> None:
    """Its bookings are kept with their events; their links say to contact the host."""

    _hosted(user, name)
    frappe.delete_doc("Booking Page", name, force=True)


def page_bookings(user: str, name: str, now: datetime) -> list[dict]:
    """The caller's bookings on a page they host: every one not yet over, soonest first, then the
    latest past ones, newest first. Cancelled bookings stay in the list. Both follow their
    events, so a booking the host moved sits by its event's time."""

    page = _hosted(user, name)
    filters = {"booking_page": page.name, "host": user}
    stored_now = now.astimezone(UTC).replace(tzinfo=None)
    from suite.calendar.booking import bookings

    rows = [
        *frappe.get_all("Booking", filters={**filters, "end": (">=", stored_now)}, fields=BOOKING_FIELDS),
        *frappe.get_all(
            "Booking",
            filters={**filters, "end": ("<", stored_now)},
            fields=BOOKING_FIELDS,
            order_by="start desc",
            limit=PAST_SHOWN,
        ),
    ]
    rows = bookings.follow_events(rows, page.name)
    upcoming = sorted((row for row in rows if row.end >= stored_now), key=lambda row: row.start)
    past = sorted((row for row in rows if row.end < stored_now), key=lambda row: row.start, reverse=True)
    return upcoming + past


def event_booking(user: str, event_id: str) -> tuple | None:
    """The caller's booking that put `event_id` on their calendar, with its page, following its
    event as the bookings list does."""

    rows = frappe.get_all(
        "Booking",
        filters={"host": user, "event_id": event_id},
        fields=(*BOOKING_FIELDS, "booking_page"),
        order_by="creation desc",
        limit=1,
    )
    if not rows or not frappe.db.exists("Booking Page", rows[0].booking_page):
        return None
    page = frappe.get_doc("Booking Page", rows[0].booking_page)
    if user not in host_users(page):
        return None
    from suite.calendar.booking import bookings

    return bookings.follow_events(rows, page.name)[0], page


def cancel_booking(user: str, page_name: str, name: str, reason: str | None, now: datetime):
    """Cancel an upcoming booking on a page the caller hosts, and return it."""

    from suite.calendar.booking import bookings

    page = _hosted(user, page_name)
    if frappe.db.get_value("Booking", name, "booking_page") != page.name:
        raise frappe.DoesNotExistError(_("That booking does not exist."))
    return bookings.cancel_as_host(user, name, reason, now)


def _set_tables(page: Document, tables: Mapping[str, Sequence[Mapping]]) -> None:
    """Replace each table sent. A row keeps its name only when the page already has it, so a
    question's answers stay tied to it and no other page's row can be taken over."""

    for field in TABLES:
        if field in tables:
            kept = {row.name for row in page.get(field)}
            page.set(field, [_own_row(dict(row), kept) for row in tables[field]])


def _own_row(row: dict, kept: set[str]) -> dict:
    if row.get("name") not in kept:
        row.pop("name", None)
    return row


def _hosted(user: str, name: str) -> Document:
    page = frappe.get_doc("Booking Page", name) if frappe.db.exists("Booking Page", name) else None
    if page is None or user not in host_users(page):
        raise frappe.DoesNotExistError(_("That booking page does not exist."))
    return page


def _known(settings: Mapping[str, object]) -> dict[str, object]:
    return {field: value for field, value in settings.items() if field in SETTINGS}
