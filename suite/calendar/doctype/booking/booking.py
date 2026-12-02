# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt

from frappe.model.document import Document


class Booking(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        answers: DF.JSON | None
        booker_email: DF.Data
        booker_name: DF.Data
        booker_phone: DF.Data | None
        booking_page: DF.Link
        calendar: DF.Data | None
        cancel_reason: DF.SmallText | None
        end: DF.Datetime
        event_id: DF.Data | None
        host: DF.Link
        meet_room: DF.Link | None
        start: DF.Datetime
        status: DF.Literal["Booked", "Cancelled"]
        time_zone: DF.Data | None
    # end: auto-generated types

    """A time someone booked on a Booking Page (specs/calendar/003-booking-pages.md, "A booking").

    Made and changed only through `suite.calendar.booking`, never in Desk. The event it made on
    the host's calendar is the truth for the time: `start` and `end` follow it when it moves.
    """
