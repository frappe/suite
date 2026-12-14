# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import base64
import hashlib
import json
from unittest.mock import MagicMock, patch
from urllib.parse import parse_qs, urlparse

import frappe
from frappe.tests import IntegrationTestCase
from frappe.utils import add_to_date, now_datetime

from suite.suite_core.frappe_account import oauth, site
from suite.tests.utils import ensure_user, stub_db

SITE = "https://erp.example.com"


def answer(data, status: int = 200) -> MagicMock:
    response = MagicMock(status_code=status)
    response.raw.read.return_value = json.dumps(data).encode()
    return response


class FakeFrappeSite:
    """A Frappe site, as its OAuth server and API answer one person signed in as `signed_in`:
    each path in `pages` answers its data, or what it gives for the query when it is a function;
    any other path is not found. Like Frappe's OAuth server, it revokes a refresh token once it
    has refreshed it, and refuses it after that."""

    def __init__(self, pages: dict | None = None):
        self.pages = dict(pages or {})
        self.signed_in = "employee@erp.example.com"
        self.registers = True
        self.down = False
        self.refresh_status = 200
        self.issued = 0
        self.asked: list[str] = []
        self.posted: list[tuple[str, dict]] = []
        self.made: dict[str, dict] = {}
        self.refused: dict[str, str] = {}
        self.revoked: set[str] = set()

    def get(self, url, params=None, headers=None, **kwargs):
        path = urlparse(url).path
        self.asked.append(path)
        if self.down:
            raise site.requests.ConnectionError
        if path == oauth.USERINFO:
            return answer({"email": self.signed_in, "sub": "abc"})
        if path in self.refused:
            return self.refusal(path)
        if path in self.pages:
            page = self.pages[path]
            return answer(page(params or {}) if callable(page) else page)
        return answer({}, 404)

    def post(self, url, data=None, json=None, **kwargs):
        path = urlparse(url).path
        self.posted.append((path, dict(data or json or {})))
        if path == site.REGISTER:
            if not self.registers:
                return answer({}, 404)
            return answer({"client_id": "REGISTERED", "client_secret": "REGISTERED-SECRET"}, 201)
        if path == oauth.TOKEN:
            if (data or {}).get("grant_type") == "refresh_token":
                if self.refresh_status != 200:
                    return answer({"error": "invalid_grant"}, self.refresh_status)
                if data["refresh_token"] in self.revoked:
                    return answer({"error": "invalid_grant"}, 400)
                self.revoked.add(data["refresh_token"])
            self.issued += 1
            return answer(
                {
                    "access_token": f"ACCESS-{self.issued}",
                    "refresh_token": f"REFRESH-{self.issued}",
                    "expires_in": 3600,
                }
            )
        if path in self.refused:
            return self.refusal(path)
        if path in self.made:
            return answer(self.made[path])
        return answer({})

    def refusal(self, path: str) -> MagicMock:
        """A rule of the site's own refusing, as Frappe answers a ValidationError."""

        said = json.dumps([json.dumps({"message": self.refused[path], "indicator": "red"})])
        return answer({"exc_type": "ValidationError", "_server_messages": said}, 417)

    def serving(self):
        return patch.multiple(site.requests, get=self.get, post=self.post)


class FrappeAccountTestCase(IntegrationTestCase):
    def setUp(self) -> None:
        super().setUp()
        self.user = "frappe-account@suite.test"
        ensure_user(self.user)
        settings = frappe.get_doc(oauth.SETTINGS)
        settings.update(
            {
                "enabled": 1,
                "site_url": SITE,
                "client_id": "suite-client",
                "client_secret": "SECRET",
                "registered_redirect_uri": None,
            }
        )
        settings.flags.registering = True
        settings.save(ignore_permissions=True)
        self.addCleanup(frappe.db.delete, oauth.ACCOUNT)
        self.site = FakeFrappeSite()
        commit = patch.object(frappe.db, "commit")
        commit.start()
        self.addCleanup(commit.stop)

    def come_back(self, authorize_url: str, **override) -> None:
        """The Frappe site sending the browser back, as the one who started the flow unless told."""

        query = {key: values[0] for key, values in parse_qs(urlparse(authorize_url).query).items()}
        with self.site.serving():
            oauth.callback(**{"code": "CODE", "state": query["state"], **override})

    def connect(self, user: str | None = None) -> None:
        user = user or self.user
        frappe.set_user(user)
        self.addCleanup(frappe.set_user, "Administrator")
        self.come_back(oauth.authorize_url(user))


