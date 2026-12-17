# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.tests import UnitTestCase

from suite.calendar.api import _gives_time_back

EVENT = {"start": "2026-09-08T10:00:00", "duration": "PT1H", "time_zone": "UTC", "calendars": []}


class UnitTestGivesTimeBack(UnitTestCase):
    def test_a_cancelled_event_gives_its_time_back(self):
        self.assertTrue(_gives_time_back({**EVENT, "status": "Cancelled"}, {"me@example.com"}))
