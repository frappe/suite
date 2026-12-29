# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""What a Mail Queue row records when drafting or submitting it does not go through.

The pending-mail worker retries only rows marked failed with a retry time, so a refusal the row
does not record that way is a mail that is never sent - and a call that may have been applied,
or a request that got no answer, recorded that way, is a mail sent twice.
"""

import json
import shutil
import tempfile
import unittest
from collections import Counter
from contextlib import nullcontext
from datetime import timedelta
from unittest import mock

import frappe
import httpx
from frappe.tests import IntegrationTestCase
from jmap.auth import BasicAuth
from jmap.core.retry import RetryPolicy
from jmap.testing.fake import FakeJMAPServer

from suite.mail.doctype.mail_message import mail_message
from suite.mail.doctype.mail_queue import mail_queue
from suite.mail.jmap import SuiteHTTPClient, SuiteJMAPClient
from suite.mail.store import Entity
from suite.store.data_store import DataStore
from suite.utils.dt import convert_to_utc

CORE = "urn:ietf:params:jmap:core"
MAIL = "urn:ietf:params:jmap:mail"
SUBMISSION = "urn:ietf:params:jmap:submission"
URNS = (CORE, MAIL, SUBMISSION)
ACCOUNT = "f7"
USER = "user@example.test"
QUEUE = "q1"
DRAFTED = {"created": {f"draft-{QUEUE}": {"id": "e1", "blobId": "B1", "threadId": "t1", "size": 42}}}
SUBMITTED = {"created": {f"submit-{QUEUE}": {"id": "s1"}}}


def _server() -> FakeJMAPServer:
    return FakeJMAPServer(
        capabilities={urn: {} for urn in URNS},
        accounts={
            ACCOUNT: {"name": USER, "isPersonal": True, "accountCapabilities": {urn: {} for urn in URNS}}
        },
        primary_accounts=dict.fromkeys(URNS, ACCOUNT),
    )


def _client(server: FakeJMAPServer) -> SuiteJMAPClient:
    http = SuiteHTTPClient(auth=BasicAuth(USER, "pw"), **server.client_kwargs())
    return SuiteJMAPClient.connect(
        "https://jmap.example.com/.well-known/jmap",
        auth=BasicAuth(USER, "pw"),
        http=http,
        experimental=True,
        retry_policy=RetryPolicy(max_attempts=1),
    )


class _Processing(unittest.TestCase):
    def setUp(self) -> None:
        self.server = _server()
        mailboxes = {"drafts": "mb-drafts", "sent": "mb-sent"}
        path = tempfile.mkdtemp()
        self.addCleanup(shutil.rmtree, path, ignore_errors=True)
        self.store = DataStore(base_path=path, namespace=ACCOUNT)
        client = _client(self.server)
        for patcher in (
            mock.patch.object(
                mail_queue, "account_session", side_effect=lambda account, user: nullcontext(client)
            ),
            mock.patch.object(
                mail_queue, "get_mailbox_id_by_role", side_effect=lambda a, role, **kw: mailboxes[role]
            ),
            mock.patch.object(mail_queue, "get_identity_id_by_email", return_value="i1"),
            mock.patch.object(mail_message, "get_data_store", return_value=self.store),
        ):
            patcher.start()
            self.addCleanup(patcher.stop)
        self.server.respond("EmailSubmission/get", {"accountId": ACCOUNT, "state": "s", "list": []})
        self.server.respond("Email/get", {"state": "s", "list": [{"id": "e0", "keywords": {"$draft": True}}]})

        self.addCleanup(frappe.flags.update, {"read_only": frappe.flags.read_only})
        frappe.flags.read_only = True

    def process(self, **fields) -> mail_queue.MailQueue:
        doc = frappe.new_doc("Mail Queue")
        doc.update(
            {
                "name": QUEUE,
                "account": ACCOUNT,
                "user": USER,
                "from_email": USER,
                "subject": "Hello",
                "text_body": "Hello there",
                "recipients": json.dumps([{"type": "To", "email": "rcpt@example.test"}]),
                **fields,
            }
        )
        doc._process()
        return doc

    def assert_retried(self, doc: mail_queue.MailQueue, status: str) -> None:
        self.assertEqual(doc.status, status)
        self.assertEqual(doc.retries, 1)
        self.assertTrue(doc.next_retry_after)

    def submissions_sent(self) -> int:
        return sum(
            call[0] == "EmailSubmission/set"
            for request in self.server.requests
            for call in request["methodCalls"]
        )


class RefusedMail(_Processing):
    def test_a_submission_the_server_refuses_outright_is_retried(self):
        self.server.respond("Email/set", DRAFTED)
        self.server.fail("EmailSubmission/set", "serverFail", description="try again later")

        doc = self.process()

        self.assert_retried(doc, "Failed to Submit")
        self.assertEqual(doc.id, "e1")
        self.assertEqual(doc.error_message, "serverFail: try again later")

    def test_a_draft_the_server_refuses_outright_is_retried(self):
        self.server.fail("Email/set", "accountReadOnly")

        doc = self.process(save_as_draft=1)

        self.assert_retried(doc, "Failed to Draft")
        self.assertEqual(doc.error_message, "accountReadOnly")

    def test_a_refused_object_says_why_even_without_a_description(self):
        refusal = {"type": "invalidProperties", "properties": ["to"]}
        self.server.respond("Email/set", {"notCreated": {f"draft-{QUEUE}": refusal}})

        doc = self.process(save_as_draft=1)

        self.assert_retried(doc, "Failed to Draft")
        self.assertEqual(doc.error_message, "invalidProperties (to)")

    def test_a_refused_draft_stays_the_cause_when_its_submission_fails_with_it(self):
        refusal = {"type": "tooLarge", "description": "The message is too large."}
        self.server.respond("Email/set", {"notCreated": {f"draft-{QUEUE}": refusal}})
        self.server.respond(
            "EmailSubmission/set",
            {"notCreated": {f"submit-{QUEUE}": {"type": "invalidProperties", "properties": ["emailId"]}}},
        )

        doc = self.process()

        self.assert_retried(doc, "Failed to Draft")
        self.assertEqual(doc.error_message, "tooLarge: The message is too large.")

    def test_a_mail_the_server_takes_is_submitted(self):
        self.server.respond("Email/set", DRAFTED)
        self.server.respond("EmailSubmission/set", SUBMITTED)

        doc = self.process()

        self.assertEqual((doc.status, doc.submission_id, doc.id), ("Submitted", "s1", "e1"))
        self.assertFalse(doc.retries)


class RefusedRecipients(_Processing):
    """The server takes a submission even when it refuses some of its recipients at RCPT TO, such
    as an address suppressed after a hard bounce. Those show only in the submission's
    deliveryStatus, and no bounce follows."""

    SUPPRESSED = "550 5.1.1 Recipient address suppressed after a hard bounce"
    MISSING = "550 5.1.2 Mailbox does not exist."

    def setUp(self) -> None:
        super().setUp()
        self.server.respond("Email/set", DRAFTED)
        self.server.respond("EmailSubmission/set", SUBMITTED)

    def test_recipients_refused_while_submitting_are_recorded_and_the_rest_is_sent(self):
        delivery = {
            "gone@example.test": {"delivered": "no", "smtpReply": self.SUPPRESSED, "displayed": "unknown"},
            "missing@example.test": {"delivered": "no", "smtpReply": self.MISSING, "displayed": "unknown"},
            "rcpt@example.test": {
                "delivered": "queued",
                "smtpReply": "250 2.1.5 Queued",
                "displayed": "unknown",
            },
        }
        self.server.respond(
            "EmailSubmission/get",
            {"accountId": ACCOUNT, "state": "s", "list": [{"id": "s1", "deliveryStatus": delivery}]},
        )

        doc = self.process(
            recipients=json.dumps([{"type": "To", "email": email} for email in delivery]),
        )

        self.assertEqual((doc.status, doc.submission_id), ("Submitted", "s1"))
        self.assertEqual(
            doc.refusals,
            [
                {"email": "gone@example.test", "smtp_reply": self.SUPPRESSED, "suppressed": True},
                {"email": "missing@example.test", "smtp_reply": self.MISSING, "suppressed": False},
            ],
        )

    def test_a_delivery_status_that_cannot_be_read_leaves_the_mail_sent(self):
        self.server.fail("EmailSubmission/get", "serverFail")

        with mock.patch.object(mail_queue, "log_mail_error") as logged:
            doc = self.process()

        self.assertEqual((doc.status, doc.submission_id, doc.refusals), ("Submitted", "s1", []))
        self.assertIn("could not read the delivery status of s1", logged.call_args.args[0])


class HeldMail(_Processing):
    """A Send At (scheduled or Undo send) goes out as HOLDUNTIL only while it is still ahead."""

    def setUp(self) -> None:
        super().setUp()
        self.server.respond("Email/set", DRAFTED)
        self.server.respond("EmailSubmission/set", SUBMITTED)

    def mail_from_parameters(self) -> dict:
        (arguments,) = [
            arguments
            for request in self.server.requests
            for name, arguments, _call_id in request["methodCalls"]
            if name == "EmailSubmission/set"
        ]
        return arguments["create"][f"submit-{QUEUE}"]["envelope"]["mailFrom"]["parameters"]

    def test_a_mail_scheduled_ahead_is_held_until_then(self):
        send_at = frappe.utils.add_to_date(frappe.utils.now_datetime(), minutes=10)

        self.process(send_at=send_at)

        expected = convert_to_utc(send_at).strftime("%Y-%m-%dT%H:%M:%SZ")
        self.assertEqual(self.mail_from_parameters().get("HOLDUNTIL"), expected)

    def test_a_retry_after_send_at_has_passed_is_sent_straight_away(self):
        doc = self.process(send_at=frappe.utils.add_to_date(frappe.utils.now_datetime(), minutes=-15))

        self.assertEqual(doc.status, "Submitted")
        self.assertNotIn("HOLDUNTIL", self.mail_from_parameters())

    def test_a_hold_that_lapses_before_the_server_reads_it_is_dropped(self):
        self.process(send_at=frappe.utils.add_to_date(frappe.utils.now_datetime(), seconds=1))

        self.assertNotIn("HOLDUNTIL", self.mail_from_parameters())


class ReplacedDraft(_Processing):
    """Saving a draft again replaces it: the new version is created, then the old one destroyed."""

    def destroyed(self) -> list[str]:
        return [
            email_id
            for request in self.server.requests
            for name, arguments, _call_id in request["methodCalls"]
            if name == "Email/set"
            for email_id in arguments.get("destroy") or []
        ]

    def test_a_refused_replacement_leaves_the_draft_it_was_replacing(self):
        refusal = {"type": "blobNotFound", "description": "blobId B0 does not exist on this server."}
        self.server.respond("Email/set", {"notCreated": {f"draft-{QUEUE}": refusal}})

        doc = self.process(id="e0", save_as_draft=1)

        self.assert_retried(doc, "Failed to Draft")
        self.assertEqual(self.destroyed(), [])

    def test_a_saved_replacement_destroys_the_draft_it_replaces(self):
        self.server.respond("Email/set", DRAFTED)

        doc = self.process(id="e0", save_as_draft=1)

        self.assertEqual((doc.status, doc.id), ("Drafted", "e1"))
        self.assertEqual(self.destroyed(), ["e0"])

    def test_a_replaced_message_that_is_not_a_draft_is_kept(self):
        self.server.respond("Email/get", {"state": "s", "list": [{"id": "e0", "keywords": {"$seen": True}}]})
        self.server.respond("Email/set", DRAFTED)

        with mock.patch.object(mail_queue, "log_mail_error"):
            doc = self.process(id="e0", save_as_draft=1)

        self.assertEqual((doc.status, doc.id), ("Drafted", "e1"))
        self.assertEqual(self.destroyed(), [])

    def process_with_destroy_refused(self, refusal: dict) -> tuple[mail_queue.MailQueue, mock.Mock]:
        self.server.handlers["Email/set"] = lambda arguments, _server: (
            {"notDestroyed": {"e0": refusal}} if arguments.get("destroy") else DRAFTED
        )
        with mock.patch.object(mail_queue, "log_mail_error") as logged:
            doc = self.process(id="e0", save_as_draft=1)
        return doc, logged

    def test_a_replaced_draft_already_gone_is_not_an_error(self):
        doc, logged = self.process_with_destroy_refused({"type": "notFound"})

        self.assertEqual((doc.status, doc.id), ("Drafted", "e1"))
        logged.assert_not_called()

    def test_a_replaced_draft_the_server_keeps_is_logged(self):
        doc, logged = self.process_with_destroy_refused({"type": "forbidden"})

        self.assertEqual((doc.status, doc.id), ("Drafted", "e1"))
        logged.assert_called_once()
        self.assertIn("could not destroy replaced draft e0", logged.call_args.args[0])


class MaybeAppliedMail(_Processing):
    """An error after which the submission may have happened all the same: sending it again
    could send the mail twice, so the row waits for a person instead of the retry worker."""

    def process_a_mail_already_retried_once(self) -> mail_queue.MailQueue:
        return self.process(retries=1, next_retry_after="2026-01-01 00:00:00")

    def assert_left_for_a_person(self, doc: mail_queue.MailQueue) -> None:
        self.assertEqual(doc.status, "Failed")
        self.assertIsNone(doc.next_retry_after)
        self.assertEqual(doc.retries, 1)
        self.assertEqual(self.submissions_sent(), 1)

    def test_a_partial_failure_is_not_sent_again(self):
        self.server.respond("Email/set", DRAFTED)
        self.server.fail("EmailSubmission/set", "serverPartialFail", description="some of it happened")

        doc = self.process_a_mail_already_retried_once()

        self.assert_left_for_a_person(doc)
        self.assertEqual(doc.error_message, "serverPartialFail: some of it happened")

    def test_an_answer_that_cannot_be_read_is_not_sent_again(self):
        self.server.respond("Email/set", DRAFTED)
        self.server.respond("EmailSubmission/set", {"created": "not a map of created objects"})

        doc = self.process_a_mail_already_retried_once()

        self.assert_left_for_a_person(doc)
        self.assertIn("malformedResult", doc.error_message)

    def test_a_call_the_server_left_unanswered_is_not_sent_again(self):
        def answer_the_draft_only(request: httpx.Request) -> httpx.Response | None:
            if b"EmailSubmission/set" not in request.content:
                return None
            body = json.loads(request.content)
            self.server.requests.append(body)
            call_id = next(call[2] for call in body["methodCalls"] if call[0] == "Email/set")
            return httpx.Response(
                200,
                json={
                    "methodResponses": [["Email/set", {"accountId": ACCOUNT, **DRAFTED}, call_id]],
                    "sessionState": self.server.session_state,
                },
            )

        self.server.intercept = answer_the_draft_only

        doc = self.process_a_mail_already_retried_once()

        self.assert_left_for_a_person(doc)
        self.assertIn("missingResponse", doc.error_message)

    def test_a_submission_the_server_confirms_is_sent_whatever_became_of_the_drafts_answer(self):
        self.server.respond("Email/set", {"created": "not a map of created objects"})
        self.server.respond("EmailSubmission/set", SUBMITTED)

        doc = self.process()

        self.assertEqual((doc.status, doc.submission_id), ("Submitted", "s1"))
        self.assertFalse(doc.retries)
        self.assertFalse(doc.next_retry_after)


class AnsweredMail(_Processing):
    """The server answered: what is made of the answer here does not change what it says."""

    def test_a_draft_answered_without_its_server_set_properties_is_still_submitted(self):
        self.server.respond("Email/set", {"created": {f"draft-{QUEUE}": {"id": "e1"}}})
        self.server.respond("EmailSubmission/set", SUBMITTED)

        doc = self.process()

        self.assertEqual((doc.status, doc.submission_id, doc.id), ("Submitted", "s1", "e1"))
        self.assertIsNone(doc.size)
        self.assertFalse(doc.error_log)

    def test_a_confirmed_submission_is_sent_though_working_through_the_answer_fails(self):
        self.server.respond("Email/set", DRAFTED)
        self.server.respond("EmailSubmission/set", SUBMITTED)

        with (
            mock.patch.object(mail_queue, "now", side_effect=[RuntimeError("clock"), "2026-10-02 10:00:00"]),
            mock.patch.object(mail_queue, "log_mail_error") as logged,
        ):
            doc = self.process(retries=1, next_retry_after="2026-01-01 00:00:00")

        self.assertEqual((doc.status, doc.submission_id), ("Submitted", "s1"))
        self.assertIsNone(doc.next_retry_after)
        self.assertEqual(doc.retries, 1)
        self.assertIn("clock", doc.error_log)
        logged.assert_called_once()

    def test_an_answer_that_confirms_no_submission_and_cannot_be_worked_through_is_not_sent_again(self):
        self.server.respond("Email/set", DRAFTED)
        self.server.fail("EmailSubmission/set", "serverFail", description="try again later")

        with (
            mock.patch.object(mail_queue, "now", side_effect=RuntimeError("clock")),
            mock.patch.object(mail_queue, "log_mail_error"),
        ):
            doc = self.process(retries=1, next_retry_after="2026-01-01 00:00:00")

        self.assertEqual(doc.status, "Failed")
        self.assertIsNone(doc.next_retry_after)
        self.assertEqual(doc.retries, 1)
        self.assertIn("could not be processed", doc.error_message)
        self.assertNotIn("did not confirm", doc.error_message)


class UnansweredMail(_Processing):
    """A request that fails as a whole says nothing of the mail it carried. Unless the failure
    proves the request did nothing, the mail may be sent - and is not sent a second time."""

    EARLIER_ANSWER = json.dumps({"submit": {"error": {"type": "serverFail", "description": "earlier"}}})

    def setUp(self) -> None:
        super().setUp()
        self.server.respond("Email/set", DRAFTED)
        self.server.respond("EmailSubmission/set", SUBMITTED)
        self.sends = 0

    def fail_the_send_with(self, failure: Exception | httpx.Response) -> None:
        """The request carrying the mail fails; every other request is answered."""

        def intercept(request: httpx.Request) -> httpx.Response | None:
            if b"Email/set" not in request.content:
                return None
            self.sends += 1
            if isinstance(failure, Exception):
                raise failure
            return failure

        self.server.intercept = intercept

    def process_a_mail_already_retried_once(self, **fields) -> mail_queue.MailQueue:
        return self.process(
            retries=1, next_retry_after="2026-01-01 00:00:00", _response=self.EARLIER_ANSWER, **fields
        )

    def test_a_send_that_may_have_reached_the_server_is_not_sent_again(self):
        failures = {
            "no answer in time": httpx.ReadTimeout("timed out"),
            "connection dropped": httpx.RemoteProtocolError("server disconnected"),
            "bad gateway": httpx.Response(502),
            "service unavailable": httpx.Response(503),
            "gateway timeout": httpx.Response(504),
            "server error": httpx.Response(500),
        }
        for name, failure in failures.items():
            with self.subTest(name):
                self.sends = 0
                self.fail_the_send_with(failure)

                doc = self.process_a_mail_already_retried_once()

                self.assertEqual(doc.status, "Failed")
                self.assertIsNone(doc.next_retry_after)
                self.assertEqual(doc.retries, 1)
                self.assertEqual(self.sends, 1)
                self.assertIn("may have been saved or sent", doc.error_message)
                self.assertTrue(doc.error_log)

    def test_a_send_that_cannot_have_reached_the_server_is_retried(self):
        failures = {
            "connection refused": httpx.ConnectError("connection refused"),
            "connection timed out": httpx.ConnectTimeout("timed out"),
            "proxy refused the tunnel": httpx.ProxyError("403 Forbidden"),
            "rate limited": httpx.Response(429),
        }
        for name, failure in failures.items():
            with self.subTest(name):
                self.fail_the_send_with(failure)

                doc = self.process(_response=self.EARLIER_ANSWER)

                self.assert_retried(doc, "Failed")
                self.assertIsNone(doc.error_message)

    def test_a_send_the_mail_server_refuses_for_the_account_is_retried_and_says_mail_is_off(self):
        self.fail_the_send_with(httpx.Response(403))

        doc = self.process(_response=self.EARLIER_ANSWER)

        self.assert_retried(doc, "Failed")
        self.assertEqual(
            doc.error_message, "Mail is turned off for your account. Contact your administrator."
        )

    def test_a_failure_before_the_send_is_retried(self):
        failures = {
            "no answer in time": httpx.ReadTimeout("timed out"),
            "bad gateway": httpx.Response(502),
        }
        for name, failure in failures.items():
            with self.subTest(name):

                def fail_the_upload(request: httpx.Request, failure=failure) -> httpx.Response:
                    if "/upload/" not in request.url.path:
                        return None
                    if isinstance(failure, Exception):
                        raise failure
                    return failure

                self.server.intercept = fail_the_upload

                doc = self.process(
                    raw_message="Subject: Hello\r\n\r\nHello there", _response=self.EARLIER_ANSWER
                )

                self.assert_retried(doc, "Failed")
                self.assertIsNone(doc.error_message)
                self.assertEqual(self.server.requests, [])


class SentMail(_Processing):
    def test_a_session_refresh_that_fails_afterwards_does_not_undo_it(self):
        self.server.respond("Email/set", DRAFTED)
        self.server.respond("EmailSubmission/set", SUBMITTED)
        self.server.session_state = "changed"

        def refuse_the_session(request: httpx.Request) -> httpx.Response | None:
            if request.method == "GET":
                raise httpx.ConnectError("connection refused")

        self.server.intercept = refuse_the_session

        with mock.patch("suite.mail.jmap.log_mail_error") as logged:
            doc = self.process()

        self.assertEqual((doc.status, doc.submission_id), ("Submitted", "s1"))
        self.assertFalse(doc.retries)
        self.assertEqual(
            {call.args[0] for call in logged.call_args_list}, {"Failed to refresh the JMAP session"}
        )


class CachedCopies(_Processing):
    """A mail being sent is a draft on the server until its submission is taken, and only then
    is it moved to Sent. A read of its thread in between holds it as a draft, and the cache kept
    that copy: the thread went on showing a composer over a mail that had gone out."""

    def cache_as_draft(self, id: str) -> None:
        """What a read that fetched the message as a draft does with it."""

        self.store.set_many(Entity.EMAIL, items={id: {"id": id, "draft": 1}})

    def cached(self, id: str) -> dict | None:
        return mail_message._get_cached_messages(ACCOUNT, [id])[id]

    def take_the_submission(self, during) -> None:
        self.server.respond("Email/set", DRAFTED)

        def submit(_arguments, _server):
            during()
            return SUBMITTED

        self.server.handle("EmailSubmission/set", submit)

    def test_a_copy_cached_as_a_draft_while_the_mail_was_being_sent_is_dropped(self):
        self.take_the_submission(during=lambda: self.cache_as_draft("e1"))

        doc = self.process()

        self.assertEqual(doc.status, "Submitted")
        self.assertIsNone(self.cached("e1"))

    def test_a_read_from_while_the_mail_was_being_sent_does_not_cache_its_draft(self):
        began = []
        self.take_the_submission(during=lambda: began.append(mail_message._now()))

        self.process()

        self.assertEqual(mail_message._written_since(ACCOUNT, ["e1"], began[0]), {"e1"})

    def test_a_draft_that_was_replaced_leaves_the_cache_with_it(self):
        self.server.respond("Email/set", DRAFTED)
        self.cache_as_draft("e0")

        self.process(id="e0", save_as_draft=1)

        self.assertIsNone(self.cached("e0"))

    def test_a_saved_draft_stays_cached_as_one(self):
        self.server.respond("Email/set", DRAFTED)
        self.cache_as_draft("e1")

        self.process(save_as_draft=1)

        self.assertEqual(self.cached("e1"), {"id": "e1", "draft": 1})


RATE_LIMITED = {"type": "forbiddenMailFrom", "description": "452 4.4.5 Rate limit exceeded, try again later."}


class RateLimitedSubmission(_Processing):
    """A cluster takes so many submissions a minute from one signed-in sender, then refuses the
    rest with a 452 until the minute is over."""

    def test_a_submission_refused_for_the_senders_rate_is_retried_in_a_minute_without_using_a_retry(self):
        refusals = {"Stalwart's 452": RATE_LIMITED, "JMAP rateLimit": {"type": "rateLimit"}}
        for name, refusal in refusals.items():
            with self.subTest(name):
                self.server.respond("Email/set", DRAFTED)
                self.server.respond("EmailSubmission/set", {"notCreated": {f"submit-{QUEUE}": refusal}})
                before = frappe.utils.now_datetime()

                doc = self.process(retries=2, max_retries=3)

                self.assertEqual(doc.status, "Failed to Submit")
                self.assertEqual(doc.retries, 2)
                self.assertTrue(
                    frappe.utils.add_to_date(before, seconds=59)
                    <= frappe.utils.get_datetime(doc.next_retry_after)
                    <= frappe.utils.add_to_date(before, seconds=61)
                )


class RateLimitedSenders(_Processing, IntegrationTestCase):
    """The pending-mail worker sends a job's mail one after another. Each sender may submit
    `PER_MINUTE` a minute; the rest of its mail waits, while other senders' mail goes out."""

    PER_MINUTE = 2

    def setUp(self) -> None:
        super().setUp()
        frappe.flags.read_only = False
        frappe.db.delete("Mail Queue", {"name": ("like", "rate-%")})
        self.accepted: Counter = Counter()
        self.refused: Counter = Counter()
        self.server.handle("Email/set", self.draft)
        self.server.handle("EmailSubmission/set", self.submit)
        self.clock = frappe.utils.now_datetime().replace(second=1, microsecond=0)
        for name, read in (("now_datetime", lambda: self.clock), ("now", lambda: str(self.clock))):
            patcher = mock.patch.object(mail_queue, name, side_effect=read)
            patcher.start()
            self.addCleanup(patcher.stop)

    def draft(self, arguments: dict, _server) -> dict:
        return {
            "created": {
                ref: {"id": f"e-{ref}", "blobId": "B", "threadId": "t", "size": 1}
                for ref in arguments.get("create") or {}
            },
            "destroyed": arguments.get("destroy") or [],
        }

    def submit(self, arguments: dict, _server) -> dict:
        ((ref, submission),) = arguments["create"].items()
        sender = submission["envelope"]["mailFrom"]["email"]
        minute = self.clock.replace(second=0)
        if self.accepted[sender, minute] >= self.PER_MINUTE:
            self.refused[sender] += 1
            return {"notCreated": {ref: RATE_LIMITED}}
        self.accepted[sender, minute] += 1
        return {"created": {ref: {"id": f"s-{ref}"}}}

    def queue(self, sender: str, count: int) -> list[str]:
        names = []
        for i in range(count):
            doc = frappe.get_doc(
                {
                    "doctype": "Mail Queue",
                    "name": f"rate-{sender.split('@')[0]}-{i:03}",
                    "account": sender,
                    "user": USER,
                    "from_email": sender,
                    "subject": "News",
                    "text_body": "News",
                    "recipients": json.dumps([{"type": "To", "email": "rcpt@example.test"}]),
                    "delivery_mode": "Batch",
                    "newsletter": 1,
                    "priority": "Low",
                    "status": "Pending",
                    "max_retries": 3,
                }
            )
            doc.db_insert()
            names.append(doc.name)
        return names

    def statuses(self, names: list[str]) -> list[str]:
        return [frappe.db.get_value("Mail Queue", name, "status") for name in names]

    def test_a_sender_over_its_rate_waits_while_other_senders_mail_goes_out(self):
        newsletter = self.queue("big@example.test", 60)
        others = self.queue("b@example.test", 2) + self.queue("c@example.test", 2)

        mail_queue.process_pending_emails(newsletter + others)

        self.assertEqual(self.statuses(others), ["Submitted"] * 4)
        self.assertEqual(
            self.statuses(newsletter), ["Submitted"] * 2 + ["Failed to Submit"] + ["Pending"] * 57
        )
        self.assertEqual(self.refused, {"big@example.test": 1})

    def test_mail_refused_for_its_senders_rate_does_not_abort_the_job(self):
        self.PER_MINUTE = 0
        mails = [name for i in range(60) for name in self.queue(f"s{i}@example.test", 1)]

        mail_queue.process_pending_emails(mails)

        self.assertEqual(self.statuses(mails), ["Failed to Submit"] * 60)

    def test_a_newsletter_past_the_senders_rate_goes_out_in_full(self):
        newsletter = self.queue("big@example.test", 7)

        def run_inline(method, mails, **_kwargs) -> None:
            method([mail for mail in mails if mail in newsletter])

        with mock.patch.object(mail_queue.frappe, "enqueue", side_effect=run_inline):
            for _scheduler_run in range(4):
                mail_queue.enqueue_process_pending_emails(batch_size=1000, max_batch_size=100_000)
                self.clock += timedelta(minutes=5)

        self.assertEqual(self.statuses(newsletter), ["Submitted"] * 7)
        self.assertEqual(sum(self.accepted.values()), 7)
        self.assertFalse(any(frappe.db.get_value("Mail Queue", name, "retries") for name in newsletter))