class IntegrationTestConnecting(FrappeAccountTestCase):
    """The OAuth flow, from the URL the browser is sent to through the site's answer at the callback."""

    def test_connecting_keeps_who_signed_in_and_their_sign_in(self):
        self.connect()

        self.assertEqual(
            frappe.db.get_value(oauth.ACCOUNT, self.user, "site_user"), "employee@erp.example.com"
        )
        self.assertEqual(oauth.access_token(self.user), "ACCESS-1")
        self.assertEqual(frappe.local.response["location"], "/?frappe=connected")

    def test_a_sign_in_comes_back_to_the_page_it_started_on_and_never_to_another_site(self):
        frappe.set_user(self.user)
        self.addCleanup(frappe.set_user, "Administrator")

        self.come_back(oauth.authorize_url(self.user, "/mail/inbox?view=all"))
        self.assertEqual(frappe.local.response["location"], "/mail/inbox?view=all&frappe=connected")

        for elsewhere in ("https://evil.example.com/x", "//evil.example.com/x", "/\\evil.example.com"):
            self.come_back(oauth.authorize_url(self.user, elsewhere), error="access_denied")
            self.assertEqual(frappe.local.response["location"], "/?frappe=cancelled")

    def test_the_code_is_exchanged_with_the_verifier_its_challenge_was_made_from(self):
        url = oauth.authorize_url(frappe.session.user)

        self.come_back(url)

        challenge = parse_qs(urlparse(url).query)["code_challenge"][0]
        [verifier] = [data["code_verifier"] for path, data in self.site.posted if path == oauth.TOKEN]
        digest = base64.urlsafe_b64encode(hashlib.sha256(verifier.encode()).digest()).decode().rstrip("=")
        self.assertEqual(digest, challenge)

    def test_a_flow_is_finished_once_and_only_by_whoever_started_it(self):
        url = oauth.authorize_url("Administrator")
        frappe.set_user(self.user)
        self.addCleanup(frappe.set_user, "Administrator")
        self.assertRaises(frappe.ValidationError, self.come_back, url)

        frappe.set_user("Administrator")
        self.assertRaises(frappe.ValidationError, self.come_back, url)
        self.assertEqual(self.site.posted, [])

    def test_an_account_there_connected_to_someone_else_here_is_refused_and_signed_out(self):
        self.connect()
        other = "frappe-account-2@suite.test"
        ensure_user(other)

        self.assertRaisesRegex(frappe.ValidationError, "someone else", self.connect, other)

        self.assertFalse(frappe.db.exists(oauth.ACCOUNT, other))
        self.assertIn(
            (oauth.REVOKE, "REFRESH-2"), [(path, data.get("token")) for path, data in self.site.posted]
        )

    def test_the_first_connect_registers_this_site_where_the_site_lets_apps_register(self):
        frappe.db.set_single_value(oauth.SETTINGS, "client_id", None)

        with self.site.serving():
            url = oauth.authorize_url(self.user)

        self.assertEqual(parse_qs(urlparse(url).query)["client_id"], ["REGISTERED"])
        [(_path, registered)] = self.site.posted
        self.assertEqual(registered["redirect_uris"], [oauth.redirect_uri()])
        self.assertEqual(frappe.get_doc(oauth.SETTINGS).get_password("client_secret"), "REGISTERED-SECRET")

    def test_a_client_this_site_registered_is_registered_again_once_this_sites_address_changes(self):
        """Only the address in the site's config counts, not another name a request came in on."""

        no_address = patch.dict(frappe.local.conf, {"host_name": None})
        no_address.start()
        self.addCleanup(no_address.stop)
        frappe.db.set_single_value(oauth.SETTINGS, "client_id", None)
        with self.site.serving():
            oauth.authorize_url(self.user)
        self.connect()
        self.site.posted.clear()

        alias = "https://another-name-for-this-site.example.com"
        with self.site.serving(), patch("frappe.utils.data.get_host_name_from_request", return_value=alias):
            oauth.authorize_url(self.user)
        self.assertEqual(self.site.posted, [])
        self.assertTrue(frappe.db.exists(oauth.ACCOUNT, self.user))

        moved = "https://suite.moved.example.com"
        with self.site.serving(), patch.dict(frappe.local.conf, {"host_name": moved}):
            url = oauth.authorize_url(self.user)

        [(_path, registered)] = [(path, data) for path, data in self.site.posted if path == site.REGISTER]
        [sent_back_to] = registered["redirect_uris"]
        self.assertTrue(sent_back_to.startswith(moved) and sent_back_to.endswith(oauth.CALLBACK))
        self.assertEqual(parse_qs(urlparse(url).query)["redirect_uri"], [sent_back_to])
        self.assertFalse(frappe.db.exists(oauth.ACCOUNT, self.user))

    def test_a_client_entered_by_hand_in_place_of_a_registered_one_is_never_registered_again(self):
        frappe.db.set_single_value(oauth.SETTINGS, "client_id", None)
        with self.site.serving():
            oauth.authorize_url(self.user)
        settings = frappe.get_doc(oauth.SETTINGS)
        settings.update({"client_id": "made-by-hand", "client_secret": "HAND-SECRET"})
        settings.save(ignore_permissions=True)
        self.site.posted.clear()

        moved = "https://suite.moved.example.com"
        with self.site.serving(), patch.dict(frappe.local.conf, {"host_name": moved}):
            url = oauth.authorize_url(self.user)

        self.assertEqual(parse_qs(urlparse(url).query)["client_id"], ["made-by-hand"])
        self.assertEqual(self.site.posted, [])

    def test_a_site_that_does_not_let_apps_register_asks_for_a_client(self):
        frappe.db.set_single_value(oauth.SETTINGS, "client_id", None)
        self.site.registers = False

        with self.site.serving(), self.assertRaisesRegex(frappe.ValidationError, "OAuth Client"):
            oauth.authorize_url(self.user)

    def test_a_token_about_to_run_out_is_refreshed_and_the_new_refresh_token_kept(self):
        self.connect()
        frappe.db.set_value(
            oauth.ACCOUNT, self.user, "token_expires_at", add_to_date(now_datetime(), minutes=1)
        )

        with self.site.serving():
            self.assertEqual(oauth.access_token(self.user), "ACCESS-2")

        refresh = [data for path, data in self.site.posted if data.get("grant_type") == "refresh_token"]
        self.assertEqual(refresh[0]["refresh_token"], "REFRESH-1")
        self.assertEqual(frappe.get_doc(oauth.ACCOUNT, self.user).get_password("refresh_token"), "REFRESH-2")

    def test_a_refresh_the_site_refuses_ends_the_connection_and_one_it_fails_keeps_it(self):
        self.connect()
        frappe.db.set_value(
            oauth.ACCOUNT, self.user, "token_expires_at", add_to_date(now_datetime(), minutes=1)
        )

        self.site.refresh_status = 503
        with self.site.serving():
            self.assertRaises(frappe.ValidationError, oauth.access_token, self.user)
        self.assertTrue(frappe.db.exists(oauth.ACCOUNT, self.user))

        self.site.refresh_status = 400
        with self.site.serving():
            self.assertRaises(site.SiteRefused, oauth.access_token, self.user)
        self.assertFalse(frappe.db.exists(oauth.ACCOUNT, self.user))

    def test_an_access_token_refused_after_another_request_replaced_it_is_not_refreshed_again(self):
        self.connect()

        with self.site.serving():
            self.assertEqual(oauth.access_token(self.user, refused="ACCESS-1"), "ACCESS-2")
            self.assertEqual(oauth.access_token(self.user, refused="ACCESS-1"), "ACCESS-2")

        refreshed = [data["refresh_token"] for _path, data in self.site.posted if "refresh_token" in data]
        self.assertEqual(refreshed, ["REFRESH-1"])

    def test_disconnecting_signs_out_there(self):
        self.connect()

        with self.site.serving():
            oauth.disconnect(self.user)

        self.assertFalse(frappe.db.exists(oauth.ACCOUNT, self.user))
        self.assertIn(
            (oauth.REVOKE, "REFRESH-1"), [(path, data.get("token")) for path, data in self.site.posted]
        )

    def test_pointing_the_settings_at_another_site_forgets_every_connection_and_the_client(self):
        self.connect()
        frappe.set_user("Administrator")

        settings = frappe.get_doc(oauth.SETTINGS)
        settings.site_url = "https://elsewhere.example.com"
        settings.save(ignore_permissions=True)

        self.assertFalse(frappe.db.exists(oauth.ACCOUNT, self.user))
        self.assertFalse(frappe.db.get_single_value(oauth.SETTINGS, "client_id"))


