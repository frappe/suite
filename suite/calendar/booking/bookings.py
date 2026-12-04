"""Making, moving and cancelling a booking (specs/calendar/003-booking-pages.md, "A booking",
"Reschedule and cancel" and "Abuse").

A booker is a guest, so every read and write of the host's calendar runs as the host. The slot
is checked again while the host's row is locked, so two bookings cannot take one slot: the
second waits for the first to commit, then reads its event as busy.

The event is the truth for the time. A booking's link reads it: an event the host moved shows
its new time, and one they deleted or cancelled shows the booking as cancelled.
"""

from collections.abc import Mapping
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import frappe
import isodate
from frappe import _
from frappe.utils import validate_email_address

from suite.calendar.booking import codes, host_calendar, links, mails
from suite.calendar.booking.pages import LoadedPage, load_named, load_public
from suite.calendar.booking.slots import EVERY_HOST_FREE, Host

MAX_UPCOMING = 2
MAX_NAME = 140
MAX_REASON = 1000
MAX_ANSWER = {"Short text": 500, "Long text": 5000, "Phone": 40}
ONE_SECOND = timedelta(seconds=1)


class BookingRefused(frappe.ValidationError):
    """Something the booker gave cannot be booked."""

    http_status_code = 400


class BookingSlotTaken(BookingRefused):
    """The slot is no longer free."""

    http_status_code = 409


class BookingClosed(BookingRefused):
    """The booking can no longer be changed online: it is too close to its start, or its page or
    host is gone."""

    http_status_code = 409


@dataclass(frozen=True)
class Booker:
    name: str
    email: str
    answers: tuple[tuple[str, str], ...]


@dataclass(frozen=True)
class Made:
    """What the page shows once a time is booked: only what the booker already knows."""

    start: datetime
    end: datetime
    time_zone: str


@dataclass(frozen=True)
class BookingView:
    """A booking as its link shows it to the booker."""

    title: str
    slug: str | None
    host_name: str
    host_image: str | None
    host_email: str | None
    start: datetime
    end: datetime
    time_zone: str
    length_minutes: int
    cancelled: bool
    can_change: bool
    meet_url: str | None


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
    `answers` by question id), and mail both sides.

    A filled `trap`, the field people do not see, drops the booking as if it were made.
    """

    page = load_public(slug)
    zone = _zone(time_zone)
    booker = booker_of(page, fields)
    start = start.astimezone(UTC)
    made = Made(start, start + page.schedule.length, zone.key)
    if trap:
        return made

    now = now or datetime.now(UTC)
    if upcoming(page.name, booker.email, now) >= MAX_UPCOMING:
        frappe.throw(
            _("This email already has {0} upcoming bookings on this page.").format(MAX_UPCOMING),
            BookingRefused,
        )
    if page.verifies_email:
        codes.redeem(page.name, booker.email, code)

    _hold(page)
    if not _is_free(page, start, now):
        frappe.throw(_("That time was just taken. Pick another."), BookingSlotTaken)

    host = page.hosts[0]
    event_id, room = _make_event(page, host, booker, start)
    booking = frappe.get_doc(
        {
            "doctype": "Booking",
            "booking_page": page.name,
            "host": host.user,
            "calendar": host.calendar,
            "status": "Booked",
            "booker_name": booker.name,
            "booker_email": booker.email,
            "answers": frappe.as_json([{"question": q, "answer": a} for q, a in booker.answers]),
            "start": _stored(start),
            "end": _stored(made.end),
            "time_zone": zone.key,
            "event_id": event_id,
            "meet_room": room,
        }
    ).insert(ignore_permissions=True)
    mails.enqueue(booking.name, "booked")
    return made


def send_code(slug: str, email: str) -> None:
    """Mail a 6-digit code to `email` for a page that verifies the booker's email."""

    page = load_public(slug)
    email = _email(email)
    if not page.verifies_email:
        frappe.throw(_("This page does not ask for a code."), BookingRefused)
    mails.enqueue_code(page.name, email, codes.issue(page.name, email))


