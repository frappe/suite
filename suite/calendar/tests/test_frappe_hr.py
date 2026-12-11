# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from datetime import UTC, datetime, timedelta
from unittest.mock import patch
from zoneinfo import ZoneInfo

import frappe
from frappe.utils import add_days, getdate, nowdate

from suite.calendar import frappe_hr
from suite.calendar.api import EventSearchFilters
from suite.calendar.booking.busy import HostEvents, taken_spans
from suite.calendar.booking.slots import Host, Span
from suite.suite_core import frappe_account
from suite.suite_core.frappe_account import oauth
from suite.suite_core.test_frappe_account import SITE, FakeFrappeSite, FrappeAccountTestCase


def holiday(day: str, description: str) -> dict:
    return {"name": f"H-{day}", "holiday_date": day, "description": description}


def leave(name: str, first: str, last: str, status: str = "Approved", **fields) -> dict:
    return {
        "name": name,
        "leave_type": "Privilege Leave",
        "from_date": first,
        "to_date": last,
        "half_day": 0,
        "half_day_date": None,
        "status": status,
        "description": "",
        **fields,
    }


def search_filters(**fields) -> EventSearchFilters:
    return EventSearchFilters(**fields)


class IntegrationTestHolidaysAndLeave(FrappeAccountTestCase):
    """What the calendar draws from a connected account."""

    def setUp(self) -> None:
        super().setUp()
        self.employee = {"name": "HR-EMP-0001", "user_id": "employee@erp.example.com"}
        self.holidays = []
        self.leave = []
        self.addCleanup(frappe.cache.delete_keys, frappe_hr.CACHE_PREFIX)

    def connect(self, user: str | None = None) -> None:
        self.site.pages = {
            frappe_hr.EMPLOYEE_INFO: {"message": self.employee},
            frappe_hr.EMPLOYEE_HOLIDAYS: {"message": self.holidays},
            frappe_hr.LEAVE_APPLICATIONS: {"data": self.leave},
        }
        super().connect(user)

    def drawn(self, start: str = "2026-01-01", end: str = "2026-12-31") -> list[dict]:
        with self.site.serving():
            return frappe_hr.events_in_window(self.user, start, end)

    def test_holidays_and_leave_are_drawn_as_whole_days(self):
        self.holidays = [holiday("2026-10-02", "<p>Gandhi Jayanti</p>")]
        self.leave = [
            leave("LV-1", "2026-11-02", "2026-11-04"),
            leave("LV-2", "2026-11-20", "2026-11-20", half_day=1, half_day_date="2026-11-20"),
        ]
        self.connect()

        drawn = {event["title"]: event for event in self.drawn()}

        self.assertEqual(set(drawn), {"Gandhi Jayanti", "Privilege Leave", "Privilege Leave (half day)"})
        self.assertEqual(
            (drawn["Gandhi Jayanti"]["start"], drawn["Gandhi Jayanti"]["duration"]),
            ("2026-10-02T00:00:00", "P1D"),
        )
        self.assertEqual(
            (drawn["Privilege Leave"]["start"], drawn["Privilege Leave"]["duration"]),
            ("2026-11-02T00:00:00", "P3D"),
        )

    def test_leave_awaiting_approval_is_tentative_and_refused_leave_is_not_drawn(self):
        self.leave = [
            leave("LV-1", "2026-11-02", "2026-11-02", status="Open", leave_approver_name="Jordan Ellis"),
            leave("LV-2", "2026-11-09", "2026-11-09", status="Rejected"),
            leave("LV-3", "2026-11-16", "2026-11-16", status="Cancelled"),
        ]
        self.connect()

        [drawn] = self.drawn()

        self.assertEqual((drawn["id"], drawn["status"]), ("leave-LV-1", "Tentative"))
        self.assertEqual(drawn["approver"], "Jordan Ellis")

    def test_holidays_and_approved_leave_make_the_person_away_and_leave_awaiting_approval_does_not(self):
        self.holidays = [holiday("2026-10-02", "Gandhi Jayanti")]
        self.leave = [
            leave("LV-1", "2026-11-02", "2026-11-03", status="Approved"),
            leave("LV-2", "2026-11-16", "2026-11-17", status="Open"),
        ]
        self.connect()
        frappe.db.set_value("User", self.user, "time_zone", "Asia/Kolkata")
        nothing_on_the_mail_server = HostEvents("mail", [], {}, frozenset())

        with (
            self.site.serving(),
            patch("suite.calendar.booking.busy.read_host_events", return_value=nothing_on_the_mail_server),
        ):
            taken = taken_spans(
                Host(self.user, "mail|"), datetime(2026, 10, 1, tzinfo=UTC), datetime(2026, 12, 1, tzinfo=UTC)
            )

        kolkata = ZoneInfo("Asia/Kolkata")
        self.assertEqual(
            taken,
            [
                (Span(datetime(2026, 10, 2, tzinfo=kolkata), datetime(2026, 10, 3, tzinfo=kolkata)), True),
                (Span(datetime(2026, 11, 2, tzinfo=kolkata), datetime(2026, 11, 4, tzinfo=kolkata)), True),
            ],
        )

    def test_only_what_reaches_into_the_window_is_drawn(self):
        self.leave = [
            leave("LV-1", "2026-10-30", "2026-11-02"),
            leave("LV-2", "2026-12-20", "2026-12-21"),
        ]
        self.connect()

        self.assertEqual([event["id"] for event in self.drawn("2026-11-01", "2026-11-30")], ["leave-LV-1"])

    def test_the_site_is_asked_once_an_hour_and_again_after_reconnecting(self):
        self.holidays = [holiday("2026-10-02", "Gandhi Jayanti")]
        self.connect()

        self.drawn()
        self.drawn()
        self.assertEqual(self.site.asked.count(frappe_hr.EMPLOYEE_HOLIDAYS), 1)

        with self.site.serving():
            oauth.disconnect(self.user)
        self.connect()
        self.drawn()
        self.assertEqual(self.site.asked.count(frappe_hr.EMPLOYEE_HOLIDAYS), 2)

    def test_a_site_without_hr_draws_nothing_and_keeps_the_connection(self):
        self.connect()
        self.site.pages = {}

        self.assertEqual(self.drawn(), [])
        self.assertTrue(frappe.db.exists(oauth.ACCOUNT, self.user))

    def test_a_site_that_cannot_be_reached_is_not_asked_again_at_every_look(self):
        self.connect()
        self.site.down = True

        self.assertEqual(self.drawn(), [])
        self.assertEqual(self.drawn(), [])
        self.assertEqual(self.site.asked.count(frappe_hr.EMPLOYEE_INFO), 1)
        self.assertTrue(frappe.db.exists(oauth.ACCOUNT, self.user))

    def test_someone_who_has_not_connected_has_no_calendars_and_the_site_is_not_asked(self):
        with self.site.serving():
            self.assertEqual(frappe_hr.calendar_rows(self.user), [])
            self.assertEqual(frappe_hr.events_in_window(self.user, "2026-01-01", "2026-12-31"), [])
        self.assertEqual(self.site.asked, [])

    def test_search_matches_every_word_on_the_calendar_named(self):
        self.holidays = [holiday("2026-10-02", "Gandhi Jayanti"), holiday("2026-12-25", "Christmas")]
        self.leave = [leave("LV-1", "2026-11-02", "2026-11-02", description="Gandhi trip")]
        self.connect()

        with self.site.serving():
            everywhere = frappe_hr.search(self.user, "gandhi", search_filters(), "UTC")
            holidays_only = frappe_hr.search(self.user, "gandhi", search_filters(), "UTC", frappe_hr.HOLIDAYS)
            by_title = frappe_hr.search(self.user, "gandhi", search_filters(scope="title"), "UTC")

        self.assertEqual({event["id"] for event in everywhere}, {"holiday-20261002", "leave-LV-1"})
        self.assertEqual([event["id"] for event in holidays_only], ["holiday-20261002"])
        self.assertEqual([event["id"] for event in by_title], ["holiday-20261002"])


