import json
from collections import defaultdict
from datetime import UTC, datetime, timedelta
from typing import Annotated, Literal
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import frappe
from dateutil.rrule import rrulestr
from frappe import _
from frappe.utils import cint
from icalendar.prop import vRecur
from jmap import MethodError
from pydantic import BaseModel

from suite.calendar import external_search, frappe_hr, jmap_events
from suite.calendar.api.rsvp import record_rsvp
from suite.calendar.doctype.calendar.calendar import (
    add_calendar,
    delete_calendars,
    ensure_default_alerts,
    fetch_calendars,
    forget_default_alerts_seeded,
)
from suite.calendar.doctype.calendar_event.calendar_event import (
    add_calendar_event,
    delete_calendar_events,
    fetch_calendar_events,
    write_calendar_event,
)
from suite.calendar.doctype.calendar_event.calendar_event import (
    get_calendar_events as get_calendar_events_by_ids,
)
from suite.calendar.doctype.calendar_event.fields import KNOWN_TRIGGERS, EventFields, Lower
from suite.calendar.doctype.calendar_event.guest_copy import refuse_organiser_changes, refuse_unless_organiser
from suite.calendar.doctype.calendar_event.mailing_lists import expand_mailing_list_participants
from suite.calendar.doctype.calendar_exchange.calendar_exchange import _build_recurrence_rule
from suite.calendar.external import EXTERNAL_ACCOUNT
from suite.calendar.external import calendar_rows as external_calendar_rows
from suite.calendar.external import events_in_window as external_events
from suite.mail import account_owner
from suite.mail.jmap import (
    format_method_error,
    get_account_client,
    get_across_accounts,
    get_participant_identities,
)
from suite.mail.utils.dt import normalize_utc_z
from suite.utils import log_error
from suite.utils.rate_limiter import dynamic_rate_limit
from suite.utils.validation import parse, without_blanks

MAX_CALENDARS = 1000


@frappe.whitelist()
def get_calendars(account: str) -> list[dict[str, str]]:
    """Returns a list of the specified account's calendars.

    The colour comes with them: it is the calendar's own, set wherever its owner
    set it, and the views draw their events and their dots in it rather than in
    a colour assigned by position. So do the rights the account holds on it, for
    the app to offer only what the server will allow.
    """

    ensure_default_alerts(account)
    return _calendar_rows(account)


def _calendar_rows(account: str) -> list[dict]:
    """The account's calendars, in the shape the app reads, without seeding their reminders."""

    calendars = fetch_calendars(account, limit=MAX_CALENDARS)

    return [
        {
            key: cal[key]
            for key in [
                "name",
                "account",
                "id",
                "_name",
                "color",
                "default",
                "visible",
                "may_write_all",
                "may_delete",
                "include_in_availability",
            ]
        }
        for cal in calendars
    ]


def _shared_calendars() -> list[str]:
    """The calendars shared with the user read-only, as `account|id`, from any of their accounts.

    A calendar shared with the user lives in its owner's account, not the user's, so the
    calendar would only show it after switching to an account nobody thinks of as theirs.
    JMAP marks nothing as "shared with me", so it is read off the rights: a calendar the user
    can't write to. One they can write to is in an account they work in, like a team's, and is
    reached through the account switcher (see get_account_apps).

    Every account's calendars are listed in one request, and the answer is kept for a few minutes.
    """

    cache_key = f"calendar|shared_calendars|{frappe.session.user}"
    if (cached := frappe.cache.get_value(cache_key)) is not None:
        return cached

    shared = []
    accounts = frappe.get_all("User Account", {"user": frappe.session.user}, pluck="account")
    if accounts:
        client = get_account_client(accounts[0])
        calendars = {}
        if "calendars" in client.capabilities.attrs:
            calendars = get_across_accounts(
                client,
                accounts,
                lambda b, a: b.calendars.calendar.get(properties=["id", "myRights"], accountId=a),
            )
        for account, rows in calendars.items():
            shared.extend(
                f"{account}|{row['id']}"
                for row in rows or []
                if not (row.get("myRights") or {}).get("mayWriteAll")
            )

    frappe.cache.set_value(cache_key, shared, expires_in_sec=300)
    return shared


def _with_shared(account: str, fetch) -> list:
    """`fetch(account, None)` for the account, then `fetch(other, calendar_ids)` for each other
    account with calendars shared with the user — asked for those calendars alone, so an account
    that also holds calendars the user can write to isn't read in full to throw most of it away."""

    shared: dict[str, list[str]] = {}
    for name in _shared_calendars():
        other, calendar_id = name.split("|")
        if other != account:
            shared.setdefault(other, []).append(calendar_id)

    rows = list(fetch(account, None))
    for other, calendar_ids in shared.items():
        rows.extend(fetch(other, calendar_ids))
    return rows


@frappe.whitelist()
def get_calendars_with_shared(account: str) -> list[dict]:
    """The account's calendars, and the calendars shared with the user read-only from elsewhere."""

    ensure_default_alerts(account)
    rows = _with_shared(
        account,
        lambda each, calendar_ids: [
            row for row in _calendar_rows(each) if calendar_ids is None or row["id"] in calendar_ids
        ],
    )
    user = frappe.session.user
    return rows + external_calendar_rows(user) + frappe_hr.calendar_rows(user)


@frappe.whitelist()
@dynamic_rate_limit()
def create_calendar(account: str, name: str, color: str | None = None) -> str:
    """Creates a calendar and returns its `account|id` name."""

    name = _calendar_name(name)
    calendar_id = add_calendar(account, name, color=color)
    forget_default_alerts_seeded(account)
    return f"{account}|{calendar_id}"


