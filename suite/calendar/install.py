from suite.suite_core.doctype.rate_limit.rate_limit import create_rate_limit

BOOKING_PAGE_RATE_LIMITS = [
    {"method_path": "suite.calendar.http.routes.booking_page_get", "limit": 30, "seconds": 60},
    {"method_path": "suite.calendar.http.routes.booking_page_slots", "limit": 30, "seconds": 60},
    {"method_path": "suite.calendar.http.routes.booking_page_code", "limit": 10, "seconds": 3600},
    {"method_path": "suite.calendar.http.routes.booking_page_book", "limit": 10, "seconds": 3600},
    {"method_path": "suite.calendar.http.routes.booking_get", "limit": 60, "seconds": 60},
    {"method_path": "suite.calendar.http.routes.booking_slots", "limit": 30, "seconds": 60},
    {"method_path": "suite.calendar.http.routes.booking_move", "limit": 10, "seconds": 3600},
    {"method_path": "suite.calendar.http.routes.booking_cancel", "limit": 10, "seconds": 3600},
]

PARTICIPANT_AVAILABILITY_RATE_LIMIT = {
    "method_path": "suite.calendar.api.get_participant_availability",
    "limit": 30,
    "seconds": 60,
    "ip_based": False,
}


def after_install() -> None:
    add_rate_limits()


def add_rate_limits() -> None:
    """Add rate limits.

    Every limit here is per client IP and is an abuse backstop, not a quota: the numbers are
    sized so normal use never reaches them. Unlike the mail APIs, these endpoints are all
    interactive and everyone in an office can share one address, so they use per-minute
    windows - a runaway script trips them in seconds, while a floor of people working a
    calendar never gets close. Event creation carries an hourly ceiling on top, since that is
    the endpoint that fans invitation mail out to arbitrary addresses.

    The invitee availability lookup is counted per signed-in user instead: it is the one that
    tells a caller about other people, so a whole office behind one address must not share it,
    and one person must not be able to map everyone's busy time.
    """

    rate_limits = [
        {"method_path": "suite.calendar.api.invites.get_invite_details", "limit": 120, "seconds": 60},
        {"method_path": "suite.calendar.api.invites.add_invite_to_calendar", "limit": 60, "seconds": 60},
        {"method_path": "suite.calendar.api.invites.rsvp_to_invite", "limit": 60, "seconds": 60},
        {"method_path": "suite.calendar.api.rsvp_calendar_event", "limit": 60, "seconds": 60},
        {"method_path": "suite.calendar.api.edit_calendar_event", "limit": 120, "seconds": 60},
        {
            "method_path": "suite.calendar.doctype.calendar_event.calendar_event.add_calendar_event",
            "limit": 60,
            "seconds": 60,
        },
        {
            "method_path": "suite.calendar.doctype.calendar_event.calendar_event.add_calendar_event",
            "limit": 600,
            "seconds": 60 * 60,
        },
        {
            "method_path": "suite.calendar.doctype.calendar_event.calendar_event.update_calendar_event",
            "limit": 120,
            "seconds": 60,
        },
        {
            "method_path": "suite.calendar.doctype.calendar_event.calendar_event.update_calendar_event_instance",
            "limit": 120,
            "seconds": 60,
        },
        {
            "method_path": "suite.calendar.doctype.calendar_event.calendar_event.delete_calendar_events",
            "limit": 60,
            "seconds": 60,
        },
        {
            "method_path": "suite.calendar.doctype.calendar_event.calendar_event.delete_calendar_event_instance",
            "limit": 60,
            "seconds": 60,
        },
        {"method_path": "suite.calendar.doctype.calendar.calendar.add_calendar", "limit": 20, "seconds": 60},
        {
            "method_path": "suite.calendar.doctype.calendar.calendar.update_calendar",
            "limit": 60,
            "seconds": 60,
        },
        {
            "method_path": "suite.calendar.doctype.calendar.calendar.delete_calendars",
            "limit": 20,
            "seconds": 60,
        },
        *BOOKING_PAGE_RATE_LIMITS,
        PARTICIPANT_AVAILABILITY_RATE_LIMIT,
    ]

    for rl in rate_limits:
        create_rate_limit(**rl)
