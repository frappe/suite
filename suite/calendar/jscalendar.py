# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""JSCalendar to iCalendar conversion, shared by invitations, exports, bookings and RSVPs."""

from datetime import UTC, datetime, timedelta
from zoneinfo import ZoneInfo

import isodate
from frappe.utils import cint

STATUS_MAP: dict[str, str] = {
    "confirmed": "CONFIRMED",
    "tentative": "TENTATIVE",
    "cancelled": "CANCELLED",
}
PRIVACY_MAP: dict[str, str] = {
    "public": "PUBLIC",
    "private": "PRIVATE",
    "secret": "CONFIDENTIAL",
}
FREE_BUSY_MAP: dict[str, str] = {
    "free": "TRANSPARENT",
    "busy": "OPAQUE",
}
PARTICIPANT_ROLE_MAP: dict[str, str] = {
    "chair": "CHAIR",
    "required": "REQ-PARTICIPANT",
    "attendee": "REQ-PARTICIPANT",
    "optional": "OPT-PARTICIPANT",
    "informational": "NON-PARTICIPANT",
}
PARTSTAT_MAP: dict[str, str] = {
    "needs-action": "NEEDS-ACTION",
    "accepted": "ACCEPTED",
    "declined": "DECLINED",
    "tentative": "TENTATIVE",
    "delegated": "DELEGATED",
}
CUTYPE_MAP: dict[str, str] = {
    "individual": "INDIVIDUAL",
    "group": "GROUP",
    "resource": "RESOURCE",
    "location": "ROOM",
}
WEEKDAY_MAP: dict[str, str] = {
    "mo": "MO",
    "tu": "TU",
    "we": "WE",
    "th": "TH",
    "fr": "FR",
    "sa": "SA",
    "su": "SU",
}

MEET_LINK_MARKER = "/meet/"
CONFERENCE_LABEL = "Frappe Meet"


def is_conference_link(href: str | None) -> bool:
    """True when a link URL points at a Frappe Meet room (a joinable video call)."""

    href = href or ""
    return href.lower().startswith(("https://", "http://")) and MEET_LINK_MARKER in href


SERVER_MANAGED_KEYS = (
    "id",
    "blobId",
    "method",
    "x-href",
    "created",
    "updated",
    "isOrigin",
    "mayInviteSelf",
    "mayInviteOthers",
    "hideAttendees",
)


def parse_local_datetime(value: str | None, time_zone: str | None) -> datetime | None:
    """Parses a JSCalendar LocalDateTime string into a (possibly timezone-aware) datetime."""

    if not value:
        return None

    dt = datetime.fromisoformat(value.replace("Z", "+00:00"))
    if dt.tzinfo is None and time_zone:
        try:
            dt = dt.replace(tzinfo=ZoneInfo(time_zone))
        except Exception:
            pass

    return dt


def parse_duration(value: str | None, start: datetime | None) -> timedelta | None:
    """Parses an ISO 8601 duration string into a timedelta."""

    if not value:
        return None

    try:
        duration = isodate.parse_duration(value)
    except Exception:
        return None

    if isinstance(duration, timedelta):
        return duration

    try:
        return duration.totimedelta(start=start or datetime(2000, 1, 1))
    except Exception:
        return None


def build_recurrence_rule(rule: dict, time_zone: str | None = None, all_day: bool = False) -> dict | None:
    """Converts a JSCalendar RecurrenceRule object into an iCalendar RRULE value dict."""

    if not rule:
        return None

    recur: dict[str, list] = {}

    if frequency := rule.get("frequency"):
        recur["FREQ"] = [frequency.upper()]
    if (interval := rule.get("interval")) and cint(interval) > 1:
        recur["INTERVAL"] = [cint(interval)]
    if count := rule.get("count"):
        recur["COUNT"] = [cint(count)]
    if until := rule.get("until"):
        parsed = parse_local_datetime(until, time_zone)
        if parsed:
            if all_day:
                parsed = parsed.date()
            elif parsed.tzinfo is not None:
                parsed = parsed.astimezone(UTC)
            recur["UNTIL"] = [parsed]
    if first_day := rule.get("firstDayOfWeek"):
        if mapped := WEEKDAY_MAP.get(first_day.lower()):
            recur["WKST"] = [mapped]

    if by_day := rule.get("byDay"):
        days = []
        for nday in by_day:
            day = WEEKDAY_MAP.get((nday.get("day") or "").lower())
            if not day:
                continue
            nth = nday.get("nthOfPeriod")
            days.append(f"{nth}{day}" if nth else day)
        if days:
            recur["BYDAY"] = days

    scalar_map = {
        "byMonthDay": "BYMONTHDAY",
        "byMonth": "BYMONTH",
        "byYearDay": "BYYEARDAY",
        "byWeekNo": "BYWEEKNO",
        "byHour": "BYHOUR",
        "byMinute": "BYMINUTE",
        "bySecond": "BYSECOND",
        "bySetPosition": "BYSETPOS",
    }
    for js_key, ical_key in scalar_map.items():
        if values := rule.get(js_key):
            recur[ical_key] = list(values)

    return recur or None


