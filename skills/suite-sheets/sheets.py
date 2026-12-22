#!/usr/bin/env python3
"""Edit a Frappe Suite Sheets spreadsheet with code that looks like openpyxl.

    import sys

    sys.path.insert(0, "<the suite-sheets skill folder>")
    from sheets import Font, PatternFill, load_workbook

    wb = load_workbook("https://suite.example.com/d/<node>")
    ws = wb["Sales"]
    ws["A1"].font = Font(bold=True)
    ws.append(["West", 120])
    rev = wb.save()

The helper reads the spreadsheet once, when the code first needs it, and keeps the `rev` of that read.
`save()` sends every change since as one steps call with that `rev` as `base_rev`: all of it lands, or none.
`sheets-helper.md` in the skill lists what it covers. Something it does not cover raises `NotCovered`, which
names the step page to use instead.

It signs in from FRAPPE_SITE, FRAPPE_API_KEY and FRAPPE_API_SECRET, as frappectl does. Without them it runs
frappectl, with `profile=` as `-s <profile>`. It needs only the standard library.
"""

from __future__ import annotations

import datetime
import decimal
import json
import math
import os
import re
import shutil
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

__all__ = [
    "Alignment",
    "AreaChart",
    "BarChart",
    "Border",
    "CellIsRule",
    "Color",
    "ColorScaleRule",
    "DataBarRule",
    "DataValidation",
    "DifferentialStyle",
    "Font",
    "FormulaRule",
    "IconSetRule",
    "LineChart",
    "NotCovered",
    "PatternFill",
    "PieChart",
    "Reference",
    "Rule",
    "ScatterChart",
    "Series",
    "SheetsError",
    "Side",
    "column_index_from_string",
    "get_column_letter",
    "load_workbook",
]

ROUTES = "suite.sheets.http.routes."
MAX_STEPS = 100
MAX_SET_CELLS = 10_000
READ_INCLUDE = "formats,merges,objects,sizes"
RETRIES = (1, 2, 4, 8)
TIMEOUT = 120
GUIDE = "agent-guide.md#apply-steps"
PAGES = {
    "format": "steps-format.md",
    "rows": "steps-rows-columns.md",
    "tabs": "steps-tabs.md",
    "sort": "steps-sort-filter.md",
    "rules": "steps-rules-dropdowns.md",
    "charts": "steps-charts.md",
    "undo": "steps-undo.md",
    "model": "data-model.md#what-you-can-change-today",
    "comments": "the suite-drive skill's Comments section",
    "download": "download.md",
}


class SheetsError(Exception):
    """A call the spreadsheet refused, or one the helper cannot send. `kind` is the refusal's class."""

    def __init__(self, kind: str | None, message: str):
        super().__init__(f"{kind}: {message}" if kind else message)
        self.kind = kind
        self.message = message


class NotCovered(SheetsError, NotImplementedError):
    """An openpyxl name the helper does not turn into a step."""

    def __init__(self, what: str, page: str, hint: str = ""):
        where = PAGES.get(page, page)
        if page == "model" or page == "comments" or page == "download":
            rest = f"See {where}."
        else:
            rest = f"Send the step yourself with wb.add_step({{...}}), as {where} shows, then wb.save()."
        super().__init__("NotCovered", f"sheets.py does not cover {what}. {hint}{' ' if hint else ''}{rest}")


def get_column_letter(index: int) -> str:
    """Answer a column's letters from its number, 1 for A."""
    if not isinstance(index, int) or index < 1:
        raise ValueError(f"a column number starts at 1, not {index!r}")
    letters = ""
    while index:
        index, rest = divmod(index - 1, 26)
        letters = chr(65 + rest) + letters
    return letters


def column_index_from_string(letters: str) -> int:
    """Answer a column's number from its letters, 1 for A."""
    if not re.fullmatch(r"[A-Za-z]{1,3}", letters or ""):
        raise ValueError(f"{letters!r} is not a column")
    index = 0
    for letter in letters.upper():
        index = index * 26 + ord(letter) - 64
    return index


CELL = re.compile(r"\$?([A-Za-z]{1,3})\$?(\d+)")
COLS = re.compile(r"\$?([A-Za-z]{1,3}):\$?([A-Za-z]{1,3})")
ROWS = re.compile(r"\$?(\d+):\$?(\d+)")


def parse_cell(text: str) -> tuple[int, int]:
    match = CELL.fullmatch(text.strip())
    if not match or int(match.group(2)) < 1:
        raise ValueError(f"{text!r} is not a cell such as A1")
    return int(match.group(2)), column_index_from_string(match.group(1))


def parse_area(text: str) -> tuple[str, int, int, int, int]:
    """Answer ("cells", r1, c1, r2, c2), ("cols", 0, c1, 0, c2) or ("rows", r1, 0, r2, 0)."""
    text = text.strip()
    if COLS.fullmatch(text):
        first, last = sorted(column_index_from_string(part) for part in COLS.fullmatch(text).groups())
        return "cols", 0, first, 0, last
    if ROWS.fullmatch(text):
        first, last = sorted(int(part) for part in ROWS.fullmatch(text).groups())
        return "rows", first, 0, last, 0
    start, _, end = text.partition(":")
    r1, c1 = parse_cell(start)
    r2, c2 = parse_cell(end) if end else (r1, c1)
    return "cells", min(r1, r2), min(c1, c2), max(r1, r2), max(c1, c2)


def split_sheet(text: str) -> tuple[str | None, str]:
    """Split "Sheet!A1" or "'Q1 costs'!A1" into the sheet's name and the rest."""
    text = text.strip()
    if text.startswith("'"):
        end = text.find("'!", 1)
        while end != -1 and text[end - 1 : end + 1] == "''" and end > 1 and text[end - 2] != "'":
            end = text.find("'!", end + 1)
        if end > 0:
            return text[1:end].replace("''", "'"), text[end + 2 :]
    if "!" in text:
        name, _, rest = text.rpartition("!")
        return name, rest
    return None, text


def quoted(name: str) -> str:
    if re.fullmatch(r"[A-Za-z_][A-Za-z0-9_.]*", name) and not CELL.fullmatch(name):
        return name
    return "'" + name.replace("'", "''") + "'"


def area_text(r1: int, c1: int, r2: int, c2: int) -> str:
    start = f"{get_column_letter(c1)}{r1}"
    end = f"{get_column_letter(c2)}{r2}"
    return start if start == end else f"{start}:{end}"


def typed_value(value: object) -> object:
    """Answer a Python value as the steps call types it. None clears the cell, as in openpyxl."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return value
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        if math.isnan(value) or math.isinf(value):
            raise ValueError(f"{value!r} can't be typed into a cell")
        return int(value) if value.is_integer() and abs(value) < 2**53 else value
    if isinstance(value, decimal.Decimal):
        return typed_value(float(value))
    if isinstance(value, datetime.datetime):
        if value.time() == datetime.time(0):
            return value.date().isoformat()
        return value.strftime("%Y-%m-%d %H:%M:%S")
    if isinstance(value, datetime.date):
        return value.isoformat()
    if isinstance(value, datetime.time):
        return value.strftime("%H:%M:%S")
    if isinstance(value, str):
        return value
    raise TypeError(f"a cell takes text, a number, True, False, a date or None, not {type(value).__name__}")


NUMBER = re.compile(r"-?(?:\d+\.\d*|\.\d+|\d+)(?:[eE][-+]?\d+)?")


def read_value(text: object) -> object:
    """Answer a typed read's text as openpyxl gives a value: a number, True, False, text or None."""
    if not isinstance(text, str):
        return text
    if text == "":
        return None
    if text.startswith("'"):
        return text[1:]
    if text in ("TRUE", "FALSE"):
        return text == "TRUE"
    if NUMBER.fullmatch(text):
        number = float(text)
        return int(text) if re.fullmatch(r"-?\d+", text) else number
    return text


def hex_colour(colour: object) -> str:
    """Answer "#rrggbb" from "RRGGBB", "AARRGGBB", "#rrggbb" or a Color."""
    if isinstance(colour, Color):
        colour = colour.rgb
    text = str(colour or "").strip().lstrip("#")
    if re.fullmatch(r"[0-9A-Fa-f]{8}", text):
        text = text[2:]
    if not re.fullmatch(r"[0-9A-Fa-f]{6}", text):
        raise ValueError(f"{colour!r} is not a colour such as 'FF0000'")
    return "#" + text.lower()


class Color:
    """A colour, as openpyxl's `Color(rgb="FFFF0000")`."""

    def __init__(self, rgb: str | None = None, **ignored: object):
        if ignored.get("theme") is not None or ignored.get("indexed") is not None:
            raise NotCovered("theme and indexed colours", "format", "Give the colour as rgb='FF0000'.")
        self.rgb = None if rgb is None else "FF" + hex_colour(rgb)[1:].upper()

    def __eq__(self, other: object) -> bool:
        return isinstance(other, Color) and other.rgb == self.rgb

    def __hash__(self) -> int:
        return hash(self.rgb)

    def __repr__(self) -> str:
        return f"Color(rgb={self.rgb!r})"


def as_color(colour: object) -> Color | None:
    if colour is None or isinstance(colour, Color):
        return colour
    return Color(rgb=str(colour))


class Style:
    """A style that can't change once made, as in openpyxl. Make a new one, or `.copy(field=value)`."""

    fields: tuple[str, ...] = ()

    def __setattr__(self, name: str, value: object) -> None:
        if getattr(self, "_made", False):
            raise AttributeError(
                "Style objects are immutable and cannot be changed. Reassign the style with a copy"
            )
        object.__setattr__(self, name, value)

    def copy(self, **changes: object) -> Style:
        return type(self)(**{**{name: getattr(self, name) for name in self.fields}, **changes})

    def __eq__(self, other: object) -> bool:
        return type(other) is type(self) and all(getattr(self, f) == getattr(other, f) for f in self.fields)

    def __hash__(self) -> int:
        return hash(tuple(repr(getattr(self, f)) for f in self.fields))

    def __repr__(self) -> str:
        given = ", ".join(f"{f}={getattr(self, f)!r}" for f in self.fields if getattr(self, f) is not None)
        return f"{type(self).__name__}({given})"


