"""An .xlsx file built from a sheet's readable copy, for a sheet whose saved state can't be read any more.

The readable copy (`Sheet.html`) keeps one table per tab with every typed input, so the file holds what was typed:
a formula stays a formula and nothing carries a look.
"""

import io
import re

import openpyxl
from bs4 import BeautifulSoup
from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.utils import column_index_from_string

NUMBER = re.compile(r"-?(0|[1-9]\d*)(\.\d+)?")
TITLE_FORBIDDEN = re.compile(r"[\[\]:*?/\\]")
TITLE_MAX = 31


class NothingToExport(Exception):
    """The sheet has no readable copy to build a file from."""


class TooLarge(Exception):
    """The readable copy holds more cells than a file is built from here."""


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

    book = openpyxl.Workbook()
    book.remove(book.active)
    taken: set[str] = set()
    for table in BeautifulSoup(html, "lxml").find_all("table"):
        caption = table.find("caption")
        sheet = book.create_sheet(tab_title(caption.get_text() if caption else "", taken))
        columns: list[int] = []
        for tr in table.find_all("tr"):
            heads = tr.find_all("th")
            if not heads:
                continue

            if not heads[0].get_text():
                columns = [column_index_from_string(head.get_text()) for head in heads[1:]]
                continue

            row, place = int(heads[0].get_text()), 0
            for td in tr.find_all("td"):
                if place < len(columns) and td.get_text() != "":
                    sheet.cell(row=row, column=columns[place], value=typed_value(td.get_text()))
                place += int(td.get("colspan", 1))

    if not book.worksheets:
        raise NothingToExport

    out = io.BytesIO()
    book.save(out)
    return out.getvalue()
