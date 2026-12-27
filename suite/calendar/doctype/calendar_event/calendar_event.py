# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt


import json
from datetime import datetime
from typing import Literal
from urllib.parse import quote
from uuid import uuid7
from zoneinfo import ZoneInfo

import frappe
from frappe import _
from frappe.model.document import Document
from frappe.utils import cint, get_system_timezone
from jmap import MethodError

from suite.calendar import jmap_events
from suite.calendar.doctype.calendar.calendar import validate_calendar_name_format
from suite.calendar.doctype.calendar_event.fields import EventFields
from suite.calendar.doctype.calendar_event.guest_copy import (
    only_guest_fields,
    refuse_organiser_changes,
    refuse_unless_organiser,
)
from suite.calendar.doctype.calendar_event.invitations import (
    acting_as_organizer,
    custom_event_invites_enabled,
    mail_attendees,
)
from suite.calendar.doctype.calendar_event.mailing_lists import expand_mailing_list_participants
from suite.mail.doctype.user_account.user_account import get_account_users, get_user_for_jmap_account
from suite.mail.jmap import (
    SetResult,
    SuiteJMAPClient,
    account_view,
    format_method_error,
    format_set_error,
    get_account_client,
    get_cached_calendars,
    get_jmap_client,
    get_set_error_message,
)
from suite.mail.utils import log_mail_error
from suite.mail.utils.dt import normalize_utc_z
from suite.mail.utils.logger import ReadLogger, get_push_logger
from suite.suite_core.push import notify
from suite.utils import enqueue_job, parse_filters, user_context
from suite.utils.dt import utcnow
from suite.utils.rate_limiter import dynamic_rate_limit
from suite.utils.validation import JSONList, parse


