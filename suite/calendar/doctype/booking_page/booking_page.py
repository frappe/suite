# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""A public page where someone outside the company picks a free time with a host
(specs/calendar/003-booking-pages.md, "The page" and "Settings").

The page is kept on the site; the mail server has nothing for it. Its hosts are a list so that
team pages fit later, but a page holds exactly one host for now, and only a page's hosts may
change it.
"""

import re
from datetime import time, timedelta
from itertools import pairwise
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import get_system_timezone, get_user_display_id, to_timedelta

from suite import mail

WEEKDAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")

DEFAULT_HOURS = tuple((day, "09:00:00", "17:00:00") for day in WEEKDAYS[:5])

MIN_LENGTH = 5
MAX_LENGTH = 24 * 60
MAX_DAYS_AHEAD = 365

SLUG = re.compile(r"^[a-z0-9]+(?:-[a-z0-9]+)*$")
MAX_SLUG = 80

MAX_QUESTIONS = 10
MAX_QUESTION = 140


class BookingPageRefused(frappe.ValidationError):
    http_status_code = 400


class BookingSlugRefused(BookingPageRefused):
    """The slug is malformed or another page is at it."""


class BookingHoursRefused(BookingPageRefused):
    """A range of weekly hours ends before it starts, or two ranges on one day overlap."""


class BookingPage(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        from suite.calendar.doctype.booking_page_host.booking_page_host import BookingPageHost
        from suite.calendar.doctype.booking_page_hours.booking_page_hours import BookingPageHours
        from suite.calendar.doctype.booking_page_question.booking_page_question import BookingPageQuestion

        buffer: DF.Int
        days_ahead: DF.Int
        description: DF.SmallText | None
        enabled: DF.Check
        hosts: DF.Table[BookingPageHost]
        length: DF.Int
        meet: DF.Literal["New room", "One room", "No room"]
        meet_room: DF.Link | None
        minimum_notice: DF.Int
        questions: DF.Table[BookingPageQuestion]
        slot_interval: DF.Literal["Length", "15", "30"]
        slug: DF.Data | None
        time_zone: DF.Autocomplete | None
        title: DF.Data
        verify_email: DF.Check
        weekly_hours: DF.Table[BookingPageHours]
    # end: auto-generated types

    def before_insert(self) -> None:
        if not self.weekly_hours:
            for weekday, start, end in DEFAULT_HOURS:
                self.append("weekly_hours", {"weekday": weekday, "start_time": start, "end_time": end})

    def validate(self) -> None:
        if len(self.hosts) != 1:
            frappe.throw(_("A booking page has exactly one host."))
        self._validate_editor()
        self._validate_hosts()
        self._validate_slug()
        self._validate_times()
        self._validate_time_zone()
        self._validate_weekly_hours()
        self._validate_questions()
        self._validate_meet()

    def _validate_editor(self) -> None:
        """Only a page's hosts change it (§The page). On a change it is the saved page's hosts
        who may, so nobody makes a page theirs by adding themselves to it."""

        before = self.get_doc_before_save()
        hosts = host_users(before) if before else host_users(self)
        if frappe.session.user not in hosts:
            frappe.throw(_("Only the page's hosts can change it."), frappe.PermissionError)

    def _validate_hosts(self) -> None:
        before = self.get_doc_before_save()
        saved = {host.user: host.calendar for host in before.hosts} if before else {}
        for host in self.hosts:
            account = mail.personal_account(host.user)
            if not account:
                frappe.throw(
                    _("{0} has no calendar to take bookings.").format(
                        frappe.bold(get_user_display_id(host.user))
                    )
                )
            if not host.calendar:
                host.calendar = _default_calendar(account)
                continue
            if host.calendar == saved.get(host.user):
                continue
            if host.calendar.partition("|")[0] != account or host.calendar not in _writable_calendars(
                account
            ):
                frappe.throw(
                    _("Bookings for {0} must go to one of their own calendars.").format(
                        frappe.bold(get_user_display_id(host.user))
                    )
                )

    def _validate_slug(self) -> None:
        """The slug names the page's address, /book/<slug>, and starts from the title (§The link)."""

        self.slug = (self.slug or "").strip().lower() or slugify(self.title)
        if not SLUG.match(self.slug) or len(self.slug) > MAX_SLUG:
            frappe.throw(
                _("A slug is lowercase letters and digits, with single hyphens between them."),
                BookingSlugRefused,
            )
        if frappe.db.exists("Booking Page", {"slug": self.slug, "name": ("!=", self.name)}):
            frappe.throw(_("Another booking page is at {0}.").format(self.slug), BookingSlugRefused)

    def _validate_times(self) -> None:
        if not MIN_LENGTH <= self.length <= MAX_LENGTH:
            frappe.throw(_("The length is between {0} minutes and 24 hours.").format(MIN_LENGTH))
        if self.buffer < 0 or self.minimum_notice < 0:
            frappe.throw(_("The buffer and the minimum notice cannot be negative."))
        if not 1 <= self.days_ahead <= MAX_DAYS_AHEAD:
            frappe.throw(_("Days ahead is between 1 and {0}.").format(MAX_DAYS_AHEAD))

    def _validate_time_zone(self) -> None:
        if not self.time_zone:
            host = self.hosts[0].user
            self.time_zone = frappe.db.get_value("User", host, "time_zone") or get_system_timezone()
        try:
            ZoneInfo(self.time_zone)
        except (ZoneInfoNotFoundError, ValueError):
            frappe.throw(_("{0} is not a time zone.").format(frappe.bold(self.time_zone)))

    def _validate_weekly_hours(self) -> None:
        by_day: dict[str, list[tuple[timedelta, timedelta]]] = {}
        for row in self.weekly_hours:
            start, end = hours_span(row)
            if end <= start:
                frappe.throw(
                    _("The hours on {0} must end after they start.").format(_(row.weekday)),
                    BookingHoursRefused,
                )
            by_day.setdefault(row.weekday, []).append((start, end))

        for weekday, spans in by_day.items():
            spans.sort()
            for (_start, end), (next_start, _end) in pairwise(spans):
                if next_start < end:
                    frappe.throw(_("The hours on {0} overlap.").format(_(weekday)), BookingHoursRefused)

    def _validate_questions(self) -> None:
        if len(self.questions) > MAX_QUESTIONS:
            frappe.throw(_("A booking page asks at most {0} questions of its own.").format(MAX_QUESTIONS))
        for question in self.questions:
            question.label = (question.label or "").strip()
            if not question.label:
                frappe.throw(_("Every question needs its words."))
            if len(question.label) > MAX_QUESTION:
                frappe.throw(_("A question is at most {0} characters.").format(MAX_QUESTION))

    def _validate_meet(self) -> None:
        """One room is a room the host runs, so they cannot hand out someone else's (§Where)."""

        if self.meet != "One room":
            self.meet_room = None
            return
        if not self.meet_room:
            frappe.throw(_("Pick the meet that bookings use."))
        room = (
            frappe.get_doc("Meet Room", self.meet_room)
            if frappe.db.exists("Meet Room", self.meet_room)
            else None
        )
        if room is None or not any(room.is_host_or_cohost(user) for user in host_users(self)):
            frappe.throw(_("Pick a meet you own or co-host."))


