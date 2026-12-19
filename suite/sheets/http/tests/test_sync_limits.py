from suite.content.http.tests.limits import LimitCase
from suite.sheets.http import sync_routes

LIMITS = {
    "sync_get": 300,
    "sync_import_notes_get": 300,
    "sync_preview_get": 300,
    "sync_changes_get": 300,
    "sync_changes_post": 600,
    "sync_session_post": 120,
    "sync_copy_get": 300,
    "sync_version_post": 120,
    "sync_copied_version_post": 120,
}


class TestSyncLimits(LimitCase):
    def test_each_sync_route_turns_a_user_away_past_its_limit(self):
        self.assert_limited(sync_routes, sync_routes.SYNC_ROUTES, LIMITS)