def unsupported(kind: str, given: dict, page: str = "format", allowed: tuple[str, ...] = ()) -> None:
    for name, value in given.items():
        if name in allowed or value in (None, False, 0):
            continue
        raise NotCovered(f"{kind}({name}=...)", page)


class Font(Style):
    """A font. Only the fields you give change; `size` is in points, as in openpyxl."""

    fields = ("name", "size", "bold", "italic", "underline", "strike", "color")

    def __init__(
        self,
        name: str | None = None,
        size: float | None = None,
        bold: bool | None = None,
        italic: bool | None = None,
        underline: str | bool | None = None,
        strike: bool | None = None,
        color: object = None,
        **other: object,
    ):
        unsupported("Font", other, allowed=("family", "charset", "scheme"))
        self.name, self.size, self.bold, self.italic = name, size, bold, italic
        self.underline, self.strike, self.color = underline, strike, as_color(color)
        self._made = True

    @property
    def b(self) -> bool | None:
        return self.bold

    @property
    def i(self) -> bool | None:
        return self.italic

    @property
    def sz(self) -> float | None:
        return self.size

    def fields_set(self) -> dict:
        out: dict = {}
        for flag, field in (("bold", "bold"), ("italic", "italic"), ("strike", "strikethrough")):
            if getattr(self, flag) is not None:
                out[field] = bool(getattr(self, flag)) or None
        if self.underline is not None:
            out["underline"] = None if self.underline in (False, "none", "") else True
        if self.size is not None:
            out["fontSize"] = round(float(self.size) * 400 / 3) / 100
        if self.name is not None:
            out["fontFamily"] = self.name
        if self.color is not None and self.color.rgb is not None:
            out["color"] = hex_colour(self.color)
        return out

    @classmethod
    def read(cls, look: dict) -> Font:
        return cls(
            name=look.get("fontFamily"),
            size=round(look.get("fontSize", 13) * 3 / 4, 2),
            bold=bool(look.get("bold")),
            italic=bool(look.get("italic")),
            underline="single" if look.get("underline") else None,
            strike=bool(look.get("strikethrough")),
            color=look.get("color"),
        )


class PatternFill(Style):
    """A solid fill. `PatternFill(fill_type=None)` takes the fill away."""

    fields = ("fill_type", "fgColor", "bgColor")

    def __init__(
        self,
        patternType: str | None = None,
        fgColor: object = None,
        bgColor: object = None,
        fill_type: str | None = None,
        start_color: object = None,
        end_color: object = None,
        **other: object,
    ):
        unsupported("PatternFill", other)
        kind = fill_type or patternType
        fore = as_color(fgColor if fgColor is not None else start_color)
        back = as_color(bgColor if bgColor is not None else end_color)
        if kind not in (None, "solid", "none"):
            raise NotCovered(
                f"the {kind!r} fill pattern", "format", "Sheets fills cells in one colour: use 'solid'."
            )
        if kind is None and (fore or back):
            kind = "solid"
        self.fill_type, self.fgColor, self.bgColor = kind, fore, back
        self._made = True

    @property
    def patternType(self) -> str | None:
        return self.fill_type

    @property
    def start_color(self) -> Color | None:
        return self.fgColor

    @property
    def end_color(self) -> Color | None:
        return self.bgColor

    def colour(self) -> str | None:
        for colour in (self.fgColor, self.bgColor):
            if colour is not None and colour.rgb is not None:
                return hex_colour(colour)
        return None

    def fields_set(self) -> dict:
        colour = self.colour()
        if self.fill_type in (None, "none") or colour is None:
            return {"backgroundColor": None}
        return {"backgroundColor": colour}

    @classmethod
    def read(cls, look: dict) -> PatternFill:
        colour = look.get("backgroundColor")
        return cls(fill_type="solid", fgColor=colour) if colour else cls()


BORDER_STYLES = {
    "thin": "thin",
    "hair": "thin",
    "medium": "medium",
    "thick": "thick",
    "dashed": "dashed",
    "dotted": "dotted",
    "mediumDashed": "dashed",
    "dashDot": "dashed",
    "mediumDashDot": "dashed",
    "dashDotDot": "dashed",
    "mediumDashDotDot": "dashed",
    "slantDashDot": "dashed",
}


class Side(Style):
    """One side of a border. `Side(style=None)` takes that side away."""

    fields = ("style", "color")

    def __init__(self, style: str | None = None, color: object = None, border_style: str | None = None):
        style = style or border_style
        if style is not None and style not in BORDER_STYLES:
            raise NotCovered(
                f"the {style!r} border",
                "format",
                "A border is thin, medium, thick, dashed or dotted.",
            )
        self.style, self.color = style, as_color(color)
        self._made = True

    @property
    def border_style(self) -> str | None:
        return self.style

    def field(self) -> dict | None:
        if self.style is None:
            return None
        out = {"style": BORDER_STYLES[self.style]}
        if self.color is not None and self.color.rgb is not None:
            out["color"] = hex_colour(self.color)
        return out


class Border(Style):
    """A border. Only the sides you give change."""

    fields = ("left", "right", "top", "bottom")
    sides = (
        ("left", "borderLeft"),
        ("right", "borderRight"),
        ("top", "borderTop"),
        ("bottom", "borderBottom"),
    )

    def __init__(
        self,
        left: Side | None = None,
        right: Side | None = None,
        top: Side | None = None,
        bottom: Side | None = None,
        **other: object,
    ):
        unsupported(
            "Border",
            {k: v for k, v in other.items() if not isinstance(v, Side) or v.style},
            allowed=("outline",),
        )
        self.left, self.right, self.top, self.bottom = left, right, top, bottom
        self._made = True

    def fields_set(self) -> dict:
        return {
            field: side.field() for name, field in self.sides if (side := getattr(self, name)) is not None
        }

    @classmethod
    def read(cls, look: dict) -> Border:
        return cls(
            **{
                name: Side(look[field]["style"], look[field].get("color")) if look.get(field) else Side()
                for name, field in cls.sides
            }
        )


LOOK_DEFAULTS = {"fontSize": 13}
HORIZONTAL = {"left": "left", "center": "center", "centerContinuous": "center", "right": "right"}
VERTICAL = {"top": "top", "center": "middle", "bottom": "bottom"}


class Alignment(Style):
    """Alignment and wrap. `horizontal="general"` takes the alignment back to the default."""

    fields = ("horizontal", "vertical", "wrap_text")

    def __init__(
        self,
        horizontal: str | None = None,
        vertical: str | None = None,
        wrap_text: bool | None = None,
        wrapText: bool | None = None,
        **other: object,
    ):
        unsupported("Alignment", other)
        if horizontal not in (None, "general") and horizontal not in HORIZONTAL:
            raise NotCovered(f"Alignment(horizontal={horizontal!r})", "format", "Use left, center or right.")
        if vertical not in (None,) and vertical not in VERTICAL:
            raise NotCovered(f"Alignment(vertical={vertical!r})", "format", "Use top, center or bottom.")
        self.horizontal, self.vertical = horizontal, vertical
        self.wrap_text = wrap_text if wrap_text is not None else wrapText
        self._made = True

    @property
    def wrapText(self) -> bool | None:
        return self.wrap_text

    def fields_set(self) -> dict:
        out: dict = {}
        if self.horizontal is not None:
            out["align"] = HORIZONTAL.get(self.horizontal)
        if self.vertical is not None:
            out["valign"] = VERTICAL[self.vertical]
        if self.wrap_text is not None:
            out["textWrap"] = "wrap" if self.wrap_text else None
        return out

    @classmethod
    def read(cls, look: dict) -> Alignment:
        vertical = {"top": "top", "middle": "center", "bottom": "bottom"}.get(look.get("valign"))
        wrap = {None: False, "wrap": True}.get(look.get("textWrap"))
        return cls(look.get("align"), vertical, wrap)


class Http:
    """Calls the site with an API key, as frappectl does from FRAPPE_SITE, FRAPPE_API_KEY and FRAPPE_API_SECRET."""

    def __init__(self, site: str, key: str, secret: str):
        self.site = site.rstrip("/")
        self.headers = {"Authorization": f"token {key}:{secret}", "Accept": "application/json"}
        agent = os.environ.get("FRAPPE_AGENT") or ("Claude Code" if os.environ.get("CLAUDECODE") else "")
        self.headers["X-Frappe-Agent"] = f"sheets.py ({agent})" if agent else "sheets.py"

    def __call__(self, method: str, verb: str, fields: dict) -> object:
        url = f"{self.site}/api/method/{method}"
        headers = dict(self.headers)
        data = None
        if verb == "GET":
            query = {
                k: v if isinstance(v, str) else json.dumps(v) for k, v in fields.items() if v is not None
            }
            url += "?" + urllib.parse.urlencode(query)
        else:
            data = json.dumps({k: v for k, v in fields.items() if v is not None}).encode()
            headers["Content-Type"] = "application/json"
        request = urllib.request.Request(url, data=data, headers=headers, method=verb)
        try:
            with urllib.request.urlopen(request, timeout=TIMEOUT) as answer:
                return json.load(answer).get("message")
        except urllib.error.HTTPError as answer:
            raise refusal(answer.code, answer.reason, answer.read()) from None
        except urllib.error.URLError as error:
            raise SheetsError("Connection", f"could not reach {self.site}: {error.reason}") from None
        except OSError as error:
            raise SheetsError("Connection", f"no answer from {self.site}: {error}") from None


def refusal(code: int, reason: str, body: bytes) -> SheetsError:
    try:
        answer = json.loads(body or b"{}")
    except ValueError:
        answer = {}
    kind = answer.get("exc_type")
    message = answer.get("exception") or ""
    if ": " in message:
        message = message.split(": ", 1)[1]
    if not message and answer.get("_server_messages"):
        try:
            message = json.loads(json.loads(answer["_server_messages"])[0]).get("message", "")
        except (ValueError, TypeError, KeyError, IndexError):
            message = ""
    if code in (401, 403) and not kind:
        kind, message = "Forbidden", message or "the API key or secret is wrong, or the call is not permitted"
    return SheetsError(kind or f"HTTP {code}", message or str(reason))


