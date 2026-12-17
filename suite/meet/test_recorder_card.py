from unittest.mock import patch

import frappe
import jwt
import requests
from frappe.tests import IntegrationTestCase

from suite import drive
from suite.meet import content_share, recorder_card
from suite.tests.utils import ensure_user

SHARER = "recorder-card-sharer@example.com"
SECRET = "test-sfu-secret"


class Posted:
    def __init__(self, status_code: int = 200):
        self.status_code = status_code
        self.calls: list[dict] = []

    def __call__(self, url, headers, timeout, allow_redirects):
        token = headers["Authorization"].removeprefix("Bearer ")
        claims = jwt.decode(token, SECRET, algorithms=["HS256"], audience="meet-content-share")
        self.calls.append({"url": url, "typ": jwt.get_unverified_header(token)["typ"], **claims})
        return type("Response", (), {"status_code": self.status_code})()


class TestRecorderCard(IntegrationTestCase):
    def setUp(self):
        super().setUp()
        self.addCleanup(setattr, frappe.local, "conf", frappe.local.conf)
        frappe.local.conf = frappe._dict(
            {**frappe.local.conf, "sfu_secret": SECRET, "sfu_server_url": "https://sfu.example.test"}
        )

    def test_the_sfu_gets_a_signed_card_for_this_site_and_room_only(self):
        posted = Posted()
        card = recorder_card.card("Plan", "Ana", "Drawing")
        with patch.object(requests, "post", posted):
            self.assertTrue(recorder_card.send("room-1", card, 42))
            self.assertTrue(recorder_card.send("room-1", None, 43))

        first, cleared = posted.calls
        self.assertEqual(first["url"], "https://sfu.example.test/v1/content-shares")
        self.assertEqual(first["typ"], "meet-content-share+jwt")
        self.assertEqual(
            (first["site"], first["room"], first["share"], first["sequence"]),
            (frappe.local.site, "room-1", {"title": "Plan", "sharer_name": "Ana", "kind": "whiteboard"}, 42),
        )
        self.assertLessEqual(first["exp"] - first["iat"], 120)
        self.assertIsNone(cleared["share"])

    def test_a_card_is_cut_to_what_the_sfu_takes_and_names_something(self):
        made = recorder_card.card("  ", "x" * 300, "Sheet")
        self.assertEqual(
            (made["title"], len(made["sharer_name"]), made["kind"]), ("Untitled", 140, "spreadsheet")
        )

    def test_a_refused_or_unreachable_sfu_never_raises(self):
        def unreachable(*args, **kwargs):
            raise requests.ConnectionError

        with patch.object(requests, "post", Posted(status_code=401)):
            self.assertFalse(recorder_card.send("room-1", None, 1))
        with patch.object(requests, "post", unreachable):
            self.assertFalse(recorder_card.send("room-1", None, 1))
        frappe.local.conf.sfu_server_url = "http://sfu.example.test"
        with patch.object(requests, "post", Posted()) as never:
            self.assertFalse(recorder_card.send("room-1", None, 1))
        self.assertEqual(never.calls, [])

    def test_starting_and_stopping_a_share_tell_the_card_then_clear_it(self):
        ensure_user(SHARER)
        frappe.set_user(SHARER)
        self.addCleanup(frappe.set_user, "Administrator")
        room = frappe.get_doc({"doctype": "Meet Room", "meeting_type": "open"}).insert(
            ignore_permissions=True
        )
        root = drive.personal_root_for(SHARER) or drive.ensure_personal_root(SHARER)
        node = drive.create_document(root, "Board", content_doctype="Drawing")
        told: list = []
        with patch.object(recorder_card, "tell", lambda room, card: told.append(card)):
            started = content_share.start(room.name, node, "edit")
            content_share.stop(room.name, started["name"])

        self.assertEqual(
            told[0],
            {
                "title": "Board",
                "sharer_name": frappe.get_value("User", SHARER, "full_name") or SHARER,
                "kind": "whiteboard",
            },
        )
        self.assertIsNone(told[-1])