class IntegrationTestApplyingForLeave(FrappeAccountTestCase):
    """Applying for leave on the connected site from Calendar."""

    def setUp(self) -> None:
        super().setUp()
        self.leave: list[dict] = []
        self.addCleanup(frappe.cache.delete_keys, frappe_hr.CACHE_PREFIX)
        self.site.pages = {
            frappe_hr.EMPLOYEE_INFO: {"message": {"name": "HR-EMP-0001"}},
            frappe_hr.EMPLOYEE_HOLIDAYS: {"message": []},
            frappe_hr.LEAVE_APPLICATIONS: {"data": self.leave},
            frappe_hr.LEAVE_DETAILS: {
                "message": {
                    "leave_allocation": {
                        "Casual Leave": {"total_leaves": 12, "remaining_leaves": 4.5},
                        "Sick Leave": {"total_leaves": 8, "remaining_leaves": 8},
                    },
                    "lwps": ["Leave Without Pay"],
                }
            },
            frappe_hr.LEAVE_TYPES: {"data": [{"name": "Sick Leave", "include_holiday": 1}]},
            frappe_hr.LEAVE_APPROVER: {
                "message": {
                    "leave_approver": "jordan@erp.example.com",
                    "leave_approver_name": "Jordan Ellis",
                    "department_approvers": [
                        {"name": "priya@erp.example.com", "full_name": "Priya Nair"},
                        {"name": "jordan@erp.example.com", "full_name": "Jordan Ellis"},
                    ],
                }
            },
        }
        self.connect()

    def drawn(self) -> list[dict]:
        with self.site.serving():
            return frappe_hr.events_in_window(self.user, "2026-12-01", "2026-12-31")

    def apply(self, **fields) -> frappe_hr.LeaveApplied:
        request: frappe_hr.LeaveRequest = {
            "leave_type": "Casual Leave",
            "from_date": "2026-12-21",
            "to_date": "2026-12-23",
            "half_day_date": None,
            "reason": "Family visit",
            **fields,
        }
        with self.site.serving():
            return frappe_hr.apply_for_leave(self.user, request)

    def test_the_form_offers_each_leave_type_held_with_what_is_left_and_leave_without_pay(self):
        with self.site.serving():
            form = frappe_hr.leave_form(self.user, "2026-12-21")

        self.assertEqual(
            form["leave_types"],
            [
                {"name": "Casual Leave", "balance": 4.5, "counts_holidays": False},
                {"name": "Sick Leave", "balance": 8.0, "counts_holidays": True},
                {"name": "Leave Without Pay", "balance": None, "counts_holidays": False},
            ],
        )
        self.assertEqual(form["approver"], {"email": "jordan@erp.example.com", "full_name": "Jordan Ellis"})
        self.assertEqual(
            form["approvers"],
            [
                {"email": "priya@erp.example.com", "full_name": "Priya Nair"},
                {"email": "jordan@erp.example.com", "full_name": "Jordan Ellis"},
            ],
        )
        self.assertFalse(form["reason_required"])

    def test_the_form_asks_for_a_reason_when_the_site_makes_it_mandatory(self):
        self.site.pages[frappe_hr.DOCTYPE] = {
            "docs": [
                {
                    "name": "Leave Application",
                    "fields": [
                        {"fieldname": "leave_approver", "reqd": 0},
                        {"fieldname": "description", "reqd": 1},
                    ],
                }
            ]
        }
        with self.site.serving():
            self.assertTrue(frappe_hr.leave_form(self.user, "2026-12-21")["reason_required"])

    def test_the_employee_record_is_looked_up_once_for_the_form_and_the_day_counts(self):
        self.site.pages[frappe_hr.LEAVE_DAYS] = {"message": 3}

        with self.site.serving():
            frappe_hr.leave_form(self.user, "2026-12-21")
            frappe_hr.leave_days(self.user, "Casual Leave", "2026-12-21", "2026-12-23", None)
            frappe_hr.leave_days(self.user, "Sick Leave", "2026-12-21", "2026-12-23", None)

        self.assertEqual(self.site.asked.count(frappe_hr.EMPLOYEE_INFO), 1)

    def off_on(self, days_off: set[str]):
        """HR's count of days off between two dates, from the days the holiday list holds."""

        def count(query: dict) -> dict:
            first, last = getdate(query["from_date"]), getdate(query["to_date"])
            return {"message": sum(1 for day in days_off if first <= getdate(day) <= last)}

        self.site.pages[frappe_hr.HOLIDAYS_BETWEEN] = count

    def days_off(self) -> list[str] | None:
        with self.site.serving():
            return frappe_hr.days_off(self.user, 2026)["days_off"]

    def test_days_off_are_the_listed_holidays_and_every_weekly_off_of_the_year(self):
        self.site.pages[frappe_hr.EMPLOYEE_HOLIDAYS] = {"message": [holiday("2026-12-25", "Christmas")]}
        sundays = {str(getdate("2026-01-04") + timedelta(days=7 * n)) for n in range(52)}
        self.off_on(sundays | {"2026-12-25"})

        self.assertEqual(self.days_off(), sorted(sundays | {"2026-12-25"}))

    def test_weekly_offs_that_differ_from_week_to_week_leave_the_count_to_hr(self):
        sundays = {str(getdate("2026-01-04") + timedelta(days=7 * n)) for n in range(52)}
        second_saturdays = {"2026-01-10", "2026-02-14", "2026-03-14"}
        self.off_on(sundays | second_saturdays)

        self.assertIsNone(self.days_off())

    def test_an_application_goes_to_the_approver_as_open_and_is_drawn_at_once(self):
        self.assertEqual(self.drawn(), [])
        self.site.made[frappe_hr.LEAVE_APPLICATIONS] = {"data": {"name": "LAP/9", "status": "Open"}}

        applied = self.apply(to_date="2026-12-24", half_day_date="2026-12-24")
        self.leave.append(leave("LAP/9", "2026-12-21", "2026-12-24", status="Open"))
        self.assertNotIn(frappe_hr.LEAVE_DETAILS, self.site.asked)

        sent = dict(self.site.posted)[frappe_hr.LEAVE_APPLICATIONS]
        self.assertEqual(
            {key: sent[key] for key in ("employee", "status", "leave_approver", "half_day", "half_day_date")},
            {
                "employee": "HR-EMP-0001",
                "status": "Open",
                "leave_approver": "jordan@erp.example.com",
                "half_day": 1,
                "half_day_date": "2026-12-24",
            },
        )
        self.assertEqual(applied["url"], f"{SITE}/app/leave-application/LAP%2F9")
        self.assertEqual(
            [(event["id"], event["status"]) for event in self.drawn()], [("leave-LAP/9", "Tentative")]
        )

    def test_an_application_goes_to_the_approver_picked_and_only_to_one_hr_offers(self):
        self.site.made[frappe_hr.LEAVE_APPLICATIONS] = {"data": {"name": "LV-9", "status": "Open"}}

        self.apply(approver="priya@erp.example.com")

        sent = dict(self.site.posted)[frappe_hr.LEAVE_APPLICATIONS]
        self.assertEqual(sent["leave_approver"], "priya@erp.example.com")

        self.site.posted.clear()
        with self.assertRaises(frappe.ValidationError):
            self.apply(approver="stranger@erp.example.com")
        self.assertEqual(self.site.posted, [])

    def held(self, name: str, status: str, **fields) -> dict:
        return {
            "name": name,
            "leave_type": "Casual Leave",
            "from_date": "2026-12-21",
            "to_date": "2026-12-23",
            "half_day": 0,
            "half_day_date": None,
            "status": status,
            "description": "",
            "docstatus": 1 if status == "Approved" else 0,
            "owner": self.site.signed_in,
            **fields,
        }

    def allow(self, *permissions: str, on: dict[str, tuple[str, ...]] | None = None) -> None:
        def given(query: dict) -> dict:
            granted = (on or {}).get(query.get("name"), permissions)
            return {"docinfo": {"permissions": {permission: 1 for permission in granted}}}

        self.site.pages[frappe_hr.DOCUMENT_FORM] = given

    def test_each_leave_carries_what_the_site_permits_for_where_it_stands(self):
        coming, gone = add_days(nowdate(), 10), add_days(nowdate(), -40)
        self.leave += [
            {**self.held("LAP-OPEN", "Open"), "from_date": gone, "to_date": gone},
            {**self.held("LAP-APPROVED", "Approved"), "from_date": coming, "to_date": coming},
            {**self.held("LAP-PAST", "Approved"), "from_date": gone, "to_date": gone},
            {**self.held("LAP-UNSUBMITTED", "Approved", docstatus=0), "from_date": coming, "to_date": coming},
            {
                **self.held("LAP-BY-HR", "Open", owner="hr@erp.example.com"),
                "from_date": coming,
                "to_date": coming,
            },
        ]
        self.allow("submit", "cancel", "delete", on={"LAP-BY-HR": ("submit",)})

        def offered() -> dict[str, frappe_hr.LeaveActions]:
            frappe.cache.delete_keys(frappe_hr.CACHE_PREFIX)
            with self.site.serving():
                drawn = frappe_hr.events_with_actions(self.user, add_days(gone, -1), add_days(coming, 1))
            return {event["id"]: event["may_act"] for event in drawn}

        self.assertEqual(
            offered(),
            {
                "leave-LAP-OPEN": {"approve": True, "cancel": False, "delete": True},
                "leave-LAP-APPROVED": {"approve": False, "cancel": True, "delete": False},
                "leave-LAP-PAST": {"approve": False, "cancel": False, "delete": False},
                "leave-LAP-UNSUBMITTED": {"approve": True, "cancel": False, "delete": True},
                "leave-LAP-BY-HR": {"approve": True, "cancel": False, "delete": False},
            },
        )
        self.assertEqual(self.site.asked.count(frappe_hr.DOCUMENT_FORM), 2)
        self.allow("delete")
        self.assertEqual(offered()["leave-LAP-OPEN"], {"approve": False, "cancel": False, "delete": True})

        frappe.cache.delete_keys(frappe_hr.CACHE_PREFIX)
        self.site.asked.clear()
        with self.site.serving():
            frappe_hr.events_in_window(self.user, add_days(gone, -1), add_days(coming, 1))
        self.assertNotIn(frappe_hr.DOCUMENT_FORM, self.site.asked)

    def test_acting_on_leave_tells_the_site_and_reads_the_leave_afresh(self):
        self.leave += [
            self.held("LAP-OPEN", "Open"),
            self.held("LAP-APPROVED", "Approved"),
            self.held("LAP-REJECTED-SINCE", "Open"),
        ]
        on_site = {**self.held("LAP-OPEN", "Open"), "doctype": "Leave Application", "modified": "2026-12-11"}
        rejected = {**self.held("LAP-REJECTED-SINCE", "Rejected"), "doctype": "Leave Application"}
        self.site.pages[frappe_hr.DOCUMENT] = lambda asked: {
            "message": {"LAP-OPEN": on_site, "LAP-REJECTED-SINCE": rejected}.get(asked["name"], {})
        }
        self.assertEqual(len(self.drawn()), 3)
        self.site.posted.clear()

        with self.site.serving():
            frappe_hr.act_on_leave(self.user, "LAP-OPEN", "approve")
            frappe_hr.act_on_leave(self.user, "LAP-APPROVED", "cancel")
            with self.assertRaises(frappe.ValidationError):
                frappe_hr.act_on_leave(self.user, "LAP-REJECTED-SINCE", "approve")
        self.assertEqual(
            self.site.posted,
            [
                (frappe_hr.SUBMIT, {"doc": {**on_site, "status": "Approved"}}),
                (frappe_hr.CANCEL, {"doctype": "Leave Application", "name": "LAP-APPROVED"}),
            ],
        )

        self.site.posted.clear()
        del self.leave[1:]
        self.assertEqual(len(self.drawn()), 1)
        with self.site.serving():
            frappe_hr.act_on_leave(self.user, "LAP-OPEN", "delete")
            with self.assertRaises(frappe.ValidationError):
                frappe_hr.act_on_leave(self.user, "LAP-OPEN", "cancel")
            with self.assertRaises(frappe.ValidationError):
                frappe_hr.act_on_leave(self.user, "LAP-SOMEONE-ELSES", "delete")
        self.assertEqual(
            self.site.posted, [(frappe_hr.DELETE, {"doctype": "Leave Application", "name": "LAP-OPEN"})]
        )

    def test_a_refusal_by_hr_is_passed_on_in_its_own_words(self):
        self.site.refused[frappe_hr.LEAVE_APPLICATIONS] = (
            "Insufficient leave balance for Leave Type <b>Sick Leave</b> "
            '&lt;a href="https://elsewhere.example"&gt;Top up&lt;/a&gt;'
        )
        said = (
            "Insufficient leave balance for Leave Type Sick Leave "
            '&lt;a href="https://elsewhere.example"&gt;Top up&lt;/a&gt;'
        )

        with self.assertRaises(frappe_account.SiteSaidNo) as refused:
            self.apply(leave_type="Sick Leave")
        self.assertEqual(str(refused.exception), said)
        stamp = getattr(refused.exception, "__frappe_exc_id", None)
        answered = [said["message"] for said in frappe.message_log if said.get("__frappe_exc_id") == stamp]
        self.assertEqual(answered, [said])
