import unittest
from unittest.mock import MagicMock, patch

from suite.content import pushes, wire


class TestAdaptivePace(unittest.TestCase):
    def test_adaptive_pace_tiers_for_writers_and_tail_rows(self):
        self.assertEqual(wire.adaptive_pace_ms(1, 0), 250)
        self.assertEqual(wire.adaptive_pace_ms(2, 999), 250)
        self.assertEqual(wire.adaptive_pace_ms(3, 0), 350)
        self.assertEqual(wire.adaptive_pace_ms(4, 1499), 350)
        self.assertEqual(wire.adaptive_pace_ms(1, 1000), 350)
        self.assertEqual(wire.adaptive_pace_ms(5, 0), 500)
        self.assertEqual(wire.adaptive_pace_ms(1, 1500), 500)

    def test_active_writer_count_degrades_safely_on_query_error(self):
        broken_qb = MagicMock()
        broken_qb.from_.side_effect = RuntimeError("db unavailable")
        with patch.object(pushes.frappe, "qb", broken_qb):
            self.assertEqual(pushes.active_writer_count("writer", "doc1"), 5)
