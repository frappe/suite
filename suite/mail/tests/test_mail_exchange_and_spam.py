# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import frappe

from suite.mail.api.account import create_mail_export
from suite.mail.tests.base import StalwartIntegrationTestCase
from suite.mail.utils import get_config


class TestMailExchangeAndSpam(StalwartIntegrationTestCase):
    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.member = cls.create_member()
        cls.peer = cls.create_member()
        cls.disable_screening(cls.member)
        cls.account = cls.personal_account(cls.member)

    def test_mail_export(self):
        self.deliver_mail(self.peer, self.member)

        with self.set_user(self.member.email):
            create_mail_export(self.account, "mbox", ".zip", "Received At (ASC)")
            doc = frappe.get_last_doc("Mail Exchange", {"account": self.account, "operation": "Export"})
            doc._export()
            doc.reload()

        self.assertEqual(doc.status, "Completed", doc.get("error"))
        self.assertTrue(frappe.db.exists("File", {"attached_to_name": doc.name}))

    def test_spamd_scan(self):
        from suite.mail.api.spamd import get_spam_score

        if not get_config("spamd_host"):
            self.skipTest("spamd is not configured for this site.")

        with self.set_user(self.member.email):
            score = get_spam_score("Subject: test\r\n\r\nhello")
            self.assertIsInstance(score, float)
