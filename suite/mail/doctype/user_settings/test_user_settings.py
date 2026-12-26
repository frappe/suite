# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt

from contextlib import contextmanager
from types import SimpleNamespace
from unittest.mock import PropertyMock, patch

import frappe
import httpx
from frappe.tests import IntegrationTestCase
from jmap.auth import BasicAuth
from jmap.core.retry import RetryPolicy
from jmap.testing.fake import FakeJMAPServer

from suite.mail.doctype.user_settings.user_settings import UserSettings
from suite.mail.jmap import SuiteJMAPClient
from suite.mail.utils.user import DEFAULT_UNDO_SEND_PERIOD, get_undo_send_period
from suite.suite_core.account_state import write as write_account_state
from suite.suite_core.security import challenges
from suite.suite_core.security.errors import FreshProofRequired


def make_user(prefix: str, *roles: str) -> str:
    return (
        frappe.get_doc(
            doctype="User",
            email=f"{prefix}-{frappe.generate_hash(length=6)}@example.test",
            first_name=prefix.title(),
            send_welcome_email=0,
            roles=[{"role": role} for role in ("Suite User", *roles)],
        )
        .insert(ignore_permissions=True)
        .name
    )


@contextmanager
def jmap_server_reporting(accounts: dict[str, dict]):
    """Stand in for the JMAP server: the user's client session lists ``accounts`` and the
    per-account mailbox setup that normally runs over JMAP is a no-op."""

    module = "suite.mail.doctype.jmap_account.jmap_account"
    client = SimpleNamespace(session=SimpleNamespace(raw={"accounts": accounts}))
    with (
        patch.object(UserSettings, "client", new_callable=PropertyMock, return_value=client),
        patch(f"{module}.create_archive_mailbox"),
        patch(f"{module}.rename_default_mailboxes"),
        patch(f"{module}.build_automation_sieve"),
    ):
        yield


EXTRA_TEST_RECORD_DEPENDENCIES = []
IGNORE_TEST_RECORD_DEPENDENCIES = []


