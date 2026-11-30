# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Email classification: which category a message's headers put it in, and how a message comes by
its category - once, when first fetched from the JMAP server, kept there as a keyword."""

import json
import unittest
from unittest import mock

import frappe
import httpx
from jmap import MethodError
from jmap.auth import BasicAuth
from jmap.core.retry import RetryPolicy
from jmap.testing.fake import FakeJMAPServer

from suite.mail import classification, conversations
from suite.mail.api import mail as mail_api
from suite.mail.classification import Category, classify
from suite.mail.doctype.mail_message import mail_message
from suite.mail.jmap import SuiteJMAPClient

CORE = "urn:ietf:params:jmap:core"
MAIL = "urn:ietf:params:jmap:mail"
ACCOUNT = "c9"
USER = "user@example.test"

MAILBOXES = [
    {"id": "inbox", "name": "Inbox", "role": "inbox", "isSubscribed": True},
    {"id": "sent", "name": "Sent", "role": "sent", "isSubscribed": True},
    {"id": "drafts", "name": "Drafts", "role": "drafts", "isSubscribed": True},
    {"id": "junk", "name": "Junk", "role": "junk", "isSubscribed": True},
    {"id": "trash", "name": "Trash", "role": "trash", "isSubscribed": True},
    {"id": "projects", "name": "Projects", "role": None, "isSubscribed": True},
]

NEWSLETTER = {"List-Unsubscribe": "<https://shop.example/unsubscribe/42>"}


def _email(
    id: str = "e1",
    sender: str = "alice@example.org",
    headers: dict[str, str] | None = None,
    mailbox: str = "inbox",
    keywords: dict[str, bool] | None = None,
) -> dict:
    """An Email as the server returns it for `mail_message.EMAIL_PROPERTIES`, plus its headers."""

    return {
        "id": id,
        "blobId": f"b-{id}",
        "threadId": f"t-{id}",
        "mailboxIds": {mailbox: True},
        "keywords": dict(keywords or {}),
        "size": 1024,
        "receivedAt": "2026-10-01T10:00:00Z",
        "sentAt": "2026-10-01T09:59:58Z",
        "hasAttachment": False,
        "subject": "Hello",
        "preview": "Hello there",
        "from": [{"name": None, "email": sender}],
        "to": [{"name": None, "email": USER}],
        "cc": None,
        "bcc": None,
        "replyTo": None,
        "sender": None,
        "messageId": [f"{id}@example.org"],
        "inReplyTo": None,
        "references": None,
        "htmlBody": [],
        "textBody": [],
        "bodyValues": {},
        "attachments": [],
        # Raw, as RFC 8621 gives them: the space after the colon is part of the value.
        "headers": [{"name": name, "value": f" {value}"} for name, value in (headers or {}).items()],
    }


class HeaderLayer(unittest.TestCase):
    """Layer 1 - the category a message's headers put it in."""

    def category(self, sender: str, headers: dict[str, str] | None = None) -> Category:
        return classify(_email(sender=sender, headers=headers))

    def test_mail_a_person_wrote_is_primary(self):
        headers = {"Message-ID": "<1@example.org>", "User-Agent": "Mozilla Thunderbird"}
        self.assertEqual(self.category("alice@example.org", headers), Category.PRIMARY)

    def test_a_post_to_a_mailing_list_is_forums(self):
        headers = {
            "List-Id": "Developers <dev.lists.example.org>",
            "List-Post": "<mailto:dev@lists.example.org>",
            "List-Unsubscribe": "<mailto:dev-leave@lists.example.org>",
            "Precedence": "list",
            "X-Mailman-Version": "2.1.39",
        }
        self.assertEqual(self.category("bob@example.net", headers), Category.FORUMS)

    def test_a_google_groups_message_is_forums(self):
        headers = {
            "Mailing-list": "list team@googlegroups.com; contact team+owners@googlegroups.com",
            "List-ID": "<team.googlegroups.com>",
            "X-Google-Group-Id": "123456789",
        }
        self.assertEqual(self.category("carol@example.com", headers), Category.FORUMS)

    def test_a_repository_notification_is_forums(self):
        headers = {
            "List-ID": "frappe/suite <suite.frappe.github.com>",
            "List-Post": "<mailto:reply+abc@reply.github.com>",
            "List-Unsubscribe": "<https://github.com/notifications/unsubscribe/abc>",
            "Precedence": "list",
        }
        self.assertEqual(self.category("notifications@github.com", headers), Category.FORUMS)

    def test_an_announcement_list_nobody_can_post_to_is_not_forums(self):
        headers = {
            "List-Id": "Announcements <announce.lists.example.org>",
            "List-Post": "NO (posting not allowed on this list)",
            "List-Unsubscribe": "<mailto:announce-leave@lists.example.org>",
            "X-Mailman-Version": "2.1.39",
        }
        self.assertEqual(self.category("announce@lists.example.org", headers), Category.PROMOTIONS)

    def test_a_campaign_is_promotions(self):
        headers = {
            "X-Mailer": "Mailchimp Mailer - **CIDa1b2c3**",
            "X-MC-User": "a1b2c3",
            "List-ID": "a1b2c3mc list <a1b2c3.42.list-id.mcsv.net>",
            "List-Unsubscribe": "<https://shop.us1.list-manage.com/unsubscribe?u=a1b2c3>",
            "Precedence": "bulk",
        }
        self.assertEqual(self.category("hello@shop.example", headers), Category.PROMOTIONS)

    def test_mail_that_can_be_unsubscribed_from_is_promotions(self):
        self.assertEqual(self.category("hello@shop.example", NEWSLETTER), Category.PROMOTIONS)
        self.assertEqual(self.category("no-reply@shop.example", NEWSLETTER), Category.PROMOTIONS)

    def test_a_campaign_is_promotions_even_when_marked_auto_generated(self):
        headers = {"X-SFMC-Stack": "7", "Auto-Submitted": "auto-generated"}
        self.assertEqual(self.category("offers@airline.example", headers), Category.PROMOTIONS)

    def test_mail_from_a_social_network_is_social(self):
        self.assertEqual(self.category("messages-noreply@linkedin.com", NEWSLETTER), Category.SOCIAL)
        self.assertEqual(self.category("notification@facebookmail.com"), Category.SOCIAL)
        # Networks send from subdomains as well.
        self.assertEqual(self.category("pinbot@explore.pinterest.com", NEWSLETTER), Category.SOCIAL)

    def test_a_domain_that_merely_ends_like_a_social_network_is_not_social(self):
        self.assertEqual(self.category("bob@notlinkedin.com"), Category.PRIMARY)

    def test_a_system_notice_is_updates(self):
        headers = {"Auto-Submitted": "auto-generated"}
        self.assertEqual(self.category("backup@server.example", headers), Category.UPDATES)

    def test_a_receipt_is_updates_even_with_an_unsubscribe_link(self):
        self.assertEqual(self.category("billing@saas.example", NEWSLETTER), Category.UPDATES)
        self.assertEqual(self.category("receipts+inv_42@saas.example"), Category.UPDATES)

    def test_mail_from_a_no_reply_address_is_updates(self):
        for sender in ("noreply@bank.example", "no-reply@bank.example", "Do_Not_Reply@bank.example"):
            with self.subTest(sender=sender):
                self.assertEqual(self.category(sender), Category.UPDATES)

    def test_an_automatic_reply_stays_with_the_conversation(self):
        # A vacation reply and a bounce answer something the user sent.
        headers = {"Auto-Submitted": "auto-replied"}
        self.assertEqual(self.category("alice@example.org", headers), Category.PRIMARY)
        self.assertEqual(self.category("MAILER-DAEMON@mx.example.org", headers), Category.PRIMARY)

    def test_a_bounce_is_primary_though_generated_by_a_system(self):
        # As Stalwart sends one: from MAILER-DAEMON, auto-generated, with no thread headers.
        headers = {
            "Auto-Submitted": "auto-generated",
            "Content-Type": 'multipart/report; report-type="delivery-status"; \r\n\tboundary="b1"',
        }
        self.assertEqual(self.category("MAILER-DAEMON@mx.example.org", headers), Category.PRIMARY)

        headers["Content-Type"] = "multipart/report; report-type=disposition-notification"
        self.assertEqual(self.category("noreply@example.org", headers), Category.PRIMARY)

    def test_a_system_report_on_anything_else_is_still_updates(self):
        headers = {
            "Auto-Submitted": "auto-generated",
            "Content-Type": "multipart/report; report-type=feedback-report",
        }
        self.assertEqual(self.category("abuse@isp.example", headers), Category.UPDATES)

    def test_headers_are_read_whatever_their_case_and_folding(self):
        headers = {"list-id": "<dev.lists.example.org>", "PRECEDENCE": "List"}
        self.assertEqual(self.category("bob@example.net", headers), Category.FORUMS)

        headers = {"auto-submitted": "Auto-Generated;\r\n type=report"}
        self.assertEqual(self.category("backup@server.example", headers), Category.UPDATES)

    def test_mail_fetched_without_headers_is_still_classified_by_its_sender(self):
        email = _email(sender="noreply@bank.example")
        del email["headers"]

        self.assertEqual(classify(email), Category.UPDATES)