def _participant_name(participants: dict | None, address: str) -> str | None:
    """Display name of the participant matching the address, else the owner's (for ORGANIZER CN)."""

    address = address.lower().removeprefix("mailto:")
    owner_name = None
    for participant in (participants or {}).values():
        name = participant.get("name")
        if not name:
            continue
        candidate = participant.get("calendarAddress") or participant.get("email") or ""
        if candidate.lower().removeprefix("mailto:") == address:
            return name
        if not owner_name and "owner" in (participant.get("roles") or {}):
            owner_name = name
    return owner_name


def _add_participants(component, participants: dict) -> None:
    """Adds ATTENDEE properties to a VEVENT from a JSCalendar participants map."""

    from icalendar import vCalAddress

    for participant in (participants or {}).values():
        address = participant.get("calendarAddress") or (
            f"mailto:{participant['email']}" if participant.get("email") else None
        )
        if not address:
            continue

        attendee = vCalAddress(address)
        if name := participant.get("name"):
            attendee.params["CN"] = name

        roles = participant.get("roles") or {}
        role = next((PARTICIPANT_ROLE_MAP[r] for r in roles if r in PARTICIPANT_ROLE_MAP), None)
        if role:
            attendee.params["ROLE"] = role

        if kind := participant.get("kind"):
            if cutype := CUTYPE_MAP.get(kind.lower()):
                attendee.params["CUTYPE"] = cutype

        if partstat := participant.get("participationStatus"):
            if mapped := PARTSTAT_MAP.get(partstat.lower()):
                attendee.params["PARTSTAT"] = mapped

        expects_reply = participant.get("expectReply") and participant.get("scheduleAgent") != "none"
        attendee.params["RSVP"] = "TRUE" if expects_reply else "FALSE"

        if lists := _member_addresses(participants, participant):
            attendee.params["MEMBER"] = lists

        component.add("attendee", attendee, encode=0)


def _member_addresses(participants: dict, participant: dict) -> list[str]:
    """Returns the calendar addresses of the groups a participant is a member of on this event."""

    addresses = []
    for group_id in participant.get("memberOf") or {}:
        group = participants.get(group_id) or {}
        address = group.get("calendarAddress") or (f"mailto:{group['email']}" if group.get("email") else None)
        if address:
            addresses.append(address)

    return addresses


def _add_alarms(component, alerts: dict) -> None:
    """Adds VALARM sub-components to a VEVENT from a JSCalendar alerts map."""

    from icalendar import Alarm

    for alert in (alerts or {}).values():
        action = (alert.get("action") or "display").upper()
        if action not in ("DISPLAY", "EMAIL", "AUDIO"):
            action = "DISPLAY"

        trigger = alert.get("trigger") or {}
        alarm = Alarm()
        alarm.add("action", action)

        trigger_type = trigger.get("@type")
        if trigger_type == "AbsoluteTrigger" and trigger.get("when"):
            when = parse_local_datetime(trigger["when"], None)
            if when:
                if when.tzinfo is None:
                    when = when.replace(tzinfo=UTC)
                alarm.add("trigger", when)
        else:
            offset = parse_duration(trigger.get("offset", "-PT10M"), None)
            if offset is None:
                offset = timedelta(minutes=-10)
            related = (trigger.get("relativeTo") or "start").upper()
            alarm.add("trigger", offset, parameters={"RELATED": related})

        alarm.add("description", component.get("summary") or "Reminder")
        if action == "EMAIL":
            alarm.add("summary", component.get("summary") or "Reminder")

        component.add_component(alarm)


