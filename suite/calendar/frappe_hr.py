"""A person's holidays and leave from their connected Frappe account (`suite_core.frappe_account`),
as two read-only calendars.

Read from the Frappe site when the person's calendar asks, as them, and kept in the cache for an
hour: a handful of rows that change a few times a year, so nothing is copied into this site and no
job reads the site for people who are not here. Both come from Frappe HR on that site — the
holidays it lists for the person's own employee record, and their own leave applications — so a
site without HR, or a person who is not an employee there, has none.

Holidays come as HR's method for its own app answers them: the employee's holiday list, or their
company's, without weekly offs. Leave is one span per application: approved leave as it is,
leave awaiting approval as tentative, rejected and cancelled leave not at all. Both take the
person's time, so wherever their busy time is read they are busy then (specs/calendar/002).
"""

from datetime import date, datetime, timedelta
from typing import TYPE_CHECKING, Literal, cast
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

import frappe
from frappe import _
from frappe.utils import add_days, get_datetime, getdate, nowdate

from suite.suite_core import frappe_account
from suite.utils import convert_html_to_text
from suite.utils.dt import parse_iso_datetime, utcnow

if TYPE_CHECKING:
    from suite.calendar.api import EventSearchFilters

ACCOUNT = "frappe"

HOLIDAYS = "holidays"
LEAVE = "leave"

COLORS = {HOLIDAYS: "#30a66d", LEAVE: "#db7706"}

CACHE_SECONDS = 3600
FAILED_CACHE_SECONDS = 300
CACHE_PREFIX = "frappe_hr_calendar:"

LEAVE_SHOWN = ("Open", "Approved")

LEAVE_FIELDS = [
    "name",
    "leave_type",
    "from_date",
    "to_date",
    "half_day",
    "half_day_date",
    "status",
    "description",
]

LEAVE_SINCE_DAYS = 400

EMPLOYEE_INFO = "/api/method/hrms.api.get_current_employee_info"
EMPLOYEE_HOLIDAYS = "/api/method/hrms.api.get_holidays_for_employee"
LEAVE_APPLICATIONS = "/api/resource/Leave Application"


def calendar_rows(user: str) -> list[dict]:
    """The two calendars, for a person who has connected their account."""

    if not _shown(user):
        return []
    return [
        {
            "name": f"{ACCOUNT}|{key}",
            "account": ACCOUNT,
            "id": key,
            "_name": _name(key),
            "color": COLORS[key],
            "default": 0,
            "visible": 1,
            "may_write_all": 0,
            "may_delete": 0,
            "include_in_availability": "None",
        }
        for key in (HOLIDAYS, LEAVE)
    ]


def events_in_window(user: str, from_date: str | datetime, to_date: str | datetime) -> list[dict]:
    """The holidays and leave that reach into the window."""

    read = _read(user)
    if read is None:
        return []
    start = getdate(get_datetime(from_date)) - timedelta(days=1)
    end = getdate(get_datetime(to_date)) + timedelta(days=1)
    return [event for event in _events(read) if _reaches(event, start, end)]


def search(
    user: str,
    text: str | None,
    filters: EventSearchFilters,
    time_zone: str | None,
    calendar: str | None = None,
) -> list[dict]:
    """The holidays and leave carrying every word of `text`, as the calendar's search narrows them.

    Nobody is on these events, so a search by attendee or organizer finds none here. The range
    arrives as UTC instants bounding the reader's days, and these are days with no time, so each
    end is read back as the reader's wall clock first.
    """

    if filters.attendee.strip() or filters.organizer.strip():
        return []
    read = _read(user)
    if read is None:
        return []
    try:
        zone = ZoneInfo(time_zone or "UTC")
    except (ZoneInfoNotFoundError, ValueError):
        zone = ZoneInfo("UTC")
    after = _wall_clock(filters.after, zone)
    before = _wall_clock(filters.before, zone)

    words = (text or "").lower().split()
    found = []
    for event in _events(read):
        if calendar and event["calendars"][0]["calendar_id"] != calendar:
            continue
        written = event["title"] if filters.scope == "title" else f"{event['title']} {event['description']}"
        if not all(word in written.lower() for word in words):
            continue
        first, last = _days(event)
        if (after and last < after) or (before and first >= before):
            continue
        found.append(event)
    return found


def _wall_clock(value: str, zone: ZoneInfo) -> date | None:
    if not value:
        return None
    return cast(datetime, parse_iso_datetime(value, zone.key, as_str=False)).date()


def _shown(user: str) -> bool:
    return frappe_account.connection(user) is not None


def _events(read: dict) -> list[dict]:
    stamp = utcnow()
    site_url = read["site_url"]
    return [_holiday(holiday, stamp) for holiday in read["holidays"]] + [
        _leave(leave, site_url, stamp) for leave in read["leave"] if leave.get("status") in LEAVE_SHOWN
    ]