class Frappectl:
    """Calls the site through frappectl, with a saved profile."""

    def __init__(self, program: str, profile: str | None):
        self.program, self.profile = program, profile

    def __call__(self, method: str, verb: str, fields: dict) -> object:
        command = [self.program] + (["-s", self.profile] if self.profile else []) + ["method", "call"]
        command += ([] if verb == "POST" else ["-X", verb]) + [method]
        for name, value in fields.items():
            if value is None:
                continue
            command += (
                ["-f", f"{name}={value}"]
                if isinstance(value, str)
                else ["-F", f"{name}:={json.dumps(value)}"]
            )
        if sum(len(part) + 1 for part in command) > (30_000 if os.name == "nt" else 120_000):
            raise SheetsError(
                "TooLarge",
                "this save is too long for one frappectl command line. Call save() more often, "
                "or sign in with FRAPPE_SITE, FRAPPE_API_KEY and FRAPPE_API_SECRET.",
            )
        done = subprocess.run(command, capture_output=True, text=True, encoding="utf-8")
        if done.returncode:
            message = (done.stderr.strip() or done.stdout.strip()).removeprefix("error:").strip()
            kind = "WriteBusy" if "busy" in message.lower() else None
            raise SheetsError(kind, message or f"frappectl exited with {done.returncode}")
        return json.loads(done.stdout) if done.stdout.strip() else None


def connect(site: str | None, profile: str | None) -> object:
    key = os.environ.get("FRAPPE_API_KEY", "").strip()
    secret = os.environ.get("FRAPPE_API_SECRET", "").strip()
    home = os.environ.get("FRAPPE_SITE", "").strip().rstrip("/")
    if profile is None and key and secret and home:
        if site and origin(site) != origin(home):
            raise SheetsError(
                "OtherSite",
                f"the link is on {origin(site)}, but FRAPPE_SITE is {origin(home)}. "
                "The API key is sent only to FRAPPE_SITE: ask the user which site they mean.",
            )
        return Http(home, key, secret)
    program = shutil.which("frappectl")
    if program:
        return Frappectl(program, profile)
    raise SheetsError(
        "SignIn",
        "set FRAPPE_SITE, FRAPPE_API_KEY and FRAPPE_API_SECRET, or install frappectl and pass profile=. "
        "Never ask the user for a key in the chat: they set it in their own terminal.",
    )


def origin(site: str) -> str:
    link = urllib.parse.urlparse(site if "://" in site else f"https://{site}")
    return f"{link.scheme}://{link.netloc}".lower()


def load_workbook(
    filename: str,
    read_only: bool = False,
    data_only: bool = False,
    profile: str | None = None,
    client: object = None,
    **ignored: object,
) -> Workbook:
    """Open a spreadsheet by its node or its link, `<site>/d/<node>`. Nothing is read until the code needs it.

    `data_only=True` reads what a tab shows, a formula as its result, and refuses changes.
    `profile` names a frappectl profile. `client` replaces the call to the site, for tests.
    """
    text = str(filename).strip()
    if re.search(r"\.(xlsx|xlsm|xls|csv|ods)$", text, re.I):
        raise SheetsError(
            "NotASpreadsheet",
            f"load_workbook takes a spreadsheet's node or its link, not the file {text!r}. "
            "To make a spreadsheet from a file, import it as SKILL.md says.",
        )
    site = None
    link = urllib.parse.urlparse(text)
    if link.scheme in ("http", "https"):
        site = f"{link.scheme}://{link.netloc}"
        parts = [part for part in link.path.split("/") if part]
        if len(parts) < 2 or parts[-2] != "d":
            raise SheetsError("NotASpreadsheet", f"{text!r} is not a link such as https://site/d/<node>")
        text = parts[-1]
    if not re.fullmatch(r"[A-Za-z0-9_-]+", text):
        raise SheetsError("NotASpreadsheet", f"{text!r} is not a spreadsheet's node")
    return Workbook(text, client or connect(site, profile), shown=bool(data_only))


class Workbook:
    """A spreadsheet, as openpyxl's Workbook. Changes wait in order until `save()` sends them as one call."""

    def __init__(self, node: str | None = None, client: object = None, shown: bool = False):
        if node is None or client is None:
            raise SheetsError(
                "NotCovered",
                "sheets.py edits a spreadsheet that exists. Create one with spreadsheet_create as SKILL.md "
                "says, then load_workbook(<its node>).",
            )
        self.node = node
        self.last_rev: int | None = None
        self._client = client
        self._shown = shown
        self._rev: int | None = None
        self._sheets: list[Worksheet] = []
        self._read_done = False
        self._looks_read = False
        self._steps: list[dict] = []
        self._values: dict[Worksheet, dict[tuple[int, int], object]] = {}
        self._looks: dict[Worksheet, dict[tuple[int, int], dict]] = {}
        self._own_steps = False
        self._sent: tuple[str, str] | None = None

    def __setattr__(self, name: str, value: object) -> None:
        guard(self, name, value)

    def __getattr__(self, name: str) -> object:
        raise uncovered("wb", name, WORKBOOK_GAPS)

    def call(self, method: str, verb: str, **fields: object) -> object:
        name = method if "." in method else ROUTES + method
        for wait in (*RETRIES, None):
            try:
                return self._client(name, verb, fields)
            except SheetsError as error:
                if error.kind not in ("WriteBusy", "Connection") or wait is None:
                    raise
                time.sleep(wait)
        return None

    def read(self) -> None:
        if self._read_done:
            return
        method = "spreadsheet_values" if self._shown else "spreadsheet_read"
        try:
            answer = self.call(method, "GET", node=self.node, include=READ_INCLUDE)
            looks = True
        except SheetsError as error:
            if error.kind != "SheetsRefused" or "format" not in error.message.lower():
                raise
            answer = self.call(method, "GET", node=self.node, include="merges,objects,sizes")
            looks = False
        self._rev = int(answer["rev"])
        self._looks_read = looks
        known = {sheet.title.lower(): sheet for sheet in self._sheets}
        sheets = []
        for read in answer["sheets"]:
            sheet = known.pop(read["name"].lower(), None) or Worksheet(self, read["name"])
            sheet.take(read)
            sheets.append(sheet)
        for gone in known.values():
            object.__setattr__(gone, "_gone", True)
        object.__setattr__(self, "_sheets", sheets)
        object.__setattr__(self, "_read_done", True)

    @property
    def rev(self) -> int:
        """The `rev` of the read that `save()` sends as `base_rev`."""
        self.read()
        return self._rev

    @property
    def worksheets(self) -> list[Worksheet]:
        self.read()
        return list(self._sheets)

    @property
    def sheetnames(self) -> list[str]:
        return [sheet.title for sheet in self.worksheets]

    @property
    def active(self) -> Worksheet:
        return self.worksheets[0]

    def __iter__(self):
        return iter(self.worksheets)

    def __contains__(self, name: str) -> bool:
        return any(sheet.title.lower() == str(name).lower() for sheet in self.worksheets)

    def __getitem__(self, name: str) -> Worksheet:
        for sheet in self.worksheets:
            if sheet.title.lower() == str(name).lower():
                return sheet
        if self._own_steps:
            return Worksheet(self, str(name), stale="a step sent with wb.add_step")
        raise KeyError(f"Worksheet {name} does not exist.")

    def __delitem__(self, name: str) -> None:
        self.remove(self[name])

    def index(self, sheet: Worksheet) -> int:
        return self.worksheets.index(sheet)

    def get_sheet_by_name(self, name: str) -> Worksheet:
        return self[name]

    def create_sheet(self, title: str | None = None, index: int | None = None) -> Worksheet:
        names = {name.lower() for name in self.sheetnames}
        if title is None:
            title = next(f"Sheet{n}" for n in range(1, 202) if f"sheet{n}" not in names)
        step: dict = {"op": "add_tab", "name": title}
        if index is not None:
            step["at"] = max(0, min(int(index), len(self._sheets))) + 1
        self.add(step)
        sheet = Worksheet(self, title)
        sheet.take({"name": title, "rows": []})
        at = len(self._sheets) if index is None else step["at"] - 1
        self._sheets.insert(at, sheet)
        return sheet

    def remove(self, sheet: Worksheet) -> None:
        sheet = self[sheet.title] if isinstance(sheet, Worksheet) else self[sheet]
        self.add({"op": "delete_tab", "sheet": sheet.title})
        self._sheets.remove(sheet)
        object.__setattr__(sheet, "_gone", True)

    remove_sheet = remove

    def move_sheet(self, sheet: Worksheet | str, offset: int = 0) -> None:
        sheet = self[sheet.title] if isinstance(sheet, Worksheet) else self[sheet]
        at = max(0, min(self._sheets.index(sheet) + int(offset), len(self._sheets) - 1))
        self.add({"op": "move_tab", "sheet": sheet.title, "to": at + 1})
        self._sheets.remove(sheet)
        self._sheets.insert(at, sheet)

    def copy_worksheet(self, sheet: Worksheet, title: str | None = None) -> Worksheet:
        title = title or f"{sheet.title} Copy"
        self.add({"op": "duplicate_tab", "sheet": sheet.title, "name": title})
        copy = Worksheet(self, title)
        copy.take({"name": title, "rows": []})
        for name in ("_cells", "_looks", "_merges", "_rows", "_cols", "_freeze", "_filter", "_box"):
            object.__setattr__(copy, name, copy_of(getattr(sheet, name)))
        object.__setattr__(copy, "_stale", sheet._stale)
        self._sheets.insert(self._sheets.index(sheet) + 1, copy)
        return copy

    def add_step(self, step: dict) -> None:
        """Queue a step from the step pages as it is, to go in the same call as the rest."""
        if not isinstance(step, dict) or "op" not in step:
            raise SheetsError("STEP", "a step is a dict with 'op', as the step pages show")
        if step["op"] == "undo":
            raise SheetsError("UNDO", "an undo goes alone in its call: use wb.undo(rev)")
        self.read()
        self.add(dict(step))
        object.__setattr__(self, "_own_steps", True)
        for sheet in self._sheets:
            object.__setattr__(sheet, "_stale", "a step sent with wb.add_step")

    def add(self, step: dict) -> None:
        self.writable()
        self.flush()
        self._steps.append(step)

    def writable(self) -> None:
        if self._shown:
            raise SheetsError(
                "ReadOnly",
                "a workbook loaded with data_only=True reads results. Load it again without data_only to change it.",
            )

    def put_value(self, sheet: Worksheet, row: int, col: int, value: object) -> None:
        self.writable()
        self._values.setdefault(sheet, {})[(row, col)] = typed_value(value)

    def put_look(self, sheet: Worksheet, row: int, col: int, fields: dict) -> None:
        self.writable()
        pending = self._looks.setdefault(sheet, {}).setdefault((row, col), {})
        pending.update(fields)

    def flush(self) -> None:
        for sheet, cells in self._values.items():
            for r1, c1, rows in value_blocks(cells):
                self._steps.append(
                    {"op": "set", "range": f"{sheet.ref()}!{area_text(r1, c1, r1, c1)}", "rows": rows}
                )
        for sheet, cells in self._looks.items():
            for (r1, c1, r2, c2), fields in look_blocks(cells):
                step: dict = {"op": "format", "range": f"{sheet.ref()}!{area_text(r1, c1, r2, c2)}"}
                given = {k: v for k, v in fields.items() if v is not None}
                cleared = sorted(k for k, v in fields.items() if v is None)
                if given:
                    step["set"] = given
                if cleared:
                    step["clear"] = cleared
                self._steps.append(step)
        object.__setattr__(self, "_values", {})
        object.__setattr__(self, "_looks", {})

    def pending(self) -> list[dict]:
        """The steps that `save()` would send now, in order."""
        self.flush()
        return [dict(step) for step in self._steps]

    def save(self, filename: object = None) -> int | None:
        """Send every change as one steps call with the read's `rev` as `base_rev`, and answer its `rev`.

        A refused call writes nothing: load the workbook again, read, and make the changes again.
        """
        if filename is not None:
            raise TypeError(
                "save() saves into the spreadsheet itself and takes no file name. "
                f"To get an .xlsx file, see {PAGES['download']}."
            )
        steps = self.pending()
        if not steps:
            return None
        if len(steps) > MAX_STEPS:
            raise SheetsError(
                "STEPS",
                f"{len(steps)} steps is over the {MAX_STEPS} one call takes: save() part, then find the rows again "
                "before the next changes",
            )
        cells = sum(len(row) or 1 for step in steps if step["op"] == "set" for row in step["rows"])
        if cells > MAX_SET_CELLS:
            raise SheetsError(
                "STEPS",
                f"{cells} cells is over the {MAX_SET_CELLS} one call writes: save() part, then find the rows again "
                "before the next changes",
            )
        base_rev = self.rev
        key = self.key_for(steps)
        answer = self.call(
            "spreadsheet_steps_apply", "POST", node=self.node, steps=steps, base_rev=base_rev, key=key
        )
        self.after_write(answer)
        return self.last_rev

    def undo(self, rev: int) -> int:
        """Take back a change this user's writes made, named by the `rev` it answered, and answer the undo's `rev`."""
        if self.pending():
            raise SheetsError("UNDO", "an undo goes alone in its call: save() the other changes first")
        answer = self.call(
            "spreadsheet_steps_apply",
            "POST",
            node=self.node,
            steps=[{"op": "undo", "rev": int(rev)}],
            key=self.key_for([{"op": "undo", "rev": int(rev)}]),
        )
        self.after_write(answer)
        return self.last_rev

    def key_for(self, steps: list[dict]) -> str:
        """The same steps sent again, after an answer that never came, go with the same key, so they land once."""
        sent = json.dumps(steps, sort_keys=True)
        if self._sent is None or self._sent[0] != sent:
            object.__setattr__(self, "_sent", (sent, f"sheets.py {uuid.uuid4().hex}"))
        return self._sent[1]

    def after_write(self, answer: object) -> None:
        object.__setattr__(self, "_sent", None)
        object.__setattr__(self, "last_rev", int(answer["rev"]))
        object.__setattr__(self, "_steps", [])
        object.__setattr__(self, "_read_done", False)
        object.__setattr__(self, "_own_steps", False)
        object.__setattr__(self, "_rev", None)
        for sheet in self._sheets:
            object.__setattr__(sheet, "_stale", None)


