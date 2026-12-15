"""Calendar invites and the changes that matter, as messages in the bell's Notifications panel.

The mail server keeps an event notification whenever someone else changes an event in one of the
reader's calendars: an organiser's invite, update or cancellation, or a guest's reply. Each push for
an account reads the ones created since the last, and this module decides which the reader hears
of, by the rules the phone pushes for invites and changes follow:

- a guest hears of a new invite, a cancellation, a new date or time, a new place or meeting link,
  and being removed; title, description and guest edits stay quiet;
- an organiser hears of every decline and every reply with a note; plain yeses and maybes stay
  quiet.

Times are written in the reader's own time zone. Answering an invite marks its messages read.
"""

from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass
from datetime import UTC, datetime
from typing import Literal
from urllib.parse import quote
from zoneinfo import ZoneInfo

import frappe
from babel.core import Locale, UnknownLocaleError
from babel.dates import format_date, format_time
from frappe import _
from frappe.translate import get_user_lang
from frappe.utils import get_system_timezone

from suite import drive
from suite.utils import enqueue_job, user_context

CHANGED_ENTITIES = frozenset({"Email", "CalendarEvent", "CalendarEventNotification"})
KEPT_FOR = 30 * 24 * 60 * 60

Kind = Literal[
    "invited", "cancelled", "moved", "new_place", "removed", "declined", "accepted", "tentative", "replied"
]

SENTENCES: dict[Kind, Callable[[], str]] = {
    "invited": lambda: _("{0} invited you to {1}"),
    "cancelled": lambda: _("{0} cancelled {1}"),
    "moved": lambda: _("{0} moved {1}"),
    "new_place": lambda: _("{0} changed the place of {1}"),
    "removed": lambda: _("{0} removed you from {1}"),
    "declined": lambda: _("{0} declined {1}"),
    "accepted": lambda: _("{0} accepted {1}"),
    "tentative": lambda: _("{0} might attend {1}"),
    "replied": lambda: _("{0} replied to {1}"),
}
REPLY_KINDS: dict[str, Kind] = {"accepted": "accepted", "tentative": "tentative"}


@dataclass(frozen=True)
class Notice:
    """What the reader hears of one event notification, and the event or occurrence it is about."""

    kind: Kind
    view: Mapping
    recurrence_id: str | None = None
    note: str | None = None


def queue(user: str, account: str, entities: Iterable[str]) -> None:
    """Read the account's new event notifications in the background after a push of `entities`.

    Mail delivers invites, updates and replies, and the mail server pushes no calendar change for
    them, so a mail push reads the notifications too.
    """

    if CHANGED_ENTITIES.isdisjoint(entities):
        return
    with user_context("Administrator"):
        enqueue_job(
            "suite.calendar.notices.add_notices",
            user=user,
            account=account,
            queue="short",
            enqueue_after_commit=True,
        )


def add_notices(user: str, account: str) -> None:
    """Add a panel message for each new event notification the reader should hear of."""

    from suite.calendar.doctype.event_notification.event_notification import NotificationReader

    reader = NotificationReader(user, account)
    notifications = reader.new()
    if not notifications:
        return

    frappe.local.lang = get_user_lang(user)
    addresses = reader.addresses()
    zone = frappe.db.get_value("User", user, "time_zone") or get_system_timezone()
    for notification in notifications:
        key = frappe.cache.make_key(f"calendar_notice|{user}|{account}|{notification['id']}")
        if not frappe.cache.set(key, 1, ex=KEPT_FOR, nx=True):
            continue
        try:
            notice = decide(notification, addresses, lambda n=notification: reader.earlier(n))
            if notice:
                _add(user, account, notification, notice, zone)
        except Exception:
            frappe.cache.delete(key)
            frappe.log_error(
                _("Could not add a Calendar notification"), reference_doctype="User", reference_name=user
            )


def mark_answered(user: str, account: str, event_id: str) -> None:
    """Mark read the user's messages about an event they have just answered."""

    drive.read_messages_about(user, _about(account, event_id))


