# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""How the push-sync path reacts to real ``Email/changes`` responses from a fake JMAP server:
method-level errors surface as exceptions instead of flowing downstream as fake changes results,
and the stored sync state only advances after a successful response."""

import json
import unittest
from unittest import mock

import httpx
from jmap import MethodError
from jmap.auth import BasicAuth
from jmap.core.retry import RetryPolicy
from jmap.testing.fake import FakeJMAPServer

from suite.mail.api import mail as mail_api
from suite.mail.doctype.mail_message import mail_message
from suite.mail.doctype.push_subscription.push_subscription import (
    freeze_jmap_push_notifications,
    unfreeze_jmap_push_notifications,
)
from suite.mail.jmap import MailServerUnavailableError, SuiteJMAPClient
from suite.mail.utils.logger import get_push_logger

CORE = "urn:ietf:params:jmap:core"
MAIL = "urn:ietf:params:jmap:mail"
ACCOUNT = "f7"
USER = "user@example.test"
OWN = "me@example.test"
COLLEAGUE = "colleague@example.test"


def setUpModule() -> None:
    holding = mock.patch.object(mail_message, "holds_account", return_value=True)
    holding.start()
    unittest.addModuleCleanup(holding.stop)


def _server() -> FakeJMAPServer:
    return FakeJMAPServer(
        capabilities={CORE: {}, MAIL: {}},
        accounts={
            ACCOUNT: {
                "name": USER,
                "isPersonal": True,
                "accountCapabilities": {MAIL: {}},
            }
        },
        primary_accounts={CORE: ACCOUNT, MAIL: ACCOUNT},
    )


def _client(server: FakeJMAPServer) -> SuiteJMAPClient:
    http = httpx.Client(auth=BasicAuth(USER, "pw"), **server.client_kwargs())
    return SuiteJMAPClient.connect(
        "https://jmap.example.com/.well-known/jmap",
        auth=BasicAuth(USER, "pw"),
        http=http,
        experimental=True,
        retry_policy=RetryPolicy(max_attempts=1),
    )


def _changes(**changes: list[str]) -> dict:
    """An ``Email/changes`` response from s1 to s2 carrying ``changes``."""

    result = {
        "accountId": ACCOUNT,
        "oldState": "s1",
        "newState": "s2",
        "hasMoreChanges": False,
        "created": [],
        "updated": [],
        "destroyed": [],
    }
    result.update(changes)
    return result


class FetchChanges(unittest.TestCase):
    """The push job, ``locked_fetch_changes`` — server failures are logged and leave the sync state
    untouched."""

    def _run(self, server: FakeJMAPServer) -> tuple[mock.Mock, mock.Mock]:
        client = _client(server)
        with (
            mock.patch.object(mail_message, "get_sync_state", return_value="s1"),
            mock.patch.object(mail_message, "update_sync_state") as update_sync_state,
            mock.patch.object(mail_message, "get_jmap_client", return_value=client),
            mock.patch.object(mail_message, "log_mail_error") as log_mail_error,
            mock.patch.object(mail_message, "release_lock"),
        ):
            mail_message.locked_fetch_changes(USER, ACCOUNT, "s2", "lock-1")

        return update_sync_state, log_mail_error

    def test_method_level_error_is_logged_and_preserves_state(self):
        server = _server()
        server.fail("Email/changes", "forbidden")

        update_sync_state, log_mail_error = self._run(server)

        log_mail_error.assert_called_once()
        update_sync_state.assert_not_called()

    def test_no_changes_response_advances_state(self):
        server = _server()
        server.respond("Email/changes", _changes())

        update_sync_state, log_mail_error = self._run(server)

        log_mail_error.assert_not_called()
        update_sync_state.assert_called_once_with(ACCOUNT, type="email", state="s2", since="s1")

    def test_a_direct_caller_hears_the_failure_and_the_state_holds(self):
        server = _server()
        server.fail("Email/changes", "forbidden")

        with (
            mock.patch.object(mail_message, "get_sync_state", return_value="s1"),
            mock.patch.object(mail_message, "update_sync_state") as update_sync_state,
            mock.patch.object(mail_message, "get_jmap_client", return_value=_client(server)),
            mock.patch.object(mail_message, "get_account_emails", return_value=[OWN]),
            self.assertRaises(MethodError),
        ):
            mail_message.fetch_changes(USER, ACCOUNT, email_state="s2")

        update_sync_state.assert_not_called()


class FetchChangesRealtime(unittest.TestCase):
    """``fetch_changes`` — a change made on one device reaches the user's other open clients."""

    def _events(self, **changes: list[str]) -> list[mock.call]:
        server = _server()
        server.respond("Email/changes", _changes(**changes))

        with (
            mock.patch.object(mail_message, "get_sync_state", return_value="s1"),
            mock.patch.object(mail_message, "update_sync_state"),
            mock.patch.object(mail_message, "get_jmap_client", return_value=_client(server)),
            mock.patch.object(mail_message, "get_account_emails", return_value=[OWN]),
            mock.patch.object(mail_message, "_remove_cached_messages"),
            mock.patch.object(mail_message, "log_mail_error") as log_mail_error,
            mock.patch.object(mail_message.frappe, "publish_realtime") as publish_realtime,
        ):
            mail_message.fetch_changes(USER, ACCOUNT, email_state="s2")

        log_mail_error.assert_not_called()
        return publish_realtime.call_args_list

    def test_deleted_mail_is_announced_to_the_user(self):
        self.assertEqual(self._events(destroyed=["e1"]), [mock.call("mail_changed", user=USER)])

    def test_mail_deleted_on_the_server_is_removed_for_good(self):
        server = _server()
        server.respond("Email/changes", _changes(destroyed=["e1"]))

        with (
            mock.patch.object(mail_message, "get_sync_state", return_value="s1"),
            mock.patch.object(mail_message, "update_sync_state"),
            mock.patch.object(mail_message, "get_jmap_client", return_value=_client(server)),
            mock.patch.object(mail_message, "get_account_emails", return_value=[OWN]),
            mock.patch.object(mail_message, "_remove_cached_messages") as remove,
            mock.patch.object(mail_message.frappe, "publish_realtime"),
        ):
            mail_message.fetch_changes(USER, ACCOUNT, email_state="s2")

        remove.assert_called_once_with(ACCOUNT, ["e1"], is_destroyed=True)

    def test_updated_mail_is_announced_to_the_user(self):
        self.assertEqual(self._events(updated=["e1"]), [mock.call("mail_changed", user=USER)])

    def test_nothing_is_announced_when_nothing_changed(self):
        self.assertEqual(self._events(), [])

    def _created(self, *messages: dict) -> list[mock.call]:
        mailboxes = [
            {"id": "inbox", "isSubscribed": True, "role": "inbox"},
            {"id": "sent", "isSubscribed": True, "role": "sent"},
            {"id": "drafts", "isSubscribed": True, "role": "drafts"},
            {"id": "old", "isSubscribed": False, "role": None},
        ]
        with (
            mock.patch.object(
                mail_message, "cache_fetched", return_value={m["id"]: m for m in list(messages)}
            ),
            mock.patch.object(mail_message, "get_cached_mailboxes", return_value=mailboxes),
            mock.patch.object(mail_message.frappe.db, "get_all", return_value=[]),
            mock.patch.object(mail_message, "PushNotification") as push,
        ):
            push.return_value.is_enabled.return_value = False
            return self._events(created=[message["id"] for message in messages])

    def test_new_mail_is_announced_with_its_folder(self):
        received = {
            "id": "e1",
            "thread_id": "t1",
            "draft": 0,
            "seen": 0,
            "mailboxes": [{"mailbox_id": "inbox"}],
        }

        self.assertEqual(self._created(received), [mock.call("new_mail_created", ["inbox"], user=USER)])

    def test_a_reply_sent_from_another_client_is_announced_too(self):
        sent = {"id": "e2", "thread_id": "t1", "draft": 0, "seen": 1, "mailboxes": [{"mailbox_id": "sent"}]}

        self.assertEqual(self._created(sent), [mock.call("new_mail_created", ["sent"], user=USER)])

    def test_a_draft_saved_elsewhere_is_announced_too(self):
        draft = {"id": "e3", "draft": 1, "seen": 1, "mailboxes": [{"mailbox_id": "drafts"}]}

        self.assertEqual(self._created(draft), [mock.call("new_mail_created", ["drafts"], user=USER)])

    def test_a_shared_account_announces_changes_to_every_member(self):
        with mock.patch.object(mail_message, "get_account_users", return_value=[USER, COLLEAGUE]):
            events = self._events(updated=["e1"])

        self.assertEqual(
            events, [mock.call("mail_changed", user=USER), mock.call("mail_changed", user=COLLEAGUE)]
        )

    def test_new_mail_in_a_shared_account_is_announced_to_every_member(self):
        received = {
            "id": "e1",
            "thread_id": "t1",
            "draft": 0,
            "seen": 0,
            "mailboxes": [{"mailbox_id": "inbox"}],
        }

        with mock.patch.object(mail_message, "get_account_users", return_value=[COLLEAGUE, USER]):
            events = self._created(received)

        self.assertCountEqual(
            events,
            [
                mock.call("new_mail_created", ["inbox"], user=USER),
                mock.call("new_mail_created", ["inbox"], user=COLLEAGUE),
            ],
        )

    def test_mail_in_an_unsubscribed_folder_moves_no_list(self):
        hidden = {"id": "e4", "thread_id": "t1", "draft": 0, "seen": 0, "mailboxes": [{"mailbox_id": "old"}]}

        self.assertEqual(self._created(hidden), [])