def shifted(
    area: tuple[int, int, int, int], axis: int, first: int, by: int
) -> tuple[int, int, int, int] | None:
    """Move a range as an insert of `by` lines at `first` moves it, or a delete of -`by`. None when it is gone."""
    r1, c1, r2, c2 = area
    a, b = (r1, r2) if axis == 0 else (c1, c2)
    if by > 0:
        a, b = (a + by, b + by) if a >= first else (a, b + by if b >= first else b)
    else:
        gone = -by
        a = a if a < first else (first if a < first + gone else a - gone)
        b = b if b < first else (first - 1 if b < first + gone else b - gone)
    if b < a:
        return None
    return (a, c1, b, c2) if axis == 0 else (r1, a, r2, b)


def copy_of(value: object) -> object:
    if isinstance(value, dict):
        return {key: copy_of(item) for key, item in value.items()}
    if isinstance(value, list):
        return [copy_of(item) for item in value]
    return value


def value_blocks(cells: dict[tuple[int, int], object]) -> list[tuple[int, int, list[list]]]:
    """Group typed cells into few `set` blocks. A cell the block covers but nobody typed in is null."""
    segments: list[tuple[int, int, int, dict]] = []
    by_row: dict[int, dict[int, object]] = {}
    for (row, col), value in cells.items():
        by_row.setdefault(row, {})[col] = value
    for row in sorted(by_row):
        cols = sorted(by_row[row])
        start = cols[0]
        for before, col in zip(cols, [*cols[1:], None], strict=True):
            if col is None or col - before > 4:
                segments.append(
                    (row, start, before, {c: by_row[row][c] for c in cols if start <= c <= before})
                )
                start = col
    blocks: list[list] = []
    for row, c1, c2, values in segments:
        last = blocks[-1] if blocks else None
        if last and last[1] == row - 1 and last[5] == 1:
            lo, hi = min(last[2], c1), max(last[3], c2)
            area = (hi - lo + 1) * (row - last[0] + 1)
            if area <= 2 * (last[4] + len(values)) + 8:
                last[1], last[2], last[3], last[4] = row, lo, hi, last[4] + len(values)
                last[6].update({(row, c): v for c, v in values.items()})
                continue
        if last:
            last[5] = 0
        blocks.append([row, row, c1, c2, len(values), 1, {(row, c): v for c, v in values.items()}])
    out = []
    for r1, r2, c1, c2, _count, _open, values in blocks:
        rows = [[values.get((r, c)) for c in range(c1, c2 + 1)] for r in range(r1, r2 + 1)]
        out.append((r1, c1, rows))
    return out


def look_blocks(cells: dict[tuple[int, int], dict]) -> list[tuple[tuple[int, int, int, int], dict]]:
    """Group the cells that get the same look into rectangles, one `format` step each."""
    groups: dict[str, tuple[dict, set]] = {}
    for spot, fields in cells.items():
        key = json.dumps(fields, sort_keys=True)
        groups.setdefault(key, (fields, set()))[1].add(spot)
    out = []
    for fields, spots in groups.values():
        runs: list[tuple[int, int, int]] = []
        for row in sorted({r for r, _ in spots}):
            cols = sorted(c for r, c in spots if r == row)
            start = cols[0]
            for before, col in zip(cols, [*cols[1:], None], strict=True):
                if col is None or col != before + 1:
                    runs.append((row, start, before))
                    start = col
        rects: list[list[int]] = []
        for row, c1, c2 in runs:
            match = next(
                (rect for rect in rects if rect[2] == row - 1 and rect[1] == c1 and rect[3] == c2), None
            )
            if match:
                match[2] = row
            else:
                rects.append([row, c1, row, c2])
        out += [((r1, c1, r2, c2), fields) for r1, c1, r2, c2 in rects]
    return out


def guard(owner: object, name: str, value: object) -> None:
    if name.startswith("_") or name == "last_rev" or name == "node":
        object.__setattr__(owner, name, value)
        return
    if isinstance(getattr(type(owner), name, None), property) and getattr(type(owner), name).fset:
        object.__setattr__(owner, name, value)
        return
    kind = type(owner).__name__
    raise uncovered(OWNERS.get(kind, kind.lower()), name, GAPS.get(kind, {}))


def uncovered(owner: str, name: str, gaps: dict) -> Exception:
    if name.startswith("__") or name.startswith("_"):
        return AttributeError(name)
    page, hint = gaps.get(name, ("", ""))
    if not page:
        return AttributeError(
            f"sheets.py has no {owner}.{name}. sheets-helper.md lists what it covers; the step pages "
            f"({GUIDE}) list every step."
        )
    return NotCovered(f"{owner}.{name}", page, hint)


WORKBOOK_GAPS = {
    "defined_names": ("model", "Named ranges are read-only for an agent."),
    "named_styles": ("format", "Set each look on its cells."),
    "properties": ("model", ""),
    "security": ("model", "Protection is read-only for an agent."),
    "close": ("", ""),
}
SHEET_GAPS = {
    "move_range": ("rows", "Move whole rows or columns with move_rows or move_cols."),
    "add_image": ("model", "Images are not a step."),
    "add_table": ("model", "Tables are not a step."),
    "add_pivot": ("model", "Pivot tables are read-only for an agent."),
    "protection": ("model", "Protected ranges are read-only for an agent."),
    "sheet_properties": ("model", "Tab colours are not a step."),
    "sheet_view": ("model", "Gridlines are not a step."),
    "print_options": ("model", "Sheets keeps no print settings."),
    "page_setup": ("model", "Sheets keeps no print settings."),
    "sheet_state": ("model", "Hidden sheets are not a step."),
    "data_validations": (
        "rules",
        "Read dropdowns with include=objects; remove them with a clear_validation step.",
    ),
    "tables": ("model", "Tables are not a step."),
    "move_rows": ("rows", ""),
    "move_cols": ("rows", ""),
}
CELL_GAPS = {
    "hyperlink": ("format", 'A link is typed as =HYPERLINK("url", "text").'),
    "comment": ("comments", ""),
    "protection": ("model", "Protected ranges are read-only for an agent."),
    "style": ("format", "Set font, fill, border, alignment and number_format one by one."),
    "data_type": ("", ""),
}
OWNERS = {"Workbook": "wb", "Worksheet": "ws", "Cell": "cell"}
GAPS = {"Workbook": WORKBOOK_GAPS, "Worksheet": SHEET_GAPS, "Cell": CELL_GAPS}


