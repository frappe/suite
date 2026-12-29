import json
from collections.abc import Iterator
from contextlib import contextmanager
from unittest import mock

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime
from jmap.auth import BasicAuth
from jmap.testing.fake import FakeJMAPServer

from suite.mail import classification, conversations, jmap, kept_queries, kept_threads, reminders
from suite.mail.api import contacts as contacts_api
from suite.mail.api import mail as mail_api
from suite.mail.doctype.mail_message import mail_message
from suite.mail.doctype.mail_queue import mail_queue
from suite.mail.doctype.mail_reminder.mail_reminder import reminder_name
from suite.mail.doctype.user_account.user_account import holds_account
from suite.mail.doctype.user_settings.test_user_settings import make_user
from suite.mail.doctype.vacation_response.vacation_response import get_vacation_response
from suite.mail.email_suggestions import get_directory_addresses
from suite.mail.jmap import SuiteHTTPClient, SuiteJMAPClient
from suite.mail.store import Entity, get_blob_store, get_data_store
from suite.mail.utils.dt import to_utc_z

MAIL_URNS = (
    "urn:ietf:params:jmap:core",
    "urn:ietf:params:jmap:mail",
    "urn:ietf:params:jmap:submission",
)
SETTINGS_DOCTYPES = ("JMAP Account", "Mailbox Settings", "Screened Email Address", "Vacation Response")
INBOX = {
    "name": "inbox",
    "id": "inbox",
    "_name": "Inbox",
    "role": "inbox",
    "total_emails": 1,
    "total_threads": 1,
    "unread_threads": 0,
    "subscribed": 1,
}


