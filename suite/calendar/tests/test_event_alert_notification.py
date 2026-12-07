# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from unittest import mock

import frappe
from frappe.tests import IntegrationTestCase

from suite.calendar.doctype.calendar_event import calendar_event

EXTRA_TEST_RECORD_DEPENDENCIES = ["User"]

USER = "test1@example.com"

DAILY_STANDUP = {
    "id": "e1",
    "title": "Standup",
    "start": "2026-10-12T15:00:00",
    "timeZone": "Asia/Kolkata",
    "duration": "PT1H",
    "recurrenceRule": {"@type": "RecurrenceRule", "frequency": "daily"},
    "recurrenceOverrides": {
        "2026-10-13T15:00:00": {"start": "2026-10-13T16:30:00"},
        "2026-10-16T15:00:00": {"start": "2026-10-16T09:00:00", "timeZone": "Europe/London"},
        "2026-10-17T15:00:00": {"start": "2026-10-17T00:00:00", "showWithoutTime": True},
    },
}


class TestEventAlertNotification(IntegrationTestCase):
    def setUp(self):
        kept = frappe.db.get_value("User", USER, "time_zone")
        frappe.db.set_value("User", USER, "time_zone", "Asia/Dubai")
        self.addCleanup(frappe.db.set_value, "User", USER, "time_zone", kept)
        frappe.cache.delete_keys("calendar_alert_sent|")
        for name, value in (
            ("get_jmap_client", mock.Mock()),
            ("account_view", mock.Mock()),
            ("get_events", mock.Mock(return_value=[DAILY_STANDUP])),
            ("notify", mock.Mock(return_value=True)),
        ):
            target = calendar_event.jmap_events if name == "get_events" else calendar_event
            patch = mock.patch.object(target, name, value)
            self.addCleanup(patch.stop)
            setattr(self, name, patch.start())

    def _remind(self, recurrence_id: str) -> None:
        calendar_event.send_event_alert_notification(
            USER,
            {"accountId": "acc", "calendarEventId": "e1", "recurrenceId": recurrence_id, "alertId": "k1"},
        )

    def _reminded_body(self, recurrence_id: str) -> str:
        self._remind(recurrence_id)
        return self.notify.call_args.args[3]

    def test_a_reminder_says_the_occurrence_time_in_the_users_own_zone(self):
        self.assertEqual(self._reminded_body("2026-10-14T15:00:00"), "Wed, 14 Oct at 1:30 PM")

    def test_a_reminder_for_a_moved_occurrence_says_the_time_it_was_moved_to(self):
        self.assertEqual(self._reminded_body("2026-10-13T15:00:00"), "Tue, 13 Oct at 3:00 PM")
        self.assertEqual(self._reminded_body("2026-10-16T15:00:00"), "Fri, 16 Oct at 12:00 PM")
        self.assertEqual(self._reminded_body("2026-10-17T15:00:00"), "Sat, 17 Oct · All day")

    def test_a_reminder_the_mail_server_sends_twice_notifies_once(self):
        with mock.patch.object(calendar_event.frappe, "publish_realtime") as toasts:
            self._remind("2026-10-14T15:00:00")
            self._remind("2026-10-14T15:00:00")
            self._remind("2026-10-15T15:00:00")

        self.assertEqual(self.notify.call_count, 2)
        self.assertEqual(toasts.call_count, 2)

    def test_a_reminder_whose_first_send_failed_goes_out_on_the_repeat(self):
        self.get_events.side_effect = [TimeoutError, [DAILY_STANDUP]]
        with mock.patch.object(calendar_event, "log_mail_error"):
            self._remind("2026-10-14T15:00:00")
            self._remind("2026-10-14T15:00:00")

        self.assertEqual(self.notify.call_count, 1)

    def test_a_repeat_that_gets_through_carries_the_first_ones_tag(self):
        self._remind("2026-10-14T15:00:00")
        frappe.cache.delete_keys("calendar_alert_sent|")
        self._remind("2026-10-14T15:00:00")
        self._remind("2026-10-15T15:00:00")

        first, repeat, next_day = (call.kwargs["tag"] for call in self.notify.call_args_list)
        self.assertEqual(first, repeat)
        self.assertNotEqual(first, next_day)