class Worksheet:
    """One sheet, as openpyxl's Worksheet."""

    def __init__(self, parent: Workbook, title: str, stale: str | None = None):
        object.__setattr__(self, "parent", parent)
        object.__setattr__(self, "_title", title)
        object.__setattr__(self, "_stale", stale)
        object.__setattr__(self, "_gone", False)
        self.take({"name": title, "rows": []})
        object.__setattr__(self, "_stale", stale)

    def take(self, read: dict) -> None:
        cells = {}
        for r, row in enumerate(read.get("rows") or [], start=1):
            for c, text in enumerate(row, start=1):
                value = read_value(text)
                if value is not None:
                    cells[(r, c)] = value
        looks = {parse_cell(spot): dict(look) for spot, look in (read.get("formats") or {}).items()}
        merges = [parse_area(text)[1:] for text in read.get("merges") or []]
        typed = read.get("rows") or []
        box = (len(typed), max([len(row) for row in typed] + [0]))
        sizes = read.get("sizes") or {}
        rows = {int(k): dict(v) for k, v in (sizes.get("rows") or {}).items()}
        cols = {column_index_from_string(k): dict(v) for k, v in (sizes.get("cols") or {}).items()}
        freeze, filter_ = None, None
        for one in read.get("objects") or []:
            if one.get("type") == "freeze":
                freeze = (int(one["value"].get("rows") or 0), int(one["value"].get("cols") or 0))
            elif one.get("type") == "filter" and one.get("range"):
                filter_ = one["range"]
        for name, value in (
            ("_title", read["name"]),
            ("_cells", cells),
            ("_looks", looks),
            ("_merges", merges),
            ("_rows", rows),
            ("_cols", cols),
            ("_freeze", freeze),
            ("_filter", filter_),
            ("_box", box),
            ("_next", None),
            ("_stale", None),
            ("_gone", False),
        ):
            object.__setattr__(self, name, value)

    def __setattr__(self, name: str, value: object) -> None:
        guard(self, name, value)

    def __getattr__(self, name: str) -> object:
        raise uncovered("ws", name, SHEET_GAPS)

    def __repr__(self) -> str:
        return f'<Worksheet "{self._title}">'

    def ref(self) -> str:
        return quoted(self._title)

    def live(self) -> None:
        if self._gone:
            raise SheetsError("Gone", f"the sheet {self._title!r} is deleted or no longer in the spreadsheet")
        self.parent.read()

    def known(self) -> None:
        self.live()
        if self._stale:
            raise SheetsError(
                "Stale",
                f"{self._title!r} changed in a way sheets.py can't show before save() ({self._stale}). "
                "Call wb.save(), then read it again.",
            )

    @property
    def title(self) -> str:
        return self._title

    @title.setter
    def title(self, name: str) -> None:
        self.live()
        if name == self._title:
            return
        self.parent.add({"op": "rename_tab", "sheet": self._title, "name": name})
        object.__setattr__(self, "_title", name)

    def cell(self, row: int, column: int, value: object = None) -> Cell:
        if row < 1 or column < 1:
            raise ValueError("Row or column values must be at least 1")
        self.live()
        one = Cell(self, int(row), int(column))
        if value is not None:
            one.value = value
        return one

    def __getitem__(self, key: object) -> object:
        if isinstance(key, int):
            return self.row_cells(key)
        if isinstance(key, slice):
            start, stop = key.start, key.stop
            if isinstance(start, int) and isinstance(stop, int):
                return tuple(self.row_cells(r) for r in range(start, stop + 1))
            key = f"{start}:{stop}"
        text = str(key)
        if re.fullmatch(r"\$?[A-Za-z]{1,3}", text):
            col = column_index_from_string(text.lstrip("$"))
            return tuple(self.cell(r, col) for r in range(1, self.max_row + 1))
        if re.fullmatch(r"\d+", text):
            return self.row_cells(int(text))
        kind, r1, c1, r2, c2 = parse_area(text)
        if kind == "cells" and (r1, c1) == (r2, c2) and ":" not in text:
            return self.cell(r1, c1)
        if kind == "cols":
            return tuple(
                tuple(self.cell(r, c) for r in range(1, self.max_row + 1)) for c in range(c1, c2 + 1)
            )
        if kind == "rows":
            return tuple(self.row_cells(r) for r in range(r1, r2 + 1))
        return tuple(tuple(self.cell(r, c) for c in range(c1, c2 + 1)) for r in range(r1, r2 + 1))

    def __setitem__(self, key: str, value: object) -> None:
        self[key].value = value

    def row_cells(self, row: int) -> tuple:
        return tuple(self.cell(row, c) for c in range(1, self.max_column + 1))

    @property
    def max_row(self) -> int:
        self.live()
        return max([r for r, _ in self._cells] + [self._next - 1 if self._next else 0, 1])

    @property
    def max_column(self) -> int:
        self.live()
        return max([c for _, c in self._cells] + [1])

    @property
    def min_row(self) -> int:
        self.live()
        return min([r for r, _ in self._cells] or [1])

    @property
    def min_column(self) -> int:
        self.live()
        return min([c for _, c in self._cells] or [1])

    @property
    def dimensions(self) -> str:
        return f"{get_column_letter(self.min_column)}{self.min_row}:{get_column_letter(self.max_column)}{self.max_row}"

    def calculate_dimension(self) -> str:
        return self.dimensions

    def iter_rows(self, min_row=None, max_row=None, min_col=None, max_col=None, values_only=False):
        r1, r2 = min_row or 1, max_row or self.max_row
        c1, c2 = min_col or 1, max_col or self.max_column
        for r in range(r1, r2 + 1):
            cells = tuple(self.cell(r, c) for c in range(c1, c2 + 1))
            yield tuple(one.value for one in cells) if values_only else cells

    def iter_cols(self, min_col=None, max_col=None, min_row=None, max_row=None, values_only=False):
        r1, r2 = min_row or 1, max_row or self.max_row
        c1, c2 = min_col or 1, max_col or self.max_column
        for c in range(c1, c2 + 1):
            cells = tuple(self.cell(r, c) for r in range(r1, r2 + 1))
            yield tuple(one.value for one in cells) if values_only else cells

    @property
    def rows(self):
        return self.iter_rows()

    @property
    def columns(self):
        return self.iter_cols()

    @property
    def values(self):
        return self.iter_rows(values_only=True)

    def append(self, iterable: object) -> None:
        """Add a row below the last row with a value, from column A, or at the columns a dict names."""
        if self._stale != "a sort":
            self.known()
        self.live()
        last = max([r for r, _ in self._cells] + [0])
        row = max(last, (self._next or 1) - 1) + 1
        if isinstance(iterable, dict):
            items = [
                (column_index_from_string(k) if isinstance(k, str) else int(k), v)
                for k, v in iterable.items()
            ]
        elif isinstance(iterable, list | tuple | range) or (
            hasattr(iterable, "__iter__") and not isinstance(iterable, str)
        ):
            items = list(enumerate(iterable, start=1))
        else:
            raise TypeError(
                f"Value must be a list, tuple, range or generator, or a dict. Supplied value is {type(iterable)}"
            )
        for col, value in items:
            if value is not None:
                self.cell(row, col).value = value
        object.__setattr__(self, "_next", row + 1)

    def lines(self, kind: str, idx: object, amount: int) -> tuple[str, int, int]:
        if kind == "rows":
            first = int(idx)
        else:
            first = column_index_from_string(idx) if isinstance(idx, str) else int(idx)
        if first < 1 or int(amount) < 1:
            raise ValueError("a row or column starts at 1, and amount is at least 1")
        last = first + int(amount) - 1
        text = (
            f"{first}:{last}" if kind == "rows" else f"{get_column_letter(first)}:{get_column_letter(last)}"
        )
        return f"{self.ref()}!{text}", first, int(amount)

    def insert_rows(self, idx: int, amount: int = 1) -> None:
        self.live()
        area, first, amount = self.lines("rows", idx, amount)
        self.parent.add({"op": "insert_rows", "range": area})
        self.shift(0, first, amount)

    def delete_rows(self, idx: int, amount: int = 1) -> None:
        self.live()
        area, first, amount = self.lines("rows", idx, amount)
        self.parent.add({"op": "delete_rows", "range": area})
        self.shift(0, first, -amount)

    def insert_cols(self, idx: int | str, amount: int = 1) -> None:
        self.live()
        area, first, amount = self.lines("cols", idx, amount)
        self.parent.add({"op": "insert_cols", "range": area})
        self.shift(1, first, amount)

    def delete_cols(self, idx: int | str, amount: int = 1) -> None:
        self.live()
        area, first, amount = self.lines("cols", idx, amount)
        self.parent.add({"op": "delete_cols", "range": area})
        self.shift(1, first, -amount)

    def shift(self, axis: int, first: int, by: int) -> None:
        """Move what the helper read as the step moves it: insert `by` lines at `first`, or delete -`by`."""

        def moved(spot: tuple[int, int]) -> tuple[int, int] | None:
            at = spot[axis]
            if by < 0 and first <= at < first - by:
                return None
            if at >= first:
                spot = (spot[0] + by, spot[1]) if axis == 0 else (spot[0], spot[1] + by)
            return spot

        cells = {}
        for spot, value in self._cells.items():
            if (new := moved(spot)) is not None:
                cells[new] = value
        looks = {}
        for spot, look in self._looks.items():
            if (new := moved(spot)) is not None:
                looks[new] = look
        if by > 0:
            for spot, look in list(looks.items()):
                if spot[axis] == first + by:
                    for step in range(by):
                        new = (first + step, spot[1]) if axis == 0 else (spot[0], first + step)
                        looks[new] = {k: v for k, v in look.items() if k not in ("hyperlink",)}
        merges = []
        for merge in self._merges:
            moved_merge = shifted(merge, axis, first, by)
            if moved_merge and (moved_merge[0], moved_merge[1]) != (moved_merge[2], moved_merge[3]):
                merges.append(moved_merge)
        if self._filter:
            kept = shifted(parse_area(self._filter)[1:], axis, first, by)
            object.__setattr__(self, "_filter", area_text(*kept) if kept else None)
        rows, cols = self._box
        edge = rows if axis == 0 else cols
        edge = edge + by if edge >= first else edge
        object.__setattr__(
            self, "_box", (max(edge, first - 1), cols) if axis == 0 else (rows, max(edge, first - 1))
        )
        sizes = self._rows if axis == 0 else self._cols
        new_sizes = {}
        for line, size in sizes.items():
            if by < 0 and first <= line < first - by:
                continue
            new_sizes[line + by if line >= first else line] = size
        object.__setattr__(self, "_cells", cells)
        object.__setattr__(self, "_looks", looks)
        object.__setattr__(self, "_merges", merges)
        object.__setattr__(self, "_rows" if axis == 0 else "_cols", new_sizes)
        if axis == 0 and self._next:
            object.__setattr__(self, "_next", self._next + by if self._next > first else self._next)

    def area(
        self, range_string: str | None, start_row, start_column, end_row, end_column
    ) -> tuple[int, int, int, int]:
        if range_string is None:
            if None in (start_row, start_column, end_row, end_column):
                raise ValueError(
                    "give a range such as 'A1:C1', or start_row, start_column, end_row and end_column"
                )
            return int(start_row), int(start_column), int(end_row), int(end_column)
        kind, r1, c1, r2, c2 = parse_area(str(range_string))
        if kind != "cells":
            raise ValueError(f"{range_string!r} is not a range of cells such as A1:C1")
        return r1, c1, r2, c2

    def merge_cells(
        self, range_string=None, start_row=None, start_column=None, end_row=None, end_column=None
    ):
        self.live()
        r1, c1, r2, c2 = self.area(range_string, start_row, start_column, end_row, end_column)
        self.parent.add({"op": "merge", "range": f"{self.ref()}!{area_text(r1, c1, r2, c2)}"})
        kept = [m for m in self._merges if m[2] < r1 or m[0] > r2 or m[3] < c1 or m[1] > c2]
        object.__setattr__(self, "_merges", [*kept, (r1, c1, r2, c2)])

    def unmerge_cells(
        self, range_string=None, start_row=None, start_column=None, end_row=None, end_column=None
    ):
        self.live()
        r1, c1, r2, c2 = self.area(range_string, start_row, start_column, end_row, end_column)
        self.parent.add({"op": "unmerge", "range": f"{self.ref()}!{area_text(r1, c1, r2, c2)}"})
        kept = [m for m in self._merges if m[2] < r1 or m[0] > r2 or m[3] < c1 or m[1] > c2]
        object.__setattr__(self, "_merges", kept)

    @property
    def merged_cells(self) -> MergedCells:
        self.live()
        return MergedCells([area_text(*m) for m in self._merges])

    @property
    def column_dimensions(self) -> Dimensions:
        return Dimensions(self, "cols")

    @property
    def row_dimensions(self) -> Dimensions:
        return Dimensions(self, "rows")

    @property
    def freeze_panes(self) -> str | None:
        self.live()
        if not self._freeze or self._freeze == (0, 0):
            return None
        rows, cols = self._freeze
        return f"{get_column_letter(cols + 1)}{rows + 1}"

    @freeze_panes.setter
    def freeze_panes(self, top_left: object) -> None:
        self.live()
        if isinstance(top_left, Cell):
            top_left = top_left.coordinate
        rows, cols = (
            (0, 0)
            if top_left in (None, "A1")
            else (lambda rc: (rc[0] - 1, rc[1] - 1))(parse_cell(str(top_left)))
        )
        self.parent.add({"op": "freeze", "sheet": self._title, "rows": rows, "cols": cols})
        object.__setattr__(self, "_freeze", (rows, cols))

    @property
    def auto_filter(self) -> AutoFilter:
        return AutoFilter(self)

    @property
    def conditional_formatting(self) -> ConditionalFormatting:
        return ConditionalFormatting(self)

    def add_data_validation(self, validation: DataValidation) -> None:
        self.live()
        if not isinstance(validation, DataValidation):
            raise TypeError("add_data_validation takes a DataValidation")
        validation.attach(self)

    def add_chart(self, chart: Chart, anchor: object = None) -> None:
        self.live()
        if not isinstance(chart, Chart):
            raise NotCovered(
                f"a {type(chart).__name__}",
                "charts",
                "A chart is a BarChart, LineChart, AreaChart, PieChart or ScatterChart.",
            )
        anchor = anchor or chart.anchor
        if isinstance(anchor, Cell):
            anchor = anchor.coordinate
        parse_cell(str(anchor))
        self.parent.add(chart.step(f"{self.ref()}!{str(anchor).replace('$', '')}"))

    def sort(self, range_string: str, by: object, header: bool = False) -> None:
        """Sort the rows of a range by its columns, as a tab's sort does: `ws.sort("A1:D40", [("C", "desc")], header=True)`.

        Each key in `by` is a column's letter, `(letter, "asc" | "desc")` or `{"col": letter, "order": ...}`.
        """
        self.live()
        keys = []
        for key in (
            [by]
            if isinstance(by, str | dict)
            or (isinstance(by, tuple) and len(by) == 2 and by[1] in ("asc", "desc"))
            else by
        ):
            if isinstance(key, str):
                keys.append({"col": key.upper()})
            elif isinstance(key, dict):
                keys.append(
                    {"col": str(key["col"]).upper(), **({"order": key["order"]} if key.get("order") else {})}
                )
            else:
                col, order = key
                keys.append({"col": str(col).upper(), "order": order})
        if not keys:
            raise ValueError("sort needs at least one column in by")
        kind = parse_area(range_string)[0]
        if kind == "rows":
            raise ValueError("sort takes cells such as A1:D40, or whole columns such as A:D")
        self.parent.add(
            {
                "op": "sort",
                "range": f"{self.ref()}!{range_string.replace('$', '')}",
                "header": bool(header),
                "by": keys,
            }
        )
        object.__setattr__(self, "_stale", "a sort")


