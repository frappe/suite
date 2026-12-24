"""Independent combined-limit expectations and business administration access."""

from unittest import TestCase
from unittest.mock import patch

import frappe
from frappe.tests import IntegrationTestCase

from suite.suite_core.administration import guard_user_change, list_users, require_admin, update_user
from suite.suite_core.storage import (
    StorageUnmeasured,
    check_addition,
    effective_limit,
    forget_users,
    personal_mail_usage,
    set_default,
    state,
    update_limits,
    validate_cap,
)
from suite.tests.utils import ensure_user
from suite.utils.user import generate_user_keys

GB = 1_000_000_000


class TestCombinedStorage(TestCase):
    def check(self, *, cap=10 * GB, site=100 * GB, mail=8 * GB, drive=2 * GB, delta=1):
        check_addition(
            {"users": {"alice": {"cap": cap}}},
            {"allowance": site, "site_mail": mail, "personal": {"alice": mail}},
            user="alice",
            site_drive=drive,
            personal_drive=drive,
            delta=delta,
        )

    def test_mail_consumes_capacity_for_drive_without_becoming_a_mail_limit(self):
        self.assertRaisesRegex(frappe.ValidationError, "user's storage cap", self.check, delta=GB + 1)

    def test_every_cap_gets_one_decimal_gb_of_headroom_on_ten_gb(self):
        self.check(delta=GB)
        self.assertRaises(frappe.ValidationError, self.check, delta=GB + 1)

    def test_uncapped_user_still_cannot_spend_site_headroom_twice(self):
        self.check(cap=None, mail=100 * GB, drive=9 * GB, delta=GB)
        self.assertRaisesRegex(
            frappe.ValidationError,
            "site allowance",
            self.check,
            cap=None,
            mail=100 * GB,
            drive=9 * GB,
            delta=GB + 1,
        )

    def test_shared_write_checks_site_not_personal_usage(self):
        check_addition(
            {},
            {"allowance": 100 * GB, "site_mail": 0},
            user=None,
            site_drive=109 * GB,
            personal_drive=0,
            delta=GB,
        )

    def test_missing_measurements_are_not_zero(self):
        self.assertRaises(StorageUnmeasured, self.check, mail=None)
        self.assertRaises(StorageUnmeasured, self.check, site=None)

    def test_an_overage_is_measured_not_unmeasured(self):
        for overage in ({"delta": GB + 1}, {"cap": None, "mail": 100 * GB, "drive": 9 * GB, "delta": GB + 1}):
            with self.assertRaises(frappe.ValidationError) as caught:
                self.check(**overage)

            self.assertNotIsInstance(caught.exception, StorageUnmeasured)

    def test_a_user_without_a_mailbox_has_no_mail_usage(self):
        check_addition(
            {"users": {"alice": {"cap": 10 * GB}}},
            {"allowance": 100 * GB, "site_mail": 0, "personal": {"bob": 4 * GB}},
            user="alice",
            site_drive=0,
            personal_drive=9 * GB,
            delta=GB,
        )

    def test_a_site_never_measured_has_unknown_mail_usage_not_zero(self):
        with self.assertRaisesRegex(StorageUnmeasured, "Mail usage is unavailable"):
            check_addition(
                {"users": {"alice": {"cap": 10 * GB}}},
                {"allowance": 100 * GB, "site_mail": 0},
                user="alice",
                site_drive=0,
                personal_drive=0,
                delta=GB,
            )

    def test_cleanup_does_not_require_a_measurement(self):
        check_addition({}, {}, user="alice", site_drive=0, personal_drive=0, delta=0)

    def test_a_byte_neutral_move_can_leave_an_over_allowance_site(self):
        check_addition(
            {"users": {"alice": {"cap": 10 * GB}}},
            {"allowance": 100 * GB, "site_mail": 120 * GB, "personal": {"alice": 0}},
            user="alice",
            site_drive=3 * GB,
            personal_drive=0,
            delta=3 * GB,
            site_delta=0,
        )

    def test_a_byte_neutral_move_still_checks_destination_personal_capacity(self):
        with self.assertRaisesRegex(frappe.ValidationError, "user's storage cap"):
            check_addition(
                {"users": {"alice": {"cap": 10 * GB}}},
                {"allowance": 100 * GB, "site_mail": 120 * GB, "personal": {"alice": 9 * GB}},
                user="alice",
                site_drive=3 * GB,
                personal_drive=0,
                delta=3 * GB,
                site_delta=0,
            )

    def test_cap_validation_and_byte_rounding(self):
        self.assertEqual(effective_limit(11), 12)
        self.assertIsNone(effective_limit(None))
        self.assertIsNone(validate_cap(None))
        for value in (True, -1, 0, 1.5, "100"):
            self.assertRaises(frappe.ValidationError, validate_cap, value)