class _Mail:
    """A fake JMAP server holding `emails`, with the caches `mail_message` reads replaced by a dict."""

    def __init__(self, *emails: dict, enabled: bool = True, max_objects_in_set: int = 500) -> None:
        self.emails = {email["id"]: email for email in emails}
        self.enabled = enabled
        self.refused: set[str] = set()
        #: How many `Email/set` calls the server answers before it starts failing them; None for all.
        self.sets_before_failure: int | None = None
        self.cache: dict[str, dict] = {}

        self.server = FakeJMAPServer(
            capabilities={CORE: {"maxObjectsInSet": max_objects_in_set}, MAIL: {}},
            accounts={ACCOUNT: {"name": USER, "isPersonal": True, "accountCapabilities": {MAIL: {}}}},
            primary_accounts={CORE: ACCOUNT, MAIL: ACCOUNT},
        )
        self.server.handle("Email/get", self._get)
        self.server.handle("Email/set", self._set)

        http = httpx.Client(auth=BasicAuth(USER, "pw"), **self.server.client_kwargs())
        self.client = SuiteJMAPClient.connect(
            "https://jmap.example.com/.well-known/jmap",
            auth=BasicAuth(USER, "pw"),
            http=http,
            experimental=True,
            retry_policy=RetryPolicy(max_attempts=1),
        )

        # No category this site wrote in an earlier test is still awaited.
        classification.take_echoes(ACCOUNT, list(self.emails))

    def _get(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        properties = arguments["properties"]
        return {
            "accountId": ACCOUNT,
            "state": "s1",
            "list": [
                {name: value for name, value in self.emails[id].items() if name in properties}
                for id in arguments["ids"]
                if id in self.emails
            ],
            "notFound": [id for id in arguments["ids"] if id not in self.emails],
        }

    def _set(self, arguments: dict, _server: FakeJMAPServer) -> dict:
        updated, not_updated = {}, {}
        for id, patch in arguments["update"].items():
            if id in self.refused:
                not_updated[id] = {"type": "forbidden"}
                continue

            for path, value in patch.items():
                self.emails[id]["keywords"][path.removeprefix("keywords/")] = value
            updated[id] = None

        if self.sets_before_failure is not None:
            self.sets_before_failure -= 1
            if not self.sets_before_failure:
                self.server.fail("Email/set", "serverFail")

        return {
            "accountId": ACCOUNT,
            "oldState": "s1",
            "newState": "s2",
            "updated": updated,
            "notUpdated": not_updated,
        }

    def calls(self, method: str) -> list[dict]:
        """The arguments of every `method` call the server has received."""

        return [
            call[1]
            for request in self.server.requests
            for call in request["methodCalls"]
            if call[0] == method
        ]

    def patched(self) -> mock._patch:
        """Stands this fake in for the server, the mailboxes, the cache and Mail Settings."""

        return mock.patch.multiple(
            mail_message,
            get_user_for_jmap_account=mock.Mock(return_value=USER),
            get_account_client=mock.Mock(return_value=mail_message.account_view(self.client, ACCOUNT)),
            get_jmap_client=mock.Mock(return_value=self.client),
            get_cached_mailboxes=mock.Mock(return_value=MAILBOXES),
            _get_cached_messages=lambda account, ids: {id: self.cache.get(id) for id in ids},
            _cache_messages=lambda account, messages: self.cache.update(messages),
            _remove_cached_messages=lambda account, ids, **_: [self.cache.pop(id, None) for id in ids],
            _patch_cached=lambda account, ids, patch: {
                id for id in ids if id in self.cache and patch(self.cache[id]) is None
            },
            get_sync_state=mock.Mock(return_value="s1"),
            update_sync_state=mock.Mock(),
        )

    def fetch(self, *ids: str) -> list[dict]:
        """`get_messages` for `ids`, or for every email the server holds."""

        with (
            self.patched(),
            mock.patch.object(classification, "get_config", return_value=int(self.enabled)),
        ):
            return mail_message.get_messages(ACCOUNT, list(ids or self.emails))

    def sync(self, *updated: str) -> list[mock.call]:
        """`fetch_changes` over a run of changes that updated `updated`; returns what it announced."""

        self.server.respond(
            "Email/changes",
            {
                "accountId": ACCOUNT,
                "oldState": "s1",
                "newState": "s2",
                "hasMoreChanges": False,
                "created": [],
                "updated": list(updated),
                "destroyed": [],
            },
        )

        with (
            self.patched(),
            mock.patch.object(mail_message, "log_mail_error") as log_mail_error,
            mock.patch.object(mail_message.frappe, "publish_realtime") as publish_realtime,
        ):
            mail_message.fetch_changes(USER, ACCOUNT, email_state="s2")

        log_mail_error.assert_not_called()
        return publish_realtime.call_args_list


def _keywords(message: dict) -> dict:
    return json.loads(message["keywords"])


class ClassifyOnFetch(unittest.TestCase):
    """A message is given its category when it is first fetched from the server."""

    def test_unclassified_mail_is_given_its_category_on_the_server(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER))

        mail.fetch()

        self.assertEqual(
            [call["update"] for call in mail.calls("Email/set")],
            [{"e1": {"keywords/category_promotions": True}}],
        )

    def test_the_fetched_message_carries_its_category(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER, keywords={"$seen": True}))

        [message] = mail.fetch()

        self.assertEqual(_keywords(message), {"$seen": True, "category_promotions": True})
        self.assertEqual(_keywords(mail.cache["e1"]), {"$seen": True, "category_promotions": True})

    def test_mail_nothing_marks_is_primary(self):
        mail = _Mail(_email("e1", sender="alice@example.org"))

        [message] = mail.fetch()

        self.assertEqual(_keywords(message), {"category_primary": True})

    def test_mail_in_a_folder_of_the_users_is_classified(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER, mailbox="projects"))

        [message] = mail.fetch()

        self.assertEqual(_keywords(message), {"category_promotions": True})

    def test_mail_with_a_category_is_not_classified_again(self):
        # Its headers say Promotions; the keyword it already carries is what stands.
        mail = _Mail(
            _email("e1", sender="hello@shop.example", headers=NEWSLETTER, keywords={"category_updates": True})
        )

        [message] = mail.fetch()

        self.assertEqual(mail.calls("Email/set"), [])
        self.assertEqual(_keywords(message), {"category_updates": True})

    def test_only_the_unclassified_mail_of_a_page_is_written(self):
        mail = _Mail(
            _email("e1", sender="alice@example.org", keywords={"category_primary": True}),
            _email("e2", sender="noreply@bank.example"),
        )

        mail.fetch()

        self.assertEqual(
            [call["update"] for call in mail.calls("Email/set")],
            [{"e2": {"keywords/category_updates": True}}],
        )

    def test_mail_the_user_wrote_or_threw_out_is_left_without_a_category(self):
        for mailbox in ("sent", "drafts", "junk", "trash"):
            with self.subTest(mailbox=mailbox):
                mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER, mailbox=mailbox))

                [message] = mail.fetch()

                self.assertEqual(mail.calls("Email/set"), [])
                self.assertEqual(_keywords(message), {})

    def test_a_draft_is_left_without_a_category_wherever_it_is_filed(self):
        mail = _Mail(_email("e1", mailbox="projects", keywords={"$draft": True}))

        mail.fetch()

        self.assertEqual(mail.calls("Email/set"), [])

    def test_cached_mail_is_not_fetched_or_classified_again(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER))
        mail.fetch()
        mail.server.requests.clear()

        [message] = mail.fetch()

        self.assertEqual(mail.server.requests, [])
        self.assertEqual(_keywords(message), {"category_promotions": True})

    def test_mail_cached_while_the_setting_was_off_is_classified_once_it_is_on(self):
        # Every site this ships to: its cache was filled before there was any classification.
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER), enabled=False)
        mail.fetch()
        mail.enabled = True

        [message] = mail.fetch()

        self.assertEqual(
            [call["update"] for call in mail.calls("Email/set")],
            [{"e1": {"keywords/category_promotions": True}}],
        )
        self.assertEqual(_keywords(message), {"category_promotions": True})
        self.assertEqual(_keywords(mail.cache["e1"]), {"category_promotions": True})

    def test_mail_cached_while_the_setting_was_off_is_fetched_again_only_once(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER), enabled=False)
        mail.fetch()
        mail.enabled = True
        mail.fetch()
        mail.server.requests.clear()

        mail.fetch()

        self.assertEqual(mail.server.requests, [])

    def test_cached_mail_that_gets_no_category_is_not_fetched_again_for_one(self):
        # Mail the user wrote, and mail the server would not mark: fetching either again would
        # change nothing, every time it was shown.
        mail = _Mail(
            _email("e1", sender="hello@shop.example", headers=NEWSLETTER, mailbox="sent"),
            _email("e2", sender="hello@shop.example", headers=NEWSLETTER),
        )
        mail.refused = {"e2"}
        mail.fetch()
        mail.server.requests.clear()

        mail.fetch()

        self.assertEqual(mail.server.requests, [])

    def test_cached_mail_is_served_from_the_cache_when_the_setting_is_off(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER), enabled=False)
        mail.fetch()
        mail.server.requests.clear()

        mail.fetch()

        self.assertEqual(mail.server.requests, [])

    def test_nothing_is_classified_when_the_setting_is_off(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER), enabled=False)

        [message] = mail.fetch()

        self.assertEqual(mail.calls("Email/set"), [])
        self.assertEqual(_keywords(message), {})

    def test_headers_are_only_fetched_when_the_setting_is_on(self):
        on, off = _Mail(_email()), _Mail(_email(), enabled=False)
        on.fetch()
        off.fetch()

        self.assertIn("headers", on.calls("Email/get")[0]["properties"])
        self.assertNotIn("headers", off.calls("Email/get")[0]["properties"])

    def test_mail_the_server_will_not_mark_stays_unclassified(self):
        # A shared mailbox the user may read but not change: the cache must not claim a category
        # the server does not hold.
        mail = _Mail(
            _email("e1", sender="hello@shop.example", headers=NEWSLETTER),
            _email("e2", sender="noreply@bank.example"),
        )
        mail.refused = {"e1"}

        by_id = {message["id"]: message for message in mail.fetch()}

        self.assertEqual(_keywords(by_id["e1"]), {})
        self.assertEqual(_keywords(by_id["e2"]), {"category_updates": True})

    def test_mail_is_still_fetched_when_classifying_it_fails(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER))
        mail.server.fail("Email/set", "serverFail")

        with mock.patch.object(classification, "log_mail_error") as log_mail_error:
            [message] = mail.fetch()

        self.assertEqual(message["id"], "e1")
        self.assertEqual(_keywords(message), {})
        log_mail_error.assert_called_once()

    def test_a_write_that_failed_is_tried_again_when_the_message_is_next_read(self):
        # The server could not take the write just then. Cached as it is, the message would be
        # left without a category - and out of every category's list - until something else
        # changed it.
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER))
        mail.server.fail("Email/set", "serverFail")
        with mock.patch.object(classification, "log_mail_error"):
            mail.fetch()
        mail.server.errors.clear()

        [message] = mail.fetch()

        self.assertEqual(mail.emails["e1"]["keywords"], {"category_promotions": True})
        self.assertEqual(_keywords(message), {"category_promotions": True})
        self.assertEqual(_keywords(mail.cache["e1"]), {"category_promotions": True})

    def test_a_write_the_server_declined_is_not_tried_again(self):
        # Asked again it would decline again, at the cost of fetching the message each time.
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER))
        mail.server.fail("Email/set", "forbidden")
        with mock.patch.object(classification, "log_mail_error"):
            mail.fetch()
        mail.server.requests.clear()

        mail.fetch()

        self.assertEqual(mail.server.requests, [])

    def test_only_the_mail_a_failed_write_left_out_is_tried_again(self):
        mail = _Mail(
            _email("e1", sender="hello@shop.example", headers=NEWSLETTER),
            _email("e2", sender="noreply@bank.example"),
            max_objects_in_set=1,
        )
        mail.sets_before_failure = 1
        with mock.patch.object(classification, "log_mail_error"):
            mail.fetch()
        mail.server.errors.clear()
        mail.server.requests.clear()

        by_id = {message["id"]: message for message in mail.fetch()}

        self.assertEqual([call["ids"] for call in mail.calls("Email/get")], [["e2"]])
        self.assertEqual(
            [call["update"] for call in mail.calls("Email/set")],
            [{"e2": {"keywords/category_updates": True}}],
        )
        self.assertEqual(_keywords(by_id["e2"]), {"category_updates": True})

    def test_mail_written_before_a_write_failed_part_way_carries_its_category(self):
        # The write goes out a message at a time here, and the server takes only the first: what
        # is fetched and cached must still say what the server now holds for that one.
        mail = _Mail(
            _email("e1", sender="hello@shop.example", headers=NEWSLETTER),
            _email("e2", sender="noreply@bank.example"),
            max_objects_in_set=1,
        )
        mail.sets_before_failure = 1

        with mock.patch.object(classification, "log_mail_error") as log_mail_error:
            by_id = {message["id"]: message for message in mail.fetch()}

        self.assertEqual(mail.emails["e1"]["keywords"], {"category_promotions": True})
        self.assertEqual(_keywords(by_id["e1"]), {"category_promotions": True})
        self.assertEqual(_keywords(mail.cache["e1"]), {"category_promotions": True})
        self.assertEqual(_keywords(by_id["e2"]), {})
        log_mail_error.assert_called_once()


