"""What an attendee may change on their copy of an event someone else organises.

Every attendee holds a copy of the organiser's event. The title, the time, the place, the
description, the guests, the repeat rule and the meeting link are the organiser's: an attendee
who changes them on their own copy only makes it disagree with everyone else's, silently. So
only the settings that are theirs stay open to them: which calendar the event sits on, its
reminders, free/busy, visibility and keywords. Their answer has its own write
(`rsvp_calendar_event`), and taking the event off their calendar is a delete.

Who organises is read from the event's organiser address against the account's own participant
identities. The server's `isOrigin` cannot say it: Stalwart sets it on an attendee's copy too.
"""

import json
from collections.abc import Callable
from typing import Any

import frappe
from frappe import _

from suite.calendar.doctype.calendar_event.invitations import acting_as_organizer

GUEST_FIELDS = frozenset(
    {"calendar_ids", "alerts", "use_default_alerts", "free_busy_status", "privacy", "keywords"}
)


def refuse_organiser_changes(account: str, event: dict, changes: dict) -> None:
    """Refuse `changes` to the organiser's part of an event the account was invited to.

    `event` is the event as `get_calendar_events` formats it, and `changes` holds `EventFields`
    values by name. A field that keeps its stored value is no change, so a full write that sends
    the organiser's fields back as they are passes. A field this module does not know is
    treated as the organiser's.
    """

    organizer = event.get("organizer")
    if not invited(account, organizer):
        return

    if any(_changes(field, value, event) for field, value in changes.items()):
        _refuse(organizer)


def refuse_unless_organiser(account: str, organizer: str | None) -> None:
    """Refuse a write only the organiser may make, such as splitting a series in two.

    A split makes a new event that carries someone else's organiser and that no one else has.
    """

    if invited(account, organizer):
        _refuse(organizer)


def only_guest_fields(patch: dict) -> bool:
    """Whether a patch, where every key is a change, sets only an attendee's own settings."""

    return set(patch) <= GUEST_FIELDS


def invited(account: str, organizer: str | None) -> bool:
    """Whether someone other than the account organises an event with this organiser address."""

    return bool(organizer) and not acting_as_organizer(account, organizer)


def _refuse(organizer: str | None) -> None:
    frappe.throw(
        _("Organised by {0}: only they can change this.").format(_address(organizer)),
        frappe.PermissionError,
        title=_("Not your event to change"),
    )


def _changes(field: str, value: Any, event: dict) -> bool:
    if field in GUEST_FIELDS:
        return False
    spoken = SPOKEN.get(field)
    return spoken is None or spoken(value) != spoken(event.get(field))


def _address(value: str | None) -> str:
    return (value or "").lower().removeprefix("mailto:")


def _text(value: str | None) -> str:
    return value or ""


def _rule(value: dict | str | None) -> str:
    rule = json.loads(value) if isinstance(value, str) else value
    return json.dumps({k: v for k, v in (rule or {}).items() if k != "@type" and v}, sort_keys=True)


def _names(items: list[dict] | None) -> list[str]:
    names = ((item.get("name") or item.get("_name") or "").strip() for item in items or [])
    return sorted(filter(None, names))


def _hrefs(items: list[dict] | None) -> list[str]:
    return sorted(filter(None, (item.get("href") for item in items or [])))


def _emails(items: list[dict] | None) -> list[str]:
    return sorted({_address(item.get("email")) for item in items or []} - {""})


SPOKEN: dict[str, Callable[[Any], Any]] = {
    "organizer": _address,
    "status": lambda value: _text(value).lower() or "confirmed",
    "draft": bool,
    "title": _text,
    "start": _text,
    "duration": _text,
    "time_zone": _text,
    "show_without_time": bool,
    "recurrence_rule": _rule,
    "description": _text,
    "locations": _names,
    "links": _hrefs,
    "participants": _emails,
}
