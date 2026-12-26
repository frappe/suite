# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe

from suite.calendar.doctype.calendar_event.calendar_event import add_calendar_event
from suite.calendar.doctype.event_notification.event_notification import fetch_event_notifications
from suite.mail.api.account import create_calendar_export
from suite.mail.tests.base import StalwartIntegrationTestCase, unique_name


class TestCalendarExchangeAndNotifications(StalwartIntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.member = cls.create_member()
        cls.account = cls.personal_account(cls.member)

    def test_calendar_export(self):
        with self.set_user(self.member.email):
            add_calendar_event(
                self.account,
                title=f"Exportable {unique_name('event')}",
                start="2026-11-20T09:00:00",
                duration="PT1H",
                time_zone="UTC",
            )
            create_calendar_export(self.account, "ics", ".zip", "Start (ASC)")
            doc = frappe.get_last_doc("Calendar Exchange", {"account": self.account, "operation": "Export"})
            doc._export()
            doc.reload()

        self.assertEqual(doc.status, "Completed", doc.get("output"))
        self.assertTrue(frappe.db.exists("File", {"attached_to_name": doc.name}))

    def test_calendar_jmap_export(self):
        with self.set_user(self.member.email):
            add_calendar_event(
                self.account,
                title=f"JMAP export {unique_name('event')}",
                start="2026-11-25T09:00:00",
                duration="PT1H",
                time_zone="UTC",
            )
            create_calendar_export(self.account, "jmap", ".tgz", "Start (DESC)")
            export = frappe.get_last_doc(
                "Calendar Exchange", {"account": self.account, "operation": "Export"}
            )
            export._export()
            export.reload()
            self.assertEqual(export.status, "Completed", export.get("output"))

            file_url = frappe.db.get_value(
                "File",
                {"attached_to_doctype": "Calendar Exchange", "attached_to_name": export.name},
                "file_url",
            )
            self.assertTrue(file_url)

    def test_event_notifications_contract(self):
        with self.set_user(self.member.email):
            notifications, total = fetch_event_notifications(self.account)
            self.assertIsInstance(notifications, list)
            self.assertIsInstance(total, int)

        other = self.create_member()
        with self.set_user(other.email):
            self.assertRaises(Exception, fetch_event_notifications, self.account)
