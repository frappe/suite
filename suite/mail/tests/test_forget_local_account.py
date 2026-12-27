"""Forgetting a Mail account on this site, with no mail server involved."""

from unittest import mock

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils.password import get_decrypted_password, set_encrypted_password

from suite import mail


def has_account_rows(account: str) -> bool:
    return bool(
        frappe.db.exists("User Account", {"account": account})
        or frappe.db.exists("Mail Sync History", {"account": account})
        or frappe.db.exists("Vacation Response", {"account": account})
        or frappe.db.exists("Provider Import", {"account": account})
    )


class TestForgetLocalAccount(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        self.addCleanup(frappe.db.rollback)
        self.email = f"forget-mail-{frappe.generate_hash(length=8)}@example.test"
        user = frappe.get_doc(
            {"doctype": "User", "email": self.email, "first_name": "Forget", "send_welcome_email": 0}
        )
        user.flags.random_id = True
        self.user = user.insert(ignore_permissions=True).name
        self.settings = frappe.db.get_value("User Settings", {"user": self.user})
        frappe.db.set_value("User Settings", self.settings, "username", self.email)
        set_encrypted_password("User Settings", self.settings, "app-secret", "app_password")

    def link_account(self, named_after: str) -> str:
        """Link a new account to the user; `db_insert` skips the hooks that call the mail server."""
        account = frappe.generate_hash(length=12)
        frappe.get_doc(
            {"doctype": "JMAP Account", "account_id": account, "_name": named_after, "is_personal": 1}
        ).db_insert()
        for row in (
            {"doctype": "User Account", "user": self.user, "user_settings": self.settings},
            {"doctype": "Mail Sync History", "source": "imported@example.test"},
        ):
            frappe.get_doc({**row, "account": account}).insert(ignore_permissions=True)
        frappe.get_doc(
            {"doctype": "Vacation Response", "account": account, "subject": "Away", "enabled": 1}
        ).db_insert()
        self.add_import(account)
        return account

    def add_import(self, account: str) -> str:
        """A failed provider import into ``account`` that still holds its app password."""
        name = frappe.generate_hash(length=12)
        values = {"source": "IMAP", "status": "Failed", "password": "*" * 8}
        frappe.get_doc(
            {"doctype": "Provider Import", "name": name, "user": self.user, "account": account, **values}
        ).db_insert()
        set_encrypted_password("Provider Import", name, "provider-secret", "password")
        return name

    def has_import_password(self, account: str) -> bool:
        imports = frappe.get_all("Provider Import", {"account": account}, pluck="name")
        return bool(imports) and frappe.db.exists(
            "__Auth", {"doctype": "Provider Import", "name": imports[0]}
        )

    def test_forgetting_removes_the_users_account_and_keeps_one_they_only_reach(self):
        own = self.link_account(self.email)
        reached = self.link_account("someone-else@example.test")
        frappe.local.request_cache.clear()

        own_import = frappe.get_all("Provider Import", {"account": own}, pluck="name")[0]
        self.assertTrue(self.has_import_password(reached))

        mail.forget_local_account(self.user)

        self.assertFalse(frappe.db.exists("__Auth", {"doctype": "Provider Import", "name": own_import}))
        self.assertTrue(self.has_import_password(reached))
        self.assertFalse(frappe.db.exists("JMAP Account", own))
        self.assertFalse(has_account_rows(own))
        self.assertFalse(frappe.db.get_value("User Settings", self.settings, "username"))
        self.assertIsNone(
            get_decrypted_password("User Settings", self.settings, "app_password", raise_exception=False)
        )
        self.assertTrue(frappe.db.exists("JMAP Account", reached))
        self.assertTrue(frappe.db.exists("User Account", {"account": reached, "user": self.user}))
        self.assertTrue(frappe.db.exists("Mail Sync History", {"account": reached}))
        self.assertTrue(frappe.db.exists("Vacation Response", reached))

    def test_an_orphaned_account_takes_its_imports_and_one_that_fails_holds_up_no_other(self):
        from suite.mail import provider_import
        from suite.mail.doctype.jmap_account.jmap_account import delete_orphaned_jmap_accounts

        orphaned = self.link_account(self.email)
        orphan_import = frappe.get_all("Provider Import", {"account": orphaned}, pluck="name")[0]
        broken = self.link_account("broken@example.test")
        frappe.db.delete("User Account", {"account": ["in", (orphaned, broken)]})
        forget = provider_import.forget_account

        def refused_for_broken(account: str) -> None:
            if account == broken:
                raise OSError("the disk refused")
            forget(account)

        with (
            mock.patch.object(frappe.db, "commit"),
            mock.patch.object(frappe.db, "rollback"),
            mock.patch.object(frappe, "log_error") as logged,
            mock.patch.object(provider_import, "forget_account", side_effect=refused_for_broken),
        ):
            delete_orphaned_jmap_accounts()

        self.assertFalse(frappe.db.exists("JMAP Account", orphaned))
        self.assertFalse(frappe.db.exists("Provider Import", orphan_import))
        self.assertFalse(frappe.db.exists("__Auth", {"doctype": "Provider Import", "name": orphan_import}))
        self.assertTrue(frappe.db.exists("JMAP Account", broken))
        logged.assert_any_call(title=f"Orphaned JMAP Account {broken} could not be deleted")

    def test_a_deleted_user_takes_their_imports_with_them(self):
        reached = self.link_account("someone-else@example.test")
        imported = frappe.get_all("Provider Import", {"account": reached}, pluck="name")[0]

        with mock.patch("suite.mail.events.delete_account"):
            frappe.delete_doc("User", self.user, ignore_permissions=True)

        self.assertFalse(frappe.db.exists("User", self.user))
        self.assertFalse(frappe.db.exists("Provider Import", imported))
        self.assertFalse(frappe.db.exists("__Auth", {"doctype": "Provider Import", "name": imported}))