class TestAdministrationAccess(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        self.admin = "admin-policy-test@example.test"
        self.normal = "normal-policy-test@example.test"
        self.technical = "technical-policy-test@example.test"
        with self.set_user("Administrator"):
            for user in (self.admin, self.normal, self.technical):
                ensure_user(user)
            frappe.get_doc("User", self.admin).add_roles("Suite Admin")
            frappe.get_doc("User", self.technical).add_roles("System Manager")
        frappe.local.request_cache.clear()

    def test_a_business_admin_without_system_manager_can_read_users(self):
        with self.set_user(self.admin):
            self.assertEqual(require_admin(), self.admin)
            self.assertIn(self.normal, {row["name"] for row in list_users()})

    def test_a_user_without_a_full_name_is_listed_by_their_id(self):
        frappe.db.set_value("User", self.normal, "full_name", None, update_modified=False)
        with self.set_user(self.admin):
            row = next(row for row in list_users() if row["name"] == self.normal)
        self.assertEqual(row["full_name"], self.normal)

    def test_normal_users_and_technical_managers_cannot_read_or_mutate_policy(self):
        for user in (self.normal, self.technical):
            with self.subTest(user=user), self.set_user(user):
                self.assertRaises(frappe.PermissionError, list_users)
                self.assertRaises(frappe.PermissionError, set_default, GB)

    def test_a_suite_member_can_be_promoted(self):
        member = f"promoted-{frappe.generate_hash(length=8)}@example.test"
        with self.set_user("Administrator"):
            ensure_user(member)
        with self.set_user(self.admin):
            update_user(member, is_admin=True)
        self.assertIn("Suite Admin", frappe.get_roles(member))

    def test_a_suite_member_can_be_capped(self):
        with self.set_user(self.admin):
            capped = update_limits([self.normal], 5 * GB)
            _doc, policy, _measurements = state()
        self.assertEqual(capped, [{"user": self.normal, "success": True, "error": None}])
        self.assertEqual(policy["users"][self.normal], {"cap": 5 * GB})

    def test_storage_limits_refuse_recovery_identities_and_missing_users(self):
        with self.set_user(self.admin):
            for user in ("missing-policy-test@example.test", "Administrator", "Guest"):
                with self.subTest(user=user):
                    [result] = update_limits([user], 5 * GB)
                    self.assertFalse(result["success"])

    def test_an_admin_cannot_disable_their_own_account(self):
        with self.set_user(self.admin):
            self.assertRaises(frappe.ValidationError, guard_user_change, self.admin, enabled=False)

    def test_a_business_admin_cannot_change_a_technical_manager(self):
        with self.set_user(self.admin):
            for change in ({"enabled": False}, {"is_admin": True}, {"full_name": "Renamed"}):
                with self.subTest(change=change):
                    self.assertRaises(frappe.PermissionError, update_user, self.technical, **change)
        self.assertTrue(frappe.db.get_value("User", self.technical, "enabled"))

        with self.set_user("Administrator"):
            update_user(self.technical, full_name="Renamed Manager")
        self.assertEqual(frappe.db.get_value("User", self.technical, "full_name"), "Renamed Manager")

    def test_a_system_manager_cannot_take_administrators_api_keys(self):
        with self.set_user(self.technical):
            for target in ("Administrator", "administrator", "Administrator "):
                self.assertRaises(frappe.PermissionError, generate_user_keys, target)
            self.assertTrue(generate_user_keys(self.normal)["api_secret"])

    def test_the_last_active_business_admin_cannot_be_demoted(self):
        frappe.db.delete("Has Role", {"role": "Suite Admin", "parent": ["!=", self.admin]})
        with self.set_user("Administrator"):
            self.assertRaises(frappe.ValidationError, guard_user_change, self.admin, is_admin=False)

    def test_an_ordinary_admin_can_demote_themselves_without_receiving_admin_data(self):
        other_admin = f"self-demotion-{frappe.generate_hash(length=8)}@example.test"
        with self.set_user("Administrator"):
            ensure_user(other_admin)
            frappe.get_doc("User", other_admin).add_roles("Suite Admin")
        with self.set_user(self.admin):
            self.assertEqual(update_user(self.admin, is_admin=False), [])
            frappe.local.request_cache.clear()
            self.assertRaises(frappe.PermissionError, list_users)
            self.assertRaises(frappe.PermissionError, update_user, other_admin, is_admin=False)
        with self.set_user(other_admin):
            users = {row["name"]: row for row in list_users()}
            self.assertFalse(users[self.admin]["is_admin"])
            self.assertTrue(users[other_admin]["is_admin"])

    def test_future_user_default_is_snapshotted_not_retroactively_applied(self):
        with self.set_user("Administrator"):
            set_default(4 * GB)
            ensure_user("first-default-test@example.test")
            set_default(6 * GB)
            ensure_user("second-default-test@example.test")
            _doc, policy, _measurements = state()
        self.assertEqual(policy["users"]["first-default-test@example.test"]["cap"], 4 * GB)
        self.assertEqual(policy["users"]["second-default-test@example.test"]["cap"], 6 * GB)

    def test_disabling_and_reactivating_restores_the_same_personal_root(self):
        root = frappe.db.get_value("Drive Root", {"user": self.normal, "kind": "Personal"}, "name")
        with (
            self.set_user(self.admin),
            patch("suite.suite_core.utils.is_suite_cloud_configured", return_value=False),
        ):
            update_user(self.normal, enabled=False)
            self.assertEqual(frappe.db.get_value("Drive Root", root, "state"), "Archived")
            update_user(self.normal, enabled=True)
            self.assertEqual(frappe.db.get_value("Drive Root", root, "state"), "Active")
            self.assertEqual(
                frappe.db.get_value("Drive Root", {"user": self.normal, "kind": "Personal"}, "name"), root
            )

    def test_guest_cannot_read_or_change_business_policy(self):
        with self.set_user("Guest"):
            self.assertRaises(frappe.PermissionError, require_admin)

    def test_recovery_administrator_can_administer_without_mail_configuration(self):
        with self.set_user("Administrator"):
            self.assertEqual(require_admin(), "Administrator")


class TestForgetUsers(IntegrationTestCase):
    def test_forgetting_a_user_leaves_a_site_never_measured_unmeasured(self):
        doc, _policy, _measurements = state()
        kept = {"policy": doc.policy, "measurements": doc.measurements}
        self.addCleanup(frappe.db.set_value, "Suite Storage State", "site", kept)
        limits = {"users": {"gone@example.test": {"cap": None}, "stays@example.test": {"cap": GB}}}
        frappe.db.set_value(
            "Suite Storage State",
            "site",
            {"policy": frappe.as_json(limits), "measurements": frappe.as_json({"site_mail": None})},
        )

        forget_users(["gone@example.test"])

        _doc, policy, measurements = state()
        self.assertEqual(policy["users"], {"stays@example.test": {"cap": GB}})
        self.assertIsNone(personal_mail_usage(measurements, "stays@example.test"))


class TestPersonalMailUsage(TestCase):
    def test_usage_is_unknown_until_a_refresh_has_measured_the_mailbox(self):
        self.assertIsNone(personal_mail_usage({}, "a@example.test"))
        self.assertIsNone(personal_mail_usage({"personal": {"a@example.test": None}}, "a@example.test"))

    def test_a_user_the_refresh_does_not_list_has_no_mailbox(self):
        self.assertEqual(personal_mail_usage({"personal": {"a@example.test": 7}}, "b@example.test"), 0)
        self.assertEqual(personal_mail_usage({"personal": {"a@example.test": 7}}, "a@example.test"), 7)
