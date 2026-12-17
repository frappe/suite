"""REST adapters for Calendar event windows."""

from __future__ import annotations

import json
import re
from datetime import UTC, datetime, timedelta
from typing import Literal, NotRequired, TypedDict, cast
from urllib.parse import urlparse

import frappe
from frappe import _
from frappe.utils import get_datetime, get_system_timezone, get_url, getdate
from pydantic import BaseModel

from suite.calendar import booking, frappe_hr
from suite.calendar.api import (
    _gives_time_back,
    _own_emails,
    create_calendar,
    delete_calendar,
    delete_calendar_event_series_from,
    edit_calendar,
    edit_calendar_event,
    get_calendar_event_density_with_shared,
    get_calendar_events,
    get_calendar_events_with_shared,
    get_calendars_with_shared,
    get_participant_availability,
    rsvp_calendar_event,
    search_calendar_events_with_shared,
    split_calendar_event_series,
)
from suite.calendar.api.invites import add_invite_to_calendar, get_invite_details, rsvp_to_invite
from suite.calendar.doctype.booking_page.booking_page import hours_span
from suite.calendar.doctype.calendar_event.calendar_event import (
    add_calendar_event,
    delete_calendar_event_instance,
    delete_calendar_events,
    update_calendar_event,
    update_calendar_event_instance,
)
from suite.calendar.doctype.calendar_event.fields import TIME_OFF, EventFields
from suite.composition.http import BadRequest, Route, refusals_as_bad_request
from suite.mail.doctype.user_account.user_account import (
    get_user_jmap_accounts,
    is_jmap_account_belongs_to_user,
)
from suite.utils.rate_limiter import dynamic_rate_limit

Given = str | int | float | bool | list | dict | None


class Conferencing(TypedDict):
    meeting_id: str
    url: str


class EventLink(TypedDict):
    uid: str
    href: str | None
    content_type: str | None


class EventCalendar(TypedDict):
    calendar: str
    calendar_id: str
    calendar_name: str | None
    color: str | None


class Participant(TypedDict):
    uid: str
    roles: dict[str, bool]
    kind: str
    _name: str | None
    email: str
    schedule_id: str | None
    send_to: dict[str, str] | None
    participation_status: str
    expect_reply: Literal[0, 1]
    description: str | None
    comment: str | None
    schedule_agent: str
    member_of: dict[str, bool]
    user_image: NotRequired[str | None]


class CalendarEvent(TypedDict):
    name: str
    account: str
    id: str
    uid: str
    title: str
    start: str
    duration: str
    time_zone: str
    status: str
    description: str
    show_without_time: Literal[0, 1]
    recurrence_id: str | None
    recurrence_rule: str | dict | None
    organizer: str
    calendars: list[EventCalendar]
    created: str | None
    draft: Literal[0, 1]
    recurrence_id_time_zone: str
    privacy: str
    free_busy_status: str
    locations: list[dict]
    alerts: list[dict]
    use_default_alerts: Literal[0, 1]
    created_utc: str
    updated_utc: str
    origin: bool
    may_invite_self: Literal[0, 1]
    may_invite_others: Literal[0, 1]
    hide_attendees: Literal[0, 1]
    creation: str
    modified: str
    sequence: int
    master_id: NotRequired[str]
    master_start: NotRequired[str]
    master_duration: NotRequired[str]
    links: list[EventLink]
    participants: list[Participant]
    conferencing: NotRequired[Conferencing | None]
    keywords: list[str]


EventsQuery = TypedDict(
    "EventsQuery",
    {"from": str, "to": str, "account": NotRequired[str]},
)

UpcomingQuery = TypedDict("UpcomingQuery", {"from": str, "to": str})

SlotWindow = TypedDict("SlotWindow", {"from": str, "to": str})


class LeaveFormQuery(TypedDict):
    on: str


class FrappeEvent(CalendarEvent):
    may_act: frappe_hr.LeaveActions
    approver: str


class LeaveActionInput(TypedDict):
    name: str
    action: frappe_hr.LeaveAction


class LeaveActed(TypedDict):
    name: str
    action: frappe_hr.LeaveAction


LeaveDaysQuery = TypedDict(
    "LeaveDaysQuery",
    {"leave_type": str, "from": str, "to": str, "half_day_date": NotRequired[str]},
)


class LeaveDays(TypedDict):
    days: float


class LeaveDaysOffQuery(TypedDict):
    year: str


class BookingHost(TypedDict):
    full_name: str
    user_image: str | None


QuestionKind = Literal["Short text", "Long text", "Phone"]

MeetChoice = Literal["New room", "One room", "No room"]


class BookingQuestion(TypedDict):
    id: str
    label: str
    kind: QuestionKind
    required: bool


class BookingPage(TypedDict):
    """What a booker sees of a page. Nothing of what the host is doing."""

    slug: str
    title: str
    description: str | None
    length_minutes: int
    hosts: list[BookingHost]
    questions: list[BookingQuestion]
    verify_email: bool


class BookingCodeRequest(TypedDict):
    email: str


class Sent(TypedDict):
    sent: bool


class BookingRequest(TypedDict):
    """A booker's form. `slot_hint` is the field people do not see; a booking that fills it is
    dropped as if it were made."""

    start: str
    time_zone: str
    name: str
    email: str
    answers: NotRequired[dict[str, str]]
    code: NotRequired[str | None]
    slot_hint: NotRequired[str | None]


