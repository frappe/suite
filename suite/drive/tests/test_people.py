from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.drive._core.people import people, person
from suite.tests.utils import ensure_user

KNOWN = "drive-people-known@example.com"
STRANGER = "drive-people-nobody@example.com"


class TestPeople(IntegrationTestCase):
    """One lookup publishes every user a response names, and never fails on a missing one."""

    def setUp(self):
        super().setUp()
        ensure_user(KNOWN)
        frappe.db.set_value("User", KNOWN, {"full_name": "Known Person", "user_image": "/files/known.png"})

    def test_one_query_answers_every_distinct_id_and_a_stranger_is_unknown(self):
        with patch.object(frappe.db, "sql", wraps=frappe.db.sql) as lookup:
            answer = people([KNOWN, None, KNOWN, STRANGER, ""])
        self.assertEqual(lookup.call_count, 1)
        self.assertEqual(
            answer,
            {
                KNOWN: {
                    "id": KNOWN,
                    "full_name": "Known Person",
                    "user_image": "/files/known.png",
                    "email": frappe.db.get_value("User", KNOWN, "email"),
                    "is_guest": False,
                },
                STRANGER: {
                    "id": STRANGER,
                    "full_name": "Unknown",
                    "user_image": None,
                    "email": None,
                    "is_guest": False,
                },
            },
        )

    def test_no_ids_means_no_query(self):
        with patch.object(frappe.db, "sql", wraps=frappe.db.sql) as lookup:
            self.assertEqual(people([None, ""]), {})
        lookup.assert_not_called()

    def test_a_blank_name_or_image_is_the_id_and_null(self):
        self.assertEqual(
            person("x@example.com", "", "", ""),
            {
                "id": "x@example.com",
                "full_name": "x@example.com",
                "user_image": None,
                "email": None,
                "is_guest": False,
            },
        )

    def test_a_standard_user_never_publishes_an_email(self):
        self.assertIsNone(people(["Administrator"])["Administrator"]["email"])
