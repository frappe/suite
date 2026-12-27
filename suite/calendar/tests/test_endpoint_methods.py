# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""Mutating Calendar endpoints accept POST only.

Calendar writes go to JMAP, which a request-level rollback does not undo, so a GET
must be refused before a handler runs. Genuinely read-only endpoints keep accepting
GET.
"""

from __future__ import annotations

import unittest
from types import SimpleNamespace

import frappe

from suite.calendar import api
from suite.calendar.api import invites
from suite.calendar.doctype.calendar import calendar
from suite.calendar.doctype.calendar_event import calendar_event
from suite.calendar.doctype.calendar_exchange import calendar_exchange
from suite.calendar.doctype.event_notification import event_notification

MUTATING_ENDPOINTS = (
    api.create_calendar,
    api.edit_calendar,
    api.delete_calendar,
    api.rsvp_calendar_event,
    api.edit_calendar_event,
    api.split_calendar_event_series,
    api.delete_calendar_event_series_from,
    invites.add_invite_to_calendar,
    invites.rsvp_to_invite,
    calendar.bulk_delete,
    calendar.add_calendar,
    calendar.update_calendar,
    calendar.delete_calendars,
    calendar_event.bulk_delete,
    calendar_event.add_calendar_event,
    calendar_event.update_calendar_event,
    calendar_event.update_calendar_event_instance,
    calendar_event.delete_calendar_events,
    calendar_event.delete_calendar_event_instance,
    event_notification.bulk_delete,
    event_notification.delete_event_notifications,
    calendar_exchange.CalendarExchange.retry,
)

READ_ONLY_ENDPOINTS = (
    api.get_calendars,
    api.get_calendars_with_shared,
    api.get_calendar_events,
    api.get_calendar_events_with_shared,
    api.search_calendar_events_with_shared,
    api.get_participant_availability,
    invites.get_invite_details,
    calendar.get_calendar,
    calendar.fetch_calendars,
    calendar_event.fetch_calendar_events,
    calendar_event.get_calendar_events,
    event_notification.fetch_event_notifications,
    event_notification.get_event_notifications,
)


def _name(endpoint) -> str:
    return f"{endpoint.__module__}.{endpoint.__qualname__}"


class CalendarEndpointMethods(unittest.TestCase):
    def test_every_mutating_endpoint_allows_only_post(self):
        for endpoint in MUTATING_ENDPOINTS:
            with self.subTest(endpoint=_name(endpoint)):
                allowed = frappe.allowed_http_methods_for_whitelisted_func.get(endpoint) or ()
                self.assertEqual(tuple(allowed), ("POST",))

    def test_every_mutating_endpoint_refuses_get_and_accepts_post(self):
        from frappe.handler import is_valid_http_method

        missing = object()
        previous = getattr(frappe.local, "request", missing)
        try:
            for method, refused in (("GET", True), ("POST", False)):
                frappe.local.request = SimpleNamespace(method=method)
                for endpoint in MUTATING_ENDPOINTS:
                    with self.subTest(endpoint=_name(endpoint), method=method):
                        if refused:
                            with self.assertRaises(frappe.PermissionError):
                                is_valid_http_method(endpoint)
                        else:
                            is_valid_http_method(endpoint)
        finally:
            if previous is missing:
                del frappe.local.request
            else:
                frappe.local.request = previous

    def test_read_only_endpoints_still_accept_get(self):
        for endpoint in READ_ONLY_ENDPOINTS:
            with self.subTest(endpoint=_name(endpoint)):
                allowed = frappe.allowed_http_methods_for_whitelisted_func.get(endpoint) or ()
                self.assertIn("GET", allowed)


if __name__ == "__main__":
    unittest.main()