class ClassificationEcho(unittest.TestCase):
    """The category this site writes comes back from the server as a change to the message. It is
    not news: the message was cached with its category, and no open client has anything to reload."""

    def test_a_category_this_site_wrote_does_not_evict_or_announce_the_message(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER))
        mail.fetch()

        announced = mail.sync("e1")

        self.assertIn("e1", mail.cache)
        self.assertEqual(announced, [])

    def test_a_message_changed_elsewhere_as_well_is_patched_and_announced(self):
        # Classified here and, before the changes were fetched, read on another device.
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER))
        mail.fetch()
        mail.emails["e1"]["keywords"]["$seen"] = True

        announced = mail.sync("e1")

        self.assertEqual(mail.cache["e1"]["seen"], 1)
        self.assertEqual(announced, [mock.call("mail_changed", user=USER)])

    def test_a_message_moved_elsewhere_as_well_is_patched_into_its_folder(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER))
        mail.fetch()
        mail.emails["e1"]["mailboxIds"] = {"projects": True}

        mail.sync("e1")

        self.assertEqual([mb["mailbox_id"] for mb in mail.cache["e1"]["mailboxes"]], ["projects"])

    def test_only_the_first_change_after_classifying_is_taken_for_the_echo(self):
        mail = _Mail(_email("e1", sender="hello@shop.example", headers=NEWSLETTER))
        mail.fetch()
        mail.sync("e1")

        # Whatever changed it this time was not this site giving it a category.
        announced = mail.sync("e1")

        self.assertEqual(announced, [mock.call("mail_changed", user=USER)])

    def test_other_updates_in_the_same_run_are_still_evicted(self):
        mail = _Mail(
            _email("e1", sender="hello@shop.example", headers=NEWSLETTER),
            _email("e2", sender="alice@example.org", keywords={"category_primary": True}),
        )
        mail.fetch()

        announced = mail.sync("e1", "e2")

        self.assertIn("e1", mail.cache)
        self.assertIn("e2", mail.cache)
        self.assertEqual(announced, [mock.call("mail_changed", user=USER)])

    def test_a_run_of_changes_costs_one_request(self):
        mail = _Mail(_email("e1", sender="alice@example.org", keywords={"category_primary": True}))
        mail.fetch()
        mail.server.requests.clear()

        mail.sync("e1")

        self.assertEqual(len(mail.server.requests), 1)


