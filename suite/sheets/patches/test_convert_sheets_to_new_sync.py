from unittest.mock import patch

import frappe
from frappe.modules.patch_handler import run_single
from frappe.tests import IntegrationTestCase
from frappe.utils import background_jobs
from frappe.utils.logging import connection_for
from redis.exceptions import ConnectionError

from suite.sheets.sync import converts

PATCH = "suite.sheets.patches.convert_sheets_to_new_sync"
CONVERT_ALL = "suite.sheets.sync.converts.convert_all"


class TestConvertSheetsToNewSync(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        logged = bool(frappe.get_all("Patch Log", filters={"patch": PATCH}))
        self.addCleanup(self.put_back_patch_log, logged)
        self.forget_patch()

        conf = patch.dict(frappe.local.conf)
        conf.start()
        self.addCleanup(conf.stop)
        frappe.local.conf.pop("sheets_new_sync", None)

        idle = patch.object(converts, "is_job_enqueued", return_value=False)
        idle.start()
        self.addCleanup(idle.stop)

        enqueue = patch.object(frappe, "enqueue")
        self.enqueue = enqueue.start()
        self.addCleanup(enqueue.stop)

    def forget_patch(self) -> None:
        frappe.db.delete("Patch Log", {"patch": PATCH})
        frappe.db.commit()

    def put_back_patch_log(self, logged: bool) -> None:
        frappe.db.rollback()
        frappe.db.delete("Patch Log", {"patch": PATCH})
        if logged:
            frappe.get_doc({"doctype": "Patch Log", "patch": PATCH}).insert(ignore_permissions=True)
        frappe.db.commit()

    def queued(self) -> list[tuple[str, str]]:
        return [(call.args[0], call.kwargs["queue"]) for call in self.enqueue.call_args_list]

    def test_migrate_queues_the_convert_once_on_the_long_queue(self):
        run_single(PATCH)
        run_single(PATCH)

        self.assertEqual(self.queued(), [(CONVERT_ALL, "long")])

    def test_a_site_that_keeps_new_sheets_off_the_new_sync_queues_nothing(self):
        for setting in ("off", "test"):
            frappe.local.conf["sheets_new_sync"] = setting
            self.forget_patch()

            run_single(PATCH)

        self.assertEqual(self.queued(), [])

    def test_migrate_goes_on_and_converts_nothing_when_the_queue_is_down(self):
        title = "Sheets: queueing the convert to the new sync failed"
        logs = connection_for("Error Log")
        before = logs.count("Error Log", {"method": title})

        with (
            patch.object(frappe, "enqueue", background_jobs.enqueue),
            patch.object(background_jobs, "get_redis_conn", side_effect=ConnectionError("queue is down")),
            patch.object(converts, "convert_all") as convert_all,
            patch.dict(frappe.local.flags, in_migrate=True),
        ):
            run_single(PATCH)

        convert_all.assert_not_called()
        self.assertTrue(frappe.db.exists("Patch Log", {"patch": PATCH}))
        self.assertEqual(logs.count("Error Log", {"method": title}), before + 1)
