# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.tests import UnitTestCase

from suite.calendar.api import _density_row

EVENT = {"start": "2026-09-08T10:00:00", "duration": "PT1H", "time_zone": "UTC", "calendars": []}


class UnitTestEventDensity(UnitTestCase):
    def test_a_cancelled_event_is_not_a_tick_on_the_mini_month(self):
        row = _density_row({**EVENT, "status": "Cancelled"}, {"me@example.com"})
        self.assertTrue(row["is_declined"])