@frappe.whitelist()
@dynamic_rate_limit()
def edit_calendar(
    account: str,
    id: str,
    name: str | None = None,
    color: str | None = None,
    default: bool = False,
    visible: bool | None = None,
) -> None:
    """Renames, recolours, shows or hides, or makes default one calendar, touching nothing
    else on it.

    The doctype's `update_calendar` writes every property, so renaming through it
    clears the description and time zone another client may have set. This patches
    only what it is given."""

    patch = {}
    if name is not None:
        patch["name"] = _calendar_name(name)
    if color is not None:
        patch["color"] = color or None
    if visible is not None:
        patch["isVisible"] = visible

    kwargs = {"onSuccessSetIsDefault": id} if default else {}
    client = get_account_client(account)
    title = _("Calendar Update Error")
    try:
        with client.batch() as b:
            h = b.calendars.calendar.set(update={id: patch}, **kwargs)
        response = h.result
    except MethodError as e:
        frappe.throw(_(format_method_error(e)), title=title)

    if id not in response.updated:
        error = response.not_updated.get(id) or {}
        frappe.throw(error.get("description") or _("Could not update the calendar."), title=title)


@frappe.whitelist()
@dynamic_rate_limit()
def delete_calendar(account: str, id: str) -> None:
    """Deletes a calendar and the events on it. The default calendar stays: it is
    where new events go, invitations included."""

    try:
        calendars = jmap_events.get_calendars(get_account_client(account), [id])
    except MethodError as e:
        frappe.throw(_(format_method_error(e)), title=_("Calendar Deletion Error"))

    if not calendars:
        frappe.throw(_("Calendar not found."), frappe.DoesNotExistError)
    if calendars[0].get("isDefault"):
        frappe.throw(_("The default calendar can't be deleted. Make another calendar the default first."))

    delete_calendars(account, [id], remove_events=True)


def _calendar_name(name: str) -> str:
    name = (name or "").strip()
    if not name:
        frappe.throw(_("A calendar needs a name."))
    return name


EVENT_PAGE_SIZE = 999

MAX_EVENTS_IN_WINDOW = 5000

EVENT_SEARCH_LIMIT = 20

MAX_EVENT_SEARCH_LIMIT = 200


def _events_in_window(
    account: str, from_date: str, to_date: str, time_zone: str, calendar_ids: list[str] | None = None
) -> list[dict]:
    """Every event in the window, page by page rather than the first page alone; only those on
    `calendar_ids` when given.

    Each occurrence once. Stalwart (0.16.20) lists an overridden occurrence twice, under one id,
    when the series carries a `sequence` — and every invitation delivered by mail does, so one
    answered on its own date came back twice. The pages are read by position as the server
    counts it, repeats included, and the repeat is dropped once they are all in.
    """

    query = {"after": normalize_utc_z(from_date), "before": normalize_utc_z(to_date)}
    if calendar_ids:
        query = {
            "operator": "AND",
            "conditions": [
                query,
                {"operator": "OR", "conditions": [{"inCalendar": id} for id in calendar_ids]},
            ],
        }
    events: list[dict] = []
    position = 0
    total = 0

    while len(events) < MAX_EVENTS_IN_WINDOW:
        page, total = fetch_calendar_events(
            account,
            query,
            position=position,
            limit=min(EVENT_PAGE_SIZE, MAX_EVENTS_IN_WINDOW - len(events)),
            time_zone=time_zone,
            expand_recurrences=True,
        )
        events.extend(page)
        position += len(page)
        if not page or position >= total:
            break

    if position < total:
        frappe.log_error(
            title="Calendar range query truncated",
            message=(
                f"Account {account} has {total} events between {from_date} and {to_date}; "
                f"{len(events)} were returned (ceiling {MAX_EVENTS_IN_WINDOW})."
            ),
        )

    return list({event["id"]: event for event in events}.values())


@frappe.whitelist()
def get_calendar_events(account: str, from_date: str, to_date: str, time_zone: str) -> list[dict]:
    """Fetches calendar events between from_date and to_date for the specified account.

    One account's own events. The calendar app asks the `_with_shared` endpoints below, which
    add the calendars shared with the user and the ones this site keeps for them.
    """

    return _calendar_events(account, from_date, to_date, time_zone)


def _calendar_events(
    account: str, from_date: str, to_date: str, time_zone: str, calendar_ids: list[str] | None = None
) -> list[dict]:
    events = _events_in_window(account, from_date, to_date, time_zone, calendar_ids)

    enrich_events_with_master_data(account, events)
    events = merge_own_copies(account, events)
    enrich_participants_with_avatars(events)

    return events


@frappe.whitelist()
def get_calendar_events_with_shared(account: str, from_date: str, to_date: str, time_zone: str) -> list[dict]:
    """`get_calendar_events` for the account, the calendars shared with the user, and the ones
    this site keeps for them."""

    events = _with_shared(
        account,
        lambda each, calendar_ids: _calendar_events(each, from_date, to_date, time_zone, calendar_ids),
    )
    return events + external_events(frappe.session.user, from_date, to_date)


