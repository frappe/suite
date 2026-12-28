"""Packs Vandelay's archive of an account into one zip of files that other programs open: Maildir
or mbox for mail, iCalendar for calendars, vCard for contacts and Sieve for filters.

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
from typing import NamedTuple

from suite.mail.account_export.records import MailFormat
from suite.mail.account_export.vcard import card_to_vcard

WATCH_EVERY = 200
MAILDIR_FLAGS = {"$draft": "D", "$flagged": "F", "$answered": "R", "$seen": "S", "$deleted": "T"}
MBOX_FLAGS = {"$answered": "A", "$flagged": "F", "$draft": "D", "$deleted": "T"}
UNSAFE = re.compile(r"[\x00-\x1f\x7f/\\]")
QUOTED_FROM = re.compile(rb"^(>*From )", re.MULTILINE)
SUBDIRECTORIES = ("cur", "new", "tmp")

EMAILS = """
    SELECT e.id, e.received_at, e.mailbox_ids, e.keywords, b.data
    FROM emails e JOIN blobs b ON b.id = e.blob_id
    ORDER BY e.id
"""
FOLDER_EMAILS = """
    SELECT e.received_at, e.keywords, b.data
    FROM emails e JOIN blobs b ON b.id = e.blob_id
    WHERE EXISTS (SELECT 1 FROM json_each(e.mailbox_ids) WHERE value = ?)
    ORDER BY e.received_at, e.id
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


class Folder(NamedTuple):
    """A folder's names from the top down to its own, and its role."""

    path: list[str]
    role: str | None


@dataclass(frozen=True)
class Packed:
    """How many of each kind of item went into the zip."""

    messages: int
    events: int
    contacts: int
    filters: int


def pack(archive: str, destination: str, *, mail_format: MailFormat, watch: Callable[[int], None]) -> Packed:
    """Writes what ``archive`` holds into a new zip at ``destination``.

    ``watch`` hears how many messages are packed so far, every few hundred, and may raise to stop.
    A message in several folders is packed into each of them, and counted once for each.
    """

    connection = sqlite3.connect(f"file:{archive}?mode=ro", uri=True)
    with (
        contextlib.closing(connection),
        zipfile.ZipFile(destination, "w", zipfile.ZIP_DEFLATED) as package,
    ):
        write_mail = write_maildir if mail_format == "Maildir" else write_mbox
        return Packed(
            messages=write_mail(connection, package, watch),
            events=write_calendars(connection, package),
            contacts=write_contacts(connection, package),
            filters=write_filters(connection, package),
        )


def write_maildir(
    connection: sqlite3.Connection, package: zipfile.ZipFile, watch: Callable[[int], None]
) -> int:
    """Writes the mail as one Maildir++ tree under ``Mail/``: the Inbox is the tree's root and each
    other folder a ``.Parent.Child`` folder beside it, every message under ``cur`` with its flags."""

    folders = {
        folder: get_maildir_folder(*found) for folder, found in get_folders(connection, "mailboxes").items()
    }
    for directory in sorted(set(folders.values())):
        for subdirectory in SUBDIRECTORIES:
            package.mkdir(f"{directory}{subdirectory}")
    written = 0
    for email, received_at, folder_ids, keywords, message in connection.execute(EMAILS):
        flags = "".join(sorted({MAILDIR_FLAGS[k] for k in json.loads(keywords) if k in MAILDIR_FLAGS}))
        stamp = int(parse_time(received_at).timestamp())
        for folder in json.loads(folder_ids):
            if folder in folders:
                package.writestr(f"{folders[folder]}cur/{stamp}.{email}.suite:2,{flags}", message)
                written += 1
                if written % WATCH_EVERY == 0:
                    watch(written)
    return written


def get_maildir_folder(path: list[str], role: str | None) -> str:
    if role == "inbox" and len(path) == 1:
        return "Mail/"
    return "Mail/." + ".".join(clean(name).replace(".", "_") for name in path) + "/"


