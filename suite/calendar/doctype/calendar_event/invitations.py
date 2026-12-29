# Copyright (c) 2025, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

"""Client-side calendar invitation delivery.

When custom event invites are enabled (Mail Settings), the app sends invitation, update,
and cancellation emails itself instead of letting the JMAP server emit iMIP scheduling
mail. Each email carries an .ics (iTIP REQUEST/CANCEL) plus signed HTTP RSVP links.

Entry point: `notify_participants(account, action, ...)`, enqueued from the Calendar Event
API after the event is written to JMAP.
"""

import re
from copy import deepcopy
from email.message import MIMEPart
from email.mime.image import MIMEImage
from email.mime.multipart import MIMEMultipart
from email.utils import formataddr, formatdate, make_msgid
from zoneinfo import ZoneInfo

import frappe
from frappe import _
from frappe.utils import add_to_date, escape_html, get_datetime, get_system_timezone
from frappe.utils.html_utils import clean_email_html

from suite import mail
from suite.calendar import jmap_events
from suite.calendar.doctype.calendar_event.ics import _apply_override, build_event_ics
from suite.calendar.doctype.calendar_event.invite_templates import (
    DEFAULT_SUBJECTS,
    DEFAULT_TEMPLATES,
    template_path,
)
from suite.calendar.jscalendar import is_conference_link, parse_duration, parse_local_datetime
from suite.mail.doctype.mail_queue.mail_queue import MailQueue
from suite.mail.doctype.user_account.user_account import get_user_for_jmap_account
from suite.mail.jmap import get_account_client, get_participant_identities
from suite.suite_core import suite_email
from suite.utils import log_error
from suite.utils.dt import get_utc_now

RSVP_GRACE_DAYS = 1

RSVP_FALLBACK_DAYS = 30

RESPONSE_DISPLAY: dict[str, tuple[str, str]] = {
    "accepted": ("Yes", "yes"),
    "tentative": ("Maybe", "maybe"),
    "declined": ("No", "no"),
}

RESPONSE_LOGO_EMBED = "event-logo.png"

EMAIL_FONT = "Inter, -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif"

SMTP_MAX_LINE_LENGTH = 998

FORMATTING_TAG = re.compile(
    r"<(a|p|br|div|span|b|strong|i|em|u|s|ul|ol|li|blockquote|code|pre|h[1-6]|table)\b[^<>@]*>", re.IGNORECASE
)


def custom_event_invites_enabled() -> bool:
    """Returns True when Mail Settings is configured to send invites from the client."""

    return bool(frappe.get_cached_doc("Mail Settings").get("custom_event_invites"))


def acting_as_organizer(account: str, organizer: str | None) -> bool:
    """True when the organizer address is one of the acting account's own participant identities.

    Guards against firing invite blasts when an attendee (not the organizer) edits their
    own response on a shared event — that case should fall back to server scheduling.
    """

    if not organizer:
        return True

    organizer = organizer.lower().replace("mailto:", "")
    try:
        return organizer in {i["email"] for i in get_participant_identities(account)}
    except Exception:
        return False


def notify_participants(
    account: str,
    action: str,
    event_id: str | None = None,
    event_snapshot: dict | None = None,
    previous_attendees: dict[str, dict] | None = None,
    recurrence_id: str | None = None,
) -> None:
    """Sends invite/update/cancel emails for an event's participants.

    `action` is one of "invite", "update", "cancel". Pass `event_id` to fetch the current
    event, or a pre-fetched `event_snapshot` (needed for cancellations after deletion).
    For updates, `previous_attendees` (as `mail_attendees` returned them before the write)
    enables new -> invite / kept -> update / gone -> cancel; omit it to send a plain update to
    everyone. A cancellation to someone gone from the event is addressed from their previous
    record, so a member who left a mailing list still sees the list in the To header.
    `recurrence_id` scopes the mail to a single occurrence of a recurring event — the date it
    names, and everything else it says, is that occurrence's rather than the series'.

    Note: the snapshot arg is named `event_snapshot`, not `event` — `event` is a reserved
    kwarg of `frappe.enqueue` and would be swallowed before reaching this function.
    """

    event = event_snapshot
    if event is None:
        events = jmap_events.get_events(get_account_client(account), [event_id])
        if not events:
            return
        event = events[0]

    organizer = (event.get("organizerCalendarAddress") or "").lower().replace("mailto:", "")
    attendees = mail_attendees(event, organizer)
    plan = _plan(action, set(attendees), None if previous_attendees is None else set(previous_attendees))
    if not plan:
        return

    user = get_user_for_jmap_account(account, raise_exception=True)
    expires_at = _rsvp_expiry(_occurrence_view(event, recurrence_id))

    for email, kind in plan.items():
        participant = attendees.get(email) or (previous_attendees or {}).get(email)
        try:
            _send(account, user, event, organizer, email, participant, kind, expires_at, recurrence_id)
        except Exception:
            log_error("Calendar", title=_("Failed to send event {0} email to {1}").format(kind, email))