@frappe.whitelist()
def search_calendar_events_with_shared(
    account: str,
    text: str | None = None,
    limit: int = EVENT_SEARCH_LIMIT,
    time_zone: str | None = None,
    filters: dict | None = None,
) -> list[dict]:
    """Events matching `text` and `filters`, from the account and the calendars shared with it.

    The grid reads through `_with_shared`, so it draws calendars that live in their owner's
    account rather than the viewer's — a holidays calendar shared read-only, say. A search
    that asked the viewer's account alone would answer "no results" for an event the reader
    can see on the grid in front of them.

    `limit` is what the caller would like and `MAX_EVENT_SEARCH_LIMIT` what it may have.
    """

    limit = _search_limit(limit)
    filters = parse(EventSearchFilters, without_blanks(frappe.parse_json(filters) or {}), _("Filters"))

    if not (_search_conditions(text, filters) or filters.calendar):
        return []

    calendar_account, _sep, calendar_id = filters.calendar.partition("|")
    user = frappe.session.user
    if calendar_account == EXTERNAL_ACCOUNT:
        events = []
        external = external_search.search(user, text, limit, filters, time_zone, [calendar_id])
    elif calendar_account == frappe_hr.ACCOUNT:
        events = []
        external = frappe_hr.search(user, text, filters, time_zone, calendar_id)
    elif filters.calendar:
        events = _search_calendar_events(calendar_account, text, limit, time_zone, [calendar_id], filters)
        external = []
    else:
        events = _with_shared(
            account,
            lambda each, calendar_ids: _search_calendar_events(
                each, text, limit, time_zone, calendar_ids, filters
            ),
        )
        external = external_search.search(user, text, limit, filters, time_zone)
        external += frappe_hr.search(user, text, filters, time_zone)

    if not (filters.after and filters.before):
        events = _expanded_upcoming(events, limit, time_zone)
    events += external

    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S")
    events.sort(key=lambda event: _distance(event, now))

    return _first_events(events, limit)


def _utc_start(event: dict) -> str:
    """The event's start as UTC, for measuring against a UTC `now`.

    A start is stored as the wall-clock time in the event's own zone; measured as it stands, an
    event in Auckland and one in Los Angeles at the same instant would rank a day apart. An
    all-day event has no zone and no instant — its date is the same everywhere — and a zone
    the platform does not know is read as it stands.
    """

    start = event.get("start") or ""
    if not start or len(start) < 16:
        return start
    try:
        zone = ZoneInfo(event.get("time_zone") or "UTC")
    except (ZoneInfoNotFoundError, ValueError):
        return start
    local = datetime.fromisoformat(start[:19]).replace(tzinfo=zone)
    return local.astimezone(UTC).strftime("%Y-%m-%dT%H:%M:%S")


def _distance(event: dict, now: str) -> timedelta:
    """How far the event's start falls from `now`, on either side, measured in UTC."""

    start = _utc_start(event)
    if not start:
        return timedelta.max
    return abs(datetime.fromisoformat(start[:19]) - datetime.fromisoformat(now[:19]))


def _rank_distance(event: dict, now: str) -> timedelta:
    """How far a candidate ranks from today while it is still a master, before anything is
    expanded.

    A series' own start is the week it was first entered, which says nothing about when it next
    runs; a series still going next runs today-ish, whenever it began. So a recurring candidate
    that has begun ranks as today.

    An estimate, and only ever used as one: a yearly series ranks as though it ran today, and a
    series that ended years ago ranks as though it still runs. It decides which candidates are
    worth the cost of expanding, never the order of the answer — that is settled afterwards, on
    the rows expansion actually returned.
    """

    if _recurs(event) and _utc_start(event) <= now:
        return timedelta(0)
    return _distance(event, now)


def _expanded_upcoming(events: list[dict], limit: int, time_zone: str | None) -> list[dict]:
    """`events`, with each recurring master among the ranking candidates replaced by its next
    few occurrences.

    Only the `limit` nearest-ranked candidates are expanded, because expansion is a query per series
    (see `occurrences_from`) rather than one for the batch. The fan-out asks every account
    holding a calendar shared into this one, so expanding everything they returned would put a
    query per series per account behind a single palette keystroke — and the answer is only
    `limit` events long, so the rest could not have appeared in it anyway.
    """

    now = datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%S")
    candidates = sorted(events, key=lambda event: _rank_distance(event, now))[:limit]

    by_account: dict[str, list[dict]] = defaultdict(list)
    for event in candidates:
        by_account[event["account"]].append(event)

    return [
        row
        for account_events in by_account.values()
        for row in _with_nearest_occurrences(account_events, time_zone)
    ]


def _first_events(rows: list[dict], limit: int) -> list[dict]:
    """The rows belonging to the first `limit` events in `rows`, which is more rows than that
    wherever a recurring event contributed several.

    `limit` counts events rather than rows because a recurring event is one answer to the
    search however many times it is about to run — ten events is the promise, and three rows
    each is how a recurring one keeps it. Rows arrive nearest today first, so the events are
    taken in the order their nearest row falls, and the further rows of one already taken come
    along with it rather than counting again."""

    taken: set[tuple[str, str]] = set()
    kept = []
    for row in rows:
        event = (row.get("account") or "", row.get("master_id") or row.get("id") or "")
        if event not in taken:
            if len(taken) == limit:
                continue
            taken.add(event)
        kept.append(row)

    return kept


RECURRENCE_INSTANCES = 3
RECURRENCE_HORIZON_YEARS = 3


def _rule(event: dict) -> dict:
    """The event's recurrence rule. The formatter serialises it as JSON and writes `{}` for
    none, so the string being non-empty proves nothing; anything unreadable is no rule."""

    try:
        rule = json.loads(event.get("recurrence_rule") or "{}")
    except (TypeError, ValueError):
        return {}
    return rule if isinstance(rule, dict) else {}


def _recurs(event: dict) -> bool:
    return bool(_rule(event))


