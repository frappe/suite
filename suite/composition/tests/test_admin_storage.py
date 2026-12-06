from io import BytesIO
from unittest.mock import Mock, patch

import frappe
from frappe.tests import IntegrationTestCase

from suite import drive
from suite.composition.admin_storage import report
from suite.suite_core.storage import MEASURE_KEY, MEASURE_SECONDS, measure, state
from suite.tests.utils import ensure_user


class Mailroom:
    """One mailbox using `used_bytes`, answered as the Mail provider would."""

    def __init__(self, *, used_bytes: int):
        self.used_bytes = used_bytes

    def call(self, method, **args):
        if method == "mail.accounts.list_accounts":
            return {"items": [{"email": "office@example.test"}], "total": 1}
        if method == "mail.groups.list_groups":
            return {"items": [], "total": 0}
        if method == "mail.accounts.get_quotas":
            return {email: {"used_disk_bytes": self.used_bytes} for email in args["emails"]}
        raise AssertionError(method)


class TestUnmeasuredSiteStorage(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        self.user = f"storage-unmeasured-{frappe.generate_hash(length=6)}@example.com"
        ensure_user(self.user)
        self.root = drive.ensure_personal_root(self.user)
        doc, _policy, _measurements = state()
        kept = {"policy": doc.policy, "measurements": doc.measurements}
        self.addCleanup(frappe.db.set_value, "Suite Storage State", "site", kept)
        frappe.db.set_value("Suite Storage State", "site", "measurements", "{}")
        frappe.cache.delete_value(MEASURE_KEY)
        self.addCleanup(frappe.cache.delete_value, MEASURE_KEY)
        self.allowance_gb = self._site_drive() // 1_000_000_000 + 1
        self.allowance = self.allowance_gb * 1_000_000_000
        cloud = Mock()
        cloud.call.return_value = {"limits": {"max_disk_gb": self.allowance_gb}}
        self.enterContext(patch("suite.mail.suite_cloud.get_client", return_value=cloud))
        self.enterContext(patch("suite.suite_core.utils.is_suite_cloud_configured", return_value=True))

    def _site_drive(self) -> int:
        return int(frappe.db.sql("SELECT COALESCE(SUM(used_bytes), 0) FROM `tabDrive Root`")[0][0])

    def upload(self, size: int = 100) -> str:
        return drive.store_file(self.root, "upload.bin", BytesIO(b"x" * size))

    def test_an_unmeasured_site_measures_its_storage_and_accepts_an_upload(self):
        with patch("suite.mail.storage.get_client", return_value=Mailroom(used_bytes=10)):
            self.upload()

        measurements = frappe.parse_json(frappe.db.get_value("Suite Storage State", "site", "measurements"))
        self.assertEqual((measurements["site_mail"], measurements["allowance"]), (10, self.allowance))

    def test_a_refused_upload_after_measuring_leaves_later_uploads_to_the_measured_headroom(self):
        site_drive = self._site_drive()
        headroom = 50
        site_limit = self.allowance + self.allowance // 10
        mailroom = Mailroom(used_bytes=site_limit - site_drive - headroom)

        with patch("suite.mail.storage.get_client", return_value=mailroom):
            for _attempt in range(2):
                with self.assertRaises(drive.DriveOverQuota) as caught:
                    self.upload(headroom + 1)
                self.assertIs(type(caught.exception), drive.DriveOverQuota)
            self.upload(headroom)

    def test_a_site_whose_provider_is_down_pauses_uploads_and_asks_it_once_a_minute(self):
        with patch("suite.mail.storage.get_client", side_effect=frappe.ValidationError("offline")) as client:
            for _attempt in range(3):
                self.assertRaises(drive.DriveStorageUnmeasured, self.upload)

        self.assertEqual(client.call_count, 1)

    def test_a_measurement_another_worker_claimed_is_not_repeated(self):
        frappe.cache.set(frappe.cache.make_key(MEASURE_KEY), 1, nx=True, ex=MEASURE_SECONDS)

        with patch("suite.mail.storage.get_client", return_value=Mailroom(used_bytes=10)) as client:
            self.assertRaises(drive.DriveStorageUnmeasured, self.upload)

        client.assert_not_called()

    def test_two_storage_measure_hooks_are_a_configuration_error(self):
        hooks = ["suite.mail.refresh_storage", "suite.mail.refresh_storage"]
        with patch.object(frappe, "get_hooks", return_value=hooks), self.assertRaises(RuntimeError):
            measure()


class TestAdminStorageReport(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        self.user = f"storage-report-{frappe.generate_hash(length=6)}@example.com"
        ensure_user(self.user)
        doc, _policy, _measurements = state()
        kept = {"policy": doc.policy, "measurements": doc.measurements}
        self.addCleanup(frappe.db.set_value, "Suite Storage State", "site", kept)

    def test_a_users_total_is_their_stored_drive_plus_mail_and_counts_a_reservation_once(self):
        root = drive.ensure_personal_root(self.user)
        drive.store_file(root, "stored.bin", BytesIO(frappe.generate_hash(length=2000).encode()))
        drive.create_storage_reservation(root, f"report-{frappe.generate_hash(length=6)}", 500)
        frappe.db.set_value(
            "Suite Storage State",
            "site",
            {
                "policy": frappe.as_json({"users": {self.user: {"cap": 20000}}}),
                "measurements": frappe.as_json(
                    {"site_mail": 9000, "allowance": 0, "personal": {self.user: 8000}}
                ),
            },
        )

        with patch("suite.composition.admin_storage.is_suite_cloud_configured", return_value=True):
            row = next(user for user in report()["users"] if user["name"] == self.user)

        self.assertEqual(
            (row["drive_bytes"], row["reserved_bytes"], row["mail_bytes"], row["combined_bytes"]),
            (2000, 500, 8000, 10000),
        )
        self.assertEqual((row["cap_bytes"], row["effective_cap_bytes"]), (20000, 22000))

    def test_a_site_with_mailroom_alone_has_a_mail_directory_and_drive_only_storage(self):
        measured = {"site_mail": 9000, "allowance": 5000, "personal": {self.user: 8000}}
        frappe.db.set_value("Suite Storage State", "site", "measurements", frappe.as_json(measured))

        with (
            patch("suite.composition.admin_storage.is_suite_cloud_configured", return_value=False),
            patch("suite.mail.mailroom.is_configured", return_value=True),
        ):
            site = report()

        self.assertEqual((site["has_mail_directory"], site["has_combined_storage"]), (True, False))
        self.assertEqual((site["mail_bytes"], site["allowance_bytes"]), (0, None))
        row = next(user for user in site["users"] if user["name"] == self.user)
        self.assertEqual(row["mail_bytes"], 0)
