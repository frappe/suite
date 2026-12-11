"""A person's holidays and leave from their connected Frappe account (`suite_core.frappe_account`),
as two read-only calendars.

Read from the Frappe site when the person's calendar asks, as them, and kept in the cache for an
hour: a handful of rows that change a few times a year, so nothing is copied into this site and no
job reads the site for people who are not here. Both come from Frappe HR on that site — the
holidays it lists for the person's own employee record, and their own leave applications — so a
site without HR, or a person who is not an employee there, has none.

Holidays come as HR's method for its own app answers them: the employee's holiday list, or their
company's, without weekly offs. Leave is one span per application: approved leave as it is,
leave awaiting approval as tentative, rejected and cancelled leave not at all. Holidays and
approved leave take the person's time, so wherever their busy time is read they are busy then
(specs/calendar/002); leave awaiting approval leaves them free until it is approved.
"""

import hashlib
from collections.abc import Callable
from datetime import date, datetime, timedelta
from typing import TYPE_CHECKING, Literal, NotRequired, TypedDict, cast
from urllib.parse import quote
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
    "leave_approver",
    "leave_approver_name",
    "docstatus",
    "owner",
]

LEAVE_SINCE_DAYS = 400
ACTIONS_SINCE_DAYS = 30

EMPLOYEE_INFO = "/api/method/hrms.api.get_current_employee_info"
EMPLOYEE_HOLIDAYS = "/api/method/hrms.api.get_holidays_for_employee"
LEAVE_APPLICATIONS = "/api/resource/Leave Application"
LEAVE_DETAILS = "/api/method/hrms.hr.doctype.leave_application.leave_application.get_leave_details"
LEAVE_DAYS = "/api/method/hrms.hr.doctype.leave_application.leave_application.get_number_of_leave_days"
LEAVE_APPROVER = "/api/method/hrms.api.get_leave_approval_details"
LEAVE_TYPES = "/api/resource/Leave Type"
HOLIDAYS_BETWEEN = "/api/method/hrms.hr.doctype.leave_application.leave_application.get_holidays"
DOCUMENT = "/api/method/frappe.client.get"
DOCTYPE = "/api/method/frappe.desk.form.load.getdoctype"
DOCUMENT_FORM = "/api/method/frappe.desk.form.load.getdoc"
SUBMIT = "/api/method/frappe.client.submit"
CANCEL = "/api/method/frappe.client.cancel"
DELETE = "/api/method/frappe.client.delete"

LEAVE_DOCTYPE = "Leave Application"

UNSUBMITTED_ACTIONS = {"approve": "submit", "delete": "delete"}
SUBMITTED_ACTIONS = {"cancel": "cancel"}

DAYS_OFF_CACHE_SECONDS = 86400


class NotAnEmployee(frappe.ValidationError):
    """The person's account on the Frappe site has no employee record in Frappe HR, or the site has
    no Frappe HR."""


class LeaveType(TypedDict):
    name: str
    balance: float | None
    counts_holidays: bool | None


class LeaveApprover(TypedDict):
    email: str
    full_name: str


class LeaveForm(TypedDict):
    leave_types: list[LeaveType]
    approver: LeaveApprover | None
    approvers: list[LeaveApprover]
    reason_required: bool


class DaysOff(TypedDict):
    days_off: list[str] | None


class LeaveRequest(TypedDict):
    leave_type: str
    from_date: str
    to_date: str
    half_day_date: str | None
    reason: str
    approver: NotRequired[str | None]


class LeaveApplied(TypedDict):
    name: str
    status: str
    url: str


LeaveAction = Literal["approve", "cancel", "delete"]


class LeaveActions(TypedDict):
    approve: bool
    cancel: bool
    delete: bool


NOTHING_ALLOWED: LeaveActions = {"approve": False, "cancel": False, "delete": False}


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