def jscalendar_to_vevent(event: dict, categories: list[str] | None = None):
    """Converts a single JSCalendar Event object into an iCalendar VEVENT component.

    Recurrence overrides are NOT applied here; :func:`build_components` handles those by
    emitting the master event plus per-instance override components."""

    from icalendar import Event, vCalAddress, vUri

    component = Event()

    if uid := event.get("uid"):
        component.add("uid", uid)

    if title := event.get("title"):
        component.add("summary", title)

    meet_link = next(
        (l.get("href") for l in (event.get("links") or {}).values() if is_conference_link(l.get("href"))),
        None,
    )

    description = event.get("description") or ""
    if meet_link and meet_link not in description:
        join_line = f"Join with {CONFERENCE_LABEL}: {meet_link}"
        description = f"{description}\n\n{join_line}" if description else join_line
    if description:
        component.add("description", description)

    time_zone = event.get("timeZone")
    start = parse_local_datetime(event.get("start"), time_zone)
    if start:
        if event.get("showWithoutTime"):
            component.add("dtstart", start.date())
        else:
            component.add("dtstart", start)

    duration = parse_duration(event.get("duration"), start)
    if duration is not None:
        if event.get("showWithoutTime"):
            if start:
                component.add("dtend", (start + (duration or timedelta(days=1))).date())
        elif start:
            component.add("dtend", start + duration)
        else:
            component.add("duration", duration)

    if (status := event.get("status")) and status.lower() in STATUS_MAP:
        component.add("status", STATUS_MAP[status.lower()])
    if (privacy := event.get("privacy")) and privacy.lower() in PRIVACY_MAP:
        component.add("class", PRIVACY_MAP[privacy.lower()])
    if (free_busy := event.get("freeBusyStatus")) and free_busy.lower() in FREE_BUSY_MAP:
        component.add("transp", FREE_BUSY_MAP[free_busy.lower()])

    if organizer := event.get("organizerCalendarAddress"):
        address = vCalAddress(organizer)
        if name := _participant_name(event.get("participants"), organizer):
            address.params["CN"] = name
        component.add("organizer", address, encode=0)

    locations = [l.get("name") for l in (event.get("locations") or {}).values() if l.get("name")]
    if meet_link and not any(meet_link in name for name in locations):
        locations.append(meet_link)
    if locations:
        component.add("location", "; ".join(locations))

    url_added = False
    for link in (event.get("links") or {}).values():
        href = link.get("href")
        if not href:
            continue
        if not url_added:
            component.add("url", href)
            url_added = True
        if is_conference_link(href):
            component.add(
                "conference",
                vUri(href),
                parameters={"VALUE": "URI", "FEATURE": "VIDEO", "LABEL": CONFERENCE_LABEL},
            )

    if categories:
        component.add("categories", categories)

    recurrence_rule = event.get("recurrenceRule")
    if isinstance(recurrence_rule, list):
        recurrence_rule = recurrence_rule[0] if recurrence_rule else None
    if recur := build_recurrence_rule(
        recurrence_rule, event.get("timeZone"), all_day=bool(event.get("showWithoutTime"))
    ):
        component.add("rrule", recur)

    created = parse_local_datetime(event.get("created"), None)
    updated = parse_local_datetime(event.get("updated"), None)
    if created:
        component.add("created", created)
    if updated:
        component.add("last-modified", updated)
    component.add("dtstamp", updated or created or datetime.now(UTC))

    component.add("sequence", cint(event.get("sequence")))

    _add_participants(component, event.get("participants"))
    _add_alarms(component, event.get("alerts"))

    return component


def build_components(event: dict, categories: list[str] | None = None) -> list:
    """Builds the VEVENT component(s) for an event: the master plus any recurrence overrides.

    Excluded instances become EXDATE entries on the master; modified instances become separate
    VEVENT components sharing the UID and carrying RECURRENCE-ID."""

    master = jscalendar_to_vevent(event, categories)
    components = [master]

    overrides = event.get("recurrenceOverrides") or {}
    time_zone = event.get("timeZone")
    excluded: list = []

    for recurrence_id, patch in overrides.items():
        instance_dt = parse_local_datetime(recurrence_id, time_zone)
        if instance_dt is None:
            continue

        if patch.get("excluded"):
            excluded.append(instance_dt.date() if event.get("showWithoutTime") else instance_dt)
            continue

        merged = {k: v for k, v in event.items() if k not in ("recurrenceRule", "recurrenceOverrides")}
        merged.update(patch)
        override = jscalendar_to_vevent(merged, categories)
        if event.get("showWithoutTime"):
            override.add("recurrence-id", instance_dt.date())
        else:
            override.add("recurrence-id", instance_dt)
        components.append(override)

    if excluded:
        master.add("exdate", excluded)

    return components
