from unittest.mock import patch

import frappe
from frappe.tests import UnitTestCase

from suite.api import routes
from suite.api.framework import HTTP
from suite.composition.tests.http_conformance import HttpConformanceMixin


def setUpModule():
    if not getattr(frappe.local, "initialised", False):
        frappe.init(site="")


class TestHttpConformance(HttpConformanceMixin, UnitTestCase):
    HTTP = HTTP


class TestHandlers(UnitTestCase):
    @patch.object(routes.account, "get_logged_in_user")
    def test_account_reduces_roles_to_the_shell_capability(self, get_user):
        get_user.return_value = {
            "name": "alice@example.com",
            "email": "alice@example.com",
            "full_name": "Alice",
            "avatar": None,
            "roles": ["System Manager", "Suite User"],
            "is_jmap_configured": True,
            "is_mail_server_configured": True,
        }
        result = routes.account_get()
        self.assertEqual(
            result["roles"], {"system_manager": True, "suite_admin": False, "suite_guest": False}
        )
        self.assertTrue(result["is_jmap_configured"])

    @patch.object(routes.account, "get_logged_in_user")
    def test_account_tells_the_shell_whether_this_browser_may_hold_several_accounts(self, get_user):
        get_user.return_value = {"name": "alice@example.com", "email": "alice@example.com", "roles": []}
        read_setting = frappe.get_system_settings
        for allowed in (0, 1):
            with (
                self.subTest(allowed=allowed),
                patch.object(
                    frappe,
                    "get_system_settings",
                    side_effect=lambda key, a=allowed: a
                    if key == "allow_multiple_accounts"
                    else read_setting(key),
                ),
            ):
                self.assertIs(routes.account_get()["allow_multiple_accounts"], bool(allowed))

    @patch.object(routes.account, "get_logged_in_user")
    def test_administrator_holding_every_role_is_not_a_guest(self, get_user):
        get_user.return_value = {
            "name": "Administrator",
            "email": "admin@example.com",
            "roles": ["System Manager", "Suite User", "Suite Guest", "Suite Admin"],
        }
        result = routes.account_get()
        self.assertEqual(result["roles"], {"system_manager": True, "suite_admin": True, "suite_guest": False})

    @patch.object(
        routes.account,
        "get_workspace",
        return_value={"workspace_name": "Acme", "workspace_logo": ""},
    )
    @patch.object(
        routes.account,
        "get_onboarding_state",
        return_value={"is_onboarded": True, "can_onboard": True},
    )
    @patch.object(routes, "public_links_allowed", return_value=False)
    def test_site_get_composes_existing_workflows(self, _public_links, _state, _workspace):
        site = routes.site_get()
        self.assertEqual(site["workspace_name"], "Acme")
        self.assertIs(site["allow_public_links"], False)


class TestSitePatch(UnitTestCase):
    def setUp(self):
        super().setUp()
        self.update_public_links = self.enterContext(patch.object(routes.account, "update_public_links"))
        self.update_workspace = self.enterContext(patch.object(routes.account, "update_workspace"))
        self.update_week_start = self.enterContext(patch.object(routes.account, "update_week_start"))
        self.mark_onboarded = self.enterContext(patch.object(routes.account, "mark_onboarded"))
        self.enterContext(patch.object(routes, "site_get", return_value={"allow_public_links": False}))

    def test_public_links_are_turned_off_without_touching_the_branding(self):
        routes.site_patch(allow_public_links=False)
        self.update_public_links.assert_called_once_with(False)
        self.update_workspace.assert_not_called()

    def test_branding_and_public_links_change_in_one_request(self):
        routes.site_patch(workspace_name="Acme", allow_public_links=True)
        self.update_workspace.assert_called_once_with("Acme", "")
        self.update_public_links.assert_called_once_with(True)

    def test_a_public_links_value_that_is_not_true_or_false_changes_nothing(self):
        for value in ("0", 1, "false"):
            with self.subTest(value=value), self.assertRaises(routes.BadRequest):
                routes.site_patch(workspace_name="Acme", allow_public_links=value)
        self.update_workspace.assert_not_called()
        self.update_public_links.assert_not_called()

    def test_the_week_start_changes_only_to_a_day_of_the_week(self):
        routes.site_patch(first_day_of_the_week="Monday")
        self.update_week_start.assert_called_once_with("Monday")
        self.update_week_start.reset_mock()
        for value in ("monday", "Mon", 1):
            with self.subTest(value=value), self.assertRaises(routes.BadRequest):
                routes.site_patch(first_day_of_the_week=value)
        self.update_week_start.assert_not_called()

    def test_public_links_and_onboarding_are_not_changed_together(self):
        with self.assertRaises(routes.BadRequest):
            routes.site_patch(is_onboarded=True, allow_public_links=True)
        self.mark_onboarded.assert_not_called()
        self.update_public_links.assert_not_called()