def view(token: str, now: datetime | None = None) -> BookingView:
    """The booking a link leads to. Raises `frappe.DoesNotExistError` once the link no longer
    works: the booking has started or is cancelled, or the link is not one."""

    booking, page = _open(token)
    shown = _shown(booking, page, now or datetime.now(UTC))
    if shown.cancelled or shown.start <= (now or datetime.now(UTC)):
        raise frappe.DoesNotExistError(_("This booking link no longer works."))
    return shown


def free_times(
    token: str, start: datetime, end: datetime, now: datetime | None = None
) -> tuple[list[datetime], datetime]:
    """The page's free slots for moving the booking, and the instant past which it offers none;
    the booking's own time does not count as busy."""

    from suite.calendar.booking import free_slots, slots

    now = now or datetime.now(UTC)
    booking, page = _changeable(token, now)
    return free_slots(
        list(page.hosts),
        EVERY_HOST_FREE,
        start,
        end,
        schedule=page.schedule,
        now=now,
        ignoring=booking.event_id,
    ), slots.horizon(page.schedule, now)


def move(token: str, start: datetime, now: datetime | None = None) -> BookingView:
    """Move the booking to `start`, moving the same event, and mail both sides."""

    now = now or datetime.now(UTC)
    booking, page = _changeable(token, now)
    start = start.astimezone(UTC)
    _hold(page)
    if not _is_free(page, start, now, ignoring=booking.event_id):
        frappe.throw(_("That time was just taken. Pick another."), BookingSlotTaken)

    previous = _instant(booking.start)
    local = start.astimezone(page.schedule.zone)
    _patch_event(booking, {"start": local.strftime("%Y-%m-%dT%H:%M:%S"), "timeZone": page.schedule.zone.key})
    booking.start = _stored(start)
    booking.end = _stored(start + page.schedule.length)
    booking.save(ignore_permissions=True)
    mails.enqueue(booking.name, "moved", previous_start=previous.isoformat())
    return _shown(booking, page, now)


def cancel(token: str, reason: str | None = None, now: datetime | None = None) -> BookingView:
    """Cancel the booking and its event, and mail both sides."""

    now = now or datetime.now(UTC)
    booking, page = _changeable(token, now)
    reason = " ".join((reason or "").split())[:MAX_REASON] or None
    _patch_event(booking, {"status": "cancelled"})
    booking.status = "Cancelled"
    booking.cancel_reason = reason
    booking.save(ignore_permissions=True)
    mails.enqueue(booking.name, "cancelled")
    return _shown(booking, page, now)


def cancel_as_host(user: str, name: str, reason: str | None = None, now: datetime | None = None):
    """Cancel an upcoming booking of the host's own, and its event, and mail the booker. The
    reason is the host's own words, so it goes in that mail."""

    now = now or datetime.now(UTC)
    booking = frappe.get_doc("Booking", name) if frappe.db.exists("Booking", name) else None
    if booking is None or booking.host != user:
        raise frappe.DoesNotExistError(_("That booking does not exist."))
    if booking.status == "Cancelled" or _instant(booking.end) <= now:
        frappe.throw(_("This booking can no longer be cancelled."), BookingClosed)
    host_calendar.patch_event(Host(booking.host, booking.calendar), booking.event_id, {"status": "cancelled"})
    booking.status = "Cancelled"
    booking.cancel_reason = " ".join((reason or "").split())[:MAX_REASON] or None
    booking.save(ignore_permissions=True)
    mails.enqueue(booking.name, "host_cancelled")
    return booking


def follow_events(rows: list, page_name: str) -> list:
    """Bring bookings that are still booked in line with their events: one whose event the host
    deleted or cancelled reads as cancelled, and one the host moved takes the event's time. A
    booking without an event is left as stored."""

    page = load_named(page_name)
    by_calendar: dict[str | None, list] = {}
    for row in rows:
        if row.status == "Booked" and row.event_id:
            by_calendar.setdefault(row.calendar, []).append(row)
    for calendar, group in by_calendar.items():
        events = host_calendar.read_events(Host(group[0].host, calendar), [row.event_id for row in group])
        if events is None:
            continue
        for row in group:
            event = events.get(row.event_id)
            if event is None or (event.get("status") or "") == "cancelled":
                row.status = "Cancelled"
            else:
                start, end = _event_times(event, page)
                row.start, row.end = _stored(start), _stored(end)
    return rows


