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

    from suite.mail.jmap import get_default_participant_identity

    with acting_as(host.user):
        return get_default_participant_identity(_account(host))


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

    from suite.calendar import jmap_events
    from suite.mail.jmap import get_account_client

    if not event_id or not frappe.db.get_value("User", host.user, "enabled"):
        return None
    with acting_as(host.user):
        events = jmap_events.get_events(get_account_client(_account(host)), [event_id])
    return events[0] if events else None


def patch_event(host: Host, event_id: str, changes: dict) -> bool:
    """Change the event's properties in `changes`, raising its sequence so a booker's calendar
    takes the change over what it has. False when the event is gone."""

    from suite.calendar import jmap_events
    from suite.mail.jmap import format_set_error, get_account_client
    from suite.utils.dt import utcnow

    with acting_as(host.user):
        client = get_account_client(_account(host))
        events = jmap_events.get_events(client, [event_id])
        if not events:
            return False
        sequence = int(events[0].get("sequence") or 0) + 1
        with client.batch() as batch:
            handle = batch.calendars.calendar_event.set(
                update={event_id: {**changes, "sequence": sequence, "updated": utcnow()}},
                sendSchedulingMessages=False,
            )
    if handle.result.not_updated:
        frappe.throw(_(format_set_error(next(iter(handle.result.not_updated.values())))))
    return True


def _account(host: Host) -> str:
    return host.calendar.partition("|")[0]