def decide(notification: Mapping, addresses: set[str], earlier: Callable[[], list[dict]]) -> Notice | None:
    """Answer what the reader, who takes part in events as `addresses`, hears of a notification.

    `earlier` answers the notifications about the same event from before it, newest first; it is
    called only for an organiser's update, to tell what the update changed.
    """

    if notification.get("isDraft"):
        return None
    snapshot = _snapshot(notification)
    if not snapshot:
        return None

    organizer = _address(snapshot.get("organizerCalendarAddress"))
    if organizer in addresses:
        return _reply(notification, snapshot, organizer) if notification.get("type") == "updated" else None

    me = _participant(snapshot, addresses)
    recurrence_id = snapshot.get("recurrenceId")
    match notification.get("type"):
        case "created":
            if me is None or _cancelled(snapshot):
                return None
            return Notice("invited", snapshot, recurrence_id)
        case "destroyed":
            return Notice("cancelled", snapshot, recurrence_id) if me is not None and organizer else None
        case "updated":
            return _change(snapshot, me, addresses, earlier)
    return None


def _reply(notification: Mapping, snapshot: Mapping, organizer: str) -> Notice | None:
    by = _address((notification.get("changedBy") or {}).get("email"))
    guests = [
        participant
        for participant in (snapshot.get("participants") or {}).values()
        if _participant_address(participant) not in ("", organizer)
    ]
    responder = next((guest for guest in guests if _participant_address(guest) == by), None)
    if responder is None:
        responder = next((guest for guest in guests if guest.get("participationStatus")), None)
    if responder is None:
        return None

    status = responder.get("participationStatus")
    note = (notification.get("comment") or responder.get("participationComment") or "").strip() or None
    recurrence_id = snapshot.get("recurrenceId")
    if status == "declined":
        return Notice("declined", snapshot, recurrence_id, note)
    if note:
        return Notice(REPLY_KINDS.get(status or "", "replied"), snapshot, recurrence_id, note)
    return None


def _change(
    snapshot: Mapping, me: Mapping | None, addresses: set[str], earlier: Callable[[], list[dict]]
) -> Notice | None:
    recurrence_id = snapshot.get("recurrenceId")
    previous = _previous(earlier(), recurrence_id)
    before = _occurrence(previous, recurrence_id) if previous and recurrence_id else previous
    if "participants" in snapshot and me is None:
        was_in = before is None or _participant(before, addresses) is not None
        return Notice("removed", snapshot, recurrence_id) if was_in else None
    if _cancelled(snapshot):
        return (
            Notice("cancelled", snapshot, recurrence_id) if before is None or not _cancelled(before) else None
        )
    if previous is None:
        return None
    if recurrence_id:
        return _difference(_occurrence(previous, recurrence_id), snapshot, recurrence_id)
    if notice := _difference(previous, snapshot, None):
        return notice
    overrides = sorted(
        {*(previous.get("recurrenceOverrides") or {}), *(snapshot.get("recurrenceOverrides") or {})}
    )
    for occurrence in overrides:
        before, now = _occurrence(previous, occurrence), _occurrence(snapshot, occurrence)
        if _cancelled(now) and not _cancelled(before):
            return Notice("cancelled", now, occurrence)
        if notice := _difference(before, now, occurrence):
            return notice
    return None


def _difference(before: Mapping, now: Mapping, recurrence_id: str | None) -> Notice | None:
    if _when_key(before) != _when_key(now):
        return Notice("moved", now, recurrence_id)
    if _place_key(before) != _place_key(now):
        return Notice("new_place", now, recurrence_id)
    return None


def _previous(earlier: list[dict], recurrence_id: str | None) -> dict | None:
    """The event as the reader last had it from the organiser: the newest earlier version that
    covers the occurrence, or the whole event for an update to the whole event."""

    for notification in earlier:
        snapshot = _snapshot(notification)
        held = snapshot.get("recurrenceId")
        if snapshot and (held is None or (recurrence_id and held == recurrence_id)):
            return snapshot
    return None


def _occurrence(event: Mapping, recurrence_id: str) -> dict:
    if event.get("recurrenceId") == recurrence_id:
        return dict(event)
    override = (event.get("recurrenceOverrides") or {}).get(recurrence_id) or {}
    return {**event, "start": recurrence_id, "recurrenceOverrides": None, **override}


def _when_key(view: Mapping) -> tuple:
    return (_instant(view), view.get("duration"), bool(view.get("showWithoutTime")))


