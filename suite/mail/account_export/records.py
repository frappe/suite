"""What an export records: the doctype it is kept in, what it takes and where it stands."""

from typing import Literal, get_args

DOCTYPE = "Account Export"

Status = Literal["Queued", "In Progress", "Completed", "Failed", "Cancelled"]
Stage = Literal["Reading", "Packing"]
Failure = Literal["Timed Out", "No Room", "Unexpected"]
Content = Literal["Mail", "Calendars", "Contacts", "Filters"]
MailFormat = Literal["Maildir", "mbox"]

CONTENTS: tuple[Content, ...] = get_args(Content)
MAIL_FORMATS: tuple[MailFormat, ...] = get_args(MailFormat)
ACTIVE: tuple[Status, ...] = ("Queued", "In Progress")
FIELDS: dict[Content, str] = {
    "Mail": "include_mail",
    "Calendars": "include_calendars",
    "Contacts": "include_contacts",
    "Filters": "include_filters",
}
OBJECTS: dict[Content, str] = {
    "Mail": "mailbox,email",
    "Calendars": "calendar,calendarevent",
    "Contacts": "addressbook,contactcard",
    "Filters": "sievescript",
}