def _with_nearest_occurrences(events: list[dict], time_zone: str | None) -> list[dict]:
    """`events`, all from one account, with each recurring master replaced by the few
    occurrences nearest today, on either side of it: a standup answers as last week's, today's
    and next week's, since the answer is read nearest first and the next three would have put
    the one that just ran out of it. A series with nothing from its last period on — one that
    has ended — stays as its master: a row dated when it last ran is still the answer to the
    search that found it.

    One query per series, from one period before today: that is where the previous occurrences
    fall, and asking for as many as a period holds over the count from there — the previous
    period's, then today's and the next few — leaves the nearest few to be chosen here. Asking
    each side of today separately would have doubled the queries, and this is already the
    search's one cost that grows with the answer; and every occurrence asked for is fetched
    whole before the choice is made, so the ask stays as small as the choice allows.

    Each occurrence is handed the master's id and rule, which the expansion does not carry. The
    id is what a link to it is written with (see the calendar's `handleEventClick`), and the rule
    is what tells the row to draw the repeat mark."""

    recurring = [event for event in events if _recurs(event)]
    if not recurring:
        return events

    account = events[0]["account"]
    now = datetime.now(UTC)
    by_uid = jmap_events.occurrences_from(
        get_account_client(account),
        {event["uid"]: normalize_utc_z(now - _period(event)) for event in recurring},
        before=normalize_utc_z(now + timedelta(days=365 * RECURRENCE_HORIZON_YEARS)),
        per_series=max(_per_period(event) for event in recurring) + 1 + RECURRENCE_INSTANCES,
        time_zone=time_zone,
    )

    ids = [id for event in recurring for id in by_uid.get(event["uid"], [])]
    occurrences: dict[str, list[dict]] = defaultdict(list)
    for occurrence in get_calendar_events_by_ids(account, ids):
        occurrences[occurrence["uid"]].append(occurrence)
    today = now.strftime("%Y-%m-%dT%H:%M:%S")
    for found in occurrences.values():
        found.sort(key=lambda occurrence: _distance(occurrence, today))
        del found[RECURRENCE_INSTANCES:]

    rows: list[dict] = []
    for event in events:
        nearest = occurrences.get(event["uid"]) if _recurs(event) else None
        if not nearest:
            rows.append(event)
            continue
        for occurrence in nearest:
            occurrence["master_id"] = event["id"]
            occurrence["recurrence_rule"] = event["recurrence_rule"]
            rows.append(occurrence)

    return rows


_FREQUENCY_DAYS = {"daily": 1, "weekly": 7, "monthly": 31, "yearly": 366}


def _period(event: dict) -> timedelta:
    """How far back a series' previous occurrences can be: one step of its rule, and a day
    over, since "a week ago" measured from now falls after last week's occurrence whenever that
    ran earlier in its day than now is in this one. A rule the frequency cannot be read from is
    taken as weekly."""

    rule = _rule(event)
    days = _FREQUENCY_DAYS.get(str(rule.get("frequency", "")).lower(), 7)
    return timedelta(days=days * max(cint(rule.get("interval")) or 1, 1) + 1)


def _per_period(event: dict) -> int:
    """How many times a series can run in one step of its rule: once, unless the rule names
    several days of the week, days of the month or months of the year, in which case each. A
    weekly standup on Monday, Wednesday and Friday runs three times a week, and a window a week
    back holds all three before it reaches today."""

    rule = _rule(event)
    return max(
        1,
        *(
            len(rule[key]) if isinstance(rule.get(key), list) else 1
            for key in ("byDay", "byMonthDay", "byMonth", "byYearDay", "byWeekNo")
        ),
    )


EVENT_SEARCH_CONDITIONS = {
    "attendee": "attendee",
    "organizer": "owner",
}


def _search_limit(limit: int | str | None) -> int:
    """How many results a search will actually answer with, whatever it was asked for."""

    return max(1, min(cint(limit) or EVENT_SEARCH_LIMIT, MAX_EVENT_SEARCH_LIMIT))


class EventSearchFilters(BaseModel):
    """What a search may narrow on, as the palette's panel sends it.

    Parsed rather than read off the request as it arrives. This is a whitelisted endpoint, so
    `filters` is whatever JSON a caller cared to send: a list, a number, or an `attendee` that
    is itself a list. Read straight, those reach `.strip()` and `partition()` as a server error
    saying nothing; parsed, each says which field is wrong and why.

    `scope` is what a word typed on the query line is matched against. `text` is the server's
    own union of everything an event is written in — its title, its description, where it is,
    and the addresses of whoever called it and whoever is coming — so a name finds the meeting
    somebody called as well as the one named after them. `title` narrows to the title alone.
    """

    scope: Annotated[Literal["text", "title"], Lower] = "text"
    calendar: str = ""
    attendee: str = ""
    organizer: str = ""
    after: str = ""
    before: str = ""


def _search_conditions(text: str | None, filters: EventSearchFilters) -> list[dict]:
    """The filters as JMAP conditions, dropping the ones left blank."""

    conditions = [{filters.scope: text}] if text else []

    conditions.extend(
        {condition: value}
        for key, condition in EVENT_SEARCH_CONDITIONS.items()
        if (value := getattr(filters, key).strip())
    )

    if filters.after:
        conditions.append({"after": normalize_utc_z(filters.after)})
    if filters.before:
        conditions.append({"before": normalize_utc_z(filters.before)})

    return conditions


def _search_calendar_events(
    account: str,
    text: str | None,
    limit: int,
    time_zone: str | None,
    calendar_ids: list[str] | None = None,
    filters: EventSearchFilters | None = None,
) -> list[dict]:
    """The account's matching events, on `calendar_ids` alone when given. A series answers
    as its master unless a date range was asked (see below)."""

    filters = filters or EventSearchFilters()
    conditions = _search_conditions(text, filters)
    if calendar_ids:
        conditions.append({"operator": "OR", "conditions": [{"inCalendar": id} for id in calendar_ids]})

    expand = bool(filters.after and filters.before)

    ids = jmap_events.query_around(
        get_account_client(account),
        conditions,
        normalize_utc_z(datetime.now(UTC)),
        limit,
        time_zone=time_zone,
        expand_recurrences=expand,
    )
    events = get_calendar_events_by_ids(account, ids)

    if expand:
        enrich_events_with_master_data(account, events)

    return events


