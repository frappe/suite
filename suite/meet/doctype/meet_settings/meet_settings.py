# Copyright (c) 2025, Frappe and contributors
# For license information, please see license.txt

from frappe.model.document import Document

from suite.meet import flock


class MeetSettings(Document):
    # begin: auto-generated types
    # This code is auto-generated. Do not modify anything in this block.

    from typing import TYPE_CHECKING

    if TYPE_CHECKING:
        from frappe.types import DF

        from suite.meet.doctype.meet_flock_room.meet_flock_room import MeetFlockRoom

        allow_guest: DF.Check
        codec_strategy: DF.Literal["svc", "simulcast"]
        enable_recording: DF.Check
        flock_connection_source: DF.Data | None
        flock_project: DF.Data | None
        flock_rooms: DF.TableMultiSelect[MeetFlockRoom]
        flock_secret: DF.Password | None
        flock_url: DF.Data | None
        flock_webhook_secret: DF.Password | None
    # end: auto-generated types

    def validate(self) -> None:
        flock.keep_connection(self)
