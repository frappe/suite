# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

import email
import email.charset
from email import policy
from email.message import Message
from unittest import mock

from frappe.tests import UnitTestCase
from icalendar import Calendar

from suite.calendar.doctype.calendar_event import invitations
from suite.calendar.doctype.calendar_event.invitations import _build_mime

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
        parts = text_parts(build_invite())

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


class TestMeetInviteBody(UnitTestCase):
    def test_scheduled_meeting_has_a_readable_time_slot_and_join_link(self):
        url = "https://suite.example.test/meet/design-review"
        event = {
            "id": "meeting-event",
            "uid": "meeting-event@example.test",
            "title": "Design review",
            "description": "Review the launch plan.",
            "start": "2026-12-03T14:00:00",
            "duration": "PT45M",
            "timeZone": "Asia/Kolkata",
            "organizerCalendarAddress": "mailto:host@example.test",
            "participants": {
                "host": {"calendarAddress": "mailto:host@example.test", "roles": {"owner": True}},
                "guest": {"calendarAddress": "mailto:guest@example.test", "roles": {"attendee": True}},
            },
            "links": {"room": {"href": url, "contentType": "text/html"}},
        }
        guest = {"name": "Guest", "to": "guest@example.test"}
        with (
            mock.patch.object(invitations, "get_participant_identities", return_value=[]),
            mock.patch.object(invitations.MailQueue, "_create") as enqueue,
        ):
            invitations._send(
                "account", "host@example.test", event, "host@example.test", guest["to"], guest, "invite", 0
            )

        message = email.message_from_string(enqueue.call_args.kwargs["raw_message"], policy=policy.default)
        for subtype in ("html", "plain"):
            with self.subTest(subtype=subtype):
                body = message.get_body(preferencelist=(subtype,)).get_content()
                self.assertIn(event["title"], body)
                self.assertIn(event["description"], body)
                self.assertIn(url, body)
                self.assertIn("02:00 PM to 02:45 PM", body)
                self.assertIn("Asia/Kolkata", body)
                if subtype == "html":
                    self.assertIn(f'href="{url}"', body)

        calendar = Calendar.from_ical(next(message.iter_attachments()).get_content())
        meeting = calendar.walk("VEVENT")[0]
        self.assertEqual(meeting.decoded("DTSTART").isoformat(), "2026-12-03T14:00:00+05:30")
        self.assertEqual(meeting.decoded("DTEND").isoformat(), "2026-12-03T14:45:00+05:30")
        self.assertEqual(str(meeting["CONFERENCE"]), url)