@frappe.whitelist()
def get_calendar_event_density(account: str, from_date: str, to_date: str, time_zone: str) -> list[dict]:
    """The bare minimum needed to mark a day as busy, for the sidebar's mini month.

    That card is a navigation aid: it has to draw a tick under any day with something on
    it, in whatever month it is paged to, which is not the window the main view fetched.
    Asking `get_calendar_events` for a month to draw at most three dots a day would pull
    every description, location, link and participant avatar in it, so this returns only
    what a tick is made of — when the event runs, and whose calendar it is on.

    Deliberately NOT bucketed into days here. Which day an event lands on is the viewer's
    zone, all-day-ness and inclusive-end arithmetic that the client already does for the
    grid (`isAllDayEvent`, `eventLastDay`); a second implementation of it in Python is a
    second implementation to disagree with the first. The client places these rows with
    the same code it places real events with.
    """

    return _event_density(account, from_date, to_date, time_zone, _own_emails(account))


def _own_emails(account: str) -> set[str]:
    """The account's own addresses — what tells a decline of the viewer's from anyone else's."""

    return {(identity.get("email") or "").lower() for identity in get_participant_identities(account)}


def _event_density(
    account: str,
    from_date: str,
    to_date: str,
    time_zone: str,
    own_emails: set[str],
    calendar_ids: list[str] | None = None,
) -> list[dict]:
    events = _events_in_window(account, from_date, to_date, time_zone, calendar_ids)

    return [_density_row(event, own_emails) for event in events]


def _density_row(event: dict, own_emails: set[str]) -> dict:
    """What a tick on the mini month is made of, wherever the event came from.

    A decline or a cancellation gives the time back, so neither is density.
    """

    return {
        "start": event.get("start"),
        "duration": event.get("duration"),
        "time_zone": event.get("time_zone"),
        "show_without_time": event.get("show_without_time"),
        "calendars": [cal.get("calendar") for cal in (event.get("calendars") or []) if cal.get("calendar")],
        "is_declined": _gives_time_back(event, own_emails),
    }


@frappe.whitelist()
def get_calendar_event_density_with_shared(
    account: str, from_date: str, to_date: str, time_zone: str
) -> list[dict]:
    """`get_calendar_event_density` for the account, the calendars shared with the user, and the
    ones this site keeps for them."""

    own_emails = _own_emails(account)
    rows = _with_shared(
        account,
        lambda each, calendar_ids: _event_density(
            each, from_date, to_date, time_zone, own_emails, calendar_ids
        ),
    )
    external = external_events(frappe.session.user, from_date, to_date)
    return rows + [_density_row(event, own_emails) for event in external]


MAX_AVAILABILITY_PEOPLE = 20
MAX_AVAILABILITY_SPAN = timedelta(days=14)
AVAILABILITY_SLOT = timedelta(minutes=15)


@frappe.whitelist()
@dynamic_rate_limit()
def get_participant_availability(
    account: str, emails: list[str], utc_start: str, utc_end: str, uid: str | None = None
) -> list[dict]:
    """Which of the people invited are busy between the two instants, and which of those are away
    then (002 §Who is invited).

    Each one with a personal account on this site is read from their own events, as its owner,
    by the rules that make the writer busy, as a booking page reads its host. Only whether they
    are busy or away leaves the server, never what they are doing. The window is widened to whole
    15-minute slots, so repeated asks cannot place a colleague's meetings any finer than that.
    Anyone else is left out, so a missing person is not a free one; so is anyone whose calendar
    could not be read, which is logged and not told to the writer. `uid` is the event being
    planned, which every invitee already holds once asked.
    """

    from suite.calendar.booking.busy import taken_spans
    from suite.calendar.booking.slots import Host

    start, end = _availability_window(utc_start, utc_end)

    client = get_account_client(account)
    own = _own_emails(account)
    wanted = list(dict.fromkeys(e.strip().lower().removeprefix("mailto:") for e in emails if e))
    wanted = [e for e in wanted if e not in own]
    if len(wanted) > MAX_AVAILABILITY_PEOPLE:
        frappe.throw(
            _("Availability is looked up for at most {0} people.").format(MAX_AVAILABILITY_PEOPLE),
            frappe.ValidationError,
        )

    try:
        principals = jmap_events.principal_ids_by_email(client, wanted)
    except MethodError as e:
        frappe.throw(_(format_method_error(e)), title=_("Availability Error"))

    answer = []
    for email, principal in principals.items():
        user = account_owner(principal)
        if principal == account or not user:
            continue
        told = len(frappe.local.message_log)
        try:
            taken = taken_spans(Host(user, f"{principal}|"), start, end, ignoring_uid=uid)
        except Exception:
            del frappe.local.message_log[told:]
            log_error("calendar", title=f"Availability of {principal} could not be read")
            continue
        answer.append({"email": email, "busy": bool(taken), "away": any(away for _span, away in taken)})
    return answer


def _availability_window(utc_start: str, utc_end: str) -> tuple[datetime, datetime]:
    """The asked window widened out to whole 15-minute slots, so never shorter than one.

    Refuses what is not a pair of times, an end that is not after the start and a window
    longer than 14 days.
    """

    try:
        start = datetime.fromisoformat(normalize_utc_z(utc_start))
        end = datetime.fromisoformat(normalize_utc_z(utc_end))
    except (TypeError, ValueError):
        frappe.throw(_("The start and end must be times."), frappe.ValidationError)
    if end <= start:
        frappe.throw(_("The end must be after the start."), frappe.ValidationError)
    if end - start > MAX_AVAILABILITY_SPAN:
        frappe.throw(_("Availability is looked up for at most 14 days."), frappe.ValidationError)

    epoch = datetime(2000, 1, 1, tzinfo=UTC)
    return start - (start - epoch) % AVAILABILITY_SLOT, end + -(end - epoch) % AVAILABILITY_SLOT


