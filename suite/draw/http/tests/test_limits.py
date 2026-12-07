from suite.content.http.tests.limits import LimitCase
from suite.draw.http import routes


class TestDrawLimits(LimitCase):
    def test_each_drawing_route_turns_a_user_away_past_its_limit(self):
        self.assert_each_call_limited(
            {
                "document": (lambda: routes.document("missing"), 300),
                "save_document": (lambda: routes.save_document("missing", "{}", "missing"), 300),
                "unknown": (routes.unknown, 300),
            }
        )