def host_users(page: Document) -> set[str]:
    return {host.user for host in page.hosts}


def hours_span(row: Document) -> tuple[timedelta, timedelta]:
    """A weekly-hours row as offsets from midnight. An end of 00:00 is the midnight that ends the
    day, since a Time field cannot hold 24:00."""

    start = to_timedelta(row.start_time) if not isinstance(row.start_time, time) else _since(row.start_time)
    end = to_timedelta(row.end_time) if not isinstance(row.end_time, time) else _since(row.end_time)
    return start, end or timedelta(days=1)


def _since(value: time) -> timedelta:
    return timedelta(hours=value.hour, minutes=value.minute, seconds=value.second)


def slugify(title: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", (title or "").lower()).strip("-")[:MAX_SLUG].strip("-")


def _default_calendar(account: str) -> str:
    calendar = next((c["name"] for c in _own_calendars(account) if c.get("default")), None)
    if not calendar:
        frappe.throw(_("Pick the calendar bookings go to."))
    return calendar


def _writable_calendars(account: str) -> set[str]:
    return {c["name"] for c in _own_calendars(account) if c.get("may_write_all")}


def _own_calendars(account: str) -> list[dict]:
    from suite.calendar.api import MAX_CALENDARS
    from suite.calendar.doctype.calendar.calendar import fetch_calendars

    return fetch_calendars(account, limit=MAX_CALENDARS)


def has_permission(doc: Document, ptype: str, user: str | None = None) -> bool:
    """A page is its hosts' alone: nobody else reads or changes it in Desk. The public page
    reads what a booker may see through `suite.calendar.booking`, not through this."""

    user = user or frappe.session.user
    if doc.is_new() and ptype == "create":
        return True
    return user in host_users(doc)


def get_permission_query_conditions(user: str | None = None) -> str:
    user = user or frappe.session.user
    return (
        "exists (select 1 from `tabBooking Page Host` host"
        " where host.parent = `tabBooking Page`.name"
        " and host.parenttype = 'Booking Page'"
        f" and host.user = {frappe.db.escape(user)})"
    )
