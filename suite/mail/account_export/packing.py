"""Packs Vandelay's archive of an account into one zip laid out as a Google Takeout, which Suite and
other mail services import: mail as one mbox whose messages name their folders as Gmail labels,
iCalendar for calendars and vCard for contacts, with filters beside them as Sieve scripts.

The zip is written entry by entry from the archive, so no message is held in memory longer than it
takes to write it, and nothing is unpacked on the disk beside the zip.
"""

import contextlib
import json
import re
import sqlite3
import zipfile
from collections.abc import Callable, Iterator
from dataclasses import dataclass
from datetime import UTC, datetime

from suite.mail.account_export.vcard import card_to_vcard

WATCH_EVERY = 200
MAIL = "Takeout/Mail/All mail Including Spam and Trash.mbox"
ROLE_LABELS = {
    "inbox": "Inbox",
    "sent": "Sent",
    "drafts": "Drafts",
    "junk": "Spam",
    "trash": "Trash",
    "archive": "Archived",
}
KEYWORD_LABELS = {"$flagged": "Starred", "$important": "Important"}
RESERVED_LABELS = {
    "opened",
    "unread",
    "starred",
    "important",
    "archive",
    *map(str.casefold, ROLE_LABELS.values()),
}
CATEGORY = "category "
UNSAFE = re.compile(r"[\x00-\x1f\x7f/\\]")
UNSAFE_IN_LABEL = re.compile(r"[\x00-\x1f\x7f,/\\\"]")
QUOTED_FROM = re.compile(rb"^(>*From )", re.MULTILINE)

EMAILS = """
    SELECT e.received_at, e.mailbox_ids, e.keywords, b.data
    FROM emails e JOIN blobs b ON b.id = e.blob_id
    ORDER BY e.id
"""
CALENDAR_EVENTS = """
    SELECT data FROM calendar_events
    WHERE data_type = 'Event' AND EXISTS (SELECT 1 FROM json_each(calendar_ids) WHERE value = ?)
    ORDER BY id
"""
ADDRESS_BOOK_CARDS = """
    SELECT uid, data FROM contact_cards
    WHERE EXISTS (SELECT 1 FROM json_each(address_book_ids) WHERE value = ?)
    ORDER BY id
"""
FILTERS = "SELECT s.name, b.data FROM sieve_scripts s JOIN blobs b ON b.id = s.blob_id ORDER BY s.id"


@dataclass(frozen=True)
class Packed:
    """How many of each kind of item went into the zip."""

    messages: int
    events: int
    contacts: int
    filters: int


def pack(archive: str, destination: str, *, watch: Callable[[int], None]) -> Packed:
    """Writes what ``archive`` holds into a new zip at ``destination``.

    ``watch`` hears how many messages are packed so far, every few hundred, and may raise to stop.
    """

    connection = sqlite3.connect(f"file:{archive}?mode=ro", uri=True)
    with (
        contextlib.closing(connection),
        zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as package,
    ):
        return Packed(
            messages=write_mail(connection, package, watch),
            events=write_calendars(connection, package),
            contacts=write_contacts(connection, package),
            filters=write_filters(connection, package),
        )


def write_mail(connection: sqlite3.Connection, package: zipfile.ZipFile, watch: Callable[[int], None]) -> int:
    """Writes every message once into one mboxrd file, as a Google Takeout does: the
    ``X-Gmail-Labels`` header it gains names its folders, and whether it was read, starred or
    important. A subfolder is named with its parents, ``Parent/Child``."""

    labels = get_labels(connection)
    if not labels:
        return 0
    written = 0
    with package.open(MAIL, "w", force_zip64=True) as mbox:
        for received_at, folder_ids, keywords, message in connection.execute(EMAILS):
            folders = [labels[folder] for folder in json.loads(folder_ids) if folder in labels]
            if not folders:
                continue
            mbox.write(to_mbox_entry(message, parse_time(received_at), folders, set(json.loads(keywords))))
            written += 1
            if written % WATCH_EVERY == 0:
                watch(written)
    return written


def get_labels(connection: sqlite3.Connection) -> dict[int, str]:
    """Each folder's Gmail label by its id. A folder with a role is named as Gmail names that role,
    so the import that reads the label finds the role again."""

    rows = {
        folder: (name, parent, role)
        for folder, name, parent, role in connection.execute(
            "SELECT id, name, parent_id, role FROM mailboxes ORDER BY id"
        )
    }
    return {
        folder: "/".join(
            reversed(
                [ROLE_LABELS.get(role or "") or to_label_part(name) for name, role in walk_up(rows, folder)]
            )
        )
        for folder in rows
    }