class FetchChangesFound(unittest.TestCase):
    """``fetch_changes`` returns what it announced, for a caller that has no socket to hear it on."""

    def test_returns_the_folders_with_new_mail_and_whether_mail_changed(self):
        server = _server()
        server.respond("Email/changes", _changes(created=["e1"], updated=["e2"]))
        received = {
            "id": "e1",
            "thread_id": "t1",
            "draft": 0,
            "seen": 0,
            "mailboxes": [{"mailbox_id": "inbox"}],
        }

        with (
            mock.patch.object(mail_message, "get_sync_state", return_value="s1"),
            mock.patch.object(mail_message, "update_sync_state"),
            mock.patch.object(mail_message, "get_jmap_client", return_value=_client(server)),
            mock.patch.object(mail_message, "get_account_emails", return_value=[OWN]),
            mock.patch.object(mail_message, "_remove_cached_messages"),
            mock.patch.object(mail_message, "_without_classification_echoes", return_value=["e2"]),
            mock.patch.object(mail_message, "cache_fetched", return_value={m["id"]: m for m in [received]}),
            mock.patch.object(
                mail_message,
                "get_cached_mailboxes",
                return_value=[{"id": "inbox", "isSubscribed": True, "role": "inbox"}],
            ),
            mock.patch.object(mail_message.frappe.db, "get_all", return_value=[]),
            mock.patch.object(mail_message, "PushNotification") as push,
            mock.patch.object(mail_message.frappe, "publish_realtime"),
        ):
            push.return_value.is_enabled.return_value = False
            found = mail_message.fetch_changes(USER, ACCOUNT, email_state="s2")

        self.assertEqual(found, {"new_mail_in": ["inbox"], "changed": True})

    def test_a_reaction_changes_the_lists_without_being_new_mail(self):
        server = _server()
        server.respond("Email/changes", _changes(created=["e1"]))
        reaction = {
            "id": "e1",
            "thread_id": "t1",
            "draft": 0,
            "seen": 0,
            "mailboxes": [{"mailbox_id": "inbox"}],
        }

        with (
            mock.patch.object(mail_message, "get_sync_state", return_value="s1"),
            mock.patch.object(mail_message, "update_sync_state"),
            mock.patch.object(mail_message, "get_jmap_client", return_value=_client(server)),
            mock.patch.object(mail_message, "get_account_emails", return_value=[OWN]),
            mock.patch.object(mail_message, "_remove_cached_messages"),
            mock.patch.object(mail_message, "cache_fetched", return_value={m["id"]: m for m in [reaction]}),
            mock.patch.object(
                mail_message,
                "get_cached_mailboxes",
                return_value=[{"id": "inbox", "isSubscribed": True, "role": "inbox"}],
            ),
            mock.patch.object(mail_message, "read_reactions", return_value=["👍"]),
            mock.patch.object(mail_message, "try_set_seen"),
            mock.patch.object(mail_message.frappe.db, "get_all", return_value=[]),
            mock.patch.object(mail_message, "PushNotification") as push,
            mock.patch.object(mail_message.frappe, "publish_realtime"),
        ):
            push.return_value.is_enabled.return_value = False
            found = mail_message.fetch_changes(USER, ACCOUNT, email_state="s2")

        self.assertEqual(found, {"new_mail_in": [], "changed": True})

    def test_returns_nothing_found_when_the_state_is_unchanged(self):
        with mock.patch.object(mail_message, "get_sync_state", return_value="s2"):
            found = mail_message.fetch_changes(USER, ACCOUNT, email_state="s2")

        self.assertEqual(found, {"new_mail_in": [], "changed": False})


