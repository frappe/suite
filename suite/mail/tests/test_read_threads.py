# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""The app asks which of the conversations its notifications show were read on another device."""

import unittest
from unittest import mock

from jmap.testing.fake import FakeJMAPServer

from suite.mail.api import mail as mail_api
from suite.mail.tests.test_mail_push_sync import ACCOUNT, _client, _server


def _matches(email: dict, condition: dict) -> bool:
    if operator := condition.get("operator"):
        found = [_matches(email, c) for c in condition["conditions"]]
        return all(found) if operator == "AND" else any(found)
    if "notKeyword" in condition:
        return condition["notKeyword"] not in email["keywords"]
    if "inThread" in condition:
        return email["threadId"] == condition["inThread"]
    if "inMailboxOtherThan" in condition:
        return bool(set(email["mailboxIds"]) - set(condition["inMailboxOtherThan"]))
    raise AssertionError(f"unexpected filter {condition}")


def _mail_server(emails: dict[str, dict]) -> FakeJMAPServer:
    """A mail server holding `emails` by id, answering Email/query and Email/get from them."""

    server = _server()

    def query(args: dict, _server) -> dict:
        found = [id for id, email in emails.items() if _matches(email, args["filter"])]
        if args.get("collapseThreads"):
            found = list({emails[id]["threadId"]: id for id in reversed(found)}.values())
        return {"accountId": ACCOUNT, "queryState": "q", "ids": found[: args.get("limit")], "position": 0}

    def get(args: dict, _server) -> dict:
        listed = [{"id": id, "threadId": emails[id]["threadId"]} for id in args["ids"]]
        return {"accountId": ACCOUNT, "state": "s", "list": listed, "notFound": []}

    server.handle("Email/query", query)
    server.handle("Email/get", get)
    return server


def _email(thread_id: str, *keywords: str, mailbox: str = "inbox") -> dict:
    return {"threadId": thread_id, "keywords": set(keywords), "mailboxIds": {mailbox}}


class GetReadThreads(unittest.TestCase):
    def test_answers_read_and_binned_conversations_in_the_users_own_accounts(self):
        server = _mail_server(
            {
                "e1": _email("read", "$seen"),
                "e2": _email("unread"),
                "e3": _email("binned", mailbox="trash"),
            }
        )
        with (
            mock.patch.object(mail_api, "get_user_jmap_accounts", return_value=[{"name": ACCOUNT}]),
            mock.patch.object(mail_api, "get_account_client", return_value=_client(server)),
            mock.patch.object(
                mail_api, "get_mailbox_id_by_role", side_effect=lambda _a, role: {"trash": "trash"}.get(role)
            ),
        ):
            read = mail_api.get_read_threads(
                [
                    {"account": ACCOUNT, "thread_id": "read"},
                    {"account": ACCOUNT, "thread_id": "unread"},
                    {"account": ACCOUNT, "thread_id": "binned"},
                    {"account": "someone-elses", "thread_id": "read"},
                ]
            )

        self.assertEqual(
            read,
            [{"account": ACCOUNT, "thread_id": "read"}, {"account": ACCOUNT, "thread_id": "binned"}],
        )
