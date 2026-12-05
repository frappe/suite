from suite.content.http import routes
from suite.content.http.tests.limits import LimitCase

LIMITS = {
    "document_get": 300,
    "updates_get": 300,
    "updates_post": 600,
    "stage_put": 600,
    "sessions_post": 120,
    "suspect_post": 60,
    "html_post": 120,
    "restore_post": 120,
    "restore_cancel_post": 120,
}


class TestCollabLimits(LimitCase):
    def test_each_collab_route_turns_a_user_away_past_its_limit(self):
        self.assert_limited(routes, routes.ROUTES, LIMITS)