class BookingMade(TypedDict):
    start: str
    end: str
    time_zone: str


class BookingDetails(TypedDict):
    """A booking as the link in the booker's email shows it. `closed` says why it cannot be
    moved online, when it cannot: too close to its start, its page is off or gone (it can still
    be cancelled), or its host can no longer sign in."""

    title: str
    slug: str | None
    host: BookingHost
    host_email: str | None
    start: str
    end: str
    time_zone: str
    length_minutes: int
    cancelled: bool
    can_move: bool
    can_cancel: bool
    closed: Literal["too_late", "page_off", "host_unavailable"] | None
    meet_url: str | None


class BookingMove(TypedDict):
    start: str


class BookingCancel(TypedDict, total=False):
    reason: str | None


class BookingSlots(TypedDict):
    slots: list[str]
    bookable_until: str


Weekday = Literal["Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"]

SlotInterval = Literal["Length", "15", "30"]


class WeeklyHours(TypedDict):
    """One range of a page's weekly hours, as wall-clock `HH:MM` in the page's zone. An end of
    `00:00` is the midnight that ends the day."""

    weekday: Weekday
    start_time: str
    end_time: str


class PageQuestion(TypedDict):
    """One of the host's own questions. `id` names a question the page already has; a question
    sent without one is new."""

    id: NotRequired[str | None]
    label: str
    kind: QuestionKind
    required: bool


class HostedBookingPage(TypedDict):
    """A page as its host sees it in Calendar's settings."""

    name: str
    title: str
    slug: str
    enabled: bool
    description: str | None
    length: int
    slot_interval: SlotInterval
    buffer: int
    minimum_notice: int
    days_ahead: int
    time_zone: str
    weekly_hours: list[WeeklyHours]
    questions: list[BookingQuestion]
    meet: MeetChoice
    meet_room: str | None
    verify_email: bool
    calendar: str


class BookingAnswer(TypedDict):
    question: str
    answer: str


class HostedBooking(TypedDict):
    """A booking on one of the host's pages, as Calendar lists them."""

    name: str
    booker_name: str
    booker_email: str
    start: str
    end: str
    cancelled: bool
    cancel_reason: str | None
    answers: list[BookingAnswer]
    account: str | None
    event_id: str | None


class EventBooking(TypedDict):
    """The booking an event on the host's calendar came from."""

    page: str
    page_title: str
    booking: HostedBooking


class BookingPageChange(TypedDict, total=False):
    title: str
    slug: str
    enabled: bool
    description: str | None
    length: int
    slot_interval: SlotInterval
    buffer: int
    minimum_notice: int
    days_ahead: int
    time_zone: str
    weekly_hours: list[WeeklyHours]
    questions: list[PageQuestion]
    meet: MeetChoice
    meet_room: str | None
    verify_email: bool
    calendar: str


class BookingPageCreate(BookingPageChange):
    title: str  # type: ignore[misc]


class Count(TypedDict):
    count: int


class AccountUpcoming(TypedDict):
    name: str
    upcoming: int
    personal: bool


class UpcomingSummary(TypedDict):
    upcoming: int
    accounts: list[AccountUpcoming]


class CalendarWindow(TypedDict):
    account: str
    from_date: str
    to_date: str
    time_zone: str


class AccountInput(TypedDict):
    account: str


class CalendarRow(TypedDict):
    name: str
    account: str
    id: str
    _name: str
    color: str | None
    default: Literal[0, 1]
    visible: Literal[0, 1]
    may_write_all: Literal[0, 1]
    may_delete: Literal[0, 1]
    include_in_availability: Literal["All", "Attending", "None"]


class CalendarCreate(BaseModel):
    account: str
    name: str
    color: str | None = None


class CalendarUpdate(BaseModel):
    account: str
    id: str
    name: str | None = None
    color: str | None = None
    default: bool = False
    visible: bool | None = None


class CalendarDelete(TypedDict):
    account: str
    id: str


class EventCreate(EventFields):
    status: str = "Confirmed"  # type: ignore[assignment]
    privacy: str | None = None  # type: ignore[assignment]
    free_busy_status: str | None = None  # type: ignore[assignment]
    alerts: list[dict] | None = None  # type: ignore[assignment]
    account: str
    send_scheduling_messages: bool = False


class EventUpdate(EventCreate):
    id: str
    uid: str | None = None


class EventEdit(EventCreate):
    id: str


class InstanceUpdate(BaseModel):
    account: str
    master_id: str
    recurrence_id: str
    patch: dict
    send_scheduling_messages: bool = False


class SeriesSplit(EventCreate):
    master_id: str
    recurrence_id: str


class InstanceDelete(BaseModel):
    account: str
    master_id: str
    recurrence_id: str
    send_scheduling_messages: bool = False


class EventsDelete(BaseModel):
    account: str
    ids: list[str]
    send_scheduling_messages: bool = False


class EventSearch(BaseModel):
    account: str
    text: str | None = None
    limit: int = 20
    time_zone: str | None = None
    filters: dict | None = None


class AvailabilityQuery(TypedDict):
    account: str
    emails: list[str]
    utc_start: str
    utc_end: str
    uid: NotRequired[str]


class PersonAvailability(TypedDict):
    email: str
    busy: bool
    away: bool


class DensityRow(TypedDict):
    start: str
    duration: str
    time_zone: str
    show_without_time: Literal[0, 1]
    calendars: list[str]
    is_declined: bool


