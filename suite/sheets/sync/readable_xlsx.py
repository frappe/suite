"""An .xlsx file built from a sheet's readable copy, for a sheet whose saved state can't be read any more.

The readable copy (`Sheet.html`) keeps one table per tab with every typed input, so the file holds what was typed:
a formula stays a formula and nothing carries a look.
"""

import io
import re
from dataclasses import dataclass, field
from html.parser import HTMLParser
from typing import override

import openpyxl
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.utils import column_index_from_string
from openpyxl.worksheet.worksheet import Worksheet

NUMBER = re.compile(r"-?(0|[1-9]\d*)(\.\d+)?")
TITLE_FORBIDDEN = re.compile(r"[\[\]:*?/\\]")
TITLE_MAX = 31


class NothingToExport(Exception):
    """The sheet has no readable copy to build a file from."""


class TooLarge(Exception):
    """The readable copy holds more cells than a file is built from here."""


@dataclass
class Tab:
    name: str = ""
    columns: list[int] = field(default_factory=list)
    cells: list[tuple[int, int, str]] = field(default_factory=list)


@dataclass
class Row:
    heads: list[str] = field(default_factory=list)
    cells: list[tuple[int, str]] = field(default_factory=list)


class TablesParser(HTMLParser):
    """Reads each table of a readable copy: its caption, its header row of column letters and its numbered rows."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.tabs: list[Tab] = []
        self.row: Row | None = None
        self.tag = ""
        self.span = 1
        self.text = ""

    @override
    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag == "table":
            self.tabs.append(Tab())
        elif tag == "tr":
            self.row = Row()
        elif tag in ("caption", "th", "td"):
            self.tag, self.text = tag, ""
            self.span = int(next((value or "1" for key, value in attrs if key == "colspan"), "1"))

    @override
    def handle_data(self, data: str) -> None:
        if self.tag:
            self.text += data

    @override
    def handle_endtag(self, tag: str) -> None:
        if tag != self.tag or not self.tabs:
            if tag == "tr":
                self.end_row()
            return

        if tag == "caption":
            self.tabs[-1].name = self.text
        elif self.row is not None and tag == "th":
            self.row.heads.append(self.text)
        elif self.row is not None:
            self.row.cells.append((self.span, self.text))
        self.tag = ""

    def end_row(self) -> None:
        row, self.row = self.row, None
        if row is None or not row.heads or not self.tabs:
            return

        tab = self.tabs[-1]
        if not row.heads[0]:
            tab.columns = [column_index_from_string(head) for head in row.heads[1:]]
            return

        place, number = 0, int(row.heads[0])
        for span, text in row.cells:
            if place < len(tab.columns) and text != "":
                tab.cells.append((number, tab.columns[place], text))
            place += span


def tab_title(name: str, taken: set[str]) -> str:
    """Answer `name` as an Excel tab name that no name in `taken` (compared in lower case) already uses."""
    base = TITLE_FORBIDDEN.sub(" ", name).strip().strip("'").strip()[:TITLE_MAX] or "Sheet"
    title, count = base, 1
    while title.lower() in taken:
        count += 1
        suffix = f" ({count})"
        title = base[: TITLE_MAX - len(suffix)] + suffix
    taken.add(title.lower())
    return title


def typed_value(text: str) -> str | int | float:
    """Answer what a typed input is in a file: a number where it reads as one, else the text itself."""
    text = ILLEGAL_CHARACTERS_RE.sub("", text)
    if not NUMBER.fullmatch(text):
        return text

    return float(text) if "." in text else int(text)


def xlsx(html: str | None, max_cells: int) -> bytes:
    """Answer the .xlsx file of a readable copy: one tab per table, each cell as it was typed; raise
    `NothingToExport` when there is no copy, `TooLarge` when it holds more than `max_cells` cells."""
    if not html or "<table" not in html:
        raise NothingToExport

    if html.count("<td") > max_cells:
        raise TooLarge

    parser = TablesParser()
    parser.feed(html)
    parser.close()
    if not parser.tabs:
        raise NothingToExport

    book = openpyxl.Workbook()
    book.remove(book.worksheets[0])
    taken: set[str] = set()
    for tab in parser.tabs:
        sheet: Worksheet = book.create_sheet(tab_title(tab.name, taken))
        for row, column, text in tab.cells:
            sheet.cell(row=row, column=column, value=typed_value(text))

    out = io.BytesIO()
    book.save(out)
    return out.getvalue()
