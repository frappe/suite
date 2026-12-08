"""A booking's event on its host's calendar: the mail-server boundary of a booking.

Each call runs as the host, since a booker is a guest who holds no mail account, and puts the
request's own session back however it ends.
"""

import frappe
from frappe import _

from suite.calendar.booking.busy import acting_as
from suite.calendar.booking.slots import Host


def organizer(host: Host) -> str | None:
    """The address the host's bookings and their emails come from."""

    from suite import mail

    with acting_as(host.user):
        return mail.default_identity(_account(host))


def make_event(host: Host, **fields) -> str:
    """Put an event on the host's calendar, without the mail server mailing anyone, and return
    its id. `fields` are `add_calendar_event`'s."""

    from suite.calendar.doctype.calendar_event.calendar_event import add_calendar_event

    _account_name, _sep, calendar_id = host.calendar.partition("|")
    with acting_as(host.user):
        return add_calendar_event(
            account=_account(host), calendar_ids=[calendar_id], send_scheduling_messages=False, **fields
        )


def read_event(host: Host, event_id: str) -> dict | None:
    """The event as JSCalendar, or None once it is gone or the host can no longer sign in."""

    from suite import mail
    from suite.calendar import jmap_events

    if not event_id or not frappe.db.get_value("User", host.user, "enabled"):
        return None
    with acting_as(host.user):
        events = jmap_events.get_events(mail.account_client(_account(host)), [event_id])
    return events[0] if events else None


def read_events(host: Host, event_ids: list[str]) -> dict[str, dict] | None:
    """The events still there, by id. None when the host can no longer sign in, so nothing is
    known about them."""

    from suite import mail
    from suite.calendar import jmap_events

    if not frappe.db.get_value("User", host.user, "enabled"):
        return None
    with acting_as(host.user):
        events = jmap_events.get_events(mail.account_client(_account(host)), event_ids)
    return {event["id"]: event for event in events}


def patch_event(host: Host, event_id: str, changes: dict) -> bool:
    """Change the event's properties in `changes`, raising its sequence so a booker's calendar
    takes the change over what it has. False when the event is gone."""

    from suite import mail
    from suite.calendar import jmap_events
    from suite.utils.dt import utcnow

    with acting_as(host.user):
        client = mail.account_client(_account(host))
        events = jmap_events.get_events(client, [event_id]) if event_id else []
        if not events:
            return False
        sequence = int(events[0].get("sequence") or 0) + 1
        with client.batch() as batch:
            handle = batch.calendars.calendar_event.set(
                update={event_id: {**changes, "sequence": sequence, "updated": utcnow()}},
                sendSchedulingMessages=False,
            )
    if handle.result.not_updated:
        frappe.throw(_(mail.set_error_message(next(iter(handle.result.not_updated.values())))))
    return True


def delete_event(host: Host, event_id: str) -> None:
    """Take the event off the host's calendar, without the mail server mailing anyone."""

    from suite import mail
    from suite.calendar import jmap_events

    with acting_as(host.user):
        result = jmap_events.delete_events(mail.account_client(_account(host)), [event_id])
    if result.not_destroyed:
        frappe.throw(_(mail.set_error_message(next(iter(result.not_destroyed.values())))))


def _account(host: Host) -> str:
    return host.calendar.partition("|")[0]
