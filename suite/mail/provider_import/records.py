"""What an import records: the doctypes it is kept in, where it stands and what became of it."""

from typing import Literal, TypedDict, get_args

DOCTYPE = "Provider Import"
RESULT_DOCTYPE = "Provider Import Result"

Status = Literal["Queued", "In Progress", "Completed", "Failed", "Cancelled"]
Stage = Literal["Reading", "Copying"]
Failure = Literal[
    "Provider Refused",
    "Address Refused",
    "Unreachable",
    "File Refused",
    "Incomplete",
    "Timed Out",
    "No Room",
    "Unexpected",
]
Item = Literal[
    "Mailboxes", "Emails", "Calendars", "Calendar events", "Address books", "Contact cards", "Sieve scripts"
]
ITEMS: tuple[Item, ...] = get_args(Item)
ACTIVE: tuple[Status, ...] = ("Queued", "In Progress")
NOT_RETRIED: tuple[Failure, ...] = ("Provider Refused", "Address Refused", "File Refused")
NOT_RESUMED: tuple[Failure, ...] = ("Address Refused",)


class Result(TypedDict):
    """What became of the items of one kind: copied, already in the account, or left behind."""

    type: Item
    copied: int
    skipped: int
    failed: int