class CalendarEvent(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        from suite.calendar.doctype.event_alert.event_alert import EventAlert
        from suite.calendar.doctype.event_calendar.event_calendar import EventCalendar
        from suite.calendar.doctype.event_link.event_link import EventLink
        from suite.calendar.doctype.event_location.event_location import EventLocation
        from suite.calendar.doctype.event_participant.event_participant import EventParticipant

        account: DF.Link
        after: DF.Datetime | None
        alerts: DF.Table[EventAlert]
        before: DF.Datetime | None
        calendars: DF.Table[EventCalendar]
        created_utc: DF.Data | None
        description: DF.SmallText | None
        draft: DF.Check
        duration: DF.Data | None
        free_busy_status: DF.Literal["", "Busy", "Free"]
        hide_attendees: DF.Check
        id: DF.Data | None
        links: DF.Table[EventLink]
        locations: DF.Table[EventLocation]
        may_invite_others: DF.Check
        may_invite_self: DF.Check
        organizer: DF.Data | None
        origin: DF.Check
        participants: DF.Table[EventParticipant]
        privacy: DF.Literal["", "Public", "Private"]
        recurrence_id: DF.Data | None
        recurrence_id_time_zone: DF.Autocomplete | None
        recurrence_rule: DF.JSON | None
        send_scheduling_messages: DF.Check
        sequence: DF.Int
        show_without_time: DF.Check
        start: DF.Data | None
        status: DF.Literal["Tentative", "Confirmed", "Cancelled"]
        time_zone: DF.Autocomplete | None
        title: DF.Data | None
        uid: DF.Data | None
        updated_utc: DF.Data | None
        use_default_alerts: DF.Check
    # end: auto-generated types

    @property
    def calendar_ids(self) -> list[str]:
        """Returns a list of calendar IDs associated with the event."""

        calendar_ids = []
        for calendar in self.calendars:
            calendar_id = calendar.get("calendar_id")
            if not calendar_id:
                frappe.throw(_("Row #{0}: Calendar ID is required.").format(calendar.idx))
            calendar_ids.append(calendar_id)

        return calendar_ids

    @property
    def formatted_recurrence_rule(self) -> dict | None:
        """Returns the formatted recurrence rule for the event."""

        if self.recurrence_rule:
            return json.loads(self.recurrence_rule)

    @property
    def formatted_locations(self) -> list[dict] | None:
        """Returns the formatted locations for the event."""

        if self.locations:
            return [{"uid": l.uid, "name": l._name} for l in self.locations]

    @property
    def formatted_links(self) -> list[dict] | None:
        """Returns the formatted links for the event."""

        if self.links:
            return [{"uid": l.uid, "href": l.href, "content_type": l.content_type} for l in self.links]

    @property
    def formatted_alerts(self) -> list[dict] | None:
        """Returns the formatted alerts for the event."""

        if self.alerts and not self.use_default_alerts:
            return [
                {
                    "uid": a.uid,
                    "action": a.action,
                    "type": a.type,
                    "relative_to": a.relative_to,
                    "offset": a.offset,
                    "when": a.when,
                }
                for a in self.alerts
            ]

    @property
    def formatted_participants(self) -> list[dict] | None:
        """Returns the formatted participants for the event."""

        if self.participants:
            return [
                {
                    "uid": p.uid,
                    "name": p._name,
                    "email": p.email,
                    "kind": p.kind,
                    "roles": json.loads(p.roles),
                    "schedule_id": p.schedule_id,
                    "send_to": json.loads(p.send_to),
                    "participation_status": p.participation_status,
                    "expect_reply": bool(p.expect_reply),
                    "description": p.description,
                    "comment": p.comment,
                    "schedule_agent": p.schedule_agent,
                    "member_of": json.loads(p.member_of),
                }
                for p in self.participants
            ]

    def db_insert(self, *args, **kwargs) -> None:
        self.id = add_calendar_event(
            account=self.account,
            organizer=self.organizer,
            calendar_ids=self.calendar_ids,
            status=self.status,
            draft=bool(self.draft),
            title=self.title,
            start=self.start,
            duration=self.duration,
            time_zone=self.time_zone,
            recurrence_rule=self.formatted_recurrence_rule,
            show_without_time=bool(self.show_without_time),
            privacy=self.privacy,
            free_busy_status=self.free_busy_status,
            description=self.description,
            locations=self.formatted_locations,
            links=self.formatted_links,
            participants=self.formatted_participants,
            alerts=self.formatted_alerts,
            use_default_alerts=bool(self.use_default_alerts),
            send_scheduling_messages=bool(self.send_scheduling_messages),
        )
        self.name = f"{self.account}|{self.id}"
        self.reload()

    def load_from_db(self) -> CalendarEvent:
        account, id = parse_calendar_event_name(self.name)
        if events := get_calendar_events(account, [id]):
            return super(Document, self).__init__(events[0])

        frappe.throw(
            _("Calendar Event with ID {0} not found in account {1}.").format(
                frappe.bold(id), frappe.bold(account)
            ),
            title=_("Calendar Event Not Found"),
        )

    def db_update(self) -> None:
        account, id = parse_calendar_event_name(self.name)
        update_calendar_event(
            account=account,
            id=id,
            uid=self.uid,
            organizer=self.organizer,
            calendar_ids=self.calendar_ids,
            status=self.status,
            draft=bool(self.draft),
            title=self.title,
            start=self.start,
            duration=self.duration,
            time_zone=self.time_zone,
            recurrence_rule=self.formatted_recurrence_rule,
            show_without_time=bool(self.show_without_time),
            privacy=self.privacy,
            free_busy_status=self.free_busy_status,
            description=self.description,
            locations=self.formatted_locations,
            links=self.formatted_links,
            participants=self.formatted_participants,
            alerts=self.formatted_alerts,
            use_default_alerts=bool(self.use_default_alerts),
            send_scheduling_messages=bool(self.send_scheduling_messages),
        )
        self.reload()

    def delete(self) -> None:
        account, id = parse_calendar_event_name(self.name)
        if self.get("recurrence_id") and self.get("uid"):
            master_id = jmap_events.get_base_event_ids(get_account_client(account), [id]).get(id, id)
            delete_calendar_event_instance(account, master_id, self.recurrence_id)
        else:
            delete_calendar_events(account, [id])

    @staticmethod
    def get_list(filters=None, page_length=20, **kwargs) -> list:
        filters = parse_filters(filters)

        title = filters.get("title")
        calendar = filters.get("calendar")
        account = filters.get("account")

        if not account:
            frappe.msgprint(_("Please select an account to view calendar events."), alert=True)
            return []

        after = normalize_utc_z(filters.get("after"))
        before = normalize_utc_z(filters.get("before"))

        filter = {}
        if title:
            filter["title"] = title
        if calendar:
            validate_calendar_name_format(calendar)
            filter["inCalendar"] = calendar.split("|")[1]
        if after:
            filter["after"] = after
        if before:
            filter["before"] = before
        limit = cint(kwargs.get("start")) + page_length
        events, total = fetch_calendar_events(account, filter, limit=limit)
        frappe.cache.set_value(_get_total_cache_key(account), total, expires_in_sec=600)

        if not events:
            frappe.msgprint(_("No calendar events found."), alert=True)

        return events

    @staticmethod
    def get_count(filters=None, **kwargs) -> int:
        filters = parse_filters(filters)
        account = filters.get("account")

        if account:
            if get_user_for_jmap_account(account, raise_exception=False):
                return cint(frappe.cache.get_value(_get_total_cache_key(account)))

        return 0

    @staticmethod
    def get_stats(**kwargs) -> dict:
        return {}

    def validate(self) -> None:
        self.validate_draft()
        self.validate_calendars()
        self.validate_send_scheduling_messages()

    def validate_draft(self) -> None:
        """Validates that an existing event cannot be marked as draft."""

        if not self.is_new() and self.draft:
            if self.has_value_changed("draft"):
                frappe.throw(_("Cannot mark an existing event as draft."))

        if not self.draft:
            if not self.start:
                frappe.throw(_("Start time is required for non-draft events."))
            if not self.duration:
                frappe.throw(_("Duration is required for non-draft events."))

    def validate_calendars(self) -> None:
        """Validates that at least one calendar is associated with the event."""

        for c in self.calendars or []:
            validate_calendar_name_format(c.calendar)
            c.calendar_id = c.calendar.split("|")[1]

    def validate_send_scheduling_messages(self) -> None:
        """Disables sending scheduling messages for draft events."""

        if self.draft:
            self.send_scheduling_messages = 0


def _get_total_cache_key(account: str) -> str:
    """Returns a cache key for total calendar events count for the given account."""

    return f"{account}:calendar_events:total"


def parse_calendar_event_name(name: str) -> tuple[str, str]:
    """Splits a Calendar Event name `account|id` into its bare `account` and `id`."""

    account, id = name.split("|")
    return account, id


@frappe.whitelist(methods=["POST"])
def bulk_delete(names: JSONList[str]) -> None:
    """Deletes calendar events for the given list of names."""

    accounts_map = {}
    for name in names:
        account, id = parse_calendar_event_name(name)
        accounts_map.setdefault(account, []).append(id)

    for account, ids in accounts_map.items():
        delete_calendar_events(account, ids)

    frappe.msgprint(_("Calendar Events deleted successfully."), alert=True)


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def add_calendar_event(
    account: str,
    organizer: str | None = None,
    calendar_ids: list[str] | None = None,
    status: Literal["Tentative", "Confirmed", "Cancelled"] = "Confirmed",
    draft: bool = False,
    title: str | None = None,
    start: str | None = None,
    duration: str | None = None,
    time_zone: str | None = None,
    recurrence_rule: dict | None = None,
    show_without_time: bool = False,
    privacy: str | None = None,
    free_busy_status: str | None = None,
    description: str | None = None,
    locations: list[dict] | None = None,
    links: list[dict] | None = None,
    participants: list[dict] | None = None,
    alerts: list[dict] | None = None,
    use_default_alerts: bool = False,
    keywords: list[str] | None = None,
    send_scheduling_messages: bool = False,
) -> str:
    """Adds a calendar event for the given account and returns the event ID."""

    uid = uuid7().hex
    creation_id = str(uuid7())
    fields = parse(
        EventFields,
        {
            "organizer": organizer,
            "calendar_ids": calendar_ids,
            "status": status,
            "draft": draft,
            "title": title,
            "start": start,
            "duration": duration,
            "time_zone": time_zone,
            "recurrence_rule": recurrence_rule,
            "show_without_time": show_without_time,
            "privacy": privacy,
            "free_busy_status": free_busy_status,
            "description": description,
            "locations": locations,
            "links": links,
            "participants": expand_mailing_list_participants(participants),
            "alerts": alerts,
            "use_default_alerts": use_default_alerts,
            "keywords": keywords,
        },
    )
    event = {"creation_id": creation_id, "uid": uid, **fields.for_service()}

    use_custom_invites = (
        send_scheduling_messages
        and custom_event_invites_enabled()
        and acting_as_organizer(account, organizer)
    )

    client = get_account_client(account)
    title = _("Calendar Event Creation Error")
    try:
        response = jmap_events.create_events(
            client, account, [event], send_scheduling_messages and not use_custom_invites
        )
    except MethodError as e:
        frappe.throw(_(format_method_error(e)), title=title)

    if created := response.created.get(creation_id):
        event_id = str(created.id)
        if use_custom_invites:
            _enqueue_event_notification(account, "invite", event_id=event_id)
        return event_id

    frappe.throw(_(format_set_error(response.not_created.get(creation_id))), title=title)


@frappe.whitelist()
def fetch_calendar_events(
    account: str,
    filter: dict | None = None,
    position: int = 0,
    limit: int = 50,
    sort: list[dict] | None = None,
    time_zone: str | None = None,
    expand_recurrences: bool = False,
) -> list:
    """Returns a list of calendar events for the given account based on the provided filters."""

    client = get_account_client(account)
    try:
        data = jmap_events.query_events(client, filter, position, limit, sort, time_zone, expand_recurrences)
        calendar_events = get_calendar_events(account, data.get("ids", []))
    except MethodError as e:
        frappe.throw(_(format_method_error(e)), title=_("Calendar Events Fetch Error"))

    return calendar_events[:limit], data.get("total", 0)


@frappe.whitelist()
def get_calendar_events(account: str, ids: list[str]) -> list[dict]:
    """Returns a list of calendar events for the specified account and IDs.

    An event this cannot format, such as one another client stored without a uid, is logged and
    left out, so the rest still load."""

    client = get_account_client(account)
    calendar_map = {c["id"]: c for c in get_cached_calendars(account)}

    events = {}
    for event in jmap_events.get_events(client, ids):
        try:
            event = format_calendar_event(account, calendar_map, event)
        except (KeyError, TypeError, AttributeError, ValueError):
            ReadLogger({"account": account}).exception("calendar-event-unreadable", event_id=event.get("id"))
            continue
        events[event["id"]] = event

    return [events[id] for id in ids if id in events]


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def update_calendar_event(
    account: str,
    id: str,
    uid: str | None = None,
    organizer: str | None = None,
    calendar_ids: list[str] | None = None,
    status: Literal["Tentative", "Confirmed", "Cancelled"] = "Confirmed",
    draft: bool = False,
    title: str | None = None,
    start: str | None = None,
    duration: str | None = None,
    time_zone: str | None = None,
    recurrence_rule: dict | None = None,
    show_without_time: bool = False,
    privacy: str | None = None,
    free_busy_status: str | None = None,
    description: str | None = None,
    locations: list[dict] | None = None,
    links: list[dict] | None = None,
    participants: list[dict] | None = None,
    alerts: list[dict] | None = None,
    use_default_alerts: bool = False,
    keywords: list[str] | None = None,
    send_scheduling_messages: bool = False,
) -> None:
    """Updates a calendar event for the given account and event ID.

    On an event the account was invited to, only the attendee's own settings may change; see
    `guest_copy`.
    """

    fields = parse(
        EventFields,
        {
            "organizer": organizer,
            "calendar_ids": calendar_ids,
            "status": status,
            "draft": draft,
            "title": title,
            "start": start,
            "duration": duration,
            "time_zone": time_zone,
            "recurrence_rule": recurrence_rule,
            "show_without_time": show_without_time,
            "privacy": privacy,
            "free_busy_status": free_busy_status,
            "description": description,
            "locations": locations,
            "links": links,
            "participants": expand_mailing_list_participants(participants),
            "alerts": alerts,
            "use_default_alerts": use_default_alerts,
            "keywords": keywords,
        },
    )
    stored = get_calendar_events(account, [id])
    if stored:
        refuse_organiser_changes(account, stored[0], fields.model_dump())
    write_calendar_event(account, id, uid, fields, send_scheduling_messages)


def write_calendar_event(
    account: str, id: str, uid: str | None, fields: EventFields, send_scheduling_messages: bool = False
) -> None:
    """Writes `fields` over the whole event, whoever organises it.

    Callers that take a request check `guest_copy` first; ending an attendee's copy of a series
    early is the one write that changes the organiser's part on purpose.
    """

    event = {"id": id, "uid": uid, **fields.for_service()}

    use_custom_invites = (
        send_scheduling_messages
        and custom_event_invites_enabled()
        and acting_as_organizer(account, fields.organizer)
    )

    previous_attendees = None
    if use_custom_invites:
        previous_attendees, event["sequence"] = _previous_invite_state(account, id)

    client = get_account_client(account)
    stored = (jmap_events.get_events(client, [id]) or [{}])[0]
    title = _("Calendar Event Update Error")
    try:
        response = jmap_events.update_events(
            client, account, [event], send_scheduling_messages and not use_custom_invites
        )
    except MethodError as e:
        frappe.throw(_(format_method_error(e)), title=title)

    if id not in response.updated:
        frappe.throw(_(format_set_error(response.not_updated.get(id))), title=title)

    _reanchor_overrides(client, id, stored, fields.start, fields.recurrence_rule)

    if use_custom_invites:
        _enqueue_event_notification(account, "update", event_id=id, previous_attendees=previous_attendees)


def _reanchor_overrides(
    client: SuiteJMAPClient, id: str, stored: dict, start: str | None, rule: dict | None
) -> None:
    """Moves an edited series' overrides along with the occurrences they belong to.

    An override is keyed by the start its occurrence was expanded at. Move the series and every
    occurrence moves with it, but the key does not — and an override on a date the rule no
    longer generates is not ignored: RFC 8984 reads it as an occurrence in its own right, so the
    edited occurrence is drawn twice, once where the rule now puts it and once where it used to
    be. Shifting the keys by what the series moved keeps each edit on its own occurrence.

    Only a plain shift is followed. Changing the rule itself can move occurrences by no single
    amount, and guessing which one an override belonged to would be worse than leaving it.
    """

    overrides = stored.get("recurrenceOverrides") or {}
    if not overrides or not start or not stored.get("start"):
        return

    ignored = ("@type", "byDay", "byMonthDay")

    def spoken(value: dict | None) -> str:
        return json.dumps({k: v for k, v in (value or {}).items() if k not in ignored and v}, sort_keys=True)

    if spoken(stored.get("recurrenceRule")) != spoken(rule):
        return

    try:
        shift = datetime.fromisoformat(start) - datetime.fromisoformat(stored["start"])
    except ValueError:
        return
    if not shift:
        return

    def moved(value: str) -> str:
        return (datetime.fromisoformat(value) + shift).strftime("%Y-%m-%dT%H:%M:%S")

    try:
        reanchored = {
            moved(key): ({**override, "start": moved(override["start"])} if "start" in override else override)
            for key, override in overrides.items()
        }
    except ValueError:
        return

    jmap_events.set_overrides(client, id, reanchored)


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def update_calendar_event_instance(
    account: str,
    master_id: str,
    recurrence_id: str,
    patch: dict,
    send_scheduling_messages: bool = False,
) -> None:
    """Updates a specific instance of a recurring calendar event based on its master ID and recurrence ID.

    On an event the account was invited to, only the attendee's own settings may change; see
    `guest_copy`.
    """

    if not only_guest_fields(patch):
        stored = get_calendar_events(account, [master_id])
        refuse_unless_organiser(account, stored[0]["organizer"] if stored else None)
    if "participants" in patch:
        patch = patch | {"participants": expand_mailing_list_participants(patch["participants"])}

    use_custom_invites = False
    next_sequence = None
    if send_scheduling_messages and custom_event_invites_enabled():
        events = get_calendar_events(account, [master_id])
        event = events[0] if events else None
        organizer = event["organizer"] if event else None
        use_custom_invites = acting_as_organizer(account, organizer)
        if use_custom_invites:
            next_sequence = cint(event.get("sequence") if event else 0) + 1

    client = get_account_client(account)
    title = _("Calendar Event Instance Update Error")
    try:
        response = jmap_events.update_instance(
            client,
            master_id,
            recurrence_id,
            patch,
            send_scheduling_messages=send_scheduling_messages and not use_custom_invites,
            sequence=next_sequence,
        )
    except MethodError as e:
        frappe.throw(_(format_method_error(e)), title=title)

    if master_id not in response.updated:
        frappe.throw(_(get_set_error_message(response, "update", master_id)), title=title)

    if use_custom_invites:
        _enqueue_event_notification(account, "update", event_id=master_id, recurrence_id=recurrence_id)


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def delete_calendar_events(account: str, ids: list[str], send_scheduling_messages: bool = False) -> None:
    """Deletes a calendar event for the given account by its ID."""

    client = get_account_client(account)

    use_custom_invites = send_scheduling_messages and custom_event_invites_enabled()

    snapshots = _cancellable_snapshots(account, client, ids) if use_custom_invites else []
    custom_ids = {snapshot["id"] for snapshot in snapshots}

    try:
        if custom_ids:
            _raise_if_not_destroyed(
                jmap_events.delete_events(client, list(custom_ids), send_scheduling_messages=False)
            )
            if remaining := [id for id in ids if id not in custom_ids]:
                _raise_if_not_destroyed(
                    jmap_events.delete_events(
                        client, remaining, send_scheduling_messages=send_scheduling_messages
                    )
                )
        else:
            _raise_if_not_destroyed(
                jmap_events.delete_events(client, ids, send_scheduling_messages=send_scheduling_messages)
            )
    except MethodError as e:
        frappe.throw(_(format_method_error(e)), title=_("Calendar Event Deletion Error"))

    for snapshot in snapshots:
        _enqueue_event_notification(account, "cancel", event_snapshot=snapshot)


@frappe.whitelist(methods=["POST"])
@dynamic_rate_limit()
def delete_calendar_event_instance(
    account: str, master_id: str, recurrence_id: str, send_scheduling_messages: bool = False
) -> None:
    """Deletes a specific instance of a recurring calendar event based on its master ID and recurrence ID."""

    client = get_account_client(account)

    snapshot = None
    if send_scheduling_messages and custom_event_invites_enabled():
        if snapshots := _cancellable_snapshots(account, client, [master_id]):
            snapshot = snapshots[0]

    title = _("Calendar Event Instance Deletion Error")
    try:
        response = jmap_events.delete_instance(
            client,
            master_id,
            recurrence_id,
            send_scheduling_messages=send_scheduling_messages and snapshot is None,
        )
    except MethodError as e:
        frappe.throw(_(format_method_error(e)), title=title)

    if master_id not in response.updated:
        frappe.throw(_(get_set_error_message(response, "update", master_id)), title=title)

    if snapshot:
        _enqueue_event_notification(account, "cancel", event_snapshot=snapshot, recurrence_id=recurrence_id)


def format_calendar_event(account: str, calendar_map: dict, event: dict) -> dict:
    """Formats calendar event data for display."""

    calendars = []
    for calendar_id in event["calendarIds"].keys():
        calendar = calendar_map.get(calendar_id) or {}
        calendars.append(
            {
                "calendar": f"{account}|{calendar_id}",
                "calendar_id": calendar_id,
                "calendar_name": calendar.get("name"),
                "color": calendar.get("color"),
            }
        )

    locations = [{"uid": uid, "_name": l.get("name")} for uid, l in event.get("locations", {}).items()]
    links = [
        {"uid": uid, "href": l.get("href"), "content_type": l.get("contentType")}
        for uid, l in event.get("links", {}).items()
    ]
    alerts = [
        {
            "uid": uid,
            "action": a.get("action", "").title(),
            "type": a.get("trigger", {}).get("@type", ""),
            "relative_to": (a.get("trigger", {}).get("relativeTo") or "start").title(),
            "offset": a.get("trigger", {}).get("offset", "").upper(),
            "when": normalize_utc_z(a.get("trigger", {}).get("when")) or "",
        }
        for uid, a in event.get("alerts", {}).items()
    ]

    participants = []
    for uid, p in event.get("participants", {}).items():
        p["roles"] = p.get("roles") or {}
        roles = {r.lower(): v for r, v in p.get("roles").items()}
        participants.append(
            {
                "uid": uid,
                "roles": roles,
                "kind": p["kind"].title() if p.get("kind") else "",
                "_name": p.get("name"),
                "email": p.get("calendarAddress", "").replace("mailto:", "") or p.get("email", ""),
                "schedule_id": p.get("scheduleId", ""),
                "send_to": p.get("sendTo", {}),
                "participation_status": p["participationStatus"].upper()
                if p.get("participationStatus")
                else "",
                "expect_reply": cint(p.get("expectReply", False)),
                "description": p.get("description", ""),
                "comment": p.get("comment", ""),
                "schedule_agent": p.get("scheduleAgent") or "",
                "member_of": p.get("memberOf") or {},
            }
        )

    organizer = (
        event.get("organizerCalendarAddress")
        and event["organizerCalendarAddress"].lower().replace("mailto:", "")
    ) or ""

    created = event.get("created")
    updated = event.get("updated")
    created_utc = normalize_utc_z(created or updated or utcnow())
    updated_utc = normalize_utc_z(updated or created or utcnow())

    return {
        "name": f"{account}|{event['id']}",
        "account": account,
        "id": event["id"],
        "uid": event["uid"],
        "recurrence_id": event.get("recurrenceId"),
        "created": event.get("created"),
        "organizer": organizer,
        "calendars": calendars,
        "status": (event.get("status") and event["status"].title()) or "Confirmed",
        "draft": cint(event.get("isDraft") or False),
        "title": event.get("title") or "",
        "start": event.get("start") or "",
        "duration": event.get("duration") or "",
        "time_zone": event.get("timeZone") or "",
        "recurrence_id_time_zone": event.get("recurrenceIdTimeZone") or "",
        "recurrence_rule": json.dumps(event.get("recurrenceRule", {}), indent=2),
        "show_without_time": cint(event.get("showWithoutTime") or False),
        "privacy": (event.get("privacy") and event["privacy"].title()) or "",
        "free_busy_status": (event.get("freeBusyStatus") and event["freeBusyStatus"].title()) or "",
        "description": event.get("description") or "",
        "locations": locations,
        "links": links,
        "participants": participants,
        "alerts": alerts,
        "use_default_alerts": cint(event.get("useDefaultAlerts") or False),
        "created_utc": created_utc,
        "updated_utc": updated_utc,
        "origin": event.get("isOrigin") or False,
        "may_invite_self": cint(event.get("mayInviteSelf") or False),
        "may_invite_others": cint(event.get("mayInviteOthers") or False),
        "hide_attendees": cint(event.get("hideAttendees") or False),
        "creation": created_utc,
        "modified": updated_utc,
        "sequence": cint(event.get("sequence") or False),
        "keywords": sorted(event.get("keywords") or {}),
    }


def _enqueue_event_notification(account: str, action: str, **kwargs) -> None:
    """Queues custom invitation/update/cancel emails to send after the event is committed.

    Extra kwargs are forwarded to notify_participants (event_id, event, previous_attendees,
    recurrence_id).
    """

    frappe.enqueue(
        "suite.calendar.doctype.calendar_event.invitations.notify_participants",
        queue="short",
        enqueue_after_commit=True,
        account=account,
        action=action,
        **kwargs,
    )


REPEATED_ALERT_WINDOW = 600


def send_event_alert_notification(user: str, alert: dict, ctx: dict | None = None) -> None:
    """Sends a device push notification for a JMAP CalendarAlert triggered by the server.

    The alert only carries identifiers (accountId, calendarEventId, recurrenceId), so the event
    is fetched with the user's own JMAP credentials to build the notification content — which
    also ensures a forged alert can't surface another account's event to this user."""

    ctx = ctx or {}
    logger = get_push_logger(ctx)

    account = alert.get("accountId")
    event_id = alert.get("calendarEventId")
    recurrence_id = alert.get("recurrenceId")

    if not account or not event_id:
        logger.warning("calendar-alert-missing-ids")
        return

    alert_key = "|".join(
        str(alert.get(field) or "") for field in ("accountId", "calendarEventId", "recurrenceId", "alertId")
    )
    sent_key = frappe.cache.make_key(f"calendar_alert_sent|{user}|{alert_key}")
    if not frappe.cache.set(sent_key, 1, ex=REPEATED_ALERT_WINDOW, nx=True):
        logger.info("calendar-alert-repeat-ignored")
        return

    try:
        client = account_view(get_jmap_client(user), account)

        events = jmap_events.get_events(client, [event_id])
        if not events:
            frappe.cache.delete(sent_key)
            logger.warning("calendar-alert-event-not-found")
            return

        event = events[0]
        start = event.get("start")
        if recurrence_id:
            occurrence = (event.get("recurrenceOverrides") or {}).get(recurrence_id) or {}
            event = {**event, **occurrence}
            start = occurrence.get("start") or recurrence_id

        all_day = bool(event.get("showWithoutTime"))
        start_dt = datetime.fromisoformat(start) if start else None

        if start_dt and not all_day:
            try:
                user_time_zone = frappe.db.get_value("User", user, "time_zone")
                start_dt = start_dt.replace(tzinfo=ZoneInfo(event.get("timeZone") or get_system_timezone()))
                start_dt = start_dt.astimezone(ZoneInfo(user_time_zone or get_system_timezone()))
            except Exception:
                logger.warning("calendar-alert-timezone-conversion-failed")

        if not start_dt:
            body = _("Event starting soon")
        elif all_day:
            body = _("{0} · All day").format(start_dt.strftime("%a, %d %b"))
        else:
            body = _("{0} at {1}").format(
                start_dt.strftime("%a, %d %b"), start_dt.strftime("%I:%M %p").lstrip("0")
            )

        url = frappe.utils.get_url()
        link = f"{url}/calendar/account/{account}"
        if start_dt:
            link += f"/{start_dt.year}/{start_dt.month}/{start_dt.day}?event={quote(event_id, safe='')}"
            if recurrence_id:
                link += f"&recurrence={quote(recurrence_id, safe='')}"

        title = event.get("title") or _("[No title]")

        frappe.publish_realtime(
            "calendar_alert",
            {"title": title, "body": body, "path": link[len(url) :]},
            user=user,
        )

        if not notify(
            user,
            "calendar",
            title,
            body,
            link,
            f"{url}/assets/suite/calendar/images/logo.png",
            tag=f"calendar-alert|{alert_key}",
        ):
            logger.debug("push-notifications-disabled")

        logger.info("calendar-alert-notification-sent")

    except Exception:
        frappe.cache.delete(sent_key)
        logger.error("calendar-alert-notification-failed")
        log_mail_error(
            _("Failed to send calendar alert notification"),
            frappe.get_traceback(with_context=True),
        )


def enqueue_send_event_alert_notification(user: str, alert: dict, ctx: dict | None = None) -> None:
    """Enqueues the device push notification for a triggered JMAP CalendarAlert."""

    ctx = ctx or {}
    logger = get_push_logger(ctx)

    logger.debug("enqueueing-event-alert-notification")

    with user_context("Administrator"):
        enqueue_job(
            send_event_alert_notification,
            user=user,
            alert=alert,
            ctx=ctx,
            queue="short",
            enqueue_after_commit=True,
        )


def announce_calendar_change(user: str, account: str) -> None:
    """Tell the open Calendars of everyone who holds the account that its events changed elsewhere.

    An invite, an edit or an answer made on another device reaches the mail server, not this tab, so
    without this the grid shows the old events until a reload.
    """

    for member in dict.fromkeys([user, *get_account_users(account)]):
        frappe.publish_realtime("calendar_changed", user=member)


def _previous_invite_state(account: str, id: str) -> tuple[dict[str, dict], int]:
    """Returns (attendees as stored, next SEQUENCE) for an event about to be updated.

    The attendees are the ones the invitation code mails, keyed by email with the To header
    each was addressed by, so a cancellation to someone the update removes can still be
    addressed the same way. The next sequence is the stored sequence + 1, so every organizer
    update strictly increases SEQUENCE. Attendee clients (Outlook especially) ignore a re-sent
    REQUEST whose SEQUENCE has not advanced, so we bump it ourselves rather than trusting the
    server to. Fetched in one round-trip since the update path already needs the participant
    diff.
    """

    events = jmap_events.get_events(get_account_client(account), [id])
    if not events:
        return {}, 1

    event = events[0]
    organizer = (event.get("organizerCalendarAddress") or "").lower().replace("mailto:", "")
    return mail_attendees(event, organizer), cint(event.get("sequence")) + 1


def _cancellable_snapshots(account: str, client, ids: list[str]) -> list[dict]:
    """Returns raw event snapshots the acting organizer should send cancellations for.

    Skips events the acting account doesn't organize, and events with no participants other
    than the organizer. Captured before deletion so the cancel .ics can still be built.
    """

    if not custom_event_invites_enabled():
        return []

    snapshots = []
    for event in jmap_events.get_events(client, ids):
        organizer = (event.get("organizerCalendarAddress") or "").lower().replace("mailto:", "")
        if not acting_as_organizer(account, organizer):
            continue

        has_others = any(
            ((p.get("calendarAddress") or p.get("email") or "").lower().replace("mailto:", "")) != organizer
            for p in (event.get("participants") or {}).values()
        )
        if has_others:
            snapshots.append(event)

    return snapshots


def _raise_if_not_destroyed(response: SetResult) -> None:
    """Raises a user-facing error listing any events the JMAP server refused to destroy."""

    if not response.not_destroyed:
        return

    messages = [f"{id}: {format_set_error(error)}" for id, error in response.not_destroyed.items()]
    frappe.throw(
        _("Calendar Event Deletion Error(s):<br>{0}").format("<br>".join(messages)),
        title=_("Calendar Event Deletion Error"),
    )


def has_permission(doc: Document, ptype: str, user: str | None = None) -> bool:
    if doc.doctype != "Calendar Event":
        return False

    return bool(get_user_for_jmap_account(doc.account, raise_exception=False))