def booker_of(page: LoadedPage, fields: Mapping[str, object]) -> Booker:
    name = " ".join(_text(fields.get("name")).split())
    if not name:
        frappe.throw(_("Your name is needed."), BookingRefused)
    if len(name) > MAX_NAME:
        frappe.throw(_("Your name is at most {0} characters.").format(MAX_NAME), BookingRefused)

    given = fields.get("answers") or {}
    if not isinstance(given, Mapping):
        frappe.throw(_("Answers are text by question."), BookingRefused)
    answers = []
    for question in page.questions:
        answer = _text(given.get(question.id)).strip()
        if question.kind == "Phone":
            answer = " ".join(answer.split())
        if question.required and not answer:
            frappe.throw(_("An answer is needed: {0}").format(question.label), BookingRefused)
        if len(answer) > MAX_ANSWER[question.kind]:
            frappe.throw(
                _("An answer is at most {0} characters: {1}").format(
                    MAX_ANSWER[question.kind], question.label
                ),
                BookingRefused,
            )
        if answer:
            answers.append((question.label, answer))

    return Booker(name, _email(fields.get("email")), tuple(answers))


def upcoming(page: str, email: str, now: datetime) -> int:
    """The email's bookings on the page that are still on. One the booker cancelled, or whose
    event the host deleted or cancelled, does not count."""

    rows = frappe.get_all(
        "Booking",
        filters={
            "booking_page": page,
            "booker_email": email,
            "status": "Booked",
            "start": (">", _stored(now)),
        },
        fields=["name", "status", "host", "calendar", "event_id", "start", "end"],
    )
    return sum(row.status == "Booked" for row in follow_events(rows, page))


def notes(booker: Booker) -> str:
    """What the event's notes say: who booked and their answers, for the host (§A booking)."""

    lines = [_("Name: {0}").format(booker.name), _("Email: {0}").format(booker.email)]
    for question, answer in booker.answers:
        lines += ["", question, answer]
    return "\n".join(lines)


def _open(token: str) -> tuple:
    name = links.booking_of(token)
    if not name or not frappe.db.exists("Booking", name):
        raise frappe.DoesNotExistError(_("This booking link no longer works."))
    booking = frappe.get_doc("Booking", name)
    return booking, load_named(booking.booking_page)


def _changeable(token: str, now: datetime) -> tuple:
    """The booking and its page, while the booker may still move or cancel it."""

    booking, page = _open(token)
    shown = _shown(booking, page, now)
    if shown.cancelled or shown.start <= now:
        raise frappe.DoesNotExistError(_("This booking link no longer works."))
    if not shown.can_change:
        frappe.throw(_("It is too late to change this booking online. Contact the host."), BookingClosed)
    if _instant(booking.start) != shown.start:
        booking.start, booking.end = _stored(shown.start), _stored(shown.end)
    return booking, page