def notify_organizer_of_response(account: str, event_id: str, participant_email: str, status: str) -> None:
    """Emails the organizer that a guest responded to their invitation.

    Guests RSVP through signed links, so their answer is written straight to the organizer's
    copy over JMAP and no iTIP REPLY ever reaches the organizer — they'd only find out by opening
    the event. This sends that heads-up from the site's default outgoing account (the organizer is
    the recipient, not the sender), with Reply-To pointing at the responding guest.

    Runs as a background job off the unauthenticated RSVP request, so it acts as the account owner
    to read the event over JMAP.
    """

    display = RESPONSE_DISPLAY.get((status or "").lower())
    if not display:
        return

    owner = get_user_for_jmap_account(account, ignore_permissions=True)
    if not owner:
        return

    original_user = frappe.session.user
    frappe.set_user(owner)
    try:
        events = jmap_events.get_events(get_account_client(account), [event_id])
        if not events:
            return
        event = events[0]

        organizer = (event.get("organizerCalendarAddress") or "").lower().replace("mailto:", "")
        if not organizer:
            return

        organizer_name = _organizer_name(account, event, organizer)
        responder = _display_name(event, participant_email) or participant_email
        subject, html = _render_response(
            event, organizer, organizer_name, participant_email, responder, display
        )

        context = _context(event, organizer, organizer_name, None, None)
        suite_email.send(
            "calendar-rsvp",
            organizer,
            {
                "title": context["title"],
                "responder_name": responder,
                "responder_email": participant_email,
                "response": display[0],
                "when": context["when"],
                "timezone": context["timezone"],
                "location": context["location"],
                "organizer_name": context["organizer_name"],
                "organizer_email": organizer,
            },
            local={
                "subject": subject,
                "message": html,
                "reply_to": participant_email,
                "inline_images": _response_inline_images(),
            },
        )
    except Exception:
        log_error("Calendar", title=_("Failed to notify organizer of RSVP for event {0}").format(event_id))
    finally:
        frappe.set_user(original_user)


def notify_organizer_of_reply(
    account: str,
    event_id: str,
    responder_email: str,
    status: str,
    recurrence_id: str | None = None,
) -> None:
    """Sends the organizer an attendee's RSVP as a custom-template email carrying an iTIP REPLY.

    The custom-invite counterpart of the server's iMIP scheduling mail: when Mail Settings sends
    invites from the client, an attendee's response goes out the same way — the visible body is
    the event_response template, sent from the attendee's own account, and the embedded
    text/calendar part (METHOD:REPLY, only the responder's ATTENDEE per RFC 5546) lets the
    organizer's calendar server record the response mechanically, wherever they're hosted.
    """

    display = RESPONSE_DISPLAY.get((status or "").lower())
    if not display:
        return

    try:
        events = jmap_events.get_events(get_account_client(account), [event_id])
        if not events:
            return
        event = events[0]

        organizer = (event.get("organizerCalendarAddress") or "").lower().replace("mailto:", "")
        responder_email = responder_email.lower()
        if not organizer or organizer == responder_email:
            return

        user = get_user_for_jmap_account(account, raise_exception=True)
        responder_name = _organizer_name(account, event, responder_email)
        subject, html = _render_response(
            _occurrence_view(event, recurrence_id),
            organizer,
            _organizer_name(account, event, organizer),
            responder_email,
            responder_name or responder_email,
            display,
            logo_src_attr='src="cid:eventlogo"',
        )

        ics = build_event_ics(
            event, method="REPLY", recurrence_id=recurrence_id, attendee_email=responder_email
        )
        message = _build_mime(responder_name, responder_email, organizer, subject, html, ics, "REPLY")

        MailQueue._create(
            user=user,
            account=account,
            from_name=responder_name,
            from_email=responder_email,
            recipients=[{"display_name": None, "email": organizer, "type": "To"}],
            raw_message=message,
            via_api=True,
            delivery_mode="Enqueue",
            destroy_after_submit=True,
        )
    except Exception:
        log_error("Calendar", title=_("Failed to send RSVP reply for event {0}").format(event_id))


