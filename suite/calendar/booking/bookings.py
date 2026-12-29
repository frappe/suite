"""Making, moving and cancelling a booking (specs/calendar/003-booking-pages.md, "A booking",
"Reschedule and cancel" and "Abuse").

A booker is a guest, so every read and write of the host's calendar runs as the host. The slot
is checked again while the host's row is locked, so two bookings cannot take one slot: the
second waits for the first to commit, then reads its event as busy.

The event is the truth for the time. A booking's link reads it: an event the host moved shows
its new time, and one they deleted or cancelled shows the booking as cancelled.
"""

import re
from collections.abc import Mapping, Sequence
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Literal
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
MAX_EMAIL = 140
MAX_REASON = 1000
MAX_ANSWER = {"Short text": 500, "Long text": 5000, "Phone": 40}
MAX_TITLE = 140
PLACEHOLDER = re.compile(r"\{([^{}]*)\}")
SEPARATORS = ":-|,/\u00b7\u2013\u2014"
ONE_SECOND = timedelta(seconds=1)

Closed = Literal["too_late", "page_off", "host_unavailable"]


class BookingRefused(frappe.ValidationError):
    """Something the booker gave cannot be booked."""

    http_status_code = 400


class BookingSlotTaken(BookingRefused):
    """The slot is no longer free."""

    http_status_code = 409


class BookingClosed(BookingRefused):
    """The booking cannot be changed this way online: it is too close to its start, its page is
    off or gone (it can still be cancelled), or its host can no longer sign in."""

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
    can_move: bool
    can_cancel: bool
    closed: Closed | None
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
    if page.verifies_email:
        codes.check(page.name, booker.email, code)
    frappe.db.rollback()
    _hold(page)
    if page.verifies_email:
        codes.check(page.name, booker.email, code)
    if upcoming(page.name, booker.email, now) >= MAX_UPCOMING:
        frappe.throw(_("This time cannot be booked. Contact the host."), BookingRefused)
    if not _is_free(page, start, now):
        frappe.throw(_("That time was just taken. Pick another."), BookingSlotTaken)

    host = page.hosts[0]
    event_id, room = _make_event(page, host, booker, start)
    try:
        _keep(page, host, booker, made, event_id, room)
        if page.verifies_email:
            codes.spend(page.name, booker.email)
    except Exception:
        _unmake_event(host, event_id)
        raise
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
    booking, page = _changeable(token, now, moving=True)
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
    booking, page = _changeable(token, now, moving=True)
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
    """Cancel the booking and its event, and mail both sides. This works while its page is off
    or gone too, as long as the event is there."""

    now = now or datetime.now(UTC)
    booking, page = _changeable(token, now, moving=False)
    reason = " ".join((reason or "").split())[:MAX_REASON] or None
    _patch_event(booking, {"status": "cancelled"})
    booking.status = "Cancelled"
    booking.cancel_reason = reason
    booking.flags.ignore_links = True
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
    follow_events([booking], booking.booking_page)
    if booking.status == "Cancelled" or _instant(booking.end) <= now:
        frappe.throw(_("This booking can no longer be cancelled."), BookingClosed)
    host_calendar.patch_event(Host(booking.host, booking.calendar), booking.event_id, {"status": "cancelled"})
    booking.status = "Cancelled"
    booking.cancel_reason = " ".join((reason or "").split())[:MAX_REASON] or None
    booking.save(ignore_permissions=True)
    mails.enqueue(booking.name, "host_cancelled")
    return booking


def follow_events(rows: list, page_name: str) -> list:
    """Bring bookings that are still booked in line with their events, and save what changed:
    one whose event the host deleted or cancelled becomes cancelled, and one the host moved
    takes the event's time. A booking without an event, or whose host can no longer sign in, is
    left as stored.

    What is learned is saved even on a read, so the stored times that pick a booking's tab,
    count it against the cap and decide whether the host can still cancel it stay true.
    """

    page = load_named(page_name)
    by_calendar: dict[str | None, list] = {}
    for row in rows:
        if row.status == "Booked" and row.event_id and row.calendar:
            by_calendar.setdefault(row.calendar, []).append(row)
    for calendar, group in by_calendar.items():
        events = host_calendar.read_events(Host(group[0].host, calendar), [row.event_id for row in group])
        if events is None:
            continue
        for row in group:
            changes = _followed(row, events.get(row.event_id), page)
            if changes:
                frappe.db.set_value("Booking", row.name, changes, update_modified=False)
                row.update(changes)
                frappe.local.flags.commit = True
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


def event_title(
    template: str | None, page_title: str, name: str, email: str, answers: Sequence[tuple[str, str]]
) -> str:
    """The booking's title on the host's side: the page's event title with `{page}`, `{name}`,
    `{email}` and `{<question>}` filled in, or "<page title> with <booker's name>" without one.

    A placeholder with no value drops out with the separator that joined it to the rest, so a
    missing answer leaves no stray colon. A title left empty falls back to the default.
    """

    default = _("{0} with {1}").format(page_title, name)
    if not (template or "").strip():
        return default

    values = {_key(question): answer for question, answer in answers}
    values |= {"page": page_title, "name": name, "email": email}
    parts = PLACEHOLDER.split(template)
    for i in range(1, len(parts), 2):
        parts[i] = " ".join((values.get(_key(parts[i])) or "").split())
        if parts[i]:
            continue
        after = parts[i + 1].lstrip()
        if after[:1] and after[0] in SEPARATORS:
            parts[i + 1] = " " + after.lstrip(SEPARATORS + " ")
        else:
            before = parts[i - 1].rstrip(SEPARATORS + " ")
            parts[i - 1] = before + " " if before else ""

    title = re.sub(r"\(\s*\)|\[\s*\]", "", "".join(parts))
    title = " ".join(title.split()).strip(SEPARATORS + " ")
    return title[:MAX_TITLE].rstrip() or default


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