def events_with_actions(user: str, from_date: str | datetime, to_date: str | datetime) -> list[dict]:
    """The holidays and leave that reach into the window, as `events_in_window` gives them, each
    of the person's own leave with what the site lets them do to it."""

    allowed = _leave_actions(user)
    return [
        {**event, "may_act": allowed.get(event["id"], NOTHING_ALLOWED)}
        for event in events_in_window(user, from_date, to_date)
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
    except ZoneInfoNotFoundError, ValueError:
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


def leave_form(user: str, on: str) -> LeaveForm:
    """What the person may apply for from `on`: each leave type they hold, with what is left of it,
    and leave without pay, which has no balance; who approves their leave, as HR names them; and
    everyone HR lets them send it to instead, the one it names among them; and whether the site
    asks for a reason.

    Read from the site at each ask, as the person, so a balance is never one the site has moved
    on from. Refuses with `NotAnEmployee` when the site has no employee record for them.
    """

    employee = _employee(user)
    details = _message(frappe_account.get(user, LEAVE_DETAILS, {"employee": employee, "date": on})) or {}
    held = details.get("leave_allocation") or {}
    names = list(held) + [name for name in details.get("lwps") or [] if name not in held]
    counting = _counting_holidays(user, names)
    types: list[LeaveType] = [
        {
            "name": name,
            "balance": float(held[name].get("remaining_leaves") or 0) if name in held else None,
            "counts_holidays": None if counting is None else name in counting,
        }
        for name in names
    ]

    approver, approvers = _approvers(user, employee)
    return {
        "leave_types": types,
        "approver": approver,
        "approvers": approvers,
        "reason_required": _reason_required(user),
    }


def _approvers(user: str, employee: str) -> tuple[LeaveApprover | None, list[LeaveApprover]]:
    """Who HR names to approve the employee's leave, and everyone it lets them send it to instead,
    the one it names among them."""

    approval = _message(frappe_account.get(user, LEAVE_APPROVER, {"employee": employee})) or {}
    approver: LeaveApprover | None = None
    if email := approval.get("leave_approver"):
        approver = {"email": email, "full_name": approval.get("leave_approver_name") or email}
    approvers: list[LeaveApprover] = [
        {"email": row["name"], "full_name": row.get("full_name") or row["name"]}
        for row in approval.get("department_approvers") or []
        if row.get("name")
    ]
    if approver and all(other["email"] != approver["email"] for other in approvers):
        approvers.insert(0, approver)
    return approver, approvers


def _reason_required(user: str) -> bool:
    """Whether the site makes a leave application's reason mandatory, as its form for the doctype
    says once its own changes are applied. Kept for a day per connection; a site that will not say
    asks for none for a few minutes, and refuses the application in its own words if it does."""

    def ask() -> tuple[bool, int]:
        try:
            docs = (frappe_account.get(user, DOCTYPE, {"doctype": LEAVE_DOCTYPE}) or {}).get("docs") or []
        except frappe.ValidationError:
            frappe.clear_last_message()
            return False, FAILED_CACHE_SECONDS
        form = next((doc for doc in docs if doc.get("name") == LEAVE_DOCTYPE), {})
        fields = form.get("fields") or []
        required = any(field.get("fieldname") == "description" and field.get("reqd") for field in fields)
        return required, DAYS_OFF_CACHE_SECONDS

    return _kept(user, "reason-required", ask)


def days_off(user: str, year: int) -> DaysOff:
    """Every day in `year` the person is off: the holidays HR lists for them and their weekly
    offs, so Calendar can count leave days as HR does without asking at every pick.

    HR tells an employee their holidays but not their weekly offs, only how many days off fall
    between two dates. So the weekdays off are found from a week with no holiday in it, one day
    at a time, and the year's count from HR must then match: a holiday list whose weekly offs
    are not the same each week, such as alternate Saturdays, gives None, and the days are
    counted by HR instead. Kept for a day per connection, or a few minutes when the site would
    not say.
    """

    def ask() -> tuple[DaysOff, int]:
        try:
            return {"days_off": _days_off(user, year)}, DAYS_OFF_CACHE_SECONDS
        except frappe.ValidationError:
            frappe.clear_last_message()
            return {"days_off": None}, FAILED_CACHE_SECONDS

    return _kept(user, f"days-off|{year}", ask)


def leave_days(user: str, leave_type: str, from_date: str, to_date: str, half_day_date: str | None) -> float:
    """How many days of `leave_type` HR counts from `from_date` to `to_date`: holidays are not
    counted unless the leave type counts them, and a half day counts as half."""

    employee = _employee(user)
    days = frappe_account.get(
        user,
        LEAVE_DAYS,
        {
            "employee": employee,
            "leave_type": leave_type,
            "from_date": from_date,
            "to_date": to_date,
            "half_day": 1 if half_day_date else 0,
            "half_day_date": half_day_date or "",
        },
    )
    return float(_message(days) or 0)


def apply_for_leave(user: str, request: LeaveRequest) -> LeaveApplied:
    """Applies for leave on the Frappe site as the person, as HR's own form would: Open, sent to
    the approver they picked from those HR offers, or the one HR names for them. HR checks it by
    its own rules (balance, overlapping leave, a missing approver) and its refusal is passed on in
    its words, as `SiteSaidNo`.

    The leave calendar is read afresh afterwards, so the application shows there at once, as
    awaiting approval.
    """

    employee = _employee(user)
    approver, approvers = _approvers(user, employee)
    if picked := request.get("approver"):
        approver = next((offered for offered in approvers if offered["email"] == picked), None)
        if not approver:
            frappe.throw(_("{0} cannot approve your leave.").format(picked))
    half_day_date = request.get("half_day_date")
    applied = _message(
        frappe_account.post(
            user,
            LEAVE_APPLICATIONS,
            {
                "employee": employee,
                "leave_type": request["leave_type"],
                "from_date": request["from_date"],
                "to_date": request["to_date"],
                "half_day": 1 if half_day_date else 0,
                "half_day_date": half_day_date or None,
                "description": request.get("reason") or "",
                "leave_approver": approver["email"] if approver else None,
                "status": "Open",
                "posting_date": nowdate(),
            },
        ),
        key="data",
    )
    if not isinstance(applied, dict) or not applied.get("name"):
        frappe.throw(_("The Frappe site did not say it took the leave application."))

    _forget_read(user)
    site_url = frappe_account.status(user)["site_url"]
    return {
        "name": applied["name"],
        "status": applied.get("status") or "Open",
        "url": f"{site_url}/app/leave-application/{quote(applied['name'], safe='')}",
    }


def act_on_leave(user: str, name: str, action: LeaveAction) -> None:
    """Approves, cancels or deletes the person's own leave application `name` on the site, as
    them, so the site holds them to its permissions and HR to its rules. A refusal is passed on
    in the site's words, as `SiteSaidNo`.

    Approving is what HR's own form does: the application as the site holds it now, if it still
    awaits approval there, marked Approved and submitted. The leave calendar is read afresh afterwards.
    """

    if action not in _actions(_own_leave(user, name)):
        frappe.throw(_("This leave application can no longer be changed that way."))
    if action == "approve":
        held = _message(frappe_account.get(user, DOCUMENT, {"doctype": LEAVE_DOCTYPE, "name": name}))
        if not isinstance(held, dict) or held.get("name") != name:
            frappe.throw(_("The Frappe site did not hand back the leave application."))
        if "approve" not in _actions(held):
            _forget_read(user)
            frappe.throw(_("This leave application can no longer be changed that way."))
        frappe_account.post(user, SUBMIT, {"doc": {**held, "status": "Approved"}})
    else:
        path = CANCEL if action == "cancel" else DELETE
        frappe_account.post(user, path, {"doctype": LEAVE_DOCTYPE, "name": name})

    _forget_read(user)


def _own_leave(user: str, name: str) -> dict:
    """The person's own leave application `name`, as Calendar draws it: read by their employee
    record, so nobody reaches another person's leave by naming it."""

    leave = next((row for row in (_read(user) or {}).get("leave") or [] if row.get("name") == name), None)
    if leave is None:
        frappe.throw(_("You have no such leave application."))
    return leave


def _permissions(user: str, name: str) -> dict:
    """The permissions the site gives the person on leave application `name`, as its form for the
    document lists them, or none when the site will not say."""

    try:
        answer = frappe_account.get(user, DOCUMENT_FORM, {"doctype": LEAVE_DOCTYPE, "name": name}) or {}
    except frappe.ValidationError:
        frappe.clear_last_message()
        return {}
    permissions = (answer.get("docinfo") or {}).get("permissions")
    return permissions if isinstance(permissions, dict) else {}


def _employee(user: str) -> str:
    """The person's employee record on the connected site. Kept per connection, as `_read` keeps
    what it reads, so each ask of the leave form makes one call fewer to the site."""

    def ask() -> tuple[str, int]:
        try:
            employee = _message(frappe_account.get(user, EMPLOYEE_INFO))
        except frappe_account.SiteNotFound:
            employee = None
        if not isinstance(employee, dict) or not employee.get("name"):
            raise NotAnEmployee(_("You have no employee record in Frappe HR on the connected site."))
        return employee["name"], CACHE_SECONDS

    return _kept(user, "employee", ask)


def _counting_holidays(user: str, names: list[str]) -> set[str] | None:
    """Which of the leave types `names` count holidays as leave days, or None when the site
    would not say."""

    if not names:
        return set()
    try:
        rows = (
            frappe_account.get(
                user,
                LEAVE_TYPES,
                {
                    "fields": frappe.as_json(["name", "include_holiday"]),
                    "filters": frappe.as_json([["name", "in", names]]),
                    "limit_page_length": len(names),
                },
            )
            or {}
        ).get("data")
    except frappe.ValidationError:
        frappe.clear_last_message()
        return None
    if not isinstance(rows, list):
        return None
    return {row["name"] for row in rows if row.get("include_holiday")}


def _days_off(user: str, year: int) -> list[str] | None:
    employee = _employee(user)
    first, last = date(year, 1, 1), date(year, 12, 31)
    listed = {
        day
        for holiday in (_read(user) or {}).get("holidays") or []
        if first <= (day := getdate(holiday["holiday_date"])) <= last
    }
    week = next(
        (
            days
            for start in range(7 - first.weekday(), 359, 7)
            if not listed & set(days := [first + timedelta(days=start + n) for n in range(7)])
        ),
        None,
    )
    if week is None:
        return None
    weekdays_off = {day.weekday() for day in week if _holidays_between(user, employee, day, day)}
    found = listed | {
        first + timedelta(days=n)
        for n in range((last - first).days + 1)
        if (first + timedelta(days=n)).weekday() in weekdays_off
    }
    if _holidays_between(user, employee, first, last) != len(found):
        return None
    return sorted(day.isoformat() for day in found)


def _holidays_between(user: str, employee: str, first: date, last: date) -> int:
    answer = frappe_account.get(
        user,
        HOLIDAYS_BETWEEN,
        {"employee": employee, "from_date": first.isoformat(), "to_date": last.isoformat()},
    )
    return int(_message(answer) or 0)


def _message(answer, key: str = "message"):
    return answer.get(key) if isinstance(answer, dict) else None


def _kept[T](user: str, name: str, ask: Callable[[], tuple[T, int]]) -> T:
    """What `ask` answers for the person's connection, kept under `name` for as many seconds as it
    says and read from there while it lasts. A refusal it raises is kept nowhere, and with no
    connection nothing is kept."""

    connection = frappe_account.connection(user)
    key = f"{_cache_key(user, connection)}|{name}" if connection else None
    if key and (cached := frappe.cache.get_value(key)) is not None:
        return cached
    value, seconds = ask()
    if key:
        frappe.cache.set_value(key, value, expires_in_sec=seconds)
    return value


def _forget_read(user: str) -> None:
    if connection := frappe_account.connection(user):
        frappe.cache.delete_value(_cache_key(user, connection))


def _cache_key(user: str, connection: str) -> str:
    return f"{CACHE_PREFIX}{user}|{connection}"


def _wall_clock(value: str, zone: ZoneInfo) -> date | None:
    if not value:
        return None
    return cast(datetime, parse_iso_datetime(value, zone.key, as_str=False)).date()


def _shown(user: str) -> bool:
    return frappe_account.connection(user) is not None


def _events(read: dict) -> list[dict]:
    stamp = utcnow()
    return [_holiday(holiday, stamp) for holiday in read["holidays"]] + [
        _leave(leave, stamp) for leave in read["leave"] if leave.get("status") in LEAVE_SHOWN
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
    key = _cache_key(user, connection)
    if cached := frappe.cache.get_value(key):
        return cached
    try:
        read, keep = _ask(user), CACHE_SECONDS
    except frappe_account.SiteRefused:
        read, keep = {"holidays": [], "leave": []}, FAILED_CACHE_SECONDS
    except frappe.ValidationError:
        frappe.clear_last_message()
        frappe.log_error(
            title="Frappe account: could not read the site", message=frappe.get_traceback(with_context=False)
        )
        read, keep = {"holidays": [], "leave": []}, FAILED_CACHE_SECONDS
    frappe.cache.set_value(key, read, expires_in_sec=keep)
    return read


def _ask(user: str) -> dict:
    try:
        employee = _employee(user)
    except NotAnEmployee:
        return {"holidays": [], "leave": []}

    holidays = (frappe_account.get(user, EMPLOYEE_HOLIDAYS, {"employee": employee}) or {}).get(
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
                        ["employee", "=", employee],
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
    return {"holidays": holidays, "leave": leave}


def _leave_actions(user: str) -> dict[str, LeaveActions]:
    """What the person may do to each of their leave applications Calendar offers actions on, by
    event id. Asked of the site apart from the read, so nothing reading busy times, such as a
    booking page, waits for it; kept as long as the read, under a key that changes whenever the
    leave read does."""

    since = add_days(nowdate(), -ACTIONS_SINCE_DAYS)
    acted_on = [
        row
        for row in (_read(user) or {}).get("leave") or []
        if row.get("status") == "Open" or str(row.get("to_date") or "") >= since
    ]
    if not acted_on:
        return {}
    held = "|".join(
        f"{row['name']}:{row.get('status')}:{row.get('docstatus')}:{row.get('owner')}" for row in acted_on
    )

    def ask() -> tuple[dict[str, LeaveActions], int]:
        permissions: dict[str, dict] = {}
        found: dict[str, LeaveActions] = {}
        for row in acted_on:
            owner = row.get("owner") or ""
            if owner not in permissions:
                permissions[owner] = _permissions(user, row["name"])
            found[f"leave-{row['name']}"] = _permitted(row, permissions[owner])
        return found, CACHE_SECONDS

    return _kept(user, f"actions|{hashlib.sha256(held.encode()).hexdigest()}", ask)


def _permitted(leave: dict, permissions: dict) -> LeaveActions:
    """What the person may do to their leave application from Calendar: approve it or delete it
    while it awaits approval, cancel it once approved, as far as `permissions` allow.

    The site is asked once for the permissions it gives the person on an application, and once
    more for each other person who made one of theirs, as it gives them alike on every
    application one person made, so a role they have there shows here and one they lack does
    not. A rule of HR's beyond permissions, such as no approving one's own leave, is met when they
    act, and passed on in HR's words. Sent with the events, so the calendar has it before anyone
    looks: for all leave awaiting approval, and approved leave that ended no more than a month ago.
    """

    asks = _actions(leave)
    return {
        "approve": "approve" in asks and bool(permissions.get(asks["approve"])),
        "cancel": "cancel" in asks and bool(permissions.get(asks["cancel"])),
        "delete": "delete" in asks and bool(permissions.get(asks["delete"])),
    }


def _actions(leave: dict) -> dict[str, str]:
    """What may be done to `leave`, each with the permission it takes on the site: leave awaiting
    approval, or approved and not yet submitted, may be approved or deleted; submitted leave may
    be cancelled."""

    if leave.get("status") == "Open" or (leave.get("status") == "Approved" and not leave.get("docstatus")):
        return UNSUBMITTED_ACTIONS
    if leave.get("status") == "Approved":
        return SUBMITTED_ACTIONS
    return {}


def _holiday(holiday: dict, stamp: str) -> dict:
    day = getdate(holiday["holiday_date"])
    title = convert_html_to_text(holiday.get("description") or "").strip() or _("Holiday")
    return _event(HOLIDAYS, f"holiday-{day:%Y%m%d}", title, day, 1, "", "Confirmed", stamp)


def _leave(leave: dict, stamp: str) -> dict:
    first, last = getdate(leave["from_date"]), getdate(leave["to_date"])
    half_day = leave.get("half_day") and leave.get("half_day_date")
    title = leave.get("leave_type") or _("Leave")
    if half_day and first == last:
        title = _("{0} (half day)").format(title)

    lines = []
    if half_day and first != last:
        lines.append(_("Half day on {0}").format(frappe.format(getdate(leave["half_day_date"]), "Date")))
    if reason := (leave.get("description") or "").strip():
        lines.append(reason)

    status = "Tentative" if leave.get("status") == "Open" else "Confirmed"
    days = (last - first).days + 1
    event = _event(LEAVE, f"leave-{leave['name']}", title, first, days, "\n\n".join(lines), status, stamp)
    return {
        **event,
        "free_busy_status": "Free" if status == "Tentative" else "Busy",
        "approver": leave.get("leave_approver_name") or leave.get("leave_approver") or "",
    }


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
        "may_act": NOTHING_ALLOWED,
        "approver": "",
    }


def _days(event: dict) -> tuple[date, date]:
    first = getdate(event["start"][:10])
    return first, first + timedelta(days=int(event["duration"][1:-1]) - 1)


def _reaches(event: dict, start: date, end: date) -> bool:
    first, last = _days(event)
    return first <= end and last >= start


def _name(key: str) -> str:
    return _("Holidays") if key == HOLIDAYS else _("Leave")