class SyncAccountChanges(unittest.TestCase):
    """``sync_account_changes`` — the client's ask runs the push path, once at a time."""

    def test_fetches_the_changes_under_the_push_lock(self):
        with (
            mock.patch.object(mail_message, "acquire_lock", return_value="lock-1") as acquire,
            mock.patch.object(mail_message, "release_lock") as release,
            mock.patch.object(
                mail_message, "fetch_changes", return_value={"new_mail_in": ["inbox"], "changed": False}
            ) as fetch_changes,
        ):
            found = mail_message.sync_account_changes(USER, ACCOUNT)

        self.assertEqual(found, {"new_mail_in": ["inbox"], "changed": False})
        acquire.assert_called_once_with(f"fetch_changes:{ACCOUNT}", acquire_timeout=0)
        fetch_changes.assert_called_once()
        self.assertEqual(fetch_changes.call_args.args, (USER, ACCOUNT))
        release.assert_called_once_with(f"fetch_changes:{ACCOUNT}", "lock-1")

    def test_leaves_it_to_a_fetch_already_under_way(self):
        with (
            mock.patch.object(mail_message, "acquire_lock", return_value=None),
            mock.patch.object(mail_message, "fetch_changes") as fetch_changes,
        ):
            found = mail_message.sync_account_changes(USER, ACCOUNT)

        fetch_changes.assert_not_called()
        self.assertEqual(found, {"new_mail_in": [], "changed": False})

    def test_releases_the_lock_when_the_fetch_fails(self):
        with (
            mock.patch.object(mail_message, "acquire_lock", return_value="lock-1"),
            mock.patch.object(mail_message, "release_lock") as release,
            mock.patch.object(mail_message, "fetch_changes", side_effect=RuntimeError),
            self.assertRaises(RuntimeError),
        ):
            mail_message.sync_account_changes(USER, ACCOUNT)

        release.assert_called_once_with(f"fetch_changes:{ACCOUNT}", "lock-1")