def _changeable(token: str, now: datetime, *, moving: bool) -> tuple:
    """The booking and its page, while the booker may still move it, or cancel it when not
    `moving`."""

    booking, page = _open(token)
    shown = _shown(booking, page, now)
    if shown.cancelled or shown.start <= now:
        raise frappe.DoesNotExistError(_("This booking link no longer works."))
    if not (shown.can_move if moving else shown.can_cancel):
        frappe.throw(
            {
                "too_late": _("It is too late to change this booking online. Contact the host."),
                "page_off": _("This booking can no longer be moved online. You can still cancel it."),
                "host_unavailable": _("The host is not taking changes online. Contact them."),
            }[shown.closed or "too_late"],
            BookingClosed,
        )
    if _instant(booking.start) != shown.start:
        booking.start, booking.end = _stored(shown.start), _stored(shown.end)
    return booking, page


def _shown(booking, page: LoadedPage | None, now: datetime) -> BookingView:
    host = Host(booking.host, booking.calendar)
    host_on = all(
        frappe.db.get_value("User", user, "enabled")
        for user in {booking.host, *(page_host.user for page_host in (page.hosts if page else ()))}
    )
    event = host_calendar.read_event(host, booking.event_id) if host_on else None
    cancelled = booking.status == "Cancelled" or (
        host_on and (event is None or (event.get("status") or "") == "cancelled")
    )
    start, end = _event_times(event, page) if event else (_instant(booking.start), _instant(booking.end))
    person = (page.public_hosts[0] if page else None) or {}
    notice = page.schedule.minimum_notice if page else timedelta(0)
    closed = _closed(page, host_on, now >= start - notice)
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
        can_move=not cancelled and closed is None,
        can_cancel=not cancelled and closed in (None, "page_off"),
        closed=None if cancelled else closed,
        meet_url=_meet_url(event) if event else None,
    )


def _closed(page: LoadedPage | None, host_on: bool, too_late: bool) -> Closed | None:
    """Why the booker cannot move the booking online, if they cannot (§Reschedule and cancel)."""

    if not host_on:
        return "host_unavailable"
    if too_late:
        return "too_late"
    if not page or not frappe.db.get_value("Booking Page", page.name, "enabled"):
        return "page_off"
    return None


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

    title = event_title(page.event_title, page.title, booker.name, booker.email, booker.answers)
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
    return event_id, room


def _keep(page: LoadedPage, host: Host, booker: Booker, made: Made, event_id: str, room: str | None) -> None:
    """Record the booking whose event was just made, and mail both sides."""

    if room:
        frappe.db.set_value(
            "Meet Room", room, "calendar_event", f"{host.calendar.partition('|')[0]}|{event_id}"
        )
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
            "start": _stored(made.start),
            "end": _stored(made.end),
            "time_zone": made.time_zone,
            "event_id": event_id,
            "meet_room": room,
        }
    ).insert(ignore_permissions=True)
    mails.enqueue(booking.name, "booked")


def _unmake_event(host: Host, event_id: str) -> None:
    """Take a booking's event off the host's calendar when the booking could not be kept, so
    nothing holds the slot that the bookings list does not show."""

    try:
        host_calendar.delete_event(host, event_id)
    except Exception:
        frappe.log_error(title="Booking event left on the host's calendar")


def _followed(row, event: dict | None, page: LoadedPage | None) -> dict:
    if event is None or (event.get("status") or "") == "cancelled":
        return {"status": "Cancelled"}
    start, end = _event_times(event, page)
    if (_instant(row.start), _instant(row.end)) == (start, end):
        return {}
    return {"start": _stored(start), "end": _stored(end)}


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
    from suite.calendar.jscalendar import is_conference_link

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
    """One bare address, as the validator cleans it: never a list, a display name, or anything
    longer than a booking keeps."""

    email = _text(value).strip().lower()
    if not email:
        frappe.throw(_("Your email address is needed."), BookingRefused)
    if (
        len(email) > MAX_EMAIL
        or any(c in email for c in ',;<>"')
        or any(c.isspace() or not c.isprintable() for c in email)
    ):
        frappe.throw(_("Type one email address, like name@example.com."), BookingRefused)
    cleaned = validate_email_address(email)
    if not cleaned or cleaned != email:
        frappe.throw(_("Type one email address, like name@example.com."), BookingRefused)
    return cleaned


def _key(label: str) -> str:
    return " ".join(label.split()).casefold()


def _text(value: object) -> str:
    return value if isinstance(value, str) else ""


def _stored(instant: datetime) -> datetime:
    """Bookings keep their times in UTC, without a zone."""

    return instant.astimezone(UTC).replace(tzinfo=None)


def _instant(stored) -> datetime:
    return frappe.utils.get_datetime(stored).replace(tzinfo=UTC)