def _read(user: str) -> dict | None:
    """What the Frappe site holds for `user` while they are connected, from the cache, or from the
    site and then kept. Kept per connection: signing in again, as anyone, reads the site afresh.

    A site that cannot be read now answers nothing, kept for a few minutes, so the calendar and
    booking pages do not wait on it again at every look. A sign-in the site has ended takes the
    connection with it (see `frappe_account.get`).
    """

    connection = frappe_account.connection(user)
    if connection is None:
        return None
    key = f"{CACHE_PREFIX}{user}|{connection}"
    if cached := frappe.cache.get_value(key):
        return cached
    try:
        read, keep = _ask(user), CACHE_SECONDS
    except frappe_account.SiteRefused:
        read, keep = {"site_url": "", "holidays": [], "leave": []}, FAILED_CACHE_SECONDS
    except frappe.ValidationError:
        frappe.clear_last_message()
        frappe.log_error(
            title="Frappe account: could not read the site", message=frappe.get_traceback(with_context=False)
        )
        read, keep = {"site_url": "", "holidays": [], "leave": []}, FAILED_CACHE_SECONDS
    frappe.cache.set_value(key, read, expires_in_sec=keep)
    return read


def _ask(user: str) -> dict:
    site_url = frappe_account.status(user)["site_url"]
    try:
        employee = (frappe_account.get(user, EMPLOYEE_INFO) or {}).get("message")
    except frappe_account.SiteNotFound:
        employee = None
    if not isinstance(employee, dict) or not employee.get("name"):
        return {"site_url": site_url, "holidays": [], "leave": []}

    holidays = (frappe_account.get(user, EMPLOYEE_HOLIDAYS, {"employee": employee["name"]}) or {}).get(
        "message"
    ) or []
    leave = (
        frappe_account.get(
            user,
            LEAVE_APPLICATIONS,
            {
                "fields": frappe.as_json(LEAVE_FIELDS),
                "filters": frappe.as_json(
                    [
                        ["employee", "=", employee["name"]],
                        ["status", "in", list(LEAVE_SHOWN)],
                        ["to_date", ">=", add_days(nowdate(), -LEAVE_SINCE_DAYS)],
                    ]
                ),
                "order_by": "from_date asc",
                "limit_page_length": 1000,
            },
        )
        or {}
    ).get("data") or []
    return {"site_url": site_url, "holidays": holidays, "leave": leave}


def _holiday(holiday: dict, stamp: str) -> dict:
    day = getdate(holiday["holiday_date"])
    title = convert_html_to_text(holiday.get("description") or "").strip() or _("Holiday")
    return _event(HOLIDAYS, f"holiday-{day:%Y%m%d}", title, day, 1, "", "Confirmed", stamp)


def _leave(leave: dict, site_url: str, stamp: str) -> dict:
    first, last = getdate(leave["from_date"]), getdate(leave["to_date"])
    half_day = leave.get("half_day") and leave.get("half_day_date")
    title = leave.get("leave_type") or _("Leave")
    if half_day and first == last:
        title = _("{0} (half day)").format(title)

    lines = []
    if leave.get("status") == "Open":
        lines.append(_("Awaiting approval"))
    if half_day and first != last:
        lines.append(_("Half day on {0}").format(frappe.format(getdate(leave["half_day_date"]), "Date")))
    if reason := (leave.get("description") or "").strip():
        lines.append(reason)
    lines.append(_("Open in ERPNext: {0}").format(f"{site_url}/app/leave-application/{leave['name']}"))

    status = "Tentative" if leave.get("status") == "Open" else "Confirmed"
    days = (last - first).days + 1
    return _event(LEAVE, f"leave-{leave['name']}", title, first, days, "\n\n".join(lines), status, stamp)


def _event(
    calendar: str,
    id: str,
    title: str,
    first: date,
    days: int,
    description: str,
    status: Literal["Confirmed", "Tentative"],
    stamp: str,
) -> dict:
    """One all-day event, in the shape the app reads events in. The fields an event on the mail
    server carries and these never have are present and empty: the app reads one shape."""

    return {
        "name": f"{ACCOUNT}|{id}",
        "account": ACCOUNT,
        "id": id,
        "uid": f"{ACCOUNT}-{id}",
        "recurrence_id": None,
        "created": None,
        "organizer": "",
        "calendars": [
            {
                "calendar": f"{ACCOUNT}|{calendar}",
                "calendar_id": calendar,
                "calendar_name": _name(calendar),
                "color": COLORS[calendar],
            }
        ],
        "status": status,
        "draft": 0,
        "title": title,
        "start": f"{first:%Y-%m-%d}T00:00:00",
        "duration": f"P{max(days, 1)}D",
        "time_zone": "",
        "recurrence_id_time_zone": "",
        "recurrence_rule": "{}",
        "show_without_time": 1,
        "privacy": "",
        "free_busy_status": "Busy",
        "description": description,
        "locations": [],
        "links": [],
        "participants": [],
        "alerts": [],
        "use_default_alerts": 0,
        "created_utc": stamp,
        "updated_utc": stamp,
        "origin": False,
        "may_invite_self": 0,
        "may_invite_others": 0,
        "hide_attendees": 0,
        "creation": stamp,
        "modified": stamp,
        "sequence": 0,
        "keywords": [],
    }


def _days(event: dict) -> tuple[date, date]:
    first = getdate(event["start"][:10])
    return first, first + timedelta(days=int(event["duration"][1:-1]) - 1)


def _reaches(event: dict, start: date, end: date) -> bool:
    first, last = _days(event)
    return first <= end and last >= start


def _name(key: str) -> str:
    return _("Holidays") if key == HOLIDAYS else _("Leave")