class SyncChanges(unittest.TestCase):
    """``sync_changes`` — the client's ask, over every account the user holds."""

    def _sync(self, accounts: list[str], sync_account_changes=mail_message.sync_account_changes) -> dict:
        """`sync_changes` for a user holding `accounts`, each synced by `sync_account_changes`."""

        with (
            mock.patch.object(mail_api, "is_jmap_configured", return_value=True),
            mock.patch.object(
                mail_api, "get_user_jmap_accounts", return_value=[{"name": a} for a in accounts]
            ),
            mock.patch.object(mail_api, "sync_account_changes", sync_account_changes),
        ):
            return mail_api.sync_changes()

    def test_does_nothing_while_an_import_has_push_frozen(self):
        user = mail_api.frappe.session.user
        freeze_jmap_push_notifications(user)
        self.addCleanup(unfreeze_jmap_push_notifications, user)
        sync_account_changes = mock.Mock()

        found = self._sync([ACCOUNT], sync_account_changes=sync_account_changes)

        sync_account_changes.assert_not_called()
        self.assertEqual(found, {"new_mail_in": [], "changed": False, "failed": False})

    def test_an_account_that_fails_leaves_the_others_to_sync(self):
        def sync_account_changes(user: str, account: str) -> dict:
            if account == "a1":
                raise MailServerUnavailableError
            return {"new_mail_in": [f"{account}-inbox"], "changed": account == "a3"}

        found = self._sync(["a1", "a2", "a3"], sync_account_changes=sync_account_changes)

        self.assertEqual(found, {"new_mail_in": ["a2-inbox", "a3-inbox"], "changed": True, "failed": True})

    def test_an_account_that_fails_is_written_to_the_push_log_with_its_traceback(self):
        def sync_account_changes(user: str, account: str) -> dict:
            raise RuntimeError("no sync state")

        with self.assertLogs(get_push_logger().logger, "ERROR") as logs:
            self._sync(["a1"], sync_account_changes=sync_account_changes)

        [record] = logs.records
        self.assertEqual(record.msg["account"], "a1")
        self.assertIsInstance(record.exc_info[1], RuntimeError)

    def test_a_state_the_server_cannot_answer_from_starts_the_account_over_from_now(self):
        user = mail_api.frappe.session.user
        server = _server()
        server.fail("Email/changes", "cannotCalculateChanges")
        server.respond("Email/get", {"accountId": ACCOUNT, "state": "s9", "list": [], "notFound": []})

        with (
            mock.patch.object(mail_message, "acquire_lock", return_value="lock-1"),
            mock.patch.object(mail_message, "release_lock"),
            mock.patch.object(mail_message, "get_sync_state", return_value="s1"),
            mock.patch.object(mail_message, "update_sync_state") as update_sync_state,
            mock.patch.object(mail_message, "get_jmap_client", return_value=_client(server)),
            mock.patch.object(mail_message, "get_account_emails", return_value=[OWN]),
            mock.patch.object(mail_message, "get_data_store") as get_data_store,
            mock.patch.object(mail_message, "get_account_users", return_value=[user]),
            mock.patch.object(mail_message.frappe, "publish_realtime") as publish_realtime,
        ):
            found = self._sync([ACCOUNT])

        self.assertEqual(found, {"new_mail_in": [], "changed": True, "failed": False})
        update_sync_state.assert_called_once_with(ACCOUNT, type="email", state="s9")
        get_data_store.assert_called_once_with(ACCOUNT)
        get_data_store.return_value.delete_all.assert_called_once_with(mail_message.Entity.EMAIL)
        self.assertEqual(publish_realtime.call_args_list, [mock.call("mail_changed", user=user)])