class IntegrationTestRefreshingAtOnce(IntegrationTestCase):
    """Two workers refreshing one sign-in at once, each on a database connection of its own, as web
    workers are: each sees what the other commits only as MariaDB shows it to a transaction already
    under way. Their commits are real, so the connection is Administrator's, who exists on every
    site, and the test removes it."""

    user = "Administrator"

    def setUp(self) -> None:
        super().setUp()
        if frappe.db.exists(oauth.ACCOUNT, self.user):
            self.skipTest("Administrator has a connection of their own on this site.")
        settings = frappe.get_doc(
            {
                "doctype": oauth.SETTINGS,
                "enabled": 1,
                "site_url": SITE,
                "client_id": "suite-client",
                "client_secret": "SECRET",
            }
        )
        unsaved = patch.object(oauth, "settings", return_value=settings)
        unsaved.start()
        self.addCleanup(unsaved.stop)
        self.site = FakeFrappeSite()
        self.addCleanup(self.forget)
        with stub_db(self.worker()):
            oauth._keep(
                self.user,
                {"access_token": "ACCESS-0", "refresh_token": "REFRESH-0", "expires_in": 60},
                site_user=self.site.signed_in,
            )

    def worker(self):
        with stub_db(frappe.local.db):
            frappe.connect(set_admin_as_user=False)
            db = frappe.local.db
        self.addCleanup(db.close)
        return db

    def forget(self) -> None:
        with stub_db(self.worker()):
            frappe.db.delete(oauth.ACCOUNT, {"name": self.user})
            frappe.db.delete("__Auth", {"doctype": oauth.ACCOUNT, "name": self.user})
            frappe.db.commit()  # nosemgrep

    def test_a_worker_that_waited_out_anothers_refresh_takes_its_token_and_keeps_the_connection(self):
        first, second = self.worker(), self.worker()
        with stub_db(first):
            frappe.db.get_value(oauth.ACCOUNT, self.user, "token_expires_at")

        with stub_db(second), self.site.serving():
            self.assertEqual(oauth.access_token(self.user), "ACCESS-1")
        with stub_db(first), self.site.serving():
            self.assertEqual(oauth.access_token(self.user), "ACCESS-1")

        refreshed = [data["refresh_token"] for _path, data in self.site.posted if "refresh_token" in data]
        self.assertEqual(refreshed, ["REFRESH-0"])
        with stub_db(self.worker()):
            self.assertEqual(
                frappe.get_doc(oauth.ACCOUNT, self.user).get_password("refresh_token"), "REFRESH-1"
            )