def _shown(booking, page: LoadedPage | None, now: datetime) -> BookingView:
    host = Host(booking.host, booking.calendar)
    event = host_calendar.read_event(host, booking.event_id)
    cancelled = booking.status == "Cancelled" or event is None or (event.get("status") or "") == "cancelled"
    start, end = _event_times(event, page) if event else (_instant(booking.start), _instant(booking.end))
    person = (page.public_hosts[0] if page else None) or {}
    notice = page.schedule.minimum_notice if page else timedelta(0)
    return BookingView(
        title=page.title if page else _("Booking"),
        slug=page.slug if page else None,
        host_name=person.get("full_name") or booking.host,
        host_image=person.get("user_image"),
        host_email=host_calendar.organizer(host) if event else None,
        start=start,
        end=end,
        time_zone=booking.time_zone or "UTC",
        length_minutes=int((end - start).total_seconds() // 60),
        cancelled=cancelled,
        can_change=bool(page and not cancelled and now < start - notice and _bookable(page)),
        meet_url=_meet_url(event) if event else None,
    )


def _bookable(page: LoadedPage) -> bool:
    return bool(frappe.db.get_value("Booking Page", page.name, "enabled")) and all(
        frappe.db.get_value("User", host.user, "enabled") for host in page.hosts
    )


def _hold(page: LoadedPage) -> None:
    """Lock the hosts' rows until the request ends, so no other booking of theirs is made
    meanwhile (§A booking)."""

    for host in sorted(page.hosts, key=lambda host: host.user):
        frappe.db.get_value("User", host.user, "name", for_update=True)


def _is_free(page: LoadedPage, start: datetime, now: datetime, ignoring: str | None = None) -> bool:
    from suite.calendar.booking import free_slots

    found = free_slots(
        list(page.hosts),
        EVERY_HOST_FREE,
        start,
        start + ONE_SECOND,
        schedule=page.schedule,
        now=now,
        ignoring=ignoring,
    )
    return start in found


def _make_event(page: LoadedPage, host: Host, booker: Booker, start: datetime) -> tuple[str, str | None]:
    """The event on the host's calendar, with its Meet room: the event's id and the room made for
    it, if one was (§A booking, §Where)."""

    from suite import meet
    from suite.calendar.booking.busy import acting_as

    title = _("{0} with {1}").format(page.title, booker.name)
    organizer = host_calendar.organizer(host)
    if not organizer:
        frappe.throw(_("This page cannot take bookings now."), BookingRefused)
    host_name = (page.public_hosts[0] or {}).get("full_name") if page.public_hosts else None

    room = None
    if page.meet == "New room":
        with acting_as(host.user):
            room = meet.create_room(title=title)
    url = meet.room_url(room or page.meet_room) if (room or page.meet_room) else None

    event_id = host_calendar.make_event(
        host,
        organizer=organizer,
        title=title,
        start=start.astimezone(page.schedule.zone).strftime("%Y-%m-%dT%H:%M:%S"),
        duration=isodate.duration_isoformat(page.schedule.length),
        time_zone=page.schedule.zone.key,
        free_busy_status="Busy",
        description=notes(booker),
        links=[{"href": url, "content_type": "text/html"}] if url else None,
        participants=[
            {"email": organizer, "name": host_name or organizer, "participation_status": "accepted"},
            {
                "email": booker.email,
                "name": booker.name,
                "participation_status": "accepted",
                "expect_reply": True,
            },
        ],
    )
    if room:
        frappe.db.set_value(
            "Meet Room", room, "calendar_event", f"{host.calendar.partition('|')[0]}|{event_id}"
        )
    return event_id, room


def _patch_event(booking, changes: dict) -> None:
    if not host_calendar.patch_event(Host(booking.host, booking.calendar), booking.event_id, changes):
        frappe.throw(_("This booking's event is gone. Contact the host."), BookingClosed)


def _event_times(event: dict, page: LoadedPage | None) -> tuple[datetime, datetime]:
    zone = page.schedule.zone if page else ZoneInfo("UTC")
    start = datetime.fromisoformat(event["start"]).replace(tzinfo=_zone_or(event.get("timeZone"), zone))
    duration = isodate.parse_duration(event.get("duration") or "PT0S")
    start = start.astimezone(UTC)
    return start, start + duration


def _meet_url(event: dict) -> str | None:
    from suite.calendar.doctype.calendar_exchange.calendar_exchange import is_conference_link

    return next(
        (
            link.get("href")
            for link in (event.get("links") or {}).values()
            if is_conference_link(link.get("href") or "")
        ),
        None,
    )


def _zone(name: object) -> ZoneInfo:
    try:
        return ZoneInfo(_text(name))
    except (ZoneInfoNotFoundError, ValueError):
        frappe.throw(_("{0} is not a time zone.").format(_text(name)), BookingRefused)


def _zone_or(name: str | None, fallback: ZoneInfo) -> ZoneInfo:
    try:
        return ZoneInfo(name) if name else fallback
    except (ZoneInfoNotFoundError, ValueError):
        return fallback


def _email(value: object) -> str:
    email = _text(value).strip().lower()
    if not email or not validate_email_address(email):
        frappe.throw(_("Your email address is needed."), BookingRefused)
    return email


def _text(value: object) -> str:
    return value if isinstance(value, str) else ""


def _stored(instant: datetime) -> datetime:
    """Bookings keep their times in UTC, without a zone."""

    return instant.astimezone(UTC).replace(tzinfo=None)


def _instant(stored) -> datetime:
    return frappe.utils.get_datetime(stored).replace(tzinfo=UTC)