class FetchChangesReactions(unittest.TestCase):
    """``fetch_changes`` — a reaction is a mark on a message, not mail to read; and your own mail
    delivered back to you is read."""

    def _arrive(self, message: dict, own: set[str] = frozenset()) -> tuple[mock.Mock, mock.Mock, mock.Mock]:
        server = _server()
        server.respond("Email/changes", _changes(created=[message["id"]]))
        pn = mock.Mock()
        pn.return_value.is_enabled.return_value = True

        with (
            mock.patch.object(mail_message, "get_sync_state", return_value="s1"),
            mock.patch.object(mail_message, "update_sync_state"),
            mock.patch.object(mail_message, "get_jmap_client", return_value=_client(server)),
            mock.patch.object(mail_message, "get_account_emails", return_value=[OWN]),
            mock.patch.object(mail_message, "cache_fetched", return_value={m["id"]: m for m in [message]}),
            mock.patch.object(
                mail_message,
                "get_cached_mailboxes",
                return_value=[{"id": "inbox", "isSubscribed": True, "role": "inbox"}],
            ),
            mock.patch.object(mail_message.frappe.db, "get_all", return_value=[]),
            mock.patch.object(mail_message.frappe.utils, "get_url", return_value="https://x"),
            mock.patch.object(mail_message, "get_config", return_value=5),
            mock.patch.object(mail_message, "own_mail", return_value=set(own)),
            mock.patch.object(mail_message, "PushNotification", pn),
            mock.patch.object(mail_message, "try_set_seen") as try_set_seen,
            mock.patch.object(mail_message.frappe, "publish_realtime") as publish_realtime,
            mock.patch.object(mail_message, "log_mail_error") as log_mail_error,
        ):
            mail_message.fetch_changes(USER, ACCOUNT, email_state="s2")

        log_mail_error.assert_not_called()
        return pn.return_value.send_notification_to_user, try_set_seen, publish_realtime

    def _message(self, **fields) -> dict:
        return {
            "id": "e1",
            "draft": 0,
            "seen": 0,
            "keywords": "{}",
            "mailboxes": [{"mailbox_id": "inbox"}],
            "from_name": "Ana",
            "from_email": "ana@example.com",
            "subject": "Plans",
            "thread_id": "t1",
            "in_reply_to": "original@example.com",
            "text_body": "\U0001f602\n\nAna reacted via Gmail\n",
            "_text_body": [{"type": "text/plain", "disposition": None}],
            "attachments": [],
            **fields,
        }

    def test_a_reaction_sends_no_push_and_is_read_as_it_lands(self):
        reaction = self._message(
            attachments=[{"filename": None, "type": "text/vnd.google.email-reaction+json"}]
        )
        push, try_set_seen, publish_realtime = self._arrive(reaction)
        push.assert_not_called()
        try_set_seen.assert_called_once_with(ACCOUNT, ["e1"], True)
        self.assertEqual(publish_realtime.call_args_list, [mock.call("mail_changed", user=USER)])

    def test_your_own_mail_delivered_back_to_you_sends_no_push_and_is_read_as_it_lands(self):
        own = self._message(from_name="Me", from_email=OWN, text_body="See you there")
        push, try_set_seen, publish_realtime = self._arrive(own, own={"e1"})
        push.assert_not_called()
        try_set_seen.assert_called_once_with(ACCOUNT, ["e1"], True)
        self.assertIn(mock.call("mail_changed", user=USER), publish_realtime.call_args_list)

    def test_a_lone_emoji_reply_is_mail_like_any_other(self):
        push, try_set_seen, publish_realtime = self._arrive(self._message())
        push.assert_called_once()
        try_set_seen.assert_not_called()
        self.assertEqual(
            publish_realtime.call_args_list, [mock.call("new_mail_created", ["inbox"], user=USER)]
        )