class MergedCells:
    def __init__(self, ranges: list[str]):
        self.ranges = ranges

    def __iter__(self):
        return iter(self.ranges)

    def __len__(self) -> int:
        return len(self.ranges)

    def __contains__(self, coordinate: object) -> bool:
        if isinstance(coordinate, Cell):
            coordinate = coordinate.coordinate
        row, col = parse_cell(str(coordinate))
        return any(
            parse_area(m)[1] <= row <= parse_area(m)[3] and parse_area(m)[2] <= col <= parse_area(m)[4]
            for m in self.ranges
        )

    def __repr__(self) -> str:
        return " ".join(self.ranges)


class Dimensions:
    """`ws.column_dimensions["B"]` or `ws.row_dimensions[3]`."""

    def __init__(self, sheet: Worksheet, kind: str):
        self.sheet, self.kind = sheet, kind

    def __getitem__(self, key: object) -> Dimension:
        if self.kind == "cols":
            index = column_index_from_string(key) if isinstance(key, str) else int(key)
        else:
            index = int(key)
        return Dimension(self.sheet, self.kind, index)


class Dimension:
    """A column's width in characters, or a row's height in points, as in openpyxl."""

    def __init__(self, sheet: Worksheet, kind: str, index: int):
        object.__setattr__(self, "sheet", sheet)
        object.__setattr__(self, "kind", kind)
        object.__setattr__(self, "index", index)

    def __setattr__(self, name: str, value: object) -> None:
        if name in ("width", "height", "hidden"):
            object.__setattr__(self, name, value)
            return
        raise NotCovered(f"{'column' if self.kind == 'cols' else 'row'}_dimensions[...].{name}", "rows")

    def line(self) -> str:
        letter = get_column_letter(self.index) if self.kind == "cols" else str(self.index)
        return f"{self.sheet.ref()}!{letter}:{letter}"

    def size(self) -> dict:
        self.sheet.live()
        return (self.sheet._cols if self.kind == "cols" else self.sheet._rows).get(self.index, {})

    @property
    def width(self) -> float | None:
        px = self.size().get("size")
        return None if px is None else round((px - 5) / 7, 2)

    @width.setter
    def width(self, characters: float) -> None:
        if self.kind != "cols":
            raise AttributeError("a row has a height, not a width")
        px = round(float(characters) * 7 + 5)
        self.sheet.parent.add({"op": "width", "range": self.line(), "size": px})
        self.sheet._cols.setdefault(self.index, {})["size"] = px

    @property
    def height(self) -> float | None:
        px = self.size().get("size")
        return None if px is None else round(px * 3 / 4, 2)

    @height.setter
    def height(self, points: float) -> None:
        if self.kind != "rows":
            raise AttributeError("a column has a width, not a height")
        px = round(float(points) * 4 / 3)
        self.sheet.parent.add({"op": "height", "range": self.line(), "size": px})
        self.sheet._rows.setdefault(self.index, {})["size"] = px

    @property
    def hidden(self) -> bool:
        return bool(self.size().get("hidden"))

    @hidden.setter
    def hidden(self, hide: bool) -> None:
        self.sheet.parent.add({"op": "hide" if hide else "show", "range": self.line()})
        lines = self.sheet._cols if self.kind == "cols" else self.sheet._rows
        lines.setdefault(self.index, {})["hidden"] = bool(hide)


class AutoFilter:
    """`ws.auto_filter.ref = "A1:D40"` puts a filter on; `= None` takes it off."""

    def __init__(self, sheet: Worksheet):
        object.__setattr__(self, "sheet", sheet)

    def __setattr__(self, name: str, value: object) -> None:
        if name != "ref":
            raise NotCovered(f"auto_filter.{name}", "sort", "Sort with ws.sort(...).")
        sheet = self.sheet
        sheet.live()
        if value is None:
            sheet.parent.add({"op": "clear_filter", "sheet": sheet.title})
        else:
            sheet.parent.add({"op": "filter", "range": f"{sheet.ref()}!{str(value).replace('$', '')}"})
        object.__setattr__(sheet, "_filter", None if value is None else str(value).replace("$", ""))

    @property
    def ref(self) -> str | None:
        self.sheet.live()
        return self.sheet._filter

    def add_filter_column(self, col_id: int, vals: list, blank: bool = False) -> None:
        """Show only the rows whose cell in column `col_id`, counted from 0 in the filter's range, is one of `vals`."""
        sheet = self.sheet
        if not self.ref:
            raise ValueError("set auto_filter.ref before add_filter_column")
        first = parse_area(self.ref)[2]
        letter = get_column_letter(first + int(col_id))
        condition = {"operator": "inSet", "values": [str(v) for v in vals] + ([""] if blank else [])}
        steps = sheet.parent._steps
        sheet.parent.flush()
        last = steps[-1] if steps else None
        if last and last["op"] == "filter" and last["range"] == f"{sheet.ref()}!{self.ref}":
            last.setdefault("columns", {})[letter] = condition
        else:
            sheet.parent.add(
                {"op": "filter", "range": f"{sheet.ref()}!{self.ref}", "columns": {letter: condition}}
            )

    def add_sort_condition(self, *args: object, **kwargs: object) -> None:
        raise NotCovered("auto_filter.add_sort_condition", "sort", "Sort with ws.sort(...).")