class CategoryFilter(unittest.TestCase):
    """A list of threads is narrowed to a category by the keyword that marks it."""

    def filter(self, filter_by: str | None) -> dict:
        """The JMAP filter `get_threads` queries the inbox with when asked for `filter_by`."""

        with (
            mock.patch.object(
                mail_api.conversations, "list_pages", return_value=[conversations.Page([], 0, None, False)]
            ) as list_pages,
            mock.patch.object(mail_api, "get_cached_mailboxes", return_value=MAILBOXES),
            mock.patch.object(mail_api, "add_user_images_to_emails"),
            mock.patch.object(mail_api, "get_user_for_jmap_account"),
        ):
            mail_api.get_threads(ACCOUNT, "inbox", limit=20, filter_by=filter_by)

        return list_pages.call_args.args[0][0].filter

    def test_each_category_filters_by_its_keyword(self):
        for category in Category:
            with self.subTest(category=category):
                self.assertEqual(
                    self.filter(f"category_{category.value}"),
                    {
                        "operator": "AND",
                        "conditions": [{"inMailbox": "inbox"}, {"hasKeyword": f"category_{category.value}"}],
                    },
                )

    def test_unknown_senders_filter_by_the_unscreened_keyword(self):
        self.assertEqual(
            self.filter("unscreened"),
            {"operator": "AND", "conditions": [{"inMailbox": "inbox"}, {"hasKeyword": "unscreened"}]},
        )

    def test_filters_combine_each_narrowing_the_list(self):
        self.assertEqual(
            self.filter("unread,starred"),
            {
                "operator": "AND",
                "conditions": [
                    {"inMailbox": "inbox"},
                    {
                        "operator": "AND",
                        "conditions": [{"notKeyword": "$seen"}, {"someInThreadHaveKeyword": "$flagged"}],
                    },
                ],
            },
        )

    def test_an_unknown_key_among_several_is_ignored(self):
        self.assertEqual(
            self.filter("unread,nonsense"),
            {"operator": "AND", "conditions": [{"inMailbox": "inbox"}, {"notKeyword": "$seen"}]},
        )

    def test_a_keyword_that_is_no_category_is_not_filtered_by(self):
        for filter_by in ("category_spam", "$seen", None):
            with self.subTest(filter_by=filter_by):
                self.assertEqual(self.filter(filter_by), {"inMailbox": "inbox"})


