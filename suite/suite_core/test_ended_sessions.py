from unittest.mock import call, patch

import frappe
from frappe.core.doctype.activity_log.activity_log import add_authentication_log
from frappe.sessions import delete_session, hash_sid
from frappe.tests import IntegrationTestCase

from suite.tests.utils import ensure_user

USER = "ended-sessions@example.com"
ENDED = call("suite_session_ended", {}, user=USER, after_commit=True)


class TestEndedSessions(IntegrationTestCase):
    def test_only_a_session_that_ends_drops_the_users_connections(self) -> None:
        ensure_user(USER)
        with patch("suite.suite_core.ended_sessions.frappe.publish_realtime") as publish:
            add_authentication_log("signed in", USER)
            self.assertNotIn(ENDED, publish.call_args_list)

            delete_session(sid_hash=hash_sid(frappe.generate_hash()), user=USER)
            self.assertIn(ENDED, publish.call_args_list)
