# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

"""Imports left from before Provider Import replaced them stay stored, and are never taken up again."""

from unittest import mock

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, now_datetime

from suite.calendar.doctype.calendar_exchange.calendar_exchange import (
    CalendarExchange,
    retry_stuck_calendar_exchanges,
)


def stored(operation: str, status: str) -> CalendarExchange:
    row = frappe.get_doc(
        {
            "doctype": "Calendar Exchange",
            "name": frappe.generate_hash(length=12),
            "user": "Administrator",
            "account": "stored-exchange",
            "operation": operation,
            "status": status,
            "docstatus": 1,
            "queued_at": add_days(now_datetime(), -2),
        }
    )
    row.db_insert()
    return row


class TestStoredCalendarImports(IntegrationTestCase):
    def setUp(self) -> None:
        self.addCleanup(frappe.db.rollback)

    def test_the_hourly_retry_takes_up_a_stuck_export_and_leaves_a_stuck_import(self) -> None:
        export = stored("Export", "In Progress")
        old_import = stored("Import", "In Progress")

        with mock.patch.object(CalendarExchange, "retry", autospec=True) as retry:
            retry_stuck_calendar_exchanges()

        retried = {call.args[0].name for call in retry.call_args_list}
        self.assertIn(export.name, retried)
        self.assertNotIn(old_import.name, retried)

    def test_a_stored_import_cannot_be_retried(self) -> None:
        old_import = frappe.get_doc("Calendar Exchange", stored("Import", "Failed").name)

        with self.assertRaises(frappe.ValidationError):
            old_import.retry()
        self.assertEqual(frappe.db.get_value("Calendar Exchange", old_import.name, "status"), "Failed")