CONTRACT_ROUTES: tuple[Route, ...] = (
    Route(
        "POST",
        "/api/method/suite.calendar.api.get_calendar_events",
        "get_calendar_events",
        id="calendar.get_calendar_events",
        kind="query",
        public_name="events.window",
        envelope="message",
        query=CalendarWindow,
        output=list[CalendarEvent],
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.get_participant_availability",
        "get_participant_availability",
        id="get_participant_availability",
        kind="query",
        public_name="availability.participants",
        envelope="message",
        body=AvailabilityQuery,
        output=list[PersonAvailability],
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.get_calendars_with_shared",
        "get_calendars_with_shared",
        id="get_calendars_with_shared",
        kind="query",
        public_name="calendars.list",
        envelope="message",
        body=AccountInput,
        output=list[CalendarRow],
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.get_calendar_events_with_shared",
        "get_calendar_events_with_shared",
        id="get_calendar_events_with_shared",
        kind="query",
        public_name="events.sharedWindow",
        envelope="message",
        body=CalendarWindow,
        output=list[CalendarEvent],
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.get_calendar_event_density_with_shared",
        "get_calendar_event_density_with_shared",
        id="get_calendar_event_density_with_shared",
        kind="query",
        public_name="events.density",
        envelope="message",
        body=CalendarWindow,
        output=list[DensityRow],
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.search_calendar_events_with_shared",
        "search_calendar_events_with_shared",
        id="search_calendar_events_with_shared",
        kind="query",
        public_name="events.search",
        envelope="message",
        body=EventSearch,
        output=list[CalendarEvent],
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.create_calendar",
        "create_calendar",
        id="create_calendar",
        kind="mutation",
        public_name="calendars.create",
        envelope="message",
        body=CalendarCreate,
        output=str,
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.edit_calendar",
        "edit_calendar",
        id="edit_calendar",
        kind="mutation",
        public_name="calendars.update",
        envelope="message",
        body=CalendarUpdate,
        output=type(None),
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.delete_calendar",
        "delete_calendar",
        id="delete_calendar",
        kind="mutation",
        public_name="calendars.delete",
        envelope="message",
        body=CalendarDelete,
        output=type(None),
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.doctype.calendar_event.calendar_event.add_calendar_event",
        "add_calendar_event",
        id="add_calendar_event",
        kind="mutation",
        public_name="events.create",
        envelope="message",
        body=EventCreate,
        output=str,
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.doctype.calendar_event.calendar_event.update_calendar_event",
        "update_calendar_event",
        id="update_calendar_event",
        kind="mutation",
        public_name="events.update",
        envelope="message",
        body=EventUpdate,
        output=type(None),
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.edit_calendar_event",
        "edit_calendar_event",
        id="edit_calendar_event",
        kind="mutation",
        public_name="events.edit",
        envelope="message",
        body=EventEdit,
        output=type(None),
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.doctype.calendar_event.calendar_event.update_calendar_event_instance",
        "update_calendar_event_instance",
        id="update_calendar_event_instance",
        kind="mutation",
        public_name="events.updateInstance",
        envelope="message",
        body=InstanceUpdate,
        output=type(None),
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.doctype.calendar_event.calendar_event.delete_calendar_events",
        "delete_calendar_events",
        id="delete_calendar_events",
        kind="mutation",
        public_name="events.delete",
        envelope="message",
        body=EventsDelete,
        output=type(None),
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.doctype.calendar_event.calendar_event.delete_calendar_event_instance",
        "delete_calendar_event_instance",
        id="delete_calendar_event_instance",
        kind="mutation",
        public_name="events.deleteInstance",
        envelope="message",
        body=InstanceDelete,
        output=type(None),
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.split_calendar_event_series",
        "split_calendar_event_series",
        id="split_calendar_event_series",
        kind="mutation",
        public_name="events.splitSeries",
        envelope="message",
        body=SeriesSplit,
        output=str,
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.delete_calendar_event_series_from",
        "delete_calendar_event_series_from",
        id="delete_calendar_event_series_from",
        kind="mutation",
        public_name="events.deleteFollowing",
        envelope="message",
        body=InstanceDelete,
        output=type(None),
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
)


ROUTES = (
    Route(
        "GET",
        "events",
        "events_get",
        errors=(BadRequest, frappe.PermissionError),
        query=EventsQuery,
        output=list[CalendarEvent],
        kind="query",
        public_name="events.list",
    ),
    Route(
        "GET",
        "upcoming-summary",
        "upcoming_summary",
        errors=(BadRequest,),
        query=UpcomingQuery,
        output=UpcomingSummary,
        kind="query",
        public_name="events.upcoming",
    ),
    Route(
        "GET",
        "booking-pages/{slug}",
        "booking_page_get",
        allow_guest=True,
        errors=(frappe.DoesNotExistError, frappe.RateLimitExceededError),
        output=BookingPage,
        kind="query",
        public_name="bookingPages.get",
    ),
    Route(
        "GET",
        "booking-pages/{slug}/slots",
        "booking_page_slots",
        allow_guest=True,
        errors=(BadRequest, frappe.DoesNotExistError, frappe.RateLimitExceededError),
        query=SlotWindow,
        output=BookingSlots,
        kind="query",
        public_name="bookingPages.slots",
    ),
    Route(
        "POST",
        "booking-pages/{slug}/codes",
        "booking_page_code",
        allow_guest=True,
        body=BookingCodeRequest,
        errors=(BadRequest, frappe.DoesNotExistError, frappe.RateLimitExceededError),
        output=Sent,
        kind="mutation",
        public_name="bookingPages.sendCode",
    ),
    Route(
        "POST",
        "booking-pages/{slug}/bookings",
        "booking_page_book",
        allow_guest=True,
        body=BookingRequest,
        errors=(
            BadRequest,
            frappe.DoesNotExistError,
            frappe.RateLimitExceededError,
            booking.BookingRefused,
            booking.BookingSlotTaken,
            booking.BookingCodeRefused,
        ),
        output=BookingMade,
        kind="mutation",
        public_name="bookingPages.book",
    ),
    Route(
        "GET",
        "bookings/{token}",
        "booking_get",
        allow_guest=True,
        errors=(frappe.DoesNotExistError, frappe.RateLimitExceededError),
        output=BookingDetails,
        kind="query",
        public_name="bookings.get",
    ),
    Route(
        "GET",
        "bookings/{token}/slots",
        "booking_slots",
        allow_guest=True,
        errors=(BadRequest, frappe.DoesNotExistError, frappe.RateLimitExceededError, booking.BookingClosed),
        query=SlotWindow,
        output=BookingSlots,
        kind="query",
        public_name="bookings.slots",
    ),
    Route(
        "POST",
        "bookings/{token}/move",
        "booking_move",
        allow_guest=True,
        body=BookingMove,
        errors=(
            BadRequest,
            frappe.DoesNotExistError,
            frappe.RateLimitExceededError,
            booking.BookingClosed,
            booking.BookingSlotTaken,
        ),
        output=BookingDetails,
        kind="mutation",
        public_name="bookings.move",
    ),
    Route(
        "POST",
        "bookings/{token}/cancel",
        "booking_cancel",
        allow_guest=True,
        body=BookingCancel,
        errors=(BadRequest, frappe.DoesNotExistError, frappe.RateLimitExceededError, booking.BookingClosed),
        output=BookingDetails,
        kind="mutation",
        public_name="bookings.cancel",
    ),
    Route(
        "GET",
        "booking-pages",
        "booking_pages_list",
        output=list[HostedBookingPage],
        kind="query",
        public_name="bookingPages.list",
    ),
    Route(
        "POST",
        "booking-pages",
        "booking_page_create",
        body=BookingPageCreate,
        errors=(BadRequest, booking.BookingSlugRefused, booking.BookingHoursRefused),
        output=HostedBookingPage,
        kind="mutation",
        public_name="bookingPages.create",
    ),
    Route(
        "PATCH",
        "booking-pages/{page}",
        "booking_page_patch",
        body=BookingPageChange,
        errors=(
            BadRequest,
            booking.BookingSlugRefused,
            booking.BookingHoursRefused,
            frappe.DoesNotExistError,
        ),
        output=HostedBookingPage,
        kind="mutation",
        public_name="bookingPages.update",
    ),
    Route(
        "GET",
        "booking-pages/{page}/bookings",
        "booking_page_bookings",
        errors=(frappe.DoesNotExistError,),
        output=list[HostedBooking],
        kind="query",
        public_name="bookingPages.bookings",
    ),
    Route(
        "GET",
        "booked-events/{event}",
        "booked_event_get",
        errors=(BadRequest,),
        output=list[EventBooking],
        kind="query",
        public_name="bookingPages.forEvent",
    ),
    Route(
        "POST",
        "booking-pages/{page}/bookings/{booking}/cancel",
        "booking_page_booking_cancel",
        body=BookingCancel,
        errors=(BadRequest, frappe.DoesNotExistError, booking.BookingClosed),
        output=HostedBooking,
        kind="mutation",
        public_name="bookingPages.cancelBooking",
    ),
    Route(
        "DELETE",
        "booking-pages/{page}",
        "booking_page_delete",
        errors=(frappe.DoesNotExistError,),
        output=Count,
        kind="mutation",
        public_name="bookingPages.delete",
    ),
    Route(
        "GET",
        "frappe-account/events",
        "frappe_account_events",
        errors=(BadRequest,),
        query=SlotWindow,
        output=list[FrappeEvent],
        kind="query",
        public_name="frappeAccount.events",
    ),
    Route(
        "GET",
        "frappe-account/leave",
        "frappe_account_leave_form",
        errors=(BadRequest,),
        query=LeaveFormQuery,
        output=frappe_hr.LeaveForm,
        kind="query",
        public_name="frappeAccount.leaveForm",
    ),
    Route(
        "GET",
        "frappe-account/leave/days",
        "frappe_account_leave_days",
        errors=(BadRequest,),
        query=LeaveDaysQuery,
        output=LeaveDays,
        kind="query",
        public_name="frappeAccount.leaveDays",
    ),
    Route(
        "GET",
        "frappe-account/leave/days-off",
        "frappe_account_leave_days_off",
        errors=(BadRequest,),
        query=LeaveDaysOffQuery,
        output=frappe_hr.DaysOff,
        kind="query",
        public_name="frappeAccount.leaveDaysOff",
    ),
    Route(
        "POST",
        "frappe-account/leave",
        "frappe_account_leave_apply",
        body=frappe_hr.LeaveRequest,
        errors=(BadRequest,),
        output=frappe_hr.LeaveApplied,
        kind="mutation",
        public_name="frappeAccount.applyLeave",
    ),
    Route(
        "POST",
        "frappe-account/leave/act",
        "frappe_account_leave_act",
        body=LeaveActionInput,
        errors=(BadRequest,),
        output=LeaveActed,
        kind="mutation",
        public_name="frappeAccount.actOnLeave",
    ),
)


@frappe.whitelist(methods=["GET"])
def events_get(to: Given = None, account: Given = None, **kwargs: Given) -> list[CalendarEvent]:
    from_value = _required_text(kwargs.get("from"), "from")
    to_value = _required_text(to, "to")
    if account is None:
        accounts = get_user_jmap_accounts()
    else:
        named = _required_text(account, "account")
        if not is_jmap_account_belongs_to_user(named):
            frappe.throw(_("That Calendar account is not available"), frappe.PermissionError)
        accounts = [named]

    events: list[CalendarEvent] = []
    for account_id in accounts:
        rows = get_calendar_events(account_id, from_value, to_value, get_system_timezone())
        for row in rows:
            row["conferencing"] = _conferencing(row.get("links") or [])
            row["recurrence_rule"] = _recurrence_rule(row.get("recurrence_rule"))
            events.append(row)
    events.sort(
        key=lambda event: (
            event.get("start") or "",
            event.get("account") or "",
            event.get("id") or "",
        )
    )
    return events


@frappe.whitelist(methods=["GET"])
def upcoming_summary(to: Given = None, **kwargs: Given) -> UpcomingSummary:
    """How many events are still to come in the window, across the user's accounts — for the
    rail's dot on Calendar. The window is the caller's (now to the end of their day); an event
    counts while any of it is left. A cancelled event is not to come, nor is one the viewer
    declined, nor is time off: the same events the Upcoming events lists show."""

    from_value = _required_text(kwargs.get("from"), "from")
    to_value = _required_text(to, "to")
    accounts: list[AccountUpcoming] = []
    user_accounts = get_user_jmap_accounts()
    details = _account_details(user_accounts)
    for account in user_accounts:
        own_emails = _own_emails(account)
        upcoming = 0
        for event in get_calendar_events(account, from_value, to_value, get_system_timezone()):
            if _gives_time_back(event, own_emails):
                continue
            if TIME_OFF in event.get("keywords", ()):
                continue
            upcoming += 1
        name, personal = details.get(account, (account, False))
        accounts.append({"name": name, "upcoming": upcoming, "personal": personal})
    return {"upcoming": sum(account["upcoming"] for account in accounts), "accounts": accounts}


def _account_details(accounts: list[str]) -> dict[str, tuple[str, bool]]:
    """Each account's address and whether it is the user's own, for the rail's tooltip."""

    if not accounts:
        return {}
    rows = frappe.db.get_all(
        "JMAP Account", filters={"name": ["in", accounts]}, fields=["name", "_name", "is_personal"]
    )
    return {row.name: (row._name or row.name, bool(row.is_personal)) for row in rows}


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
@dynamic_rate_limit()
def booking_page_get(slug: Given = None) -> BookingPage:
    """A public booking page, for anyone with the link. Rate limited per IP address
    (003 §Abuse). A page that is missing or switched off answers 404 alike."""

    return booking.public_page(_required_text(slug, "slug"))


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
@dynamic_rate_limit()
@refusals_as_bad_request
def booking_page_slots(slug: Given = None, to: Given = None, **kwargs: Given) -> BookingSlots:
    """A public booking page's free slots in [from, to), at most 42 days. Rate limited per IP
    address, and 404 for a missing or switched-off page, as `booking_page_get`."""

    answer = booking.public_slots(
        _required_text(slug, "slug"),
        _instant(kwargs.get("from"), "from"),
        _instant(to, "to"),
    )
    return {
        "slots": [_utc(slot) for slot in answer["slots"]],
        "bookable_until": _utc(answer["bookable_until"]),
    }


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
@refusals_as_bad_request
def booking_page_code(slug: Given = None, email: Given = None) -> Sent:
    """Mail a 6-digit code to the booker, for a page that verifies their email. Rate limited per
    IP address, and per address in `booking.send_code`."""

    booking.send_code(_required_text(slug, "slug"), _required_text(email, "email"))
    return {"sent": True}


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
@refusals_as_bad_request
def booking_page_book(slug: Given = None, start: Given = None, **fields: Given) -> BookingMade:
    """Book a slot on a public booking page (003 §A booking). Rate limited per IP address."""

    answers = fields.get("answers") or {}
    if not isinstance(answers, dict):
        frappe.throw(_("Booking field answers must be text by question"), BadRequest)
    made = booking.book(
        _required_text(slug, "slug"),
        _instant(start, "start"),
        _required_text(fields.get("time_zone"), "time_zone"),
        {
            "name": fields.get("name"),
            "email": fields.get("email"),
            "answers": answers,
        },
        code=_optional_text(fields.get("code"), "code"),
        trap=_optional_text(fields.get("slot_hint"), "slot_hint"),
    )
    return {"start": _utc(made.start), "end": _utc(made.end), "time_zone": made.time_zone}


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
@dynamic_rate_limit()
def booking_get(token: Given = None) -> BookingDetails:
    """The booking a booker's link leads to, or 404 once the link no longer works."""

    return _booking_details(booking.booking_view(_required_text(token, "token")))


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
@dynamic_rate_limit()
@refusals_as_bad_request
def booking_slots(token: Given = None, to: Given = None, **kwargs: Given) -> BookingSlots:
    """The free slots a booking may move to in [from, to); its own time counts as free."""

    answer = booking.booking_slots(
        _required_text(token, "token"), _instant(kwargs.get("from"), "from"), _instant(to, "to")
    )
    return {
        "slots": [_utc(slot) for slot in answer["slots"]],
        "bookable_until": _utc(answer["bookable_until"]),
    }


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
@refusals_as_bad_request
def booking_move(token: Given = None, start: Given = None) -> BookingDetails:
    """Move a booking to another free slot, until the minimum notice before it starts."""

    return _booking_details(booking.move_booking(_required_text(token, "token"), _instant(start, "start")))


@frappe.whitelist(allow_guest=True, methods=["POST"], rate_limit=None)
@dynamic_rate_limit()
@refusals_as_bad_request
def booking_cancel(token: Given = None, reason: Given = None) -> BookingDetails:
    """Cancel a booking, with an optional reason, until the minimum notice before it starts."""

    return _booking_details(
        booking.cancel_booking(_required_text(token, "token"), _optional_text(reason, "reason"))
    )


def _booking_details(view: booking.BookingView) -> BookingDetails:
    return {
        "title": view.title,
        "slug": view.slug,
        "host": {"full_name": view.host_name, "user_image": view.host_image},
        "host_email": view.host_email,
        "start": _utc(view.start),
        "end": _utc(view.end),
        "time_zone": view.time_zone,
        "length_minutes": view.length_minutes,
        "cancelled": view.cancelled,
        "can_move": view.can_move,
        "can_cancel": view.can_cancel,
        "closed": view.closed,
        "meet_url": view.meet_url,
    }


def _optional_text(value: Given, name: str) -> str | None:
    if value is None:
        return None
    if not isinstance(value, str):
        frappe.throw(_("Booking field {0} must be text").format(name), BadRequest)
    return value


@frappe.whitelist(methods=["GET"])
def booking_pages_list() -> list[HostedBookingPage]:
    """The signed-in host's own booking pages, newest first."""

    return [_hosted_page(page) for page in booking.own_pages()]


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def booking_page_create(**fields: Given) -> HostedBookingPage:
    """Make a booking page with the signed-in user as its host (003 §The page)."""

    return _hosted_page(booking.create_page(_page_settings(fields), _page_tables(fields)))


@frappe.whitelist(methods=["PATCH"])
@refusals_as_bad_request
def booking_page_patch(page: Given = None, **fields: Given) -> HostedBookingPage:
    """Change the fields sent on a page the signed-in user hosts. Weekly hours, when sent, replace
    every range the page had."""

    name = _required_text(page, "page")
    return _hosted_page(booking.change_page(name, _page_settings(fields), _page_tables(fields)))


@frappe.whitelist(methods=["DELETE"])
def booking_page_delete(page: Given = None) -> Count:
    """Delete a page the signed-in user hosts. Its link stops working."""

    booking.delete_page(_required_text(page, "page"))
    return {"count": 1}


@frappe.whitelist(methods=["GET"])
def booking_page_bookings(page: Given = None) -> list[HostedBooking]:
    """The bookings on a page the signed-in user hosts: those not yet over, soonest first, then
    the latest past ones. Cancelled ones are included."""

    return [_hosted_booking(row) for row in booking.page_bookings(_required_text(page, "page"))]


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def booking_page_booking_cancel(
    page: Given = None, booking: Given = None, reason: Given = None
) -> HostedBooking:
    """Cancel an upcoming booking on a page the signed-in user hosts. The booker is mailed the
    reason."""

    from suite.calendar import booking as bookings

    return _hosted_booking(
        bookings.cancel_page_booking(
            _required_text(page, "page"), _required_text(booking, "booking"), _optional_text(reason, "reason")
        )
    )


@frappe.whitelist(methods=["GET"])
def booked_event_get(event: Given = None) -> list[EventBooking]:
    """The booking behind an event on the signed-in host's calendar: one entry, or none when the
    event did not come from a booking page of theirs."""

    found = booking.event_booking(_required_text(event, "event"))
    if not found:
        return []
    row, page = found
    return [{"page": page.name, "page_title": page.title, "booking": _hosted_booking(row)}]


def _hosted_booking(row) -> HostedBooking:
    return {
        "account": (row.calendar or "").partition("|")[0] or None,
        "event_id": row.event_id or None,
        "name": row.name,
        "booker_name": row.booker_name,
        "booker_email": row.booker_email,
        "start": _utc(get_datetime(row.start).replace(tzinfo=UTC)),
        "end": _utc(get_datetime(row.end).replace(tzinfo=UTC)),
        "cancelled": row.status == "Cancelled",
        "cancel_reason": row.cancel_reason or None,
        "answers": [
            {"question": str(item.get("question") or ""), "answer": str(item.get("answer") or "")}
            for item in frappe.parse_json(row.answers or "[]")
        ],
    }


def _hosted_page(page) -> HostedBookingPage:
    return {
        "name": page.name,
        "title": page.title,
        "slug": page.slug,
        "enabled": bool(page.enabled),
        "description": page.description or None,
        "length": page.length,
        "slot_interval": page.slot_interval,
        "buffer": page.buffer or 0,
        "minimum_notice": page.minimum_notice or 0,
        "days_ahead": page.days_ahead,
        "time_zone": page.time_zone,
        "weekly_hours": [
            {"weekday": row.weekday, "start_time": _clock(start), "end_time": _clock(end)}
            for row in page.weekly_hours
            for start, end in [hours_span(row)]
        ],
        "questions": [
            {
                "id": row.name,
                "label": row.label,
                "kind": row.kind or "Short text",
                "required": bool(row.required),
            }
            for row in page.questions
        ],
        "meet": page.meet or "No room",
        "meet_room": page.meet_room or None,
        "verify_email": bool(page.verify_email),
        "calendar": next((host.calendar for host in page.hosts if host.user == frappe.session.user), ""),
    }


def _clock(offset: timedelta) -> str:
    minutes = int(offset.total_seconds() // 60) % (24 * 60)
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


PAGE_TEXT = ("title", "slug", "description", "slot_interval", "time_zone", "meet", "meet_room", "calendar")
PAGE_NUMBERS = ("length", "buffer", "minimum_notice", "days_ahead")
PAGE_SWITCHES = ("enabled", "verify_email")


def _page_settings(fields: dict[str, Given]) -> dict[str, object]:
    settings: dict[str, object] = {}
    for name in PAGE_TEXT:
        if name in fields:
            value = fields[name]
            if value is not None and not isinstance(value, str):
                frappe.throw(_("Booking page field {0} must be text").format(name), BadRequest)
            settings[name] = value
    for name in PAGE_NUMBERS:
        if name in fields:
            value = fields[name]
            if not isinstance(value, int) or isinstance(value, bool):
                frappe.throw(_("Booking page field {0} must be a whole number").format(name), BadRequest)
            settings[name] = value
    for name in PAGE_SWITCHES:
        if name in fields:
            if not isinstance(fields[name], bool):
                frappe.throw(_("Booking page field {0} must be true or false").format(name), BadRequest)
            settings[name] = int(fields[name])
    return settings


def _page_tables(fields: dict[str, Given]) -> dict[str, list[dict]]:
    tables: dict[str, list[dict]] = {}
    if "weekly_hours" in fields:
        tables["weekly_hours"] = _weekly_hours(fields["weekly_hours"])
    if "questions" in fields:
        tables["questions"] = _questions(fields["questions"])
    return tables


def _questions(rows: Given) -> list[dict]:
    if not isinstance(rows, list) or not all(isinstance(row, dict) for row in rows):
        frappe.throw(
            _("Questions are a list, each with its words, its kind and whether it is required"), BadRequest
        )
    questions = []
    for row in rows:
        kind = row.get("kind") or "Short text"
        if kind not in ("Short text", "Long text", "Phone"):
            frappe.throw(_("A question's kind is Short text, Long text or Phone"), BadRequest)
        if not isinstance(row.get("required", False), bool):
            frappe.throw(_("Booking page field required must be true or false"), BadRequest)
        question = {
            "label": _required_text(row.get("label"), "label"),
            "kind": kind,
            "required": int(row.get("required", False)),
        }
        if row.get("id"):
            question["name"] = _required_text(row["id"], "id")
        questions.append(question)
    return questions


def _weekly_hours(ranges: Given) -> list[dict[str, str]]:
    if not isinstance(ranges, list) or not all(isinstance(row, dict) for row in ranges):
        frappe.throw(
            _("Weekly hours are a list of ranges, each a weekday with a start and an end"), BadRequest
        )
    return [
        {
            "weekday": _required_text(row.get("weekday"), "weekday"),
            "start_time": _wall_clock(row.get("start_time"), "start_time"),
            "end_time": _wall_clock(row.get("end_time"), "end_time"),
        }
        for row in ranges
    ]


WALL_CLOCK = re.compile(r"^([01]\d|2[0-3]):[0-5]\d$")


def _wall_clock(value: Given, name: str) -> str:
    text = _required_text(value, name)
    if not WALL_CLOCK.match(text):
        frappe.throw(_("Booking page field {0} must be a time as HH:MM").format(name), BadRequest)
    return f"{text}:00"


def _utc(instant: datetime) -> str:
    return instant.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


def _instant(value: Given, name: str) -> datetime:
    text = _required_text(value, name)
    try:
        instant = datetime.fromisoformat(text.replace("Z", "+00:00"))
    except ValueError:
        instant = None
    if instant is None or instant.tzinfo is None:
        frappe.throw(_("Calendar argument {0} must be a time with its zone").format(name), BadRequest)
    return instant


def _conferencing(links: list[dict]) -> Conferencing | None:
    site = urlparse(get_url())
    for link in links:
        href = link.get("href")
        if not isinstance(href, str) or not href:
            continue
        parsed = urlparse(href)
        if parsed.netloc and (parsed.scheme, parsed.netloc) != (site.scheme, site.netloc):
            continue
        parts = [part for part in parsed.path.split("/") if part]
        if len(parts) == 2 and parts[0] == "meet" and parts[1]:
            return {"meeting_id": parts[1], "url": href}
    return None


def _recurrence_rule(value: object) -> dict | None:
    """The rule as an object, or None for no rule. The events read hands over the stored
    JSON text for an event whose series it did not resolve, and the parsed object for one
    it did; an empty object means no rule."""

    if isinstance(value, str):
        try:
            value = json.loads(value or "null")
        except ValueError:
            return None
    return value if isinstance(value, dict) and value else None


@frappe.whitelist(
    allow_guest=True, methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"], rate_limit=None
)
def unknown() -> None:
    raise frappe.DoesNotExistError(_("That Calendar address does not exist"))


def _required_text(value: Given, name: str) -> str:
    if not isinstance(value, str) or not value.strip():
        frappe.throw(_("Calendar argument {0} is required").format(name), BadRequest)
    return value


class RsvpInput(TypedDict):
    account: str
    id: str
    response: str
    recurrence_id: NotRequired[str | None]


CONTRACT_ROUTES += (
    Route(
        "POST",
        "/api/method/suite.calendar.api.rsvp_calendar_event",
        "rsvp_calendar_event",
        kind="mutation",
        public_name="events.respond",
        body=RsvpInput,
        output=type(None),
        envelope="message",
        errors=(
            frappe.PermissionError,
            frappe.ValidationError,
        ),
    ),
)


class InviteInput(AccountInput):
    blob_id: str


class InviteResponse(InviteInput):
    response: Literal["accepted", "tentative", "declined"]


class ViewerParticipant(TypedDict):
    uid: str
    email: str
    status: str


class InviteDetails(TypedDict):
    uid: str
    method: str
    exists: bool
    event: CalendarEvent
    participant: ViewerParticipant | None


CONTRACT_ROUTES += (
    Route(
        "POST",
        "/api/method/suite.calendar.api.invites.get_invite_details",
        "get_invite_details",
        kind="query",
        public_name="invites.get",
        body=InviteInput,
        output=InviteDetails | None,
        envelope="message",
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.invites.add_invite_to_calendar",
        "add_invite_to_calendar",
        kind="mutation",
        public_name="invites.add",
        body=InviteInput,
        output=CalendarEvent,
        envelope="message",
    ),
    Route(
        "POST",
        "/api/method/suite.calendar.api.invites.rsvp_to_invite",
        "rsvp_to_invite",
        kind="mutation",
        public_name="invites.respond",
        body=InviteResponse,
        output=CalendarEvent,
        envelope="message",
    ),
)


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def frappe_account_events(to: Given = None, **kwargs: Given) -> list[FrappeEvent]:
    """The signed-in user's holidays and leave from their Frappe account in [from, to]."""

    return frappe_hr.events_with_actions(
        frappe.session.user, _required_text(kwargs.get("from"), "from"), _required_text(to, "to")
    )


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def frappe_account_leave_form(on: Given = None) -> frappe_hr.LeaveForm:
    """The leave types the signed-in user may apply for from `on`, with their balances, and their
    leave approver, from Frappe HR on their connected site."""

    return frappe_hr.leave_form(frappe.session.user, _required_text(on, "on"))


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def frappe_account_leave_days(
    leave_type: Given = None, to: Given = None, half_day_date: Given = None, **kwargs: Given
) -> LeaveDays:
    """How many days Frappe HR counts for leave of `leave_type` in [from, to]."""

    days = frappe_hr.leave_days(
        frappe.session.user,
        _required_text(leave_type, "leave_type"),
        _required_text(kwargs.get("from"), "from"),
        _required_text(to, "to"),
        str(half_day_date) if half_day_date else None,
    )
    return {"days": days}


DAYS_OFF_YEARS_AROUND = 5


@frappe.whitelist(methods=["GET"])
@refusals_as_bad_request
def frappe_account_leave_days_off(year: Given = None) -> frappe_hr.DaysOff:
    """Every holiday and weekly off of the signed-in user in `year`, for counting leave days as
    Frappe HR does."""

    text = _required_text(year, "year")
    if not text.isdigit() or abs(int(text) - getdate().year) > DAYS_OFF_YEARS_AROUND:
        frappe.throw(_("Calendar argument {0} is required").format("year"), BadRequest)
    return frappe_hr.days_off(frappe.session.user, int(text))


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def frappe_account_leave_act(name: Given = None, action: Given = None) -> LeaveActed:
    """Approve, cancel or delete the signed-in user's own leave application `name` on their
    connected Frappe site."""

    leave, asked = _required_text(name, "name"), _required_text(action, "action")
    if asked not in ("approve", "cancel", "delete"):
        frappe.throw(_("Calendar argument {0} is required").format("action"), BadRequest)
    act = cast(frappe_hr.LeaveAction, asked)
    frappe_hr.act_on_leave(frappe.session.user, leave, act)
    return {"name": leave, "action": act}


@frappe.whitelist(methods=["POST"])
@refusals_as_bad_request
def frappe_account_leave_apply(
    leave_type: Given = None,
    from_date: Given = None,
    to_date: Given = None,
    half_day_date: Given = None,
    reason: Given = None,
    approver: Given = None,
) -> frappe_hr.LeaveApplied:
    """Apply for leave on the signed-in user's connected Frappe site, Open, for the approver they
    picked or, with none picked, the one HR names for them."""

    return frappe_hr.apply_for_leave(
        frappe.session.user,
        {
            "leave_type": _required_text(leave_type, "leave_type"),
            "from_date": _required_text(from_date, "from_date"),
            "to_date": _required_text(to_date, "to_date"),
            "half_day_date": str(half_day_date) if half_day_date else None,
            "reason": str(reason or ""),
            "approver": str(approver) if approver else None,
        },
    )