class FetchChangesInit(unittest.TestCase):
    """The push job with no stored sync state — how the state gets seeded.

    The state is always seeded from the server, read off an empty ``Email/get``, also
    when a webhook carries one. A manual or scheduled run carries none; storing that None
    would leave the account re-"initializing" on every run with changes never fetched.
    """

    def _run(
        self,
        email_state: str | None,
        server_state: str = "unused",
        refused: bool = False,
        unreachable: bool = False,
    ) -> tuple[mock.Mock, mock.Mock, list[dict]]:
        server = _server()
        if refused:
            server.fail("Email/get", "forbidden")
        else:
            server.respond(
                "Email/get", {"accountId": ACCOUNT, "state": server_state, "list": [], "notFound": []}
            )
        client = _client(server)
        if unreachable:
            server.quirks.scripted_failures.append(httpx.Response(503))

        with (
            mock.patch.object(mail_message, "get_sync_state", return_value=None),
            mock.patch.object(mail_message, "update_sync_state") as update_sync_state,
            mock.patch.object(mail_message, "get_jmap_client", return_value=client),
            mock.patch.object(mail_message, "log_mail_error") as log_mail_error,
            mock.patch.object(mail_message, "release_lock"),
        ):
            mail_message.locked_fetch_changes(USER, ACCOUNT, email_state, "lock-1")

        gets = [
            call[1]
            for request in server.requests
            for call in request["methodCalls"]
            if call[0] == "Email/get"
        ]
        return update_sync_state, log_mail_error, gets

    def test_the_first_state_is_the_servers_even_when_a_push_carries_one(self):
        update_sync_state, log_mail_error, _ = self._run("s2", server_state="s5")

        update_sync_state.assert_called_once_with(ACCOUNT, type="email", state="s5")
        log_mail_error.assert_not_called()

    def test_missing_state_is_seeded_from_server(self):
        update_sync_state, log_mail_error, gets = self._run(None, server_state="s5")

        update_sync_state.assert_called_once_with(ACCOUNT, type="email", state="s5")
        self.assertEqual([get["ids"] for get in gets], [[]])
        log_mail_error.assert_not_called()

    def test_unavailable_server_state_is_not_stored(self):
        update_sync_state, log_mail_error, _ = self._run(None, refused=True)

        update_sync_state.assert_not_called()
        log_mail_error.assert_not_called()

    def test_seed_failure_is_logged_and_not_stored(self):
        update_sync_state, log_mail_error, _ = self._run(None, unreachable=True)

        update_sync_state.assert_not_called()
        log_mail_error.assert_called_once()