class IntegrationTestUserSettings(IntegrationTestCase):
    """
    Integration tests for UserSettings.
    Use this class for testing interactions between multiple components.
    """

    def test_undo_send_period(self):
        user = frappe.get_doc(
            doctype="User",
            email=f"undo-send-{frappe.generate_hash(length=6)}@example.test",
            first_name="Undo",
            send_welcome_email=0,
        ).insert(ignore_permissions=True)
        settings = frappe.db.get_value("User Settings", {"user": user.name})
        self.assertTrue(settings, "User Settings should be created with the user.")
        self.assertEqual(get_undo_send_period(user.name), DEFAULT_UNDO_SEND_PERIOD)

        frappe.db.set_value("User Settings", settings, "undo_send_period", "30")
        self.assertEqual(get_undo_send_period(user.name), 30)

        frappe.db.set_value("User Settings", settings, "undo_send_period", "7")
        self.assertEqual(get_undo_send_period(user.name), DEFAULT_UNDO_SEND_PERIOD)

        self.assertEqual(get_undo_send_period("nobody@example.test"), DEFAULT_UNDO_SEND_PERIOD)

        doc = frappe.get_doc("User Settings", settings)
        doc.undo_send_period = "7"
        self.assertRaises(frappe.ValidationError, doc.save)

    def test_a_member_cannot_change_backup_email_without_fresh_proof(self):
        member = frappe.get_doc("User Settings", {"user": make_user("member")})
        frappe.db.set_value("User Settings", member.name, "backup_email", "old@backup.test")
        member.reload()

        with (
            self.set_user(member.user),
            patch.object(challenges, "has_fresh_proof", return_value=False),
            self.assertRaises(FreshProofRequired),
        ):
            member.backup_email = "attacker@backup.test"
            member.save()

        self.assertEqual(frappe.db.get_value("User Settings", member.name, "backup_email"), "old@backup.test")

    def test_disabling_or_deleting_a_user_still_reaches_the_recorded_mailbox(self):
        from unittest.mock import Mock, call

        from suite.mail import directory, mailroom

        member = make_user("member")
        write_account_state(member, account="member@acme.test", status="Active")
        user = frappe.get_doc("User", member)
        user.enabled = 0
        client = Mock()

        with (
            patch.object(mailroom, "is_configured", return_value=True),
            patch.object(directory, "get_client", return_value=client),
        ):
            from suite.mail import events

            events.apply_disabled_account_role(user)
            events.delete_account(user)

        self.assertEqual(
            client.call.call_args_list,
            [
                call("mail.accounts.set_account_enabled", email="member@acme.test", enabled=False),
                call("mail.accounts.delete_account", email="member@acme.test"),
            ],
        )

    def test_sync_accounts_needs_jmap_credentials(self):
        user = make_user("sync")
        settings = frappe.get_doc("User Settings", {"user": user})

        with self.assertRaises(frappe.ValidationError):
            settings.sync_accounts()

    def test_actions_by_another_user(self):
        owner = make_user("owner")
        stranger = make_user("stranger")
        settings = frappe.get_doc("User Settings", {"user": owner})

        with self.set_user(stranger):
            for method in ("sync_accounts", "clear_jmap_session"):
                with self.subTest(method=method), self.assertRaises(frappe.PermissionError):
                    getattr(settings, method)()

    def test_actions_use_saved_settings(self):
        colleague = make_user("colleague")
        member = make_user("member")
        own = frappe.get_doc("User Settings", {"user": member})
        account_id = frappe.generate_hash(length=8)
        member_accounts = {account_id: {"name": member, "isPersonal": True, "isReadOnly": False}}
        frappe.cache.hset("jmap:sessions", colleague, {"state": "colleague"})
        self.addCleanup(frappe.cache.hdel, "jmap:sessions", colleague)

        new_settings = {"doctype": "User Settings", "__islocal": 1, "owner": member, "user": colleague}
        own_for_colleague = {**own.as_dict(), "user": colleague}

        with self.set_user(member), jmap_server_reporting(member_accounts):
            for method in ("sync_accounts", "clear_jmap_session"):
                with self.subTest(method=method):
                    with self.assertRaises(frappe.PermissionError):
                        getattr(frappe.get_doc(new_settings), method)()
                    getattr(frappe.get_doc(own_for_colleague), method)()

        self.assertEqual(frappe.cache.hget("jmap:sessions", colleague), {"state": "colleague"})
        self.assertFalse(frappe.db.exists("User Account", {"user": colleague, "account": account_id}))
        self.assertTrue(frappe.db.exists("User Account", {"user": member, "account": account_id}))

    def test_settings_are_created_for_oneself_only(self):
        member = make_user("member")
        other = make_user("other")
        frappe.db.delete("User Settings", {"user": ["in", [member, other, "Administrator"]]})

        with self.set_user(member):
            for user in (other, "Administrator"):
                with self.subTest(user=user), self.assertRaises(frappe.PermissionError):
                    frappe.get_doc(
                        doctype="User Settings", user=user, backup_email="attacker@example.test"
                    ).insert()
            own = frappe.get_doc(
                doctype="User Settings", user=member, backup_email="me@example.test"
            ).insert()
        self.assertEqual(own.owner, member)

    def test_a_suite_admin_changes_a_members_settings_but_not_a_system_managers(self):
        admin = make_user("admin", "Suite Admin")
        member = frappe.get_doc("User Settings", {"user": make_user("member")})
        technical = frappe.get_doc("User Settings", {"user": make_user("technical", "System Manager")})
        self.enterContext(patch.object(challenges, "has_fresh_proof", return_value=True))

        with self.set_user(admin):
            member.backup_email = "new@example.test"
            member.save()
            technical.backup_email = "attacker@example.test"
            self.assertRaises(frappe.PermissionError, technical.save)
            self.assertRaises(frappe.PermissionError, frappe.delete_doc, "User Settings", technical.name)

        self.assertEqual(
            frappe.db.get_value("User Settings", member.name, "backup_email"), "new@example.test"
        )
        self.assertFalse(frappe.db.get_value("User Settings", technical.name, "backup_email"))

        with self.set_user(technical.user):
            technical.reload()
            technical.backup_email = "mine@example.test"
            technical.save()
        self.assertEqual(
            frappe.db.get_value("User Settings", technical.name, "backup_email"), "mine@example.test"
        )

    def test_a_suite_admin_cannot_change_or_delete_another_admins_settings(self):
        admin = make_user("admin", "Suite Admin")
        peer = frappe.get_doc("User Settings", {"user": make_user("peer", "Suite Admin")})
        frappe.db.set_value("User Settings", peer.name, "backup_email", "peer@backup.test")

        with self.set_user(admin):
            self.assertFalse(frappe.has_permission("User Settings", "read", doc=peer))
            self.assertNotIn(peer.name, frappe.get_list("User Settings", pluck="name"))
            peer.reload()
            peer.backup_email = "attacker@example.test"
            self.assertRaises(frappe.PermissionError, peer.save)
            self.assertRaises(frappe.PermissionError, frappe.delete_doc, "User Settings", peer.name)

        self.assertEqual(frappe.db.get_value("User Settings", peer.name, "backup_email"), "peer@backup.test")

    def test_a_suite_admin_change_to_a_members_backup_email_is_logged_and_notifies_the_old_one(self):
        admin = make_user("admin", "Suite Admin")
        member = frappe.get_doc("User Settings", {"user": make_user("member")})
        frappe.db.set_value("User Settings", member.name, "backup_email", "old@backup.test")
        member.reload()

        with (
            self.set_user(admin),
            patch.object(challenges, "has_fresh_proof", return_value=True),
            patch("frappe.sendmail") as sent,
            patch("suite.mail.utils.logger.log_admin_action") as logged,
            patch.object(UserSettings, "client", new_callable=PropertyMock, return_value=None),
        ):
            member.backup_email = "new@backup.test"
            member.save()

        self.assertEqual(frappe.db.get_value("User Settings", member.name, "backup_email"), "new@backup.test")
        logged.assert_called_once_with("update member settings", member.user)
        self.assertEqual(sent.call_args.kwargs["recipients"], ["old@backup.test"])

    def test_a_member_cannot_delete_their_settings(self):
        member = frappe.get_doc("User Settings", {"user": make_user("member")})

        with self.set_user(member.user):
            self.assertRaises(frappe.PermissionError, frappe.delete_doc, "User Settings", member.name)

        self.assertTrue(frappe.db.exists("User Settings", member.name))

    def test_a_member_cannot_clear_or_replace_their_managed_mail_address(self):
        member = frappe.get_doc("User Settings", {"user": make_user("member")})
        frappe.db.set_value(
            "User Settings",
            member.name,
            {"username": "member@acme.test", "backup_email": "member@backup.test"},
        )
        member.reload()

        with (
            self.set_user(member.user),
            patch.object(challenges, "has_fresh_proof", return_value=True),
            patch("suite.mail.is_directory_configured", return_value=True),
            patch.object(UserSettings, "validate_jmap_settings"),
            patch.object(UserSettings, "client", new_callable=PropertyMock, return_value=None),
        ):
            for username in (None, "", "someone-else@acme.test"):
                with self.subTest(username=username):
                    member.reload()
                    member.username = username
                    with self.assertRaises(frappe.PermissionError):
                        member.save()

        self.assertEqual(frappe.db.get_value("User Settings", member.name, "username"), "member@acme.test")

    def test_a_self_hosted_member_can_update_their_manual_mail_address(self):
        member = frappe.get_doc("User Settings", {"user": make_user("member")})
        frappe.db.set_value("User Settings", member.name, "username", "manual@example.test")
        member.reload()

        with (
            self.set_user(member.user),
            patch.object(challenges, "has_fresh_proof", return_value=True),
            patch("suite.mail.is_directory_configured", return_value=False),
            patch.object(UserSettings, "validate_jmap_settings"),
            patch.object(UserSettings, "client", new_callable=PropertyMock, return_value=None),
        ):
            member.username = None
            member.save()

        self.assertIsNone(frappe.db.get_value("User Settings", member.name, "username"))

    def test_sync_accounts_mirrors_the_servers_account_list(self):
        user = make_user("sync")
        settings = frappe.get_doc("User Settings", {"user": user})
        account_id = frappe.generate_hash(length=8)
        account = {account_id: {"name": user, "isPersonal": True, "isReadOnly": False}}

        with jmap_server_reporting(account):
            settings.sync_accounts()

        self.assertTrue(frappe.db.exists("JMAP Account", account_id))
        self.assertTrue(frappe.db.exists("User Account", {"user": user, "account": account_id}))

        with jmap_server_reporting({}):
            settings.sync_accounts()

        self.assertFalse(frappe.db.exists("User Account", {"user": user, "account": account_id}))

    def test_a_shared_account_subscribes_its_standard_folders_once_when_it_is_shared(self):
        user = make_user("shared")
        settings = frappe.get_doc("User Settings", {"user": user})
        account_id = frappe.generate_hash(length=8)
        account = {account_id: {"name": "team@example.test", "isPersonal": False, "isReadOnly": False}}
        server = SharedAccountServer(
            {"inbox", "sent", "drafts", "archive", "junk", "trash", None}, subscribed=False
        )
        client = server.client()
        module = "suite.mail.doctype.jmap_account.jmap_account"

        with jmap_server_reporting(account), patch(f"{module}.get_account_client", return_value=client):
            settings.sync_accounts()

        self.assertEqual(
            server.subscribed(),
            {
                "inbox": True,
                "sent": True,
                "drafts": True,
                "archive": True,
                "junk": True,
                "trash": True,
                None: False,
            },
        )

        server.mailboxes["inbox"]["isSubscribed"] = False
        with jmap_server_reporting(account), patch(f"{module}.get_account_client", return_value=client):
            settings.sync_accounts()

        self.assertFalse(server.subscribed()["inbox"], "A folder the user hid stays hidden.")