class Cell:
    """One cell, as openpyxl's Cell."""

    def __init__(self, sheet: Worksheet, row: int, column: int):
        object.__setattr__(self, "parent", sheet)
        object.__setattr__(self, "row", row)
        object.__setattr__(self, "column", column)

    def __setattr__(self, name: str, value: object) -> None:
        guard(self, name, value)

    def __getattr__(self, name: str) -> object:
        raise uncovered("cell", name, CELL_GAPS)

    def __repr__(self) -> str:
        return f"<Cell {self.parent.title!r}.{self.coordinate}>"

    @property
    def coordinate(self) -> str:
        return f"{get_column_letter(self.column)}{self.row}"

    @property
    def column_letter(self) -> str:
        return get_column_letter(self.column)

    @property
    def col_idx(self) -> int:
        return self.column

    @property
    def value(self) -> object:
        self.parent.known()
        return self.parent._cells.get((self.row, self.column))

    @value.setter
    def value(self, value: object) -> None:
        self.parent.live()
        typed = typed_value(value)
        self.parent.parent.put_value(self.parent, self.row, self.column, value)
        read = read_value(typed) if isinstance(typed, str) else typed
        if read is None:
            self.parent._cells.pop((self.row, self.column), None)
        else:
            self.parent._cells[(self.row, self.column)] = value if not isinstance(value, str) else read

    def look(self) -> dict:
        self.parent.known()
        if not self.parent.parent._looks_read:
            raise SheetsError(
                "NotRead",
                "this spreadsheet is too large to read its looks in one call. Read a range with "
                "include=formats, as agent-guide.md says.",
            )
        return self.parent._looks.get((self.row, self.column), {})

    def set_look(self, fields: dict) -> None:
        self.parent.live()
        sheet = self.parent
        rows, cols = sheet._box
        if sheet.parent._looks_read and not sheet._stale and self.row <= rows and self.column <= cols:
            now = sheet._looks.get((self.row, self.column), {})
            fields = {k: v for k, v in fields.items() if now.get(k, LOOK_DEFAULTS.get(k)) != v}
        if not fields:
            return
        sheet.parent.put_look(sheet, self.row, self.column, fields)
        look = sheet._looks.setdefault((self.row, self.column), {})
        for key, value in fields.items():
            if value is None:
                look.pop(key, None)
                if key == "numberFormat":
                    look.pop("num_fmt", None)
            else:
                look[key] = value

    @property
    def font(self) -> Font:
        return Font.read(self.look())

    @font.setter
    def font(self, font: Font) -> None:
        self.set_look(font.fields_set())

    @property
    def fill(self) -> PatternFill:
        return PatternFill.read(self.look())

    @fill.setter
    def fill(self, fill: PatternFill) -> None:
        if not isinstance(fill, PatternFill):
            raise NotCovered(
                type(fill).__name__, "format", "Sheets fills cells in one colour: use PatternFill."
            )
        self.set_look(fill.fields_set())

    @property
    def border(self) -> Border:
        return Border.read(self.look())

    @border.setter
    def border(self, border: Border) -> None:
        self.set_look(border.fields_set())

    @property
    def alignment(self) -> Alignment:
        return Alignment.read(self.look())

    @alignment.setter
    def alignment(self, alignment: Alignment) -> None:
        self.set_look(alignment.fields_set())

    @property
    def number_format(self) -> str:
        look = self.look()
        return look.get("numberFormat") or look.get("num_fmt") or "General"

    @number_format.setter
    def number_format(self, code: str | None) -> None:
        self.set_look({"numberFormat": None if code in (None, "", "General") else str(code)})

    @property
    def is_date(self) -> bool:
        return bool(re.search(r"[dy]", self.number_format.lower()))


class DifferentialStyle:
    """The look a colour rule gives: a font colour and a fill."""

    def __init__(
        self,
        font: Font | None = None,
        fill: PatternFill | None = None,
        border: object = None,
        **other: object,
    ):
        if border is not None:
            raise NotCovered(
                "a border in a colour rule", "rules", "A rule colours the text and the fill only."
            )
        unsupported("DifferentialStyle", other, page="rules")
        self.font, self.fill = font, fill

    def format(self) -> dict:
        out: dict = {}
        if self.font is not None:
            fields = self.font.fields_set()
            extra = [k for k, v in fields.items() if k != "color" and v]
            if extra:
                raise NotCovered(
                    f"{', '.join(extra)} in a colour rule",
                    "rules",
                    "A rule colours the text and the fill only.",
                )
            if fields.get("color"):
                out["color"] = fields["color"]
        if self.fill is not None and self.fill.colour():
            out["backgroundColor"] = self.fill.colour()
        return out


CELL_IS = {
    "between": "between",
    "greaterThan": "gt",
    "lessThan": "lt",
    "greaterThanOrEqual": "gte",
    "lessThanOrEqual": "lte",
    "equal": "eq",
    "notEqual": "neq",
    ">": "gt",
    "<": "lt",
    ">=": "gte",
    "<=": "lte",
    "=": "eq",
    "==": "eq",
    "!=": "neq",
    "<>": "neq",
}
ICON_SETS = {
    "3Arrows": "arrows3",
    "3ArrowsGray": "arrows3",
    "3TrafficLights1": "traffic3",
    "3TrafficLights2": "traffic3",
    "3Signs": "circles3",
    "arrows3": "arrows3",
    "circles3": "circles3",
    "traffic3": "traffic3",
}


def condition_value(formula: object) -> object:
    text = str(formula).strip().lstrip("=")
    if NUMBER.fullmatch(text):
        return read_value(text)
    if len(text) >= 2 and text[0] == text[-1] == '"':
        return text[1:-1].replace('""', '"')
    raise NotCovered(
        f"a rule that compares with {formula!r}",
        "rules",
        "A cell rule compares with a number or a quoted text; for a cell or a formula use FormulaRule(formula=['B2>$F$1']).",
    )


class Rule:
    """A colour rule, as openpyxl's Rule. Make one with CellIsRule, FormulaRule, ColorScaleRule, DataBarRule or IconSetRule."""

    def __init__(
        self,
        type: str,
        dxf: DifferentialStyle | None = None,
        operator: str | None = None,
        formula: object = (),
        text: str | None = None,
        colorScale: dict | None = None,
        dataBar: dict | None = None,
        iconSet: str | None = None,
        **other: object,
    ):
        unsupported("Rule", other, page="rules", allowed=("stopIfTrue", "priority"))
        self.type, self.dxf, self.operator, self.text = type, dxf, operator, text
        self.formula = [formula] if isinstance(formula, str) else list(formula or ())
        self.colorScale, self.dataBar, self.iconSet = colorScale, dataBar, iconSet

    def step(self, area: str) -> dict:
        step: dict = {"op": "add_rule", "range": area}
        if self.type == "colorScale":
            return {**step, "kind": "color-scale", "scale": self.colorScale}
        if self.type == "dataBar":
            return {**step, "kind": "data-bar", "bar": self.dataBar}
        if self.type == "iconSet":
            if self.iconSet not in ICON_SETS:
                raise NotCovered(
                    f"the {self.iconSet!r} icon set",
                    "rules",
                    "Sheets has 3Arrows, 3TrafficLights1 and 3Signs.",
                )
            return {**step, "kind": "icon-set", "icons": {"set": ICON_SETS[self.iconSet]}}
        if self.type == "cellIs":
            if self.operator not in CELL_IS:
                raise NotCovered(f"CellIsRule(operator={self.operator!r})", "rules")
            condition: dict = {"type": CELL_IS[self.operator], "value": condition_value(self.formula[0])}
            if condition["type"] == "between":
                condition["value2"] = condition_value(self.formula[1])
        elif self.type == "expression":
            condition = {"type": "formula", "value": "=" + str(self.formula[0]).lstrip("=")}
        elif self.type in ("containsText", "notContainsText"):
            condition = {
                "type": "contains" if self.type == "containsText" else "notcontains",
                "value": self.text,
            }
        elif self.type in ("containsBlanks", "notContainsBlanks"):
            condition = {"type": "empty" if self.type == "containsBlanks" else "notempty"}
        else:
            raise NotCovered(f"Rule(type={self.type!r})", "rules")
        look = self.dxf.format() if self.dxf else {}
        if not look:
            raise ValueError("a colour rule needs a font colour or a fill")
        return {**step, "condition": condition, "format": look}


def CellIsRule(operator=None, formula=None, stopIfTrue=None, font=None, border=None, fill=None) -> Rule:
    return Rule("cellIs", DifferentialStyle(font, fill, border), operator, formula or ())


def FormulaRule(formula=None, stopIfTrue=None, font=None, border=None, fill=None) -> Rule:
    return Rule("expression", DifferentialStyle(font, fill, border), formula=formula or ())


def ColorScaleRule(
    start_type=None,
    start_value=None,
    start_color=None,
    mid_type=None,
    mid_value=None,
    mid_color=None,
    end_type=None,
    end_value=None,
    end_color=None,
) -> Rule:
    if start_type not in (None, "min") or end_type not in (None, "max") or start_value or end_value:
        raise NotCovered("a colour scale that does not run from min to max", "rules")
    if (mid_type, mid_value) not in ((None, None), ("percentile", 50), ("percentile", "50")):
        raise NotCovered("a colour scale whose middle is not the 50th percentile", "rules")
    scale = {"minColor": hex_colour(start_color), "maxColor": hex_colour(end_color)}
    if mid_color is not None:
        scale["midColor"] = hex_colour(mid_color)
    return Rule("colorScale", colorScale=scale)