class SharedAccount(IntegrationTestCase):
    """An owner's mail account with a colleague linked to it."""

    def setUp(self) -> None:
        self.owner = make_user("owner")
        self.colleague = make_user("colleague")
        self.account = frappe.generate_hash(length=12)
        self.link(self.owner)
        self.link(self.colleague)
        frappe.get_doc(
            {
                "doctype": "JMAP Account",
                "name": self.account,
                "account_id": self.account,
                "_name": self.owner,
                "is_personal": 1,
            }
        ).db_insert()
        self.keep_settings()
        self.keep_cached_mail()
        get_directory_addresses.clear_cache()

    def test_cached_account_data_by_user(self):
        with self.mail_server_offline(), self.signed_in(self.owner):
            messages = mail_message.get_messages(self.account, ["m1"])
            contacts = contacts_api.get_contacts_from_cache(self.account)
            self.assertEqual([message["html_body"] for message in messages], ["<p>Hello</p>"])
            self.assertEqual(mail_message.fetch_blobs(self.account, ["b1"]), {"b1": b"attachment"})
            self.assertEqual([contact["email"] for contact in contacts], ["friend@example.test"])
            self.assertEqual(get_vacation_response(self.account)["subject"], "Away")
            [inbox] = mail_api.get_mailboxes(self.account)
            self.assertEqual(inbox["automation_rules"]["emails_from"], "friend@example.test")

        with self.mail_server_offline(), self.signed_in(self.colleague):
            self.assertEqual(mail_message.get_messages(self.account, ["m1"]), [])
            self.assertEqual(mail_message.fetch_blobs(self.account, ["b1"]), {})
            self.assertEqual(contacts_api.get_contacts_from_cache(self.account), [])
            self.assertEqual(mail_api.get_screened_addresses(self.account), [])
            self.assertIsNone(get_vacation_response(self.account)["subject"])
            [inbox] = mail_api.get_mailboxes(self.account)
            self.assertEqual((inbox["icon"], inbox.get("automation_rules")), ("star", None))
            suggested = mail_api.get_email_suggestions(self.account, self.owner)
            self.assertEqual([address["email"] for address in suggested], [self.owner])

    def test_personal_account_holder(self):
        frappe.db.set_value("User Settings", {"user": self.owner}, "username", self.owner.upper())
        self.assertEqual(self.holders(), [self.owner])

        frappe.db.set_value("User Settings", {"user": self.owner}, "username", "")
        self.assertEqual(self.holders(), [])

        frappe.db.set_value("JMAP Account", self.account, "is_personal", 0)
        self.assertEqual(self.holders(), [self.owner, self.colleague])

    def test_cached_lists_by_user(self):
        window = conversations.Window(self.account, {"inMailbox": "sent"})
        answer = kept_queries.Answer(
            state="s1", ids=["m1"], threads={"m1": "t1"}, total=1, position=0, query_state=None
        )
        self.addCleanup(kept_queries.forget, self.account)

        with self.signed_in(self.owner):
            kept_queries.keep(window, answer)
            self.assertEqual(kept_queries.held(window), answer)
            self.assertEqual(list(kept_threads.held(self.account, ["t1"])), ["t1"])
            self.assertEqual(conversations.get_snippets(self.account, ["m1"])["m1"]["preview"], "Hello")

        with (
            self.signed_in(self.colleague),
            mock.patch.object(conversations, "_read_snippets", return_value={}),
        ):
            self.assertIsNone(kept_queries.held(window))
            self.assertEqual(kept_threads.held(self.account, ["t1"]), {})
            self.assertEqual(conversations.get_snippets(self.account, ["m1"]), {})

    def test_account_settings_by_user(self):
        for user, allowed in ((self.owner, True), (self.colleague, False)):
            with self.signed_in(user):
                self.assertEqual(self.writable_settings(), dict.fromkeys(SETTINGS_DOCTYPES, allowed))
                self.assertEqual(
                    bool(frappe.get_list("Screened Email Address", {"account": self.account})), allowed
                )

        with self.signed_in(self.colleague):
            self.assertTrue(frappe.has_permission("JMAP Account", "read", doc=self.account))
            colleague_doc = frappe.get_doc("JMAP Account", self.account)
            self.assertEqual(colleague_doc.total_cached_mail_messages, 0)
            self.assertEqual(colleague_doc.total_cached_blobs, 0)
            self.assertEqual(colleague_doc.total_cached_contact_cards, 0)
            with self.assertRaises(frappe.PermissionError):
                mail_api.screen_email_address(self.account, "news@example.test")
            with self.assertRaises(frappe.PermissionError):
                mail_api.junk_senders_inbox_mail(self.account, ["news@example.test"])

        with self.signed_in(self.owner):
            owner_doc = frappe.get_doc("JMAP Account", self.account)
            self.assertEqual(owner_doc.total_cached_mail_messages, 1)
            self.assertEqual(owner_doc.total_cached_blobs, 1)
            self.assertEqual(owner_doc.total_cached_contact_cards, 1)

    def test_reminders_and_announcements_stay_with_account_holders(self):
        due = add_to_date(now_datetime(), hours=2)
        name = reminder_name(self.account, "t1", reminders.NO_REPLY)
        frappe.get_doc(
            {
                "doctype": "Mail Reminder",
                "name": name,
                "kind": reminders.NO_REPLY,
                "status": reminders.WAITING,
                "due_at": due,
                "user": self.owner,
                "account": self.account,
                "thread_id": "t1",
                "email_id": "m1",
            }
        ).db_insert()
        self.addCleanup(frappe.db.delete, "Mail Reminder", {"account": self.account})

        with self.signed_in(self.owner):
            self.assertEqual(reminders.get_no_reply(self.account, "t1"), to_utc_z(due))

        with self.signed_in(self.colleague):
            self.assertIsNone(reminders.get_no_reply(self.account, "t1"))
            threads = [{"thread_id": "t1"}]
            reminders.add_reply_reminders(self.account, threads)
            self.assertNotIn("remind_at", threads[0])
            with self.assertRaises(frappe.PermissionError):
                reminders.cancel_no_reply(self.account, "t1")
            with self.assertRaises(frappe.PermissionError):
                reminders.snooze(self.account, ["m1"], to_utc_z(due))

        self.assertTrue(frappe.db.exists("Mail Reminder", name))

        with mock.patch.object(frappe, "publish_realtime") as publish:
            mail_message._announce(self.owner, self.account, "new_mail_created", ["inbox"])
        self.assertEqual([call.kwargs["user"] for call in publish.call_args_list], [self.owner])

    def test_sync_by_a_linked_user(self):
        told = mock.Mock(created=[], updated=[], destroyed=["m1"], new_state="s2", has_more_changes=False)
        updated = mock.Mock(error=None, result=mock.Mock(items=[]))
        with (
            mock.patch.multiple(
                mail_message,
                get_sync_state=mock.Mock(return_value="s1"),
                update_sync_state=mock.DEFAULT,
                get_jmap_client=mock.DEFAULT,
                account_view=mock.DEFAULT,
                _read_changes=mock.Mock(return_value=(mock.Mock(result=told), None, updated)),
                _announce=mock.DEFAULT,
            ) as patched,
            mock.patch.object(frappe, "publish_realtime") as told_tabs,
        ):
            mail_message.fetch_changes(self.colleague, self.account, "s2")

        self.assertIsNotNone(get_data_store(self.account).get_many(Entity.EMAIL, ["m1"])["m1"])
        patched["update_sync_state"].assert_not_called()
        told_tabs.assert_called_once_with("mail_changed", user=self.colleague)

    def test_queued_mail_is_sent_with_its_own_users_login(self):
        with self.mail_servers() as servers:
            queued = {user: self.queue_mail(user).name for user in (self.colleague, self.owner)}
            for server in servers.values():
                server.requests.clear()

            frappe.local.request_cache.clear()
            mail_queue.process_pending_emails(list(queued.values()))

        self.assertEqual(
            {user: self.submitted(server) for user, server in servers.items()},
            {user: [name] for user, name in queued.items()},
        )

    def test_the_sender_cannot_set_what_processing_records(self):
        recorded = {
            "status": "Submitted",
            "retries": 2,
            "next_retry_after": "2030-01-01 00:00:00",
            "queued_at": "2030-01-01 00:00:00",
            "submitted_at": "2030-01-01 00:00:00",
            "blob_id": "b1",
            "thread_id": "t1",
            "mailbox_id": "inbox",
            "submission_id": "s1",
            "_response": "{}",
            "error_log": "Failed",
        }
        with self.mail_servers():
            name = self.queue_mail(self.owner, **recorded).name

        stored = frappe.db.get_value("Mail Queue", name, list(recorded), as_dict=True)
        self.assertEqual(stored, dict.fromkeys(recorded) | {"status": "Pending", "retries": 0})

        for fieldname, value in (recorded | {"id": "m1", "send_at": "2030-01-01 00:00:00"}).items():
            with self.subTest(fieldname), self.signed_in(self.owner):
                doc = frappe.get_doc("Mail Queue", name)
                doc.set(fieldname, value)
                with self.assertRaises(frappe.CannotChangeConstantError):
                    doc.save()

    def queue_mail(self, user: str, **fields) -> mail_queue.MailQueue:
        with self.signed_in(user):
            return frappe.get_doc(
                {
                    "doctype": "Mail Queue",
                    "user": user,
                    "account": self.account,
                    "from_email": self.owner,
                    "subject": "Hello",
                    "text_body": "Hello there",
                    "recipients": json.dumps([{"type": "To", "email": "friend@example.test"}]),
                    "delivery_mode": "Batch",
                    **fields,
                }
            ).insert()

    @contextmanager
    def mail_servers(self) -> Iterator[dict[str, FakeJMAPServer]]:
        """The mail server as each user signs in to it, so a request shows whose login made it."""

        servers = {user: self.mail_server() for user in (self.owner, self.colleague)}

        def connect(user: str, timeout: tuple[float, float]) -> SuiteJMAPClient:
            auth = BasicAuth(user, "pw")
            http = SuiteHTTPClient(auth=auth, **servers[user].client_kwargs())
            return SuiteJMAPClient.connect(
                "https://jmap.example.com/.well-known/jmap", auth=auth, http=http, experimental=True
            )

        with mock.patch.object(jmap, "_connect_jmap_client", side_effect=connect):
            yield servers

    def mail_server(self) -> FakeJMAPServer:
        capabilities: dict[str, dict] = {urn: {} for urn in MAIL_URNS}
        server = FakeJMAPServer(
            capabilities=capabilities,
            accounts={
                self.account: {"name": self.owner, "isPersonal": True, "accountCapabilities": capabilities}
            },
            primary_accounts=dict.fromkeys(MAIL_URNS, self.account),
        )
        mailboxes = [{"id": role, "name": role.title(), "role": role} for role in ("drafts", "sent")]
        identity = {"id": "i1", "name": "Owner", "email": self.owner, "mayDelete": False}
        server.respond("Mailbox/get", {"state": "s", "list": mailboxes})
        server.respond(
            "Identity/get", {"state": "s", "list": [identity | {"htmlSignature": "", "textSignature": ""}]}
        )
        server.respond("EmailSubmission/get", {"state": "s", "list": []})
        for method in ("Email/set", "EmailSubmission/set"):
            server.handle(
                method,
                lambda arguments, _server: {
                    "created": {ref: {"id": ref, "size": 1} for ref in arguments["create"]}
                },
            )
        return server

    @staticmethod
    def submitted(server: FakeJMAPServer) -> list[str]:
        return [
            submission["envelope"]["mailFrom"]["parameters"]["ENVID"]
            for request in server.requests
            for method, arguments, _call_id in request["methodCalls"]
            if method == "EmailSubmission/set"
            for submission in arguments["create"].values()
        ]

    def link(self, user: str) -> None:
        frappe.db.set_value("User Settings", {"user": user}, "username", user)
        frappe.get_doc(
            {"doctype": "User Account", "name": frappe.generate_hash(), "account": self.account, "user": user}
        ).db_insert()

    def keep_settings(self) -> None:
        frappe.get_doc(
            {
                "doctype": "Screened Email Address",
                "name": frappe.generate_hash(),
                "account": self.account,
                "email": "friend@example.test",
                "action": "Accepted",
            }
        ).db_insert()
        frappe.get_doc(
            {"doctype": "Vacation Response", "name": self.account, "account": self.account, "subject": "Away"}
        ).db_insert()
        frappe.get_doc(
            {
                "doctype": "Mailbox Settings",
                "name": frappe.generate_hash(),
                "account": self.account,
                "mailbox_id": "inbox",
                "icon": "star",
                "emails_from": "friend@example.test",
            }
        ).db_insert()

    def keep_cached_mail(self) -> None:
        store = get_data_store(self.account)
        blobs = get_blob_store(self.account)
        store.set_many(Entity.EMAIL, items={"m1": {"id": "m1", "html_body": "<p>Hello</p>", "classified": 1}})
        store.set_many(
            Entity.CONTACT_CARD,
            items={"c1": {"id": "c1", "full_name": "Friend", "emails": [{"address": "friend@example.test"}]}},
        )
        store.set_many(
            Entity.EMAIL_PREVIEW, items={"m1": {"preview": "Hello", "recipients": [], "attachments": []}}
        )
        store.set_many(Entity.KEPT_THREAD, items={"t1": {"state": "s1", "emails": [{"id": "m1"}]}})
        blobs.set_many(items={"b1": b"attachment"})
        for entity in (Entity.EMAIL, Entity.CONTACT_CARD, Entity.EMAIL_PREVIEW, Entity.KEPT_THREAD):
            self.addCleanup(store.delete_all, entity)

        self.addCleanup(blobs.delete_all)

    def holders(self) -> list[str]:
        frappe.local.request_cache.clear()
        return [user for user in (self.owner, self.colleague) if holds_account(self.account, user)]

    def writable_settings(self) -> dict[str, bool]:
        writable: dict[str, bool] = {}
        for doctype in SETTINGS_DOCTYPES:
            doc = frappe.get_doc({"doctype": doctype, "account": self.account, "name": self.account})
            writable[doctype] = frappe.has_permission(doctype, "write", doc=doc)

        return writable

    @contextmanager
    def signed_in(self, user: str) -> Iterator[None]:
        frappe.local.request_cache.clear()
        with self.set_user(user):
            yield

    @contextmanager
    def mail_server_offline(self) -> Iterator[None]:
        with (
            mock.patch.multiple(
                mail_message,
                get_account_client=lambda account: mock.Mock(user=frappe.session.user),
                get_cached_mailboxes=mock.Mock(return_value=[]),
                chunked_get=mock.Mock(return_value=[]),
                download_blobs=mock.Mock(return_value={}),
            ),
            mock.patch.multiple(
                mail_api, is_jmap_configured=lambda user: True, get_user_mailboxes=lambda account: [INBOX]
            ),
            mock.patch.object(classification, "is_enabled", return_value=False),
        ):
            yield