class FetchChangesNotifyChoice(unittest.TestCase):
    """``fetch_changes`` notifies of the new Inbox mail the person chose, and of unknown senders when asked."""

    def _arrive(self, *messages: dict, **settings) -> dict[str, str]:
        """Send `messages` in as new mail; the pushes, by id."""

        held = {message["id"]: message for message in messages}
        server = _server()
        server.respond("Email/changes", _changes(created=list(held)))
        pn = mock.Mock()
        pn.return_value.is_enabled.return_value = True
        frappe = mail_message.frappe
        read = frappe.db.get_value

        def get_value(doctype, filters, fields=None, *args, **kwargs):
            if doctype != "User Settings":
                return read(doctype, filters, fields, *args, **kwargs)
            return frappe._dict({field: settings.get(field) for field in fields}) if settings else None

        with (
            mock.patch.object(mail_message, "get_sync_state", return_value="s1"),
            mock.patch.object(mail_message, "update_sync_state"),
            mock.patch.object(mail_message, "get_jmap_client", return_value=_client(server)),
            mock.patch.object(mail_message, "get_account_emails", return_value=[OWN]),
            mock.patch.object(mail_message, "cache_fetched", return_value=held),
            mock.patch.object(
                mail_message,
                "get_cached_mailboxes",
                return_value=[{"id": "inbox", "isSubscribed": True, "role": "inbox"}],
            ),
            mock.patch.object(frappe.db, "get_all", return_value=[]),
            mock.patch.object(frappe.db, "get_value", side_effect=get_value),
            mock.patch("suite.mail.classification.is_enabled", return_value=True),
            mock.patch.object(frappe.utils, "get_url", return_value="https://x"),
            mock.patch.object(mail_message, "get_config", return_value=10),
            mock.patch.object(mail_message, "PushNotification", pn),
            mock.patch.object(frappe, "publish_realtime"),
            mock.patch.object(mail_message, "log_mail_error") as log_mail_error,
        ):
            mail_message.fetch_changes(USER, ACCOUNT, email_state="s2")

        log_mail_error.assert_not_called()
        return {
            call.args[3].rsplit("/", 1)[1]: call.args[2]
            for call in pn.return_value.send_notification_to_user.call_args_list
        }

    def _mail(self, id: str, *keywords: str) -> dict:
        return {
            "id": id,
            "draft": 0,
            "seen": 0,
            "keywords": json.dumps(dict.fromkeys(keywords, True)),
            "mailboxes": [{"mailbox_id": "inbox"}],
            "from_name": None,
            "from_email": "ana@example.com",
            "subject": f"About {id}",
            "thread_id": id,
            "attachments": [],
        }

    def test_by_default_only_primary_and_unclassified_mail_notifies(self):
        pushes = self._arrive(
            self._mail("promo", "category_promotions"),
            self._mail("social", "category_social"),
            self._mail("personal", "category_primary"),
            self._mail("unsorted"),
        )

        self.assertCountEqual(pushes, ["personal", "unsorted"])

    def test_a_chosen_category_notifies_and_the_others_do_not(self):
        pushes = self._arrive(
            self._mail("promo", "category_promotions"),
            self._mail("social", "category_social"),
            notify_categories='["promotions"]',
        )

        self.assertCountEqual(pushes, ["promo"])

    def test_mail_whose_category_has_no_tab_notifies_as_primary(self):
        pushes = self._arrive(
            self._mail("promo", "category_promotions"),
            self._mail("update", "category_updates"),
            split_inbox=1,
            inbox_tabs='["primary", "updates"]',
        )

        self.assertCountEqual(pushes, ["promo"])

    def test_a_push_shows_the_subject_and_under_it_the_preview_the_list_shows(self):
        mail = self._mail("lunch", "category_primary")
        mail["preview"] = "Are you free\r\n at one?  "

        self.assertEqual(self._arrive(mail), {"lunch": "About lunch\nAre you free at one?"})

    def test_an_unknown_sender_notifies_nothing_unless_asked(self):
        self.assertEqual(self._arrive(self._mail("new", "unscreened")), {})

    def test_each_mail_from_an_unknown_sender_notifies_and_says_so_whatever_its_category(self):
        pushes = self._arrive(
            self._mail("first", "unscreened"),
            self._mail("second", "unscreened", "category_promotions"),
            notify_unknown_senders=1,
        )

        self.assertEqual(
            pushes, {"first": "Unknown sender: About first", "second": "Unknown sender: About second"}
        )
