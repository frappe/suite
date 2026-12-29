# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import email
import email.charset
from email.message import Message
from typing import ClassVar
from unittest import mock

import frappe
from frappe.tests import UnitTestCase
from frappe.utils import set_request

from suite.calendar.api.rsvp import build_rsvp_links
from suite.calendar.booking.links import manage_url
from suite.calendar.doctype.calendar_event.invitations import _build_mime, _render, _render_response

ICS = (
    "BEGIN:VCALENDAR\r\nMETHOD:REQUEST\r\nBEGIN:VEVENT\r\nSUMMARY:{title}\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n"
)
HTML = "<html><body><h1>{title}</h1><p>{description}</p></body></html>"

STDLIB_UTF8_CHARSET = {"utf-8": (email.charset.BASE64, email.charset.BASE64, None)}


def build_invite(title: str = "Project Discussion", description: str = "Agenda") -> Message:
    with mock.patch.dict(email.charset.CHARSETS, STDLIB_UTF8_CHARSET):
        raw = _build_mime(
            "Jane Doe",
            "jane@example.com",
            "guest@example.org",
            f"Invitation: {title}",
            HTML.format(title=title, description=description),
            ICS.format(title=title),
            "REQUEST",
        )
    return email.message_from_string(raw)


def text_parts(message: Message) -> dict[str, Message]:
    parts = [part for part in message.walk() if part.get_content_maintype() == "text"]
    return {f"{part.get_content_type()} {part.get_content_disposition() or 'body'}": part for part in parts}


class TestCalendarInviteMime(UnitTestCase):
    """How an invitation email encodes its text parts and names itself."""

    def test_ascii_text_parts_are_7bit(self):
        url = "https://suite.example.test/meet/design-review"
        parts = text_parts(build_invite(description=f'<a href="{url}">Join</a>'))
        self.assertIn(url.encode(), parts["text/plain body"].get_payload(decode=True))

        self.assertEqual(
            set(parts),
            {"text/plain body", "text/html body", "text/calendar body", "text/calendar attachment"},
        )
        for name, part in parts.items():
            with self.subTest(part=name):
                self.assertEqual(part["Content-Transfer-Encoding"], "7bit")
                self.assertEqual(part.get_content_charset(), "utf-8")

    def test_non_ascii_text_parts_are_quoted_printable(self):
        title = "Réunion d'équipe ☕"

        for name, part in text_parts(build_invite(title=title)).items():
            with self.subTest(part=name):
                self.assertEqual(part["Content-Transfer-Encoding"], "quoted-printable")
                self.assertIn(title, part.get_payload(decode=True).decode("utf-8"))

    def test_an_ascii_line_longer_than_smtp_allows_is_quoted_printable(self):
        description = "x" * 1200

        html = text_parts(build_invite(description=description))["text/html body"]

        self.assertEqual(html["Content-Transfer-Encoding"], "quoted-printable")
        self.assertIn(description, html.get_payload(decode=True).decode("utf-8"))

    def test_trailing_whitespace_is_encoded_so_a_relay_cannot_strip_it(self):
        description = "Agenda \r\n\t\t\r\nNotes\t"
        part = text_parts(build_invite(description=description))["text/html body"]

        self.assertEqual(part["Content-Transfer-Encoding"], "quoted-printable")
        for line in part.get_payload().splitlines():
            self.assertEqual(line, line.rstrip(" \t"))
        self.assertIn(description, part.get_payload(decode=True).decode("utf-8"))

    def test_the_calendar_parts_keep_their_itip_method(self):
        parts = text_parts(build_invite())

        self.assertEqual(parts["text/calendar body"].get_param("method"), "REQUEST")
        self.assertEqual(parts["text/calendar body"].get_param("component"), "VEVENT")
        self.assertEqual(parts["text/calendar attachment"].get_param("method"), "REQUEST")
        self.assertEqual(parts["text/calendar attachment"].get_filename(), "invite.ics")

    def test_the_message_id_ends_with_the_sender_domain(self):
        message_id = build_invite()["Message-ID"]

        self.assertRegex(message_id, r"^<[^@<>]+@example\.com>$")


class TestEventEmailValues(UnitTestCase):
    """What an event email's body shows of values other people typed."""

    EVENT: ClassVar[dict] = {
        "title": "Q&A <b>title</b>",
        "description": "Agenda",
        "start": "2027-01-04T10:00:00",
        "duration": "PT1H",
        "timeZone": "<i>zone</i>",
        "locations": {"1": {"name": "<b>place</b>"}},
        "links": {"1": {"href": 'https://suite.example.test/meet/"><b>room</b>'}},
    }

    def test_an_invitation_shows_typed_markup_as_text(self):
        subject, html = _render("invite", self.EVENT, "o@example.test", "<b>host</b>", None, None)

        self.assertEqual(subject, "Invitation: Q&A <b>title</b>")
        for value in ("title", "place", "host", "room"):
            self.assertIn(f"&lt;b&gt;{value}&lt;/b&gt;", html)
            self.assertNotIn(f"<b>{value}</b>", html)
        self.assertIn("&lt;i&gt;zone&lt;/i&gt;", html)
        self.assertIn("Q&amp;A", html)
        self.assertIn('src="cid:eventlogo"', html)

    def test_a_response_shows_a_guests_typed_name_as_text(self):
        subject, html = _render_response(
            self.EVENT, "o@example.test", "Host", "g@example.test", "<b>guest</b>", ("Yes", "yes")
        )

        self.assertTrue(subject.startswith('<b>guest</b> responded "Yes"'))
        self.assertIn("&lt;b&gt;guest&lt;/b&gt;", html)
        self.assertNotIn("<b>guest</b>", html)
        self.assertIn('embed="event-logo.png"', html)

    def test_a_description_keeps_its_formatting_and_nothing_that_acts(self):
        def body(description: str) -> str:
            event = {**self.EVENT, "description": description}
            return _render("invite", event, "o@example.test", "Host", None, None)[1]

        self.assertIn("5 &lt; 6 &amp; 7", body("5 < 6 & 7"))
        self.assertIn("Jane &lt;jane@example.test&gt;", body("Jane <jane@example.test>"))
        html = body(
            '<p>Read <a href="https://example.test/doc">this</a></p>'
            '<a href="javascript:go()">go</a><img src="x" onerror="go()"><form><input name="pin"></form>'
        )
        self.assertIn('href="https://example.test/doc"', html)
        for unwanted in ("javascript:", "onerror", "<form", "<input"):
            self.assertNotIn(unwanted, html)

    def test_only_a_web_address_becomes_the_join_button(self):
        event = {**self.EVENT, "links": {"1": {"href": "javascript:go()//meet/x"}}}
        html = _render("invite", event, "o@example.test", "Host", None, None)[1]

        self.assertNotIn("javascript:", html)
        self.assertNotIn('evt-meet-button" href', html)

    def test_emailed_links_name_the_site_not_the_requested_host(self):
        self.addCleanup(setattr, frappe.local, "request", getattr(frappe.local, "request", None))
        self.enterContext(mock.patch.dict(frappe.local.conf, {"host_name": None, "hostname": None}))
        set_request(path="/", headers={"Host": "elsewhere.example"})

        links = [*build_rsvp_links("a", "e", "p", "g@example.test").values(), manage_url("intro", "b1")]

        for link in links:
            self.assertNotIn("elsewhere.example", link)
