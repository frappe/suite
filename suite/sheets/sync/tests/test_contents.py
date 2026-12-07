from pathlib import Path

from frappe.tests import UnitTestCase

import suite
from suite.sheets.sync.contents import from_file, to_file

STORED = Path(suite.__file__).parents[1] / "frontend/src/apps/sheets/sync/__fixtures__/version.bin"


class TestVersionFile(UnitTestCase):
    def test_a_stored_version_reads_back_and_is_written_the_same(self):
        stored = STORED.read_bytes()
        version = from_file(stored)

        self.assertEqual((version.rev, version.copy_rev, version.applied_revs), (3, 0, [1, 3]))
        self.assertEqual(to_file(version), stored)
