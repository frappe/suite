from frappe.tests import IntegrationTestCase

from suite.sheets.sync.tests.recorded_runs_support import run_recorded_shard


class TestRecordedRunsShard3(IntegrationTestCase):
    def test_every_answer_and_every_list_is_the_models(self):
        run_recorded_shard(self, 3)
