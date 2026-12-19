from pathlib import Path

from frappe.tests import UnitTestCase

PATCHES = Path(__file__).resolve().parents[2] / "patches.txt"
SYSTEM_USER_PATCH = "suite.suite_core.patches.make_suite_users_system_users"
ROLE_PATCHES = (
    "suite.meet.patches.switch_meet_user_to_suite_user",
    "suite.mail.patches.create_suite_user_role",
    "suite.mail.patches.rename_mail_admin_to_suite_admin",
)


class TestPatchOrder(UnitTestCase):
    def test_suite_users_become_system_users_after_the_suite_roles_are_given_out(self) -> None:
        lines = PATCHES.read_text().splitlines()

        for role_patch in ROLE_PATCHES:
            self.assertGreater(lines.index(SYSTEM_USER_PATCH), lines.index(role_patch))
