# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""The account import routes translate requests onto the workflows: an archive is uploaded in
raw chunks through its upload session, an import starts from that session's id, and refusals
answer with the statuses the contract declares."""

import io
import json
import zipfile
from unittest import mock
from urllib.parse import parse_qsl, urlsplit

import frappe
from frappe.tests import IntegrationTestCase
from frappe.tests.test_api import make_request
from frappe.utils import get_test_client

from suite.mail.account_import import oauth, sources, transfer, uploads, vandelay
from suite.mail.http import account_imports as routes
from suite.tests.utils import ensure_user, session_for

ACCOUNT = "account-import-route-account"
OWNER = "account-import-route-owner@example.test"
PREFIX = "/api/suite/mail/account-imports"
OWN_SERVER = {
    "account": ACCOUNT,
    "source": "IMAP",
    "provider": "Other",
    "email_address": "me@example.com",
    "host": "mail.example.com",
    "authorization_url": "https://id.example.com/authorize",
    "token_url": "https://id.example.com/token",
    "client_id": "own-client",
}


class TestAccountImportRoutes(IntegrationTestCase):
    def setUp(self) -> None:
        ensure_user(OWNER)
        frappe.get_doc({"doctype": "JMAP Account", "name": ACCOUNT}).db_insert()
        self.settings = settings = frappe.db.get_value("User Settings", {"user": OWNER})
        frappe.db.set_value("User Settings", settings, "username", "route-owner@mail.example.test")
        frappe.get_doc(
            {
                "doctype": "User Account",
                "name": ACCOUNT,
                "user": OWNER,
                "account": ACCOUNT,
                "user_settings": settings,
            }
        ).db_insert()
        frappe.db.commit()
        self.addCleanup(self.remove_what_was_made)
        self.forget_rate_limits()
        self.addCleanup(self.forget_rate_limits)
        self.cookie = {"Cookie": f"sid={session_for(OWNER)}"}
        self.client = get_test_client(use_cookies=False)
        for owner, name, value in (
            (transfer, "enqueue", None),
            (vandelay, "is_supported", True),
            (frappe, "publish_realtime", None),
        ):
            patcher = mock.patch.object(owner, name, return_value=value)
            patcher.start()
            self.addCleanup(patcher.stop)

    def forget_rate_limits(self) -> None:
        """Clears this person's counters, which outlive a run and would refuse the next one."""

        for key in frappe.cache.get_keys("rl:"):
            if OWNER.encode() in key:
                frappe.cache.delete(key)

    def remove_what_was_made(self) -> None:
        frappe.db.rollback()
        for name in frappe.get_all("Account Import", {"account": ACCOUNT}, pluck="name"):
            frappe.delete_doc("Account Import", name, force=True, ignore_permissions=True)
        for file in frappe.get_all("File", {**uploads.UNUSED, "owner": OWNER}, pluck="name"):
            uploads.discard(file)
        for doctype in ("User Account", "JMAP Account"):
            frappe.db.delete(doctype, {"name": ACCOUNT})
        frappe.db.set_value("User Settings", self.settings, "username", None)
        frappe.db.commit()

    def ask(self, method: str, path: str, body: dict | bytes | None = None) -> tuple[int, dict]:
        options = {"method": method, "headers": self.cookie}
        if isinstance(body, bytes):
            options.update(data=body, content_type="application/octet-stream")
        elif method != "GET":
            options.update(data=json.dumps(body or {}), content_type="application/json")
        response = make_request(target=self.client.open, args=(f"{PREFIX}{path}",), kwargs=options)
        return response.status_code, json.loads(response.get_data())

    def test_an_archive_is_uploaded_in_raw_chunks_and_an_import_started_and_cancelled_from_it(self) -> None:
        packed = io.BytesIO()
        with zipfile.ZipFile(packed, "w") as archive:
            archive.writestr("Maildir/cur/1", b"Subject: one\n\n")
        content = packed.getvalue()
        half = len(content) // 2

        status, opened = self.ask("POST", "/uploads", {"filename": "mail.zip", "size": len(content)})
        self.assertEqual(status, 200, opened)
        upload_id = opened["data"]["upload_id"]
        for offset, chunk in ((0, content[:half]), (half, content[half:])):
            status, sent = self.ask("PUT", f"/uploads/{upload_id}/chunk?offset={offset}", chunk)
            self.assertEqual(
                (status, sent["data"]), (200, {"upload_id": upload_id, "received": offset + len(chunk)})
            )
        status, resent = self.ask("PUT", f"/uploads/{upload_id}/chunk?offset={half}", content[half:])
        self.assertEqual((status, resent["data"]["received"]), (200, len(content)))
        status, refused = self.ask("PUT", f"/uploads/{upload_id}/chunk?offset=0", content[:half])
        self.assertEqual((status, refused["errors"][0]["type"]), (400, "BadRequest"))

        status, started = self.ask(
            "POST", "", {"account": ACCOUNT, "source": "Maildir", "upload_id": upload_id}
        )
        self.assertEqual((status, started["data"]["status"]), (200, "Queued"), started)
        name = started["data"]["name"]
        status, listed = self.ask("GET", f"?account={ACCOUNT}")
        self.assertEqual([row["name"] for row in listed["data"]["rows"]], [name])
        status, history = self.ask("GET", "/history?status=Queued")
        self.assertEqual((status, history["data"]["total"]), (200, 1))

        status, refused = self.ask("POST", f"/{name}/resume", {"password": "p"})
        self.assertEqual((status, refused["errors"][0]["type"]), (400, "BadRequest"))
        status, cancelled = self.ask("POST", f"/{name}/cancel", {})
        self.assertEqual((status, cancelled["data"]["status"]), (200, "Cancelled"))
        self.assertFalse(frappe.db.exists("File", upload_id))
        status, _missing = self.ask("POST", "/not-an-import/cancel", {})
        self.assertEqual(status, 404)

    def come_back(self, **query: str) -> tuple[int, str]:
        """The browser sent back by a provider: the status and the page it is shown."""

        response = make_request(
            target=self.client.open,
            args=(oauth.CALLBACK,),
            kwargs={"method": "GET", "headers": self.cookie, "query_string": query},
        )
        return response.status_code, response.get_data(as_text=True)

    def test_a_person_signs_in_at_their_provider_and_comes_back_to_a_started_import(self) -> None:
        public = [(2, 1, 6, "", ("142.250.0.1", 993))]
        token = mock.Mock(status_code=200, ok=True)
        token.json.return_value = {"access_token": "an-access-token", "refresh_token": "a-refresh-token"}
        with (
            mock.patch.object(sources, "get_public_addresses", return_value=public),
            mock.patch.object(oauth, "post", return_value=token) as token_address,
        ):
            status, refused = self.ask("POST", "/sign-in", {**OWN_SERVER, "token_url": "id.example.com"})
            self.assertEqual((status, refused["errors"][0]["type"]), (400, "BadRequest"))

            status, begun = self.ask("POST", "/sign-in", OWN_SERVER)
            self.assertEqual(status, 200, begun)
            state = dict(parse_qsl(urlsplit(begun["data"]["authorize_url"]).query))["state"]
            status, page = self.come_back(state=state, error="access_denied")
            self.assertEqual(status, 400)
            self.assertIn("You did not finish signing in", page)
            status, page = self.come_back(state=state, code="a-code")
            self.assertEqual(status, 400)
            self.assertIn("was not started here", page)
            token_address.assert_not_called()
            self.assertFalse(frappe.db.exists("Account Import", {"account": ACCOUNT}))

            refusal = frappe.ValidationError("<b>mail.example.com</b> is not a server Suite can reach.")
            with mock.patch.object(routes.account_import, "finish_sign_in", side_effect=refusal):
                status, page = self.come_back(state=state, code="a-code")
            self.assertEqual(status, 400)
            self.assertIn("&lt;b&gt;mail.example.com&lt;/b&gt; is not a server Suite can reach.", page)

            refusal = frappe.PermissionError("You can import only into your own accounts.")
            with mock.patch.object(routes.account_import, "finish_sign_in", side_effect=refusal):
                status, page = self.come_back(state=state, code="a-code")
            self.assertEqual(status, 400)
            self.assertIn("You can import only into your own accounts.", page)
            self.assertIn("View imports", page)

            status, begun = self.ask("POST", "/sign-in", OWN_SERVER)
            state = dict(parse_qsl(urlsplit(begun["data"]["authorize_url"]).query))["state"]
            status, page = self.come_back(state=state, code="a-code")

        self.assertEqual(status, 200, page)
        self.assertIn("Your import has started", page)
        frappe.db.rollback()
        status, listed = self.ask("GET", f"?account={ACCOUNT}")
        self.assertEqual(
            [(row["authentication"], row["status"]) for row in listed["data"]["rows"]], [("OAuth", "Queued")]
        )

    def test_a_service_account_key_is_refused_even_from_a_system_manager(self) -> None:
        self.cookie = {"Cookie": f"sid={session_for('Administrator')}"}
        key = json.dumps({"type": "service_account", "client_email": "i@example.test", "private_key": "k"})
        started = {"account": ACCOUNT, "source": "IMAP", "provider": "Gmail", "email_address": "me@gmail.com"}

        status, refused = self.ask(
            "POST", "", {**started, "authentication": "Service Account", "password": key}
        )

        self.assertEqual(status, 403, refused)
        self.assertFalse(frappe.db.exists("Account Import", {"account": ACCOUNT}))

    def test_a_chunk_larger_than_one_request_may_carry_is_refused_unread(self) -> None:
        status, opened = self.ask("POST", "/uploads", {"filename": "mail.zip", "size": 100})
        upload_id = opened["data"]["upload_id"]

        with mock.patch.object(routes, "MAX_CHUNK_BYTES", 10):
            status, refused = self.ask("PUT", f"/uploads/{upload_id}/chunk?offset=0", b"x" * 11)

        self.assertEqual(status, 400, refused)
        self.assertEqual(refused["errors"][0]["type"], "BadRequest")
        self.assertEqual(
            self.ask("PUT", f"/uploads/{upload_id}/chunk?offset=0", b"x" * 11)[1]["data"]["received"], 11
        )

    def test_a_refusal_answers_its_message_without_a_traceback_even_to_a_system_manager(self) -> None:
        self.cookie = {"Cookie": f"sid={session_for('Administrator')}"}

        with mock.patch.object(frappe, "_dev_server", 0):
            status, refused = self.ask("POST", "/uploads", {"filename": "mail.exe", "size": 10})

        error = refused["errors"][0]
        self.assertEqual((status, error["type"]), (400, "BadRequest"))
        self.assertIn("Only .zip", error["message"])
        self.assertNotIn("exception", error)

    def test_a_chunk_that_does_not_say_where_it_goes_is_refused(self) -> None:
        status, opened = self.ask("POST", "/uploads", {"filename": "mail.zip", "size": 100})
        upload_id = opened["data"]["upload_id"]

        status, refused = self.ask("PUT", f"/uploads/{upload_id}/chunk", b"x" * 10)

        self.assertEqual((status, refused["errors"][0]["type"]), (400, "BadRequest"), refused)
