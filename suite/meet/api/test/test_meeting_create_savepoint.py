"""`meet.api.meeting.create` reports its deadlock, not a lost savepoint."""

from unittest.mock import MagicMock

import frappe
from frappe.tests import UnitTestCase


class _LostSavepoint:
    def __init__(self, db):
        self.lost = False
        db.rollback.side_effect = self._rollback

    def arm(self, error):
        self.lost = True
        raise error

    def _rollback(self, save_point=None):
        if save_point and self.lost:
            raise Exception("SAVEPOINT does not exist")


class TestTheMeetingCreateReportsItsDeadlock(UnitTestCase):
    def setUp(self):
        missing = object()
        previous = getattr(frappe.local, "db", missing)
        self.db = MagicMock()
        frappe.local.db = self.db
        self.database = _LostSavepoint(self.db)
        self.deadlock = frappe.QueryDeadlockError("victim")

        def restore():
            if previous is missing:
                del frappe.local.db
            else:
                frappe.local.db = previous

        self.addCleanup(restore)

    def test_a_deadlocked_create_reports_the_deadlock_not_the_lost_savepoint(self):
        from suite.meet.api import meeting

        with self.assertRaises(frappe.QueryDeadlockError) as raised:
            with meeting._meet_create_transaction():
                self.database.arm(self.deadlock)

        self.assertIs(raised.exception, self.deadlock)
        self.assertIn(((), {}), [(c.args, c.kwargs) for c in self.db.rollback.call_args_list])

    def test_an_ordinary_failure_still_rolls_back_narrowly(self):
        from suite.meet.api import meeting

        class Refused(Exception):
            pass

        with self.assertRaises(Refused):
            with meeting._meet_create_transaction():
                raise Refused("room refused")

        narrow = [c for c in self.db.rollback.call_args_list if c.kwargs.get("save_point")]
        self.assertEqual(len(narrow), 1)
        self.assertEqual(self.db.rollback.call_count, 1)