def write_mbox(connection: sqlite3.Connection, package: zipfile.ZipFile, watch: Callable[[int], None]) -> int:
    """Writes each folder as one mboxrd file under ``Mail/``, a subfolder's beside a directory named
    as its parent. Each message keeps whether it was read, answered, flagged or a draft in the
    ``Status`` and ``X-Status`` headers mail programs read from an mbox."""

    written = 0
    taken: set[str] = set()
    for folder, found in get_folders(connection, "mailboxes").items():
        name = take_name(taken, "Mail/" + "/".join(clean(part) for part in found.path), ".mbox")
        with package.open(name, "w", force_zip64=True) as mbox:
            for received_at, keywords, message in connection.execute(FOLDER_EMAILS, (folder,)):
                mbox.write(to_mbox_entry(message, parse_time(received_at), set(json.loads(keywords))))
                written += 1
                if written % WATCH_EVERY == 0:
                    watch(written)
    return written


def to_mbox_entry(message: bytes, received_at: datetime, keywords: set[str]) -> bytes:
    status = "RO" if "$seen" in keywords else "O"
    extra = "".join(sorted(MBOX_FLAGS[k] for k in keywords if k in MBOX_FLAGS))
    headers = f"Status: {status}\n" + (f"X-Status: {extra}\n" if extra else "")
    body = QUOTED_FROM.sub(rb">\1", message.replace(b"\r\n", b"\n"))
    if not body.endswith(b"\n"):
        body += b"\n"
    return f"From MAILER-DAEMON {received_at.astimezone(UTC).ctime()}\n{headers}".encode() + body + b"\n"


def write_calendars(connection: sqlite3.Connection, package: zipfile.ZipFile) -> int:
    """Writes each calendar as one iCalendar file under ``Calendars/``."""

    from suite import calendar

    written = 0
    taken: set[str] = set()
    for calendar_id, found in get_folders(connection, "calendars").items():
        events = [json.loads(event) for (event,) in connection.execute(CALENDAR_EVENTS, (calendar_id,))]
        written += len(events)
        name = take_name(taken, f"Calendars/{clean(found.path[-1])}", ".ics")
        package.writestr(name, calendar.to_icalendar(events))
    return written


def write_contacts(connection: sqlite3.Connection, package: zipfile.ZipFile) -> int:
    """Writes each address book as one vCard file under ``Contacts/``."""

    written = 0
    taken: set[str] = set()
    for book, found in get_folders(connection, "address_books").items():
        cards = [
            card_to_vcard({**json.loads(card), "uid": uid})
            for uid, card in connection.execute(ADDRESS_BOOK_CARDS, (book,))
        ]
        written += len(cards)
        text = "".join(f"{card}\r\n" for card in cards)
        package.writestr(take_name(taken, f"Contacts/{clean(found.path[-1])}", ".vcf"), text)
    return written


def write_filters(connection: sqlite3.Connection, package: zipfile.ZipFile) -> int:
    """Writes each filter script as one Sieve file under ``Filters/``."""

    taken: set[str] = set()
    for name, script in connection.execute(FILTERS):
        package.writestr(take_name(taken, f"Filters/{clean(name or 'filter')}", ".sieve"), script)
    return len(taken)


def get_folders(connection: sqlite3.Connection, table: str) -> dict[int, Folder]:
    """Each folder of ``table`` by its id. Only ``mailboxes`` nest, and only they have roles."""

    columns = "id, name, parent_id, role" if table == "mailboxes" else "id, name, NULL, NULL"
    rows = {row[0]: row[1:] for row in connection.execute(f"SELECT {columns} FROM {table} ORDER BY id")}
    return {folder: Folder(list(walk_up(rows, folder))[::-1], rows[folder][2]) for folder in rows}


def walk_up(rows: dict[int, tuple], folder: int | None) -> Iterator[str]:
    seen: set[int] = set()
    while folder in rows and folder not in seen:
        seen.add(folder)
        name, folder, _role = rows[folder]
        yield name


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