def _place_key(view: Mapping) -> frozenset[str]:
    places = {(location.get("name") or "").strip() for location in (view.get("locations") or {}).values()}
    links = {(link.get("uri") or "").strip() for link in (view.get("virtualLocations") or {}).values()}
    return frozenset((places | links) - {""})


def _instant(view: Mapping) -> datetime | str | None:
    start = view.get("start")
    zone = view.get("timeZone")
    if not start or not zone or view.get("showWithoutTime"):
        return start
    try:
        return datetime.fromisoformat(start).replace(tzinfo=ZoneInfo(zone)).astimezone(UTC)
    except (ValueError, KeyError):
        return start


def _cancelled(view: Mapping) -> bool:
    return view.get("status") == "cancelled" or bool(view.get("excluded"))


def _snapshot(notification: Mapping) -> dict:
    return notification.get("event") or notification.get("eventPatch") or {}


def _participant(snapshot: Mapping, addresses: set[str]) -> Mapping | None:
    for participant in (snapshot.get("participants") or {}).values():
        if _participant_address(participant) in addresses:
            return participant
    return None


def _participant_address(participant: Mapping) -> str:
    return _address(participant.get("calendarAddress") or participant.get("email"))


def _address(value: str | None) -> str:
    return (value or "").strip().lower().removeprefix("mailto:")


def _add(user: str, account: str, notification: Mapping, notice: Notice, zone: str) -> None:
    event_id = notification["calendarEventId"]
    changed_by = notification.get("changedBy") or {}
    actor_email = _address(changed_by.get("email")) or None
    actor = changed_by.get("name") or _organizer_name(notice.view) or actor_email or _("Someone")
    title = notice.view.get("title") or _("[No title]")
    start = _local_start(notice.view, zone)

    drive.notify_user(
        user,
        SENTENCES[notice.kind](),
        detail=_detail(notice, start),
        node=None,
        names=(actor, title),
        path=_event_path(account, event_id, notice.recurrence_id, start),
        about=_about(account, event_id),
        actor={"name": actor, "email": actor_email},
        app="calendar",
    )


def _detail(notice: Notice, start: datetime | None) -> str | None:
    when = _format_when(start, all_day=bool(notice.view.get("showWithoutTime")))
    match notice.kind:
        case "moved":
            return _("Now {0}").format(when) if when else None
        case "new_place":
            places = sorted(_place_key(notice.view))
            return _("Now at {0}").format(", ".join(places)) if places else _("No place any more")
        case "accepted" | "tentative" | "replied":
            return notice.note
        case "declined":
            return notice.note or when
    return when


def _local_start(view: Mapping, zone: str) -> datetime | None:
    """The start in the reader's zone; an all-day or floating start is the same date everywhere."""

    start = view.get("start")
    if not start:
        return None
    try:
        moment = datetime.fromisoformat(start)
        if view.get("timeZone") and not view.get("showWithoutTime"):
            moment = moment.replace(tzinfo=ZoneInfo(view["timeZone"])).astimezone(ZoneInfo(zone))
    except (ValueError, KeyError):
        return None
    return moment


def _format_when(start: datetime | None, *, all_day: bool) -> str | None:
    if start is None:
        return None
    locale = _locale()
    this_year = start.year == datetime.now(start.tzinfo).year
    day = format_date(start, "EEE d MMM" if this_year else "EEE d MMM y", locale=locale)
    if all_day:
        return day
    return _("{0}, {1}").format(day, format_time(start, "h:mm a", locale=locale))


def _locale() -> Locale:
    try:
        return Locale.parse((frappe.local.lang or "en").replace("-", "_"))
    except (UnknownLocaleError, ValueError):
        return Locale.parse("en")


def _event_path(account: str, event_id: str, recurrence_id: str | None, start: datetime | None) -> str:
    path = f"/calendar/account/{quote(account, safe='')}"
    if start is None:
        return path
    path += f"/day/{start.year}/{start.month}/{start.day}?event={quote(event_id, safe='')}"
    if recurrence_id:
        path += f"&recurrence={quote(recurrence_id, safe='')}"
    return path


def _organizer_name(view: Mapping) -> str | None:
    organizer = _address(view.get("organizerCalendarAddress"))
    for participant in (view.get("participants") or {}).values():
        if _participant_address(participant) == organizer:
            return participant.get("name")
    return None


def _about(account: str, event_id: str) -> str:
    return f"calendar|{account}|{event_id}"