def lists(filter: dict, keywords: set[str]) -> bool:
    """Whether a message carrying `keywords` matches a JMAP keyword `filter`, as RFC 8621 reads one."""

    if "operator" in filter:
        matches = [lists(condition, keywords) for condition in filter["conditions"]]
        return {"AND": all(matches), "OR": any(matches), "NOT": not any(matches)}[filter["operator"]]
    if "hasKeyword" in filter:
        return filter["hasKeyword"] in keywords
    if "notKeyword" in filter:
        return filter["notKeyword"] not in keywords
    raise AssertionError(f"Not a keyword filter: {filter}")


class InboxTabs(unittest.TestCase):
    """The Inbox is split into tabs by category: Primary, Updates, Forums, Promotions and Social."""

    def setUp(self):
        patch = mock.patch.object(classification, "is_enabled", return_value=True)
        patch.start()
        self.addCleanup(patch.stop)

    def tab_filter(self, tab: str) -> dict:
        """What `get_threads` adds to its inbox filter for `tab`."""

        with (
            mock.patch.object(
                mail_api.conversations, "list_pages", return_value=[conversations.Page([], 0, None, False)]
            ) as list_pages,
            mock.patch.object(mail_api, "get_cached_mailboxes", return_value=MAILBOXES),
            mock.patch.object(mail_api, "add_user_images_to_emails"),
            mock.patch.object(mail_api, "get_user_for_jmap_account"),
        ):
            mail_api.get_threads(ACCOUNT, "inbox", limit=20, category=tab)

        inbox, tab_filter = list_pages.call_args.args[0][0].filter["conditions"]
        self.assertEqual(inbox, {"inMailbox": "inbox"})
        return tab_filter

    def test_a_tab_lists_the_mail_of_its_category(self):
        for tab in ("updates", "forums", "promotions", "social"):
            with self.subTest(tab=tab):
                self.assertTrue(lists(self.tab_filter(tab), {f"category_{tab}", "$seen"}))
                self.assertFalse(lists(self.tab_filter(tab), {"category_primary"}))

    def test_primary_lists_what_no_other_tab_does(self):
        primary = self.tab_filter("primary")

        self.assertTrue(lists(primary, {"category_primary"}))
        # Mail not classified yet has no category at all.
        self.assertTrue(lists(primary, set()))
        for tab in ("updates", "forums", "promotions", "social"):
            with self.subTest(tab=tab):
                self.assertFalse(lists(primary, {f"category_{tab}"}))

    def test_a_category_without_a_tab_is_refused(self):
        for category in ("spam", "category_social"):
            with self.subTest(category=category), self.assertRaises(frappe.ValidationError):
                self.tab_filter(category)

    def test_an_inbox_whose_mail_is_not_classified_has_no_tabs(self):
        with (
            mock.patch.object(classification, "is_enabled", return_value=False),
            mock.patch.object(mail_api, "get_user_for_jmap_account"),
        ):
            self.assertEqual(mail_api.get_tab_counts(ACCOUNT, "inbox"), [])
            with self.assertRaises(frappe.ValidationError):
                self.tab_filter("primary")

    def test_all_accounts_add_up_their_tabs_leaving_out_accounts_that_fail(self):
        def mail(at: str, sender: str) -> dict:
            return {"received_at": at, "from_name": sender, "from_email": f"{sender}@example.test"}

        states = {
            "a": {
                Category.PRIMARY: {"unread": 2, "newest": []},
                Category.UPDATES: {"unread": 5, "newest": [mail("2026-11-03T00:00:00Z", "ann")]},
            },
            "b": {
                Category.PRIMARY: {"unread": 1, "newest": []},
                Category.UPDATES: {"unread": 0, "newest": [mail("2026-11-04T00:00:00Z", "bob")]},
                Category.FORUMS: {"unread": 3, "newest": [mail("2026-11-01T00:00:00Z", "cy")]},
            },
        }

        def mailboxes(account):
            if account == "revoked":
                raise MethodError("accountNotFound", "c0", {})
            return MAILBOXES

        def read(account, _mailboxes):
            if account == "broken":
                raise MethodError("serverFail", "c0", {})
            return states[account]

        with (
            mock.patch.object(
                mail_api,
                "get_user_jmap_accounts",
                return_value=[{"name": "a"}, {"name": "broken"}, {"name": "revoked"}, {"name": "b"}],
            ),
            mock.patch.object(mail_api, "get_cached_mailboxes", side_effect=mailboxes),
            mock.patch.object(mail_api, "read_tabs", side_effect=read),
        ):
            totals = mail_api.get_unified_tab_counts("inbox")

        self.assertEqual(
            [(tab["category"], tab["unread_threads"]) for tab in totals],
            [("primary", 3), ("updates", 5), ("forums", 3), ("promotions", 0), ("social", 0)],
        )
        # Each tab's newest conversations across the accounts, the newest first.
        newest = {tab["category"]: [mail["from_name"] for mail in tab["newest"]] for tab in totals}
        self.assertEqual(newest["updates"], ["bob", "ann"])
        self.assertEqual(newest["forums"], ["cy"])
        self.assertEqual(newest["social"], [])