def _gives_time_back(event: dict, own_emails: set[str]) -> bool:
    """True when the event no longer takes the viewer's time: it is cancelled, or one of the
    account's own addresses declined it."""

    return (event.get("status") or "").lower() == "cancelled" or _declined_by_viewer(event, own_emails)


def _declined_by_viewer(event: dict, own_emails: set[str]) -> bool:
    """True when one of the account's own addresses said no to this event."""

    for participant in event.get("participants") or []:
        if participant.get("participation_status") != "DECLINED":
            continue
        email = (participant.get("email") or "").lower().replace("mailto:", "")
        if email in own_emails:
            return True
    return False


INHERITED_FROM_SERIES = (
    ("title", "title"),
    ("description", "description"),
    ("duration", "duration"),
    ("privacy", "privacy"),
    ("free_busy_status", "freeBusyStatus"),
    ("status", "status"),
    ("show_without_time", "showWithoutTime"),
    ("locations", "locations"),
    ("links", "links"),
    ("participants", "participants"),
    ("organizer", "organizerCalendarAddress"),
    ("alerts", "alerts"),
    ("use_default_alerts", "useDefaultAlerts"),
)


def enrich_events_with_master_data(account: str, events: list[dict]) -> None:
    """Attaches recurrence/master info to each event in-place, and what its series says about it.

    Masters are resolved through baseEventId rather than a uid query: the uid filter runs on
    the server's search index, which is updated asynchronously, so a query-based lookup misses
    events created moments ago — leaving them without a master_id (so the frontend falls back
    to the synthetic id, which the server renumbers as overrides land) and with an unparsed
    recurrence_rule string until the index catches up."""

    if not events:
        return

    client = get_account_client(account)
    try:
        base_ids = jmap_events.get_base_event_ids(client, [event["id"] for event in events])
        if not base_ids:
            return

        master_ids = sorted(set(base_ids.values()))
        overrides = {
            master["id"]: master.get("recurrenceOverrides") or {}
            for master in jmap_events.get_events(client, master_ids)
        }
        masters = {master["id"]: master for master in get_calendar_events_by_ids(account, master_ids)}
    except MethodError:
        return

    for event in events:
        master = masters.get(base_ids.get(event["id"]))
        if not master:
            continue

        event.update(
            {
                "recurrence_rule": json.loads(master["recurrence_rule"]),
                "master_id": master["id"],
                "master_start": master["start"],
                "master_duration": master["duration"],
            }
        )

        if not event.get("recurrence_id"):
            continue

        override = overrides.get(master["id"], {}).get(event["recurrence_id"])
        if not override:
            continue

        owned = {key.split("/")[0] for key in override} - {"organizerCalendarAddress"}
        for name, jmap_name in INHERITED_FROM_SERIES:
            if jmap_name not in owned:
                event[name] = master[name]

        if "participants" in owned:
            answered = {
                p.get("email"): p.get("participation_status")
                for p in event.get("participants") or []
                if p.get("participation_status")
            }
            event["participants"] = [
                {**p, "participation_status": answered.get(p.get("email"), p.get("participation_status"))}
                for p in master.get("participants") or []
            ]


def merge_own_copies(account: str, events: list[dict]) -> list[dict]:
    """Draws an invitation once, with the answer the account gave it.

    An invitation is delivered as an occurrence of its own — organized by whoever sent it, and
    carrying a recurrence id — while the account keeps its own copy of that uid alongside. The
    delivered occurrence is the one worth drawing: it has the title, the time and the
    organizer's guest list. The copy holds nothing but what the account itself put there, which
    is its answer, and the RSVP endpoint writes there because that is the copy the account owns.

    Drawn as it comes back, that is two events on the same day — the invitation, and an
    untitled one beside it that appears the moment the invitation is answered. So the copy's
    answer is carried onto the occurrence and the copy itself is not drawn.

    A row is the copy when it resolves to the same event as an occurrence does and carries no
    recurrence id of its own. An event with no occurrences beside it is left alone, which is
    every ordinary event.
    """

    siblings: dict[str, list[dict]] = {}
    for event in events:
        if event.get("master_id"):
            siblings.setdefault(event["master_id"], []).append(event)

    duplicates = set()
    for rows in siblings.values():
        by_date: dict[str, list[dict]] = {}
        for row in rows:
            if row.get("recurrence_id"):
                by_date.setdefault(row["recurrence_id"], []).append(row)
        for drawn in by_date.values():
            if len(drawn) < 2:
                continue
            answered = next((row for row in drawn if not row.get("created")), None)
            if answered:
                duplicates.update(row["id"] for row in drawn if row is not answered)

    events = [event for event in events if event["id"] not in duplicates]
    siblings = {
        master_id: [row for row in rows if row["id"] not in duplicates]
        for master_id, rows in siblings.items()
    }

    identities = {identity["email"] for identity in get_participant_identities(account)}
    copies = set()

    for rows in siblings.values():
        occurrences = [row for row in rows if row.get("recurrence_id")]
        own = [row for row in rows if not row.get("recurrence_id")]
        if not occurrences or not own:
            continue

        answer = next(
            (
                participant.get("participation_status")
                for row in own
                for participant in row.get("participants") or []
                if participant.get("email") in identities and participant.get("participation_status")
            ),
            None,
        )
        if answer:
            for row in (row for row in occurrences if row.get("created")):
                for participant in row.get("participants") or []:
                    if participant.get("email") in identities:
                        participant["participation_status"] = answer

        copies.update(row["id"] for row in own)

    return [event for event in events if event["id"] not in copies]