def _response_inline_images() -> list[dict]:
    """Returns the Calendar logo for the response email in frappe.sendmail's `embed=` format."""

    logo = _image_bytes("public", "calendar", "images", "logo.png")
    return [{"filename": RESPONSE_LOGO_EMBED, "filecontent": logo}] if logo else []


def _plan(action: str, current: set[str], previous: set[str] | None) -> dict[str, str]:
    """Maps each recipient email to the email kind (invite/update/cancel) to send."""

    if action == "invite":
        return {email: "invite" for email in current}
    if action == "cancel":
        return {email: "cancel" for email in current}

    if previous is None:
        return {email: "update" for email in current}

    plan = {email: ("update" if email in previous else "invite") for email in current}
    for email in previous - current:
        plan[email] = "cancel"
    return plan


def _send(
    account: str,
    user: str,
    event: dict,
    organizer: str,
    email: str,
    participant: dict | None,
    kind: str,
    expires_at: int,
    recurrence_id: str | None = None,
) -> None:
    """Renders and enqueues a single invitation/update/cancellation email."""

    from suite.calendar.api.rsvp import build_rsvp_links

    method = "CANCEL" if kind == "cancel" else "REQUEST"
    ics = build_event_ics(event, method=method, recurrence_id=recurrence_id)

    links = None
    if kind in ("invite", "update") and participant and participant.get("uid"):
        links = build_rsvp_links(account, event["id"], participant["uid"], email, expires_at)

    from_name = _organizer_name(account, event, organizer)
    occurrence = _occurrence_view(event, recurrence_id)
    subject, html = _render(kind, occurrence, organizer, from_name, participant, links)
    to_header = participant["to"] if participant else email
    message = _build_mime(from_name, organizer, to_header, subject, html, ics, method)

    MailQueue._create(
        user=user,
        account=account,
        from_name=from_name,
        from_email=organizer,
        recipients=[{"display_name": (participant or {}).get("name"), "email": email, "type": "To"}],
        raw_message=message,
        via_api=True,
        delivery_mode="Enqueue",
        destroy_after_submit=True,
    )


def _render(kind, event, organizer, organizer_name, participant, links) -> tuple[str, str]:
    """Returns (subject, html) from the on-disk template for the given action."""

    context = _context(event, organizer, organizer_name, participant, links)

    subject = frappe.render_template(DEFAULT_SUBJECTS[kind], context, is_path=False)
    html = frappe.render_template(
        template_path(DEFAULT_TEMPLATES[kind]), _html_context(context), is_path=True
    )
    return subject, html


def _render_response(
    event, organizer, organizer_name, responder_email, responder_name, display, logo_src_attr=None
) -> tuple[str, str]:
    """Returns (subject, html) for the organizer's RSVP notification email.

    The default logo reference suits frappe.sendmail (the HTTP RSVP heads-up), which inlines
    images from an `embed=` attribute; the iTIP REPLY path passes its own CID reference.
    """

    label, state = display
    context = _context(event, organizer, organizer_name, None, None)
    context.update(
        {
            "responder_name": responder_name,
            "responder_email": responder_email,
            "response_label": label,
            "response_state": state,
            "logo_src_attr": logo_src_attr or f'embed="{RESPONSE_LOGO_EMBED}"',
        }
    )

    subject = frappe.render_template(DEFAULT_SUBJECTS["response"], context, is_path=False)
    html = frappe.render_template(
        template_path(DEFAULT_TEMPLATES["response"]), _html_context(context), is_path=True
    )
    return subject, html


def _occurrence_view(event: dict, recurrence_id: str | None) -> dict:
    """The event as one occurrence sees it: the series with that date's override folded in.

    A mail about a single occurrence has to name that occurrence — the date it was moved to, the
    title it was given — and the series carries none of that: its own start never moved, and the
    edit lives in `recurrenceOverrides` under the date the occurrence was expanded at. Which is
    the recurrence id, and so the start to fall back on when the override says nothing about it.

    Returns the event untouched when the mail speaks for the whole series.
    """

    if not recurrence_id:
        return event

    view = deepcopy({k: v for k, v in event.items() if k != "recurrenceOverrides"})
    view["start"] = recurrence_id
    _apply_override(view, (event.get("recurrenceOverrides") or {}).get(recurrence_id) or {})

    return view