class TabNewest(unittest.TestCase):
    """A tab's count carries its newest conversations, for a phone's card and a desktop's tab order."""

    def setUp(self):
        from contextlib import ExitStack

        from suite.mail.tests.fake_mail_server import ACCOUNT as FAKE_ACCOUNT
        from suite.mail.tests.fake_mail_server import FakeEmail, FakeMailServer

        self.account = FAKE_ACCOUNT
        self.server = FakeMailServer()
        stack = ExitStack()
        self.addCleanup(stack.close)
        stack.enter_context(self.server.patched())
        stack.enter_context(mock.patch.object(classification, "is_enabled", return_value=True))
        stack.enter_context(
            mock.patch.object(classification, "chosen_tabs", return_value=(True, classification.INBOX_TABS))
        )
        for id, at, sender, category in [
            ("u1", "2026-11-01T09:00:00Z", "ann", Category.UPDATES),
            ("u2", "2026-11-03T09:00:00Z", "bob", Category.UPDATES),
            ("p1", "2026-11-04T09:00:00Z", "cy", None),
        ]:
            self.server.add(
                FakeEmail(
                    id=id,
                    thread_id=f"T{id}",
                    received_at=at,
                    mailbox_ids={"inbox": True},
                    keywords={category.keyword: True} if category else {},
                    sender=(sender.title(), f"{sender}@example.test"),
                )
            )

    def tab(self, category: str) -> dict:
        return next(
            tab for tab in mail_api.get_tab_counts(self.account, "inbox") if tab["category"] == category
        )

    def test_a_tab_names_its_newest_conversations_newest_first(self):
        newest = self.tab("updates")["newest"]

        self.assertEqual([mail["from_email"] for mail in newest], ["bob@example.test", "ann@example.test"])
        self.assertEqual(
            newest[0],
            {"received_at": "2026-11-03T09:00:00Z", "from_name": "Bob", "from_email": "bob@example.test"},
        )

    def test_primary_has_no_card(self):
        self.assertEqual(self.tab("primary")["newest"], [])

    def test_a_tab_with_no_mail_names_none(self):
        self.assertEqual(self.tab("social")["newest"], [])

    def test_a_system_manager_outside_the_account_is_refused_who_wrote(self):
        def user_for(account, allow_system_manager=True, raise_exception=False):
            # As for a System Manager who isn't one of the account's users (B7).
            if not allow_system_manager:
                raise frappe.PermissionError
            return "admin@example.test"

        with mock.patch.object(mail_api, "get_user_for_jmap_account", side_effect=user_for):
            with self.assertRaises(frappe.PermissionError):
                mail_api.get_tab_counts(self.account, "inbox")