def enrich_participants_with_avatars(events: list[dict]) -> None:
    """Attaches user_image to each participant in-place."""
    unique_emails = list(
        dict.fromkeys(
            participant["email"]
            for event in events
            for participant in event["participants"]
            if participant.get("email")
        )
    )
    if not unique_emails:
        return

    user_data = frappe.db.get_all(
        "User", filters={"email": ["in", list(unique_emails)]}, fields=["email", "user_image"]
    )
    user_images = {u.email: u.user_image for u in user_data if u.user_image}

    for event in events:
        for participant in event["participants"]:
            email = participant.get("email")
            if user_images.get(email):
                participant["user_image"] = user_images[email]


def _with_name(items: list[dict] | None) -> list[dict] | None:
    """Map the formatter's ``_name`` onto the ``name`` key the event payload builders read.

    format_calendar_event emits locations and participants with ``_name`` (the desk field name) and
    the frontend echoes that shape straight back. The payload builders read ``name``, so without
    this every edit rewrote location names as null and replaced each participant's display name
    with their email address - including on partial patches that never mentioned those fields.
    """

    if not items:
        return items

    return [
        {**item, "name": item["_name"]} if "name" not in item and "_name" in item else item for item in items
    ]


@frappe.whitelist()
@dynamic_rate_limit()
def rsvp_calendar_event(account: str, id: str, response: str, recurrence_id: str | None = None) -> None:
    """Records the logged-in user's RSVP (accepted / declined / tentative) on the event.

    Patches only the caller's own participationStatus — unlike edit_calendar_event, which
    rewrites the whole event — and routes the organizer's notification through the custom
    event_response template when custom event invites are enabled (see record_rsvp)."""

    record_rsvp(account, id, response, recurrence_id=recurrence_id)


@frappe.whitelist()
@dynamic_rate_limit()
def edit_calendar_event(account: str, id: str, send_scheduling_messages: bool = False, **kwargs) -> None:
    """Sets the given `EventFields` on an event and keeps every other field as stored.

    The JMAP update replaces the whole event, so what the caller leaves out is read back first.
    Frappe does not check `**kwargs`, hence the explicit parse. On an event the account was
    invited to, only the attendee's own settings may change; see `guest_copy`.
    """

    patch = parse(EventFields, kwargs).model_dump(exclude_unset=True)
    event, fields = _edited(account, id, patch)
    refuse_organiser_changes(account, event, patch)
    write_calendar_event(account, id, event["uid"], fields, send_scheduling_messages)


def _edited(account: str, id: str, patch: dict) -> tuple[dict, EventFields]:
    """The event as stored, and its fields with `patch` laid over them."""

    events = get_calendar_events_by_ids(account, [id])
    if not events:
        frappe.throw(_("Calendar Event {0} not found.").format(frappe.bold(id)), frappe.DoesNotExistError)

    event = events[0]
    stored = {
        **event,
        "calendar_ids": [calendar["calendar_id"] for calendar in event["calendars"]],
        "recurrence_rule": json.loads(event["recurrence_rule"]),
        "alerts": [alert for alert in event["alerts"] if alert["type"] in KNOWN_TRIGGERS],
    }

    def resolve(key):
        return patch[key] if key in patch else stored[key]

    fields = parse(
        EventFields,
        {
            "organizer": event["organizer"],
            "calendar_ids": resolve("calendar_ids"),
            "status": resolve("status"),
            "draft": resolve("draft"),
            "title": resolve("title"),
            "start": resolve("start"),
            "duration": resolve("duration"),
            "time_zone": resolve("time_zone"),
            "recurrence_rule": resolve("recurrence_rule"),
            "show_without_time": resolve("show_without_time"),
            "privacy": resolve("privacy"),
            "free_busy_status": resolve("free_busy_status"),
            "description": resolve("description"),
            "locations": _with_name(resolve("locations")),
            "links": resolve("links"),
            "participants": expand_mailing_list_participants(_with_name(resolve("participants"))),
            "alerts": resolve("alerts"),
            "use_default_alerts": resolve("use_default_alerts"),
            "keywords": resolve("keywords"),
        },
    )
    return event, fields


@frappe.whitelist()
@dynamic_rate_limit()
def split_calendar_event_series(
    account: str,
    master_id: str,
    recurrence_id: str,
    send_scheduling_messages: bool = False,
    **kwargs,
) -> str:
    """Applies an edit to one occurrence of a series and to every occurrence after it.

    JSCalendar has no way to say "from here on": a recurrence rule runs from the event's start,
    and an override speaks for a single date. So the series is cut in two — the original stops
    just before this occurrence, and the edit becomes a new series starting at it. Every calendar
    that offers "this and following" does it this way, and it is why the occurrences before the
    split keep the old title, the old time and their own overrides.

    Occurrences after the split that had been edited on their own keep those edits only when the
    new series still falls on their dates; move the series and they are drawn by the new rule
    like every other occurrence, since there is no date left to hang them on.

    The new series keeps the original's keywords unless the edit names its own, so repeating time
    off stays time off from the split on.

    Returns the id of the series that now owns this occurrence.
    """

    events = get_calendar_events_by_ids(account, [master_id])
    if not events:
        frappe.throw(
            _("Calendar Event {0} not found.").format(frappe.bold(master_id)), frappe.DoesNotExistError
        )

    master = events[0]
    refuse_unless_organiser(account, master.get("organizer"))
    rule = json.loads(master["recurrence_rule"] or "{}")
    if not rule:
        frappe.throw(_("This event does not repeat, so there is nothing following it."))

    fields = parse(EventFields, kwargs).model_dump(exclude_unset=True)
    if not fields.get("calendar_ids"):
        fields["calendar_ids"] = [calendar["calendar_id"] for calendar in master.get("calendars") or []]
    fields.setdefault("organizer", master.get("organizer"))
    fields.setdefault("keywords", master.get("keywords") or None)

    before = _occurrences_before(rule, master["start"], recurrence_id)
    if rule.get("count") is not None and before is None:
        frappe.throw(_("This event's repeat rule could not be read, so it cannot be split here."))

    if before == 0 or recurrence_id == master["start"]:
        edit_calendar_event(account, master_id, send_scheduling_messages=send_scheduling_messages, **fields)
        return master_id

    tail_overrides = _end_series_before(
        account, master_id, rule, before, recurrence_id, send_scheduling_messages
    )

    tail_rule = dict(fields.get("recurrence_rule") or rule)
    if rule.get("count") is not None:
        tail_rule["count"] = max(cint(rule["count"]) - before, 1)
    fields["recurrence_rule"] = tail_rule

    new_id = add_calendar_event(account, send_scheduling_messages=send_scheduling_messages, **fields)

    carried = {rid: override for rid, override in tail_overrides.items() if rid != recurrence_id}
    rule_kept = spoken_rule(fields.get("recurrence_rule")) == spoken_rule(rule)
    if carried and rule_kept and fields.get("start") == recurrence_id:
        jmap_events.set_overrides(get_account_client(account), new_id, carried)

    return new_id


