import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_days, now_datetime

from suite.composition.http import BadRequest
from suite.mail import exports
from suite.mail.http import exchanges
from suite.tests.utils import ensure_user

OWNER = "exchange-history-owner@example.test"
OTHER = "exchange-history-other@example.test"


class TestExchangeHistory(IntegrationTestCase):
    def setUp(self) -> None:
        for user in (OWNER, OTHER):
            ensure_user(user)
            frappe.get_doc("User", user).add_roles("Suite User")
        self.addCleanup(frappe.db.rollback)
        self.addCleanup(frappe.set_user, frappe.session.user)

        self.kept("Mail Exchange", "history-mail-old", age=6)
        self.kept("Contacts Exchange", "history-contacts", age=5, status="Failed")
        self.kept("Calendar Exchange", "history-calendar", age=4)
        self.kept("Mail Exchange", "history-mail-import", age=3, operation="Import")
        self.kept("Calendar Exchange", "history-calendar-other", age=2, user=OTHER)
        self.kept("Mail Exchange", "history-mail-new", age=1)
        frappe.set_user(OWNER)

    def kept(self, doctype: str, name: str, *, age: int, user: str = OWNER, **fields: str) -> None:
        values = {"operation": "Export", "status": "Completed", "account": "exchange-history", **fields}
        row = frappe.get_doc({"doctype": doctype, "name": name, "user": user, **values})
        row.owner = user
        row.creation = add_days(now_datetime(), -age)
        row.db_insert()

    def listed(self, **asked) -> tuple[list[tuple[str, str]], int]:
        page = exchanges.exchange_list(**asked)
        return [(row["doctype"], row["name"]) for row in page["items"]], page["total"]

    def test_every_kind_of_the_persons_own_exports_is_listed_together_newest_first(self) -> None:
        mail_new = ("Mail Exchange", "history-mail-new")
        calendar = ("Calendar Exchange", "history-calendar")
        contacts = ("Contacts Exchange", "history-contacts")
        mail_old = ("Mail Exchange", "history-mail-old")

        self.assertEqual(self.listed(), ([mail_new, calendar, contacts, mail_old], 4))
        self.assertEqual(self.listed(status="Failed"), ([contacts], 1))
        self.assertEqual(self.listed(doctype="Mail Exchange"), ([mail_new, mail_old], 2))

    def test_a_page_is_the_same_slice_however_the_kinds_interleave(self) -> None:
        first, total = self.listed(start=0, page_length=2)
        second, _ = self.listed(start=2, page_length=2)

        self.assertEqual(total, 4)
        self.assertEqual(
            first, [("Mail Exchange", "history-mail-new"), ("Calendar Exchange", "history-calendar")]
        )
        self.assertEqual(
            second, [("Contacts Exchange", "history-contacts"), ("Mail Exchange", "history-mail-old")]
        )
        self.assertEqual(self.listed(start=1, page_length=1)[0], [("Calendar Exchange", "history-calendar")])

    def test_a_page_further_back_than_every_kind_is_read_is_refused(self) -> None:
        self.assertEqual(self.listed(start=exports.MAX_START), ([], 4))
        with self.assertRaises(BadRequest) as refused:
            self.listed(start=exports.MAX_START + 1)
        self.assertEqual(refused.exception.http_status_code, 400)