class SharedAccountServer:
    """A JMAP server holding one account's folders, one per role (None for a folder of the user's own)."""

    ACCOUNT = "shared"
    MAIL = "urn:ietf:params:jmap:mail"
    CORE = "urn:ietf:params:jmap:core"

    def __init__(self, roles: set[str | None], subscribed: bool) -> None:
        self.mailboxes = {
            role: {"id": role or "custom", "name": role or "Custom", "role": role, "isSubscribed": subscribed}
            for role in roles
        }
        self.server = FakeJMAPServer(
            capabilities={self.CORE: {}, self.MAIL: {}},
            accounts={self.ACCOUNT: {"name": "team@example.test", "isPersonal": False}},
            primary_accounts={self.CORE: self.ACCOUNT, self.MAIL: self.ACCOUNT},
        )
        self.server.handle("Mailbox/get", self._get)
        self.server.handle("Mailbox/set", self._set)

    def subscribed(self) -> dict[str | None, bool]:
        return {role: mailbox["isSubscribed"] for role, mailbox in self.mailboxes.items()}

    def client(self) -> SuiteJMAPClient:
        auth = BasicAuth("team@example.test", "pw")
        return SuiteJMAPClient.connect(
            "https://jmap.example.com/.well-known/jmap",
            auth=auth,
            http=httpx.Client(auth=auth, **self.server.client_kwargs()),
            experimental=True,
            retry_policy=RetryPolicy(max_attempts=1),
        )

    def _get(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        return {
            "accountId": self.ACCOUNT,
            "state": "s1",
            "list": list(self.mailboxes.values()),
            "notFound": [],
        }

    def _set(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        by_id = {mailbox["id"]: mailbox for mailbox in self.mailboxes.values()}
        for id, patch_ in (arguments.get("update") or {}).items():
            by_id[id].update(patch_)
        return {
            "accountId": self.ACCOUNT,
            "oldState": "s1",
            "newState": "s2",
            "updated": dict.fromkeys(arguments.get("update") or {}),
        }