def walk_up(rows: dict[int, tuple], folder: int | None) -> Iterator[tuple[str, str | None]]:
    seen: set[int] = set()
    while folder in rows and folder not in seen:
        seen.add(folder)
        name, parent, role = rows[folder]
        yield name, role
        folder = parent


def to_label_part(name: str) -> str:
    """``name`` as one level of a label: no comma, quote or slash, which would split it, and no
    name Gmail gives a role or a flag, which would be read as that, or an inbox category, which
    would be passed by."""

    part = UNSAFE_IN_LABEL.sub("_", name).strip() or "_"
    folded = part.casefold()
    return f"{part}_" if folded in RESERVED_LABELS or folded.startswith(CATEGORY) else part


def to_mbox_entry(message: bytes, received_at: datetime, folders: list[str], keywords: set[str]) -> bytes:
    flags = ["Opened" if "$seen" in keywords else "Unread"]
    flags += [label for keyword, label in KEYWORD_LABELS.items() if keyword in keywords]
    header = f"X-Gmail-Labels: {','.join([*folders, *flags])}\n"
    body = QUOTED_FROM.sub(rb">\1", message.replace(b"\r\n", b"\n"))
    if not body.endswith(b"\n"):
        body += b"\n"
    return f"From MAILER-DAEMON {received_at.astimezone(UTC).ctime()}\n{header}".encode() + body + b"\n"


def write_calendars(connection: sqlite3.Connection, package: zipfile.ZipFile) -> int:
    """Writes each calendar as one iCalendar file under ``Takeout/Calendar/``, named inside too."""

    from suite import calendar

    written = 0
    taken: set[str] = set()
    for calendar_id, name in get_names(connection, "calendars").items():
        events = [json.loads(event) for (event,) in connection.execute(CALENDAR_EVENTS, (calendar_id,))]
        written += len(events)
        path = take_name(taken, f"Takeout/Calendar/{clean(name)}", ".ics")
        package.writestr(path, calendar.to_icalendar(events, name=name))
    return written


def write_contacts(connection: sqlite3.Connection, package: zipfile.ZipFile) -> int:
    """Writes each address book as one vCard file in a folder of its name under
    ``Takeout/Contacts/``."""

    written = 0
    taken: set[str] = set()
    for book, name in get_names(connection, "address_books").items():
        cards = [
            card_to_vcard({**json.loads(card), "uid": uid})
            for uid, card in connection.execute(ADDRESS_BOOK_CARDS, (book,))
        ]
        written += len(cards)
        text = "".join(f"{card}\r\n" for card in cards)
        folder = take_name(taken, f"Takeout/Contacts/{clean(name)}", "")
        package.writestr(f"{folder}/{folder.rsplit('/', 1)[1]}.vcf", text)
    return written


def write_filters(connection: sqlite3.Connection, package: zipfile.ZipFile) -> int:
    """Writes each filter script as one Sieve file under ``Takeout/Filters/``, which a Google
    Takeout does not have: Suite's import reads it and others pass it by."""

    taken: set[str] = set()
    for name, script in connection.execute(FILTERS):
        package.writestr(take_name(taken, f"Takeout/Filters/{clean(name or 'filter')}", ".sieve"), script)
    return len(taken)


def get_names(connection: sqlite3.Connection, table: str) -> dict[int, str]:
    return dict(connection.execute(f"SELECT id, name FROM {table} ORDER BY id"))


def parse_time(value: str) -> datetime:
    return datetime.fromisoformat(value.replace("Z", "+00:00"))


def clean(name: str) -> str:
    """``name`` as one safe part of a path: no separators or control characters, and no leading
    dots, so no part reads as ``..`` or a hidden file."""

    return UNSAFE.sub("_", name).strip().lstrip(".") or "_"


def take_name(taken: set[str], stem: str, extension: str) -> str:
    """``stem`` with ``extension``, numbered when that name is already in the zip."""

    name, number = f"{stem}{extension}", 1
    while name.casefold() in taken:
        number += 1
        name = f"{stem} ({number}){extension}"
    taken.add(name.casefold())
    return name