def DataBarRule(
    start_type=None, start_value=None, end_type=None, end_value=None, color=None, **other
) -> Rule:
    if start_type not in (None, "min") or end_type not in (None, "max") or start_value or end_value:
        raise NotCovered("a data bar that does not run from min to max", "rules")
    unsupported("DataBarRule", other, page="rules", allowed=("showValue", "minLength", "maxLength"))
    return Rule("dataBar", dataBar={"color": hex_colour(color or "638EC6")})


def IconSetRule(icon_style=None, type=None, values=None, showValue=None, percent=None, reverse=None) -> Rule:
    if (
        type not in (None, "percent")
        or values not in (None, [0, 33, 67], [0, 33, 66])
        or reverse
        or showValue is False
    ):
        raise NotCovered(
            "icon set thresholds, reverse or showValue", "rules", "Sheets splits the range in thirds."
        )
    return Rule("iconSet", iconSet=icon_style)


class ConditionalFormatting:
    """`ws.conditional_formatting.add("C2:C40", CellIsRule(...))`."""

    def __init__(self, sheet: Worksheet):
        self.sheet = sheet

    def add(self, range_string: str, rule: Rule) -> None:
        self.sheet.live()
        if not isinstance(rule, Rule):
            raise TypeError("conditional_formatting.add takes a range and a Rule")
        for part in str(range_string).split():
            self.sheet.parent.add(rule.step(f"{self.sheet.ref()}!{part.replace('$', '')}"))


VALIDATION_OPERATORS = {
    "between": "between",
    "notBetween": "not_between",
    "equal": "eq",
    "notEqual": "neq",
    "lessThan": "lt",
    "lessThanOrEqual": "lte",
    "greaterThan": "gt",
    "greaterThanOrEqual": "gte",
}


class DataValidation:
    """A dropdown or a check, as openpyxl's DataValidation. `type` is list, whole, decimal, textLength or checkbox."""

    def __init__(
        self,
        type: str | None = None,
        formula1: str | None = None,
        formula2: str | None = None,
        allow_blank: bool = False,
        operator: str | None = None,
        error: str | None = None,
        errorStyle: str | None = None,
        sqref: str = "",
        colors: dict | None = None,
        **other: object,
    ):
        unsupported(
            "DataValidation",
            other,
            page="rules",
            allowed=(
                "showErrorMessage",
                "showInputMessage",
                "showDropDown",
                "errorTitle",
                "prompt",
                "promptTitle",
            ),
        )
        self.type, self.formula1, self.formula2 = type, formula1, formula2
        self.operator, self.error, self.errorStyle, self.colors = operator, error, errorStyle, colors
        self.allow_blank = allow_blank
        self.ranges: list[str] = []
        self.sheet: Worksheet | None = None
        self.fields()
        for part in str(sqref or "").split():
            self.add(part)

    @property
    def sqref(self) -> str:
        return " ".join(self.ranges)

    def fields(self) -> dict:
        kind = self.type
        out: dict
        if kind == "list":
            text = str(self.formula1 or "").strip()
            if not (len(text) >= 2 and text[0] == text[-1] == '"'):
                raise NotCovered(
                    f"a list from {self.formula1!r}",
                    "rules",
                    "Give the options as text: formula1='\"Open,Doing,Done\"'.",
                )
            out = {"type": "list", "options": [part.strip() for part in text[1:-1].split(",")]}
            if self.colors:
                out["colors"] = {key: hex_colour(value) for key, value in self.colors.items()}
        elif kind in ("whole", "decimal", "textLength"):
            operator = self.operator or "between"
            if operator not in VALIDATION_OPERATORS:
                raise NotCovered(f"DataValidation(operator={operator!r})", "rules")
            out = {
                "type": "number" if kind != "textLength" else "text_length",
                "operator": VALIDATION_OPERATORS[operator],
                "min": condition_value(self.formula1),
            }
            if operator in ("between", "notBetween"):
                out["max"] = condition_value(self.formula2)
        elif kind == "checkbox":
            out = {"type": "checkbox"}
        else:
            raise NotCovered(
                f"DataValidation(type={kind!r})",
                "rules",
                "Sheets checks a list, a number, a text length or a checkbox.",
            )
        if self.error:
            out["message"] = self.error
        if self.errorStyle in ("warning", "information"):
            out["severity"] = "warn"
        return out

    def attach(self, sheet: Worksheet) -> None:
        self.sheet = sheet
        for part in self.ranges:
            self.send(part)

    def add(self, cell: object) -> None:
        part = cell.coordinate if isinstance(cell, Cell) else str(cell).replace("$", "")
        for one in part.split():
            parse_area(one)
            self.ranges.append(one)
            if self.sheet is not None:
                self.send(one)

    def send(self, part: str) -> None:
        self.sheet.parent.add(
            {"op": "set_validation", "range": f"{self.sheet.ref()}!{part}", **self.fields()}
        )


class Reference:
    """Cells a chart reads, as openpyxl's Reference."""

    def __init__(
        self, worksheet=None, min_col=None, min_row=None, max_col=None, max_row=None, range_string=None
    ):
        if range_string is not None:
            name, rest = split_sheet(range_string)
            kind, r1, c1, r2, c2 = parse_area(rest)
            if kind != "cells":
                raise ValueError("a chart reads cells such as A1:C13, not whole rows or columns")
            self.sheet_name = name or (worksheet.title if worksheet else None)
            self.min_row, self.min_col, self.max_row, self.max_col = r1, c1, r2, c2
        else:
            if worksheet is None or min_col is None:
                raise ValueError("a Reference takes a worksheet and min_col, or a range_string")
            self.sheet_name = worksheet.title
            self.min_col, self.min_row = int(min_col), int(min_row or 1)
            self.max_col, self.max_row = int(max_col or min_col), int(max_row or min_row or 1)
        if not self.sheet_name:
            raise ValueError("a Reference needs its worksheet")


class Series:
    """A scatter chart's series, as openpyxl's `Series(values, xvalues, title_from_data=True)`."""

    def __init__(
        self,
        values: Reference,
        xvalues: Reference | None = None,
        title: str | None = None,
        title_from_data: bool = False,
    ):
        self.values, self.xvalues, self.title_from_data = values, xvalues, title_from_data
        self.smooth = None


class Chart:
    """A chart. Add data with `add_data`, labels with `set_categories`, then `ws.add_chart(chart, "E2")`."""

    kind = ""

    def __init__(self):
        self.title = None
        self.style = None
        self.grouping = None
        self.anchor = "E15"
        self.legend = True
        self.series: list[Series] = []
        self.data: list[tuple[Reference, bool]] = []
        self.categories: Reference | None = None
        self._width = None
        self._height = None
        self.x_axis = Axis()
        self.y_axis = Axis()
        self.type = None
        self.smooth = None

    @property
    def width(self) -> float:
        return self._width if self._width is not None else 15

    @width.setter
    def width(self, cm: float) -> None:
        self._width = cm

    @property
    def height(self) -> float:
        return self._height if self._height is not None else 7.5

    @height.setter
    def height(self, cm: float) -> None:
        self._height = cm

    def add_data(self, data: Reference, from_rows: bool = False, titles_from_data: bool = False) -> None:
        if from_rows:
            raise NotCovered("add_data(from_rows=True)", "charts", "A series is a column of the source.")
        self.data.append((data, bool(titles_from_data)))

    def set_categories(self, labels: Reference) -> None:
        self.categories = labels

    def step(self, anchor: str) -> dict:
        data = list(self.data)
        for series in self.series:
            data.append((series.values, series.title_from_data))
            if series.xvalues is not None:
                self.categories = series.xvalues
        if not data:
            raise ValueError("add data to the chart before add_chart")
        if self.categories is None:
            raise NotCovered(
                "a chart without categories",
                "charts",
                "Call chart.set_categories(Reference(...)) with the labels' column.",
            )
        sheets = {ref.sheet_name for ref, _ in data} | {self.categories.sheet_name}
        if len(sheets) > 1:
            raise NotCovered("a chart that reads more than one sheet", "charts")
        header = data[0][1]
        first, last = data[0][0].min_row, data[0][0].max_row
        if any((ref.min_row, ref.max_row, titles) != (first, last, header) for ref, titles in data):
            raise NotCovered(
                "series of different rows", "charts", "Every series must start and end on the same rows."
            )
        cats = self.categories
        if cats.min_col != cats.max_col:
            raise NotCovered("categories of more than one column", "charts")
        if cats.max_row != last or cats.min_row not in (first, first + (1 if header else 0)):
            raise NotCovered(
                "categories on other rows than the data", "charts", "Give the labels on the data's rows."
            )
        cols = [cats.min_col] + [c for ref, _ in data for c in range(ref.min_col, ref.max_col + 1)]
        source = area_text(first, min(cols), last, max(cols))
        step: dict = {
            "op": "add_chart",
            "type": self.kind,
            "source": f"{quoted(cats.sheet_name)}!{source}",
            "anchor": anchor,
            "header": header,
            "x": get_column_letter(cats.min_col),
            "y": [get_column_letter(c) for c in cols[1:]],
        }
        if isinstance(self.title, str) and self.title:
            step["title"] = self.title
        if self._width is not None:
            step["width"] = round(float(self._width) * 96 / 2.54)
        if self._height is not None:
            step["height"] = round(float(self._height) * 96 / 2.54)
        if self.x_axis.title or self.y_axis.title or self.style is not None:
            raise NotCovered(
                "axis titles and chart styles", "charts", "Give options such as colorScheme in a step."
            )
        options: dict = {}
        if self.grouping in ("stacked", "percentStacked"):
            options["stacked"] = True
        if self.legend is None:
            options["showLegend"] = False
        if self.smooth or any(series.smooth for series in self.series):
            options["smooth"] = True
        if options:
            step["options"] = options
        return step


class Axis:
    def __init__(self):
        self.title = None
        self.delete = False
        self.number_format = None
        self.majorGridlines = None


class BarChart(Chart):
    kind = "bar"


class LineChart(Chart):
    kind = "line"


class AreaChart(Chart):
    kind = "area"


class PieChart(Chart):
    kind = "pie"


class ScatterChart(Chart):
    kind = "scatter"