def _context(event, organizer, organizer_name, participant, links) -> dict:
    """Builds the Jinja render context shared by subject and body templates."""

    locations = [l.get("name") for l in (event.get("locations") or {}).values() if l.get("name")]

    return {
        "font": EMAIL_FONT,
        "title": event.get("title") or "(No title)",
        "when": _format_when(event),
        "timezone": "" if event.get("showWithoutTime") else (event.get("timeZone") or ""),
        "location": "; ".join(locations),
        "description": event.get("description") or "",
        "organizer_name": organizer_name or organizer,
        "organizer_display": f"{organizer_name} ({organizer})" if organizer_name else organizer,
        "organizer_email": organizer,
        "attendee_name": (participant or {}).get("name") or "",
        "meet": _meet_link(event),
        "rsvp": links,
        "logo_src_attr": 'src="cid:eventlogo"',
    }


def _html_context(context: dict) -> dict:
    """The context as the HTML body shows it: every typed value escaped, as Frappe's Jinja does not. A
    description may be HTML written in another calendar app, and keeps its safe formatting."""

    def escaped(value):
        if isinstance(value, dict):
            return {key: escaped(item) for key, item in value.items()}
        return escape_html(value)

    description = context["description"]
    formatted = FORMATTING_TAG.search(description)
    return {
        **escaped(context),
        "font": context["font"],
        "logo_src_attr": context["logo_src_attr"],
        "description": clean_email_html(description) if formatted else escape_html(description),
    }


def _meet_link(event: dict) -> dict | None:
    """Returns {url, label} for the event's first Frappe Meet link, or None.

    Powers the "Frappe Meet video call" card in the invite/update emails. Uses the same link
    detection as the .ics CONFERENCE property so the card and the calendar entry never disagree.
    """

    for link in (event.get("links") or {}).values():
        href = link.get("href") or ""
        if is_conference_link(href):
            return {"url": href, "label": re.sub(r"^https?://", "", href).rstrip("/")}

    return None


def _build_mime(from_name, organizer, to_email, subject, html, ics, method) -> str:
    """Builds a multipart/mixed iMIP message: HTML body (with inline logo), text/calendar, .ics.

    The logo is embedded as an inline CID image rather than a remote URL, so it renders in
    email clients without the recipient having to load external images (and works even when
    the site isn't publicly reachable).
    """

    root = MIMEMultipart("mixed")
    root["Subject"] = subject
    root["From"] = formataddr((from_name, organizer)) if from_name else organizer
    root["To"] = to_email
    root["Date"] = formatdate(usegmt=True)
    root["Message-ID"] = make_msgid(domain=organizer.rpartition("@")[2])

    alternative = MIMEMultipart("alternative")
    alternative.attach(_text_part(mail.render_plain_text(html), "plain"))
    alternative.attach(_text_part(html, "html"))

    inline_calendar = _text_part(ics, "calendar")
    inline_calendar.set_param("method", method)
    inline_calendar.set_param("component", "VEVENT")
    alternative.attach(inline_calendar)

    inline_images = []
    if logo := _image_bytes("public", "calendar", "images", "logo.png"):
        inline_images.append(("eventlogo", logo))
    if "cid:meetlogo" in html and (meet_logo := _image_bytes("public", "meet", "images", "meet.png")):
        inline_images.append(("meetlogo", meet_logo))

    if inline_images:
        related = MIMEMultipart("related")
        related.attach(alternative)
        for cid, data in inline_images:
            image = MIMEImage(data, _subtype="png")
            image.add_header("Content-ID", f"<{cid}>")
            image.add_header("Content-Disposition", "inline", filename=f"{cid}.png")
            related.attach(image)
        root.attach(related)
    else:
        root.attach(alternative)

    attachment = _text_part(ics, "calendar")
    attachment.set_param("method", method)
    attachment.add_header("Content-Disposition", "attachment", filename="invite.ics")
    root.attach(attachment)

    return root.as_string(policy=root.policy.clone(linesep="\r\n"))


def _text_part(text: str, subtype: str) -> MIMEPart:
    """Returns a UTF-8 text part: 7bit for ASCII text that is safe to relay as-is, else quoted-printable.

    `MIMEText(text, subtype, "utf-8")` encodes in base64, or in quoted-printable after Frappe changes
    the global utf-8 charset. Spam filters score base64 text (Rspamd MIME_BASE64_TEXT_BOGUS).
    Quoted-printable encodes trailing whitespace, which some relays strip and so break DKIM.
    """

    is_7bit = text.isascii() and all(
        len(line) <= SMTP_MAX_LINE_LENGTH and line == line.rstrip(" \t") for line in text.splitlines()
    )
    part = MIMEPart()
    part.set_content(text, subtype=subtype, charset="utf-8", cte="7bit" if is_7bit else "quoted-printable")
    return part