class ChosenInboxTabs(unittest.TestCase):
    """Each person picks which categories get a tab; a category without one keeps its mail in Primary."""

    def setUp(self):
        for patch in (
            mock.patch.object(classification, "is_enabled", return_value=True),
            mock.patch.object(classification, "chosen_tabs", return_value=(True, classification.INBOX_TABS)),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def choose(self, tabs: list[str], split: bool = True):
        classification.chosen_tabs.return_value = (split, classification.normalize_tabs(tabs))

    def test_someone_who_never_chose_has_every_category(self):
        self.assertEqual(
            [tab.value for tab in classification.inbox_tabs()],
            ["primary", "updates", "forums", "promotions", "social"],
        )

    def test_the_tabs_follow_their_own_order_with_primary_first(self):
        self.choose(["social", "updates"])
        self.assertEqual([tab.value for tab in classification.inbox_tabs()], ["primary", "updates", "social"])

    def test_no_category_or_primary_alone_is_no_split(self):
        for chosen in ([], ["primary"]):
            with self.subTest(chosen=chosen):
                self.choose(chosen)
                self.assertEqual(classification.inbox_tabs(), ())

    def test_a_category_turned_off_keeps_its_mail_in_primary(self):
        self.choose(["updates"])
        primary = classification.tab_filter(Category.PRIMARY, classification.inbox_tabs())

        self.assertTrue(lists(primary, {"category_promotions"}))
        self.assertFalse(lists(primary, {"category_updates"}))

    def test_turning_the_split_off_only_hides_it(self):
        self.choose(["updates", "social"], split=False)
        self.assertEqual([tab.value for tab in classification.inbox_tabs()], ["primary", "updates", "social"])

    def test_a_tab_turned_off_is_refused(self):
        self.choose(["updates"])
        with self.assertRaises(frappe.ValidationError):
            mail_api.validate_tab("promotions")

    def test_a_name_that_is_no_category_is_refused(self):
        with self.assertRaises(frappe.ValidationError):
            classification.normalize_tabs(["updates", "newsletters"])


class ClearingAList(unittest.TestCase):
    """A list clears in one go: all its unread mail read, or, on a tab of bulk mail, all of it archived or
    moved to Trash, a batch at a time until none is left. What it changed comes back, for Undo."""

    def setUp(self):
        for patch in (
            mock.patch.object(classification, "is_enabled", return_value=True),
            mock.patch.object(classification, "chosen_tabs", return_value=(True, classification.INBOX_TABS)),
        ):
            patch.start()
            self.addCleanup(patch.stop)

    def cleared(self, action: str, *batches: list[str], **where):
        """What clearing asks the server for, what it returns, and the seen and move calls it makes, the
        server answering each query with the next of `batches`, then with nothing."""

        answers = iter([*batches, []])
        with (
            mock.patch.object(
                mail_api, "query_message_ids", side_effect=lambda *_: {"ids": next(answers)}
            ) as query,
            mock.patch.object(
                mail_api, "try_set_seen", side_effect=lambda _account, ids, _seen: (ids, True)
            ) as seen,
            mock.patch.object(
                mail_api, "try_move_messages", side_effect=lambda _account, ids, _mailbox: (ids, True)
            ) as move,
            mock.patch.object(
                mail_api,
                "get_messages_mailboxes",
                side_effect=lambda _account, ids: [
                    {"id": id, "mailbox_ids": ["inbox", "project"], "junk": 0} for id in ids
                ],
            ),
            mock.patch.object(
                mail_api, "get_mailbox_id_by_role", side_effect=lambda _account, role, **_: role
            ),
        ):
            returned = mail_api.clear_list(action, **{"account": ACCOUNT, "mailbox": "inbox", **where})
        filter = query.call_args.args[1] if query.called else None
        return filter, returned, seen, move

    def test_mark_all_read_reads_the_tabs_unread_mail(self):
        filter, returned, seen, move = self.cleared("read", ["m1", "m2"], category="updates")

        self.assertEqual(filter["conditions"][0], {"inMailbox": "inbox"})
        rest = {"operator": "AND", "conditions": filter["conditions"][1:]}
        self.assertTrue(lists(rest, {"category_updates"}))
        self.assertFalse(lists(rest, {"category_updates", "$seen"}))
        self.assertFalse(lists(rest, {"category_forums"}))
        seen.assert_called_once_with(ACCOUNT, ["m1", "m2"], True)
        move.assert_not_called()
        self.assertEqual(returned, {"cleared": [{"account": ACCOUNT, "ids": ["m1", "m2"]}], "failed": []})

    def test_undo_covers_only_the_mail_a_failed_read_did_read(self):
        reads = iter([(["m1"], True), (["m2"], False)])
        with (
            mock.patch.object(
                mail_api, "query_message_ids", side_effect=iter([{"ids": ["m1"]}, {"ids": ["m2", "m3"]}])
            ),
            mock.patch.object(mail_api, "try_set_seen", side_effect=lambda *_: next(reads)),
        ):
            returned = mail_api.clear_list("read", account=ACCOUNT, mailbox="inbox", category="updates")

        # m3 stayed unread, so it isn't reported cleared, and Undo won't mark it unread.
        self.assertEqual(
            returned, {"cleared": [{"account": ACCOUNT, "ids": ["m1", "m2"]}], "failed": [ACCOUNT]}
        )

    def test_archive_all_archives_the_tabs_mail_and_says_where_it_was(self):
        filter, returned, seen, move = self.cleared("archive", ["m1"], category="forums")

        rest = {"operator": "AND", "conditions": filter["conditions"][1:]}
        self.assertTrue(lists(rest, {"category_forums", "$seen"}))
        self.assertFalse(lists(rest, {"category_promotions"}))
        move.assert_called_once_with(ACCOUNT, ["m1"], "archive")
        seen.assert_not_called()
        # Undo puts each message back in every folder it was in, not only the Inbox.
        self.assertEqual(
            returned,
            {
                "cleared": [
                    {
                        "account": ACCOUNT,
                        "ids": ["m1"],
                        "mails": [{"id": "m1", "mailbox_ids": ["inbox", "project"], "junk": 0}],
                    }
                ],
                "failed": [],
            },
        )

    def test_trash_all_moves_the_tabs_mail_to_trash(self):
        filter, returned, _seen, move = self.cleared("trash", ["m1"], category="promotions")

        rest = {"operator": "AND", "conditions": filter["conditions"][1:]}
        self.assertTrue(lists(rest, {"category_promotions", "$seen"}))
        self.assertFalse(lists(rest, {"category_updates"}))
        move.assert_called_once_with(ACCOUNT, ["m1"], "trash")
        self.assertEqual(returned["cleared"][0]["mails"][0]["id"], "m1")

    def test_undo_covers_only_the_mail_a_failed_move_did_move(self):
        moves = iter([(["m1"], True), (["m2"], False)])
        with (
            mock.patch.object(
                mail_api, "query_message_ids", side_effect=iter([{"ids": ["m1"]}, {"ids": ["m2", "m3"]}])
            ),
            mock.patch.object(mail_api, "try_move_messages", side_effect=lambda *_: next(moves)),
            mock.patch.object(
                mail_api,
                "get_messages_mailboxes",
                side_effect=lambda _account, ids: [
                    {"id": id, "mailbox_ids": ["inbox"], "junk": 0} for id in ids
                ],
            ),
            mock.patch.object(mail_api, "get_mailbox_id_by_role", return_value="archive"),
        ):
            returned = mail_api.clear_list("archive", account=ACCOUNT, mailbox="inbox", category="updates")

        # m3 was never moved, so Undo leaves it be; the account is reported as not finished.
        self.assertEqual(
            returned,
            {
                "cleared": [
                    {
                        "account": ACCOUNT,
                        "ids": ["m1", "m2"],
                        "mails": [
                            {"id": "m1", "mailbox_ids": ["inbox"], "junk": 0},
                            {"id": "m2", "mailbox_ids": ["inbox"], "junk": 0},
                        ],
                    }
                ],
                "failed": [ACCOUNT],
            },
        )

    def test_a_list_clears_a_batch_at_a_time_until_none_is_left(self):
        _filter, returned, seen, _move = self.cleared("read", ["m1", "m2"], ["m3"], category="updates")

        self.assertEqual(
            seen.call_args_list, [mock.call(ACCOUNT, ["m1", "m2"], True), mock.call(ACCOUNT, ["m3"], True)]
        )
        self.assertEqual(returned["cleared"], [{"account": ACCOUNT, "ids": ["m1", "m2", "m3"]}])

    def test_mail_the_clear_left_behind_ends_the_clearing(self):
        _filter, returned, seen, _move = self.cleared("read", ["m1"], ["m1"], ["m1"], category="updates")

        seen.assert_called_once_with(ACCOUNT, ["m1"], True)
        self.assertEqual(returned["cleared"], [{"account": ACCOUNT, "ids": ["m1"]}])

    def test_a_filtered_list_clears_only_what_its_filter_shows(self):
        filter, _returned, _seen, move = self.cleared(
            "archive", ["m1"], category="social", filter_by="unscreened"
        )

        # Social mail from a sender nobody has decided on goes; the rest of Social stays.
        rest = {"operator": "AND", "conditions": filter["conditions"][1:]}
        self.assertTrue(lists(rest, {"category_social", "unscreened"}))
        self.assertFalse(lists(rest, {"category_social"}))
        move.assert_called_once_with(ACCOUNT, ["m1"], "archive")

    def test_the_filter_is_the_one_the_list_shows(self):
        for filter_by in ("unread", "starred", "has_attachments", "unscreened"):
            with self.subTest(filter_by=filter_by):
                filter, *_ = self.cleared("read", ["m1"], mailbox="archive", filter_by=filter_by)
                self.assertIn(mail_api.list_filter(filter_by), filter["conditions"])

    def test_only_a_category_other_than_primary_is_archived_or_trashed_all_at_once(self):
        for action in ("archive", "trash"):
            for where in ({"category": "primary"}, {"mailbox": "archive"}):
                with self.subTest(action=action, where=where), self.assertRaises(frappe.ValidationError):
                    self.cleared(action, ["m1"], **where)

    def test_primary_can_be_marked_read_all_at_once(self):
        filter, _returned, seen, _move = self.cleared("read", ["m1", "m2"], category="primary")

        rest = {"operator": "AND", "conditions": filter["conditions"][1:]}
        self.assertTrue(lists(rest, {"category_primary"}))
        self.assertFalse(lists(rest, {"category_primary", "$seen"}))
        self.assertFalse(lists(rest, {"category_updates"}))
        seen.assert_called_once_with(ACCOUNT, ["m1", "m2"], True)

    def test_a_whole_mailbox_is_marked_read_without_a_category(self):
        filter, _returned, seen, _move = self.cleared("read", ["m1"], mailbox="archive")

        self.assertEqual(
            filter, {"operator": "AND", "conditions": [{"inMailbox": "archive"}, {"notKeyword": "$seen"}]}
        )
        seen.assert_called_once_with(ACCOUNT, ["m1"], True)

    def test_all_accounts_keep_what_they_cleared_when_one_fails(self):
        def mailboxes(account):
            if account == "revoked":
                raise MethodError("accountNotFound", "c0", {})
            return MAILBOXES

        # Account b fails on its second batch, after its first was marked read.
        batches = {"a": iter([["a-1"], []]), "b": iter([["b-1"], ["b-2"]])}

        def mark(account, ids, _seen):
            # b's second batch reads nothing before failing.
            return ([], False) if ids == ["b-2"] else (ids, True)

        with (
            mock.patch.object(
                mail_api,
                "get_user_jmap_accounts",
                return_value=[{"name": "a"}, {"name": "revoked"}, {"name": "b"}],
            ),
            mock.patch.object(mail_api, "get_cached_mailboxes", side_effect=mailboxes),
            mock.patch.object(
                mail_api, "query_message_ids", side_effect=lambda account, *_: {"ids": next(batches[account])}
            ),
            mock.patch.object(mail_api, "try_set_seen", side_effect=mark),
        ):
            returned = mail_api.clear_list("read", folder="inbox", category="updates")

        self.assertEqual(
            returned,
            {
                "cleared": [{"account": "a", "ids": ["a-1"]}, {"account": "b", "ids": ["b-1"]}],
                "failed": ["revoked", "b"],
            },
        )