@frappe.whitelist()
@dynamic_rate_limit()
def delete_calendar_event_series_from(
    account: str,
    master_id: str,
    recurrence_id: str,
    send_scheduling_messages: bool = False,
) -> None:
    """Deletes this occurrence of a series and every occurrence after it.

    Which is an edit rather than a delete: the series stops at the occurrence before this one.
    The overrides that belonged to the occurrences being deleted go with them — an override on a
    date the shortened rule no longer generates is not dropped along with it, and RFC 8984 reads
    it as an occurrence in its own right, so an edited occurrence would survive its own deletion
    as an event of its own.
    """

    events = get_calendar_events_by_ids(account, [master_id])
    if not events:
        frappe.throw(
            _("Calendar Event {0} not found.").format(frappe.bold(master_id)), frappe.DoesNotExistError
        )

    master = events[0]
    rule = json.loads(master["recurrence_rule"] or "{}")
    if not rule:
        frappe.throw(_("This event does not repeat, so there is nothing following it."))

    before = _occurrences_before(rule, master["start"], recurrence_id)
    if rule.get("count") is not None and before is None:
        frappe.throw(_("This event's repeat rule could not be read, so it cannot be ended here."))

    if before == 0 or recurrence_id == master["start"]:
        delete_calendar_events(account, [master_id], send_scheduling_messages)
        return

    _end_series_before(account, master_id, rule, before, recurrence_id, send_scheduling_messages)


def _end_series_before(
    account: str,
    master_id: str,
    rule: dict,
    before: int | None,
    recurrence_id: str,
    send_scheduling_messages: bool,
) -> dict:
    """Stops a series at the occurrence before `recurrence_id`, and lifts off what came after.

    Returns the overrides that belonged to the occurrences no longer generated, already removed
    from the series — the caller decides whether they move somewhere else or simply go.
    """

    head_rule = dict(rule)
    if rule.get("count") is not None:
        head_rule["count"] = before
    else:
        head_rule["until"] = _moment_before(recurrence_id)

    event, fields = _edited(account, master_id, {"recurrence_rule": head_rule})
    write_calendar_event(account, master_id, event["uid"], fields, send_scheduling_messages)

    client = get_account_client(account)
    stored = jmap_events.get_events(client, [master_id])
    overrides = (stored[0] if stored else {}).get("recurrenceOverrides") or {}
    tail_overrides = {
        rid: override for rid, override in overrides.items() if not _is_before(rid, recurrence_id)
    }
    if tail_overrides:
        jmap_events.remove_overrides(client, master_id, list(tail_overrides))

    return tail_overrides


def spoken_rule(value: dict | None) -> str:
    """A recurrence rule reduced to what it actually says, for comparing two of them.

    The server normalises what it is sent — dropping "@type" and anything left at its default —
    so a stored rule and the one that produced it are rarely equal as written.
    """

    return json.dumps({k: v for k, v in (value or {}).items() if k != "@type" and v}, sort_keys=True)


def _occurrences_before(rule: dict, start: str, recurrence_id: str) -> int | None:
    """How many of a series' occurrences fall before the given one, or None if it can't be told.

    Expanded locally rather than asked of the server: the answer is needed while the series is
    still whole, and only to split a `count` between the two halves.
    """

    try:
        recur = _build_recurrence_rule(rule)
        if not recur:
            return None

        first = _local(start)
        split = _local(recurrence_id)
        occurrences = rrulestr(f"RRULE:{vRecur(recur).to_ical().decode()}", dtstart=first)
        return len(occurrences.between(first - timedelta(seconds=1), split, inc=False))
    except Exception:
        return None


def _moment_before(recurrence_id: str) -> str:
    """The LocalDateTime a second before an occurrence — where a truncated rule stops."""

    return (_local(recurrence_id) - timedelta(seconds=1)).strftime("%Y-%m-%dT%H:%M:%S")


def _is_before(recurrence_id: str, split: str) -> bool:
    """Whether one occurrence's date falls before another's."""

    try:
        return _local(recurrence_id) < _local(split)
    except ValueError:
        return recurrence_id < split


def _local(value: str) -> datetime:
    """A JSCalendar LocalDateTime as a naive datetime — the zone is the event's, and the same
    for every date being compared here."""

    return datetime.fromisoformat(value.replace("Z", ""))