_IMAGE_CACHE: dict[str, bytes] = {}


def _image_bytes(*path_parts: str) -> bytes | None:
    """Returns an app public image's bytes for inline embedding, cached per process."""

    key = "/".join(path_parts)
    if key not in _IMAGE_CACHE:
        try:
            with open(frappe.get_app_path("suite", *path_parts), "rb") as f:
                _IMAGE_CACHE[key] = f.read()
        except OSError:
            log_error("Calendar", title=_("Event invite image not found: {0}").format(key))
            _IMAGE_CACHE[key] = b""

    return _IMAGE_CACHE[key] or None


def mail_attendees(event: dict, organizer: str) -> dict[str, dict]:
    """Returns {email: {uid, name, to}} for every participant the organizer mails.

    A participant with scheduling turned off is skipped: that is a mailing list kept on the event
    for display, whose members are invited one by one. `to` is what the To header shows, the list
    a member came through when there is one, so the mail reads like any other mail to the list.
    """

    participants = event.get("participants") or {}
    attendees = {}
    for uid, participant in participants.items():
        if participant.get("scheduleAgent") == "none":
            continue

        email = _address(participant)
        if email and email != organizer:
            attendees[email] = {
                "uid": uid,
                "name": participant.get("name") or email,
                "to": _to_header(participants, participant) or email,
            }

    return attendees


def _to_header(participants: dict, participant: dict) -> str | None:
    """Returns the formatted address of the first group a participant was invited through."""

    for group_id in participant.get("memberOf") or {}:
        group = participants.get(group_id) or {}
        if address := _address(group):
            name = (group.get("name") or "").strip()
            return formataddr((name, address)) if name and name.lower() != address else address

    return None


def _address(participant: dict) -> str:
    """Returns a participant's bare email address, lowercased."""

    address = (participant.get("calendarAddress") or participant.get("email") or "").lower()
    return address.replace("mailto:", "")


def _format_when(event: dict) -> str:
    """Formats the event date and time slot in its own time zone."""

    start = parse_local_datetime(event.get("start"), event.get("timeZone"))
    if not start:
        return ""

    if event.get("showWithoutTime"):
        return start.strftime("%A, %d %b %Y")

    date_format = "%A, %d %b %Y"
    time_format = "%I:%M %p"
    formatted_start = start.strftime(f"{date_format}, {time_format}")
    duration = parse_duration(event.get("duration"), start)
    if not duration or duration.total_seconds() <= 0:
        return formatted_start

    end = start + duration
    end_format = time_format if start.date() == end.date() else f"{date_format}, {time_format}"
    return _("{0} to {1}").format(formatted_start, end.strftime(end_format))


def _display_name(event: dict, email: str) -> str:
    """Returns the participant display name for an email, if the event lists one."""

    for participant in (event.get("participants") or {}).values():
        if _address(participant) == email and participant.get("name"):
            return participant["name"]

    return ""


def _organizer_name(account: str, event: dict, organizer: str) -> str | None:
    """Returns the organizer's display name, preferring the matching participant identity's name.

    Falls back to a participant name, then None — never the bare email, so the From header
    doesn't render as "alice@x.com <alice@x.com>".
    """

    try:
        for identity in get_participant_identities(account):
            if identity["email"] == organizer:
                name = (identity.get("_name") or "").strip()
                return name if name and name.lower() != organizer else None
    except Exception:
        pass

    name = _display_name(event, organizer).strip()
    return name if name and name.lower() != organizer else None


def _rsvp_expiry(event: dict) -> int:
    """Returns the RSVP link expiry as a unix timestamp.

    Normally the event start plus a grace period. Events with no usable start (e.g. malformed or
    drafts) fall back to a fixed window from now, so every link expires — a token that never
    expires is a standing replay of participation-status changes on the organizer's calendar.
    """

    start = parse_local_datetime(event.get("start"), event.get("timeZone") or get_system_timezone())
    if start and start.tzinfo is None:
        start = start.replace(tzinfo=ZoneInfo(get_system_timezone()))

    expiry = (
        add_to_date(start, days=RSVP_GRACE_DAYS)
        if start
        else add_to_date(get_utc_now(), days=RSVP_FALLBACK_DAYS)
    )

    return int(get_datetime(expiry).timestamp())
