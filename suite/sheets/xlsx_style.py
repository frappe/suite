"""The cell, row and column styles of an uploaded xlsx, as File > Import keeps them.

File > Import (`_ingestWorksheet` in `useExportImport.js`) is the reference. It
reads the package with ExcelJS 4.4.0 and maps each style with `styleFromXlsx`
in `engine/xlsx-style.ts`. This module does the same two steps for a Drive
upload: it reads `xl/styles.xml` and `xl/theme/theme1.xml` the way ExcelJS
reads them, gives each cell, row and column the style ExcelJS gives it, and
maps that style with a port of `styleFromXlsx`.

ExcelJS gives a style to these cells:

- A `<c>` in the XML takes its own `s`. A missing or zero `s` is no style. It
  never takes its row's or its column's style.
- A cell that is not in the XML takes a style only when ExcelJS creates it: from
  column 1 to the last cell of its row, and every cell of a merge. Each part of
  that style (number format, font, alignment, border, fill) comes from the row's
  style, else from the column's.
- A merged cell other than the top-left one is skipped.

The worksheet's own XML pass in `drive._worksheet_layout` feeds `SheetStyles`,
so no worksheet part is read twice.
"""

import bisect
import heapq
import json
import math
import re
from array import array
from xml.etree import ElementTree

MAX_STYLES_BYTES = 16 * 1024 * 1024
MAX_THEME_BYTES = 4 * 1024 * 1024
MAX_COLUMN = 16_384
MAX_ROW = 1_048_576
UNKNOWN_STYLE_ID = 2**31 - 1
CELL_ENTRY_BYTES = len('"XFD1048576": , ')
LINE_ENTRY_BYTES = len('"1048575": , ')

_OFFICE_THEME = (
    "FFFFFF",
    "000000",
    "E7E6E6",
    "44546A",
    "4472C4",
    "ED7D31",
    "A5A5A5",
    "FFC000",
    "5B9BD5",
    "70AD47",
)
THEME_TAGS = ("lt1", "dk1", "lt2", "dk2", "accent1", "accent2", "accent3", "accent4", "accent5", "accent6")

MONO_STACK = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"
INTER_STACK = "InterVar, Inter, ui-sans-serif, system-ui, sans-serif"
SERIF_STACK = 'ui-serif, Georgia, "Times New Roman", serif'

BORDER_STYLES = ("thin", "medium", "thick", "dashed", "dotted")
BORDER_SIDES = (
    ("borderTop", "top"),
    ("borderBottom", "bottom"),
    ("borderLeft", "left"),
    ("borderRight", "right"),
)
VALIGN = {"top": "top", "middle": "middle", "center": "middle", "bottom": "bottom"}
STYLE_PARTS = ("numFmt", "font", "alignment", "border", "fill")

EXCELJS_BUILTIN_FORMATS = {
    0: "General",
    1: "0",
    2: "0.00",
    3: "#,##0",
    4: "#,##0.00",
    9: "0%",
    10: "0.00%",
    11: "0.00E+00",
    12: "# ?/?",
    13: "# ??/??",
    14: "mm-dd-yy",
    15: "d-mmm-yy",
    16: "d-mmm",
    17: "mmm-yy",
    18: "h:mm AM/PM",
    19: "h:mm:ss AM/PM",
    20: "h:mm",
    21: "h:mm:ss",
    22: 'm/d/yy "h":mm',
    37: "#,##0 ;(#,##0)",
    38: "#,##0 ;[Red](#,##0)",
    39: "#,##0.00 ;(#,##0.00)",
    40: "#,##0.00 ;[Red](#,##0.00)",
    45: "mm:ss",
    46: "[h]:mm:ss",
    47: "mmss.0",
    48: "##0.0E+0",
    49: "@",
}

_LEADING_INT = re.compile(r"\s*([+-]?\d+)")
_LEADING_FLOAT = re.compile(r"\s*([+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?)")
_ESCAPE = re.compile(r"\\(.)")
_ARGB = re.compile(r"[0-9a-fA-F]{8}")
_COLUMN_LETTERS = re.compile(r"\$?([A-Za-z]+)")


def _style_id(text: str | None) -> int:
    """A cell, row or column `s`/`style` attribute; one no file can have becomes an unknown id."""
    value = parse_int(text) or 0
    return value if 0 <= value <= UNKNOWN_STYLE_ID else UNKNOWN_STYLE_ID


def parse_int(text: str | None) -> int | None:
    """JavaScript's `parseInt(text, 10)`, with None for NaN."""
    match = _LEADING_INT.match(text or "")
    return int(match.group(1)) if match else None


def _parse_float(text: str | None) -> float | None:
    """JavaScript's `parseFloat(text)`, with None for NaN."""
    match = _LEADING_FLOAT.match(text or "")
    return float(match.group(1)) if match else None


def _local(tag: str) -> str:
    return tag.rpartition("}")[2]


def flag(value: str | None) -> bool:
    return value in ("1", "true")


def round_half_up(value: float) -> int:
    """`Math.round`, which rounds halves up where Python's `round` rounds them to even."""
    return math.floor(value + 0.5)


def _color(element) -> dict | None:
    """ExcelJS's `ColorXform`: `rgb`, else `theme` with its `tint`, else `indexed`, else nothing."""
    if element is None:
        return None
    if element.get("rgb"):
        return {"argb": element.get("rgb")}
    if element.get("theme"):
        color = {"theme": parse_int(element.get("theme"))}
        if element.get("tint"):
            color["tint"] = _parse_float(element.get("tint"))
        return color
    if element.get("indexed"):
        return {"indexed": parse_int(element.get("indexed"))}
    return None


def _font(element) -> dict:
    """ExcelJS's `FontXform`: a property is kept only when its parsed value is truthy."""
    font: dict = {}
    for child in element:
        tag = _local(child.tag)
        if tag in ("b", "i", "strike"):
            font[{"b": "bold", "i": "italic", "strike": "strike"}[tag]] = True
        elif tag == "u":
            font["underline"] = child.get("val") or True
        elif tag == "sz":
            size = parse_int(child.get("val"))
            if size:
                font["size"] = size
        elif tag == "name":
            if child.get("val"):
                font["name"] = child.get("val")
        elif tag == "color":
            color = _color(child)
            if color:
                font["color"] = color
    return font


def _fill(element) -> dict | None:
    pattern = next((child for child in element if _local(child.tag) == "patternFill"), None)
    if pattern is None:
        return None
    fill: dict = {"type": "pattern", "pattern": pattern.get("patternType")}
    for child in pattern:
        tag = _local(child.tag)
        if tag in ("fgColor", "bgColor"):
            color = _color(child)
            if color:
                fill[tag] = color
    return fill


def _border(element) -> dict:
    border: dict = {}
    for child in element:
        side = _local(child.tag)
        if side not in ("top", "bottom", "left", "right"):
            continue
        edge: dict | None = {"style": child.get("style")} if child.get("style") else None
        color = _color(next((c for c in child if _local(c.tag) == "color"), None))
        if color:
            edge = edge or {}
            edge["color"] = color
        if edge:
            border[side] = edge
    return border


def _alignment(element) -> dict | None:
    """ExcelJS's `AlignmentXform`, cut to the attributes `styleFromXlsx` reads."""
    alignment: dict = {}
    if element.get("horizontal"):
        alignment["horizontal"] = element.get("horizontal")
    if element.get("vertical"):
        vertical = element.get("vertical")
        alignment["vertical"] = "middle" if vertical == "center" else vertical
    if element.get("wrapText"):
        alignment["wrapText"] = flag(element.get("wrapText"))
    return alignment or None


_DATE_FORMATS = {
    "dd/mm/yyyy": "dmy",
    "mm/dd/yyyy": "mdy",
    "yyyy-mm-dd": "ymd",
    "d mmm yyyy": "long",
    "ddd, d mmm yyyy": "full",
}
_TIME_FORMATS = {
    "hh:mm": "hm",
    "hh:mm:ss": "hms",
    "h:mm AM/PM": "hm12",
    "h:mm:ss AM/PM": "hms12",
}
_PLAIN_NUMBER = re.compile(r"^#,##0(\.0+)?$")
_DECIMALS = re.compile(r"\.(0+)")


def number_format(code: str | None) -> str:
    """Map one Excel number-format code onto the engine's format string."""
    if not code:
        return ""
    trimmed = code.strip()
    if not trimmed or trimmed == "General":
        return ""
    if trimmed == "@":
        return "text"
    if trimmed in _DATE_FORMATS:
        return f"date:{_DATE_FORMATS[trimmed]}"
    if trimmed in _TIME_FORMATS:
        return f"time:{_TIME_FORMATS[trimmed]}"
    space = trimmed.find(" ")
    if space > 0 and trimmed[:space] in _DATE_FORMATS and trimmed[space + 1 :] in _TIME_FORMATS:
        return f"datetime:{_DATE_FORMATS[trimmed[:space]]}_{_TIME_FORMATS[trimmed[space + 1 :]]}"
    if _has_active_percent(trimmed):
        decimals = _decimal_count(trimmed)
        return "percentage" if decimals == 2 else f"percentage:{decimals}"
    if _PLAIN_NUMBER.fullmatch(trimmed):
        decimals = _decimal_count(trimmed)
        return "number" if decimals == 0 else f"number:{decimals}"
    return f"custom:{code}"


def _has_active_percent(code: str) -> bool:
    """True only for a `%` that scales: not quoted and not backslash-escaped."""
    in_quote = False
    index = 0
    while index < len(code):
        character = code[index]
        if character == "\\":
            index += 2
            continue
        if character == '"':
            in_quote = not in_quote
        elif character == "%" and not in_quote:
            return True
        index += 1
    return False


def _decimal_count(code: str) -> int:
    found = _DECIMALS.search(code)
    return len(found.group(1)) if found else 0


class BookStyles:
    """`xl/styles.xml` and the theme palette of one package, read as ExcelJS reads them."""

    def __init__(self, styles_xml, theme_xml: str | None):
        self.theme = theme_palette(theme_xml)
        self.formats: dict[int, str] = {}
        self.fonts: list = []
        self.fills: list = []
        self.borders: list = []
        self.xfs: list = []
        self._models: dict[int, dict | None] = {}
        if styles_xml is not None:
            self._read(styles_xml)

    def _read(self, handle) -> None:
        section = None
        depth = 0
        for event, element in ElementTree.iterparse(handle, ("start", "end")):
            tag = _local(element.tag)
            if event == "start":
                depth += 1
                if depth == 2:
                    section = tag
                continue
            depth -= 1
            if depth == 2:
                if section == "numFmts" and tag == "numFmt":
                    number = parse_int(element.get("numFmtId"))
                    if number is not None:
                        self.formats[number] = _ESCAPE.sub(r"\1", element.get("formatCode") or "")
                elif section == "fonts" and tag == "font":
                    self.fonts.append(_font(element))
                elif section == "fills" and tag == "fill":
                    self.fills.append(_fill(element))
                elif section == "borders" and tag == "border":
                    self.borders.append(_border(element))
                elif section == "cellXfs" and tag == "xf":
                    self.xfs.append(self._xf(element))
                element.clear()
            elif depth == 1:
                element.clear()

    @staticmethod
    def _xf(element) -> dict:
        xf = {
            "numFmtId": parse_int(element.get("numFmtId")),
            "fontId": parse_int(element.get("fontId")),
            "fillId": parse_int(element.get("fillId")),
            "borderId": parse_int(element.get("borderId")),
        }
        alignment = next((child for child in element if _local(child.tag) == "alignment"), None)
        if alignment is not None:
            xf["alignment"] = _alignment(alignment)
        return xf

    def model(self, style_id: int) -> dict | None:
        """ExcelJS's `getStyleModel(id)`: None for an xf the file does not have."""
        if style_id in self._models:
            return self._models[style_id]
        xf = self.xfs[style_id] if 0 <= style_id < len(self.xfs) else None
        model = None
        if xf is not None:
            model = {}
            if xf["numFmtId"]:
                code = self.formats.get(xf["numFmtId"]) or EXCELJS_BUILTIN_FORMATS.get(xf["numFmtId"])
                if code:
                    model["numFmt"] = code
            for name, group, key in (
                ("font", self.fonts, "fontId"),
                ("border", self.borders, "borderId"),
                ("fill", self.fills, "fillId"),
            ):
                index = xf[key]
                if index is not None and 0 <= index < len(group) and group[index] is not None:
                    model[name] = group[index]
            if xf.get("alignment"):
                model["alignment"] = xf["alignment"]
        self._models[style_id] = model
        return model


def read_book_styles(package) -> BookStyles:
    """The package's styles and theme; no styles when its `xl/styles.xml` is missing, too big or does not parse."""
    members = {item.filename: item for item in package.infolist()}
    theme_xml = None
    theme = members.get("xl/theme/theme1.xml")
    if theme is not None and theme.file_size <= MAX_THEME_BYTES:
        theme_xml = package.read(theme).decode("utf-8", "replace")
    styles = members.get("xl/styles.xml")
    if styles is None or styles.file_size > MAX_STYLES_BYTES:
        return BookStyles(None, theme_xml)
    try:
        with package.open(styles) as handle:
            return BookStyles(handle, theme_xml)
    except ElementTree.ParseError:
        return BookStyles(None, theme_xml)


def theme_palette(xml: str | None) -> list[str]:
    """`themePalette`: the theme's ten base colours, Office's where the file has none."""
    palette = list(_OFFICE_THEME)
    if not xml:
        return palette
    for index, tag in enumerate(THEME_TAGS):
        match = re.search(rf'<a:{tag}>\s*<a:(?:srgbClr val|sysClr[^>]*lastClr)="([0-9A-Fa-f]{{6}})"', xml)
        if match:
            palette[index] = match.group(1).upper()
    return palette


def _hex_color(color: dict | None, theme: list[str]) -> str | None:
    """`_hex`: an ExcelJS colour as `#rrggbb`, with a theme colour's tint applied."""
    if not color:
        return None
    rgb = None
    argb = color.get("argb")
    if isinstance(argb, str) and _ARGB.fullmatch(argb):
        rgb = argb[2:]
    elif color.get("theme") is not None and 0 <= color["theme"] < len(theme):
        rgb = theme[color["theme"]]
    if not rgb:
        return None
    tint = color.get("tint") or 0
    channels = []
    for start in (0, 2, 4):
        value = int(rgb[start : start + 2], 16)
        tinted = value * (1 + tint) if tint < 0 else value + (255 - value) * tint
        channels.append(format(round_half_up(tinted), "x").rjust(2, "0"))
    return "#" + "".join(channels)


def _font_stack(name: str) -> str:
    if re.search(r"mono|courier|consolas|menlo", name, re.I):
        return MONO_STACK
    if re.fullmatch(r"inter", name, re.I):
        return INTER_STACK
    if re.search(r"serif", name, re.I) and not re.search(r"sans", name, re.I):
        return SERIF_STACK
    if re.search(r"times|georgia|cambria|garamond|palatino|baskerville", name, re.I):
        return SERIF_STACK
    return f'"{name}", {INTER_STACK}'


def common_font(styles) -> dict:
    """`commonFont` over (style, how many cells have it) pairs in first-seen order.

    The font name and size most styled cells with a font use; on a tie, the one seen first.
    """
    names: dict = {}
    sizes: dict = {}
    for style, count in styles:
        font = style.get("font") if style else None
        if font is None:
            continue
        names[font.get("name")] = names.get(font.get("name"), 0) + count
        sizes[font.get("size")] = sizes.get(font.get("size"), 0) + count
    return {
        "name": max(names, key=names.get) if names else None,
        "size": max(sizes, key=sizes.get) if sizes else None,
    }


def style_from_xlsx(style: dict | None, theme: list[str], base: dict) -> dict:
    """`styleFromXlsx`: one ExcelJS style as the format a cell, row or column stores."""
    fmt: dict = {}
    style = style or {}
    font = style.get("font")
    if font is not None:
        if font.get("bold"):
            fmt["bold"] = True
        if font.get("italic"):
            fmt["italic"] = True
        if font.get("underline") and font.get("underline") != "none":
            fmt["underline"] = True
        if font.get("strike"):
            fmt["strikethrough"] = True
        if font.get("size") and font.get("size") != base.get("size"):
            px = round_half_up(font["size"] * 400 / 3) / 100
            fmt["fontSize"] = int(px) if px == int(px) else px
        if font.get("name") and font.get("name") != base.get("name"):
            fmt["fontFamily"] = _font_stack(font["name"])
        ink = _hex_color(font.get("color"), theme)
        if ink and ink != "#000000":
            fmt["color"] = ink
    fill = style.get("fill")
    if fill and fill.get("type") == "pattern" and fill.get("pattern") == "solid":
        background = _hex_color(fill.get("fgColor"), theme) or _hex_color(fill.get("bgColor"), theme)
        if background and background != "#ffffff":
            fmt["backgroundColor"] = background
    alignment = style.get("alignment")
    if alignment:
        horizontal = alignment.get("horizontal")
        horizontal = "center" if horizontal == "centerContinuous" else horizontal
        if horizontal in ("left", "center", "right"):
            fmt["align"] = horizontal
        if VALIGN.get(alignment.get("vertical") or ""):
            fmt["valign"] = VALIGN[alignment["vertical"]]
        if alignment.get("wrapText"):
            fmt["textWrap"] = "wrap"
    border = style.get("border") or {}
    for ours, side in BORDER_SIDES:
        edge = border.get(side)
        if not edge or not edge.get("style"):
            continue
        kind = edge["style"]
        if kind not in BORDER_STYLES:
            kind = "thick" if re.search(r"double|thick", kind) else "thin"
        fmt[ours] = {"style": kind, "color": _hex_color(edge.get("color"), theme) or "#000000"}
    return fmt


def _truthy(value) -> bool:
    """JavaScript truthiness for the values a style holds: an empty dict is still a part."""
    return value is not None and value is not False and value != "" and value != 0


def _merged_style(row_style: dict | None, column_style: dict | None) -> dict:
    """ExcelJS's `Cell._mergeStyle`: each part from the row's style, else from the column's."""
    style = {}
    for part in STYLE_PARTS:
        value = (row_style or {}).get(part)
        if not _truthy(value):
            value = (column_style or {}).get(part)
        if _truthy(value):
            style[part] = value
    return style


class SheetStyles:
    """What one worksheet part says about styles, collected during its streamed parse.

    Cells are kept in flat integer arrays, so a sheet of a million styled cells
    costs a few megabytes, not a dict per cell. A sheet that lists more than
    `limit` cells keeps none of its styles.
    """

    def __init__(self, limit: int):
        self.limit = limit
        self.overflow = False
        self.row_numbers = array("i")
        self.row_styles = array("i")
        self.row_starts = array("i")
        self.cell_columns = array("i")
        self.cell_styles = array("i")
        self.columns: list[tuple[int, int, int]] = []
        self.gridlines_hidden = False
        self.tab_color: dict | None = None
        self._pending: list[tuple[int, int]] = []
        self._previous_column = 0
        self._has_value = False

    def note_value(self, tag: str, element) -> None:
        """A `<v>`, `<t>`, `<f>` or `<r>` of the cell being read.

        Text in a `<v>`, `<t>` or `<f>`, a shared formula, or any rich-text run
        is a value, as ExcelJS reads it.
        """
        if tag == "r" or element.text or element.get("t"):
            self._has_value = True

    def add_cell(self, ref: str | None, style: str | None) -> None:
        """A `<c>`. One with no value and style 0 is not a cell, as ExcelJS reads it."""
        match = _COLUMN_LETTERS.match(ref or "")
        column = column_index(match.group(1).upper()) + 1 if match else self._previous_column + 1
        self._previous_column = column
        style_id = _style_id(style)
        has_value, self._has_value = self._has_value, False
        if not self.overflow and column <= MAX_COLUMN and (has_value or style_id):
            self._pending.append((column, style_id))

    def end_row(self, number: int, style: str | None) -> None:
        pending, self._pending, self._previous_column = self._pending, [], 0
        style_id = _style_id(style)
        if self.overflow or not 1 <= number <= MAX_ROW or (not pending and not style_id):
            return
        if len(self.cell_columns) + len(pending) > self.limit:
            self.overflow = True
            return
        self.row_numbers.append(number)
        self.row_styles.append(style_id)
        self.row_starts.append(len(self.cell_columns))
        for column, cell_style in pending:
            self.cell_columns.append(column)
            self.cell_styles.append(cell_style)

    def add_column(self, low: str | None, high: str | None, style: str | None) -> None:
        start = parse_int(low)
        if not start or start < 1 or start > MAX_COLUMN:
            return
        end = min(max(start, parse_int(high) or start), MAX_COLUMN)
        self.columns.append((start, end, _style_id(style)))

    def read_view(self, show_gridlines: str | None) -> None:
        if show_gridlines == "0":
            self.gridlines_hidden = True

    def read_tab_color(self, element) -> None:
        self.tab_color = _color(element)

    def tab_hex(self, book: BookStyles) -> str | None:
        """The tab colour as `#rrggbb`, a theme colour read against the book's theme."""
        return _hex_color(self.tab_color, book.theme)

    def formats(self, merges, book: BookStyles, budget: int, max_bytes: int):
        """The sheet's `{cells, cols, rows}` formats, the styled cells they cost and their JSON size.

        None when the sheet lists more than `limit` cells, styles more than
        `budget`, or its cell, row and column formats would take more than
        `max_bytes` of JSON. The cells are walked twice, once to count fonts
        for `common_font` and the bytes of each style, and once to map them, so
        no list of them is kept and nothing is built for a sheet that would not
        fit. A row or column format is mapped once per style id and shared.
        """
        if self.overflow:
            return None, 0, 0
        column_styles = self._column_styles()
        styled_columns = sorted(column for column, style in column_styles.items() if style)
        covers = _merge_covers(merges)
        counts: dict[tuple, int] = {}
        visited = 0
        for _number, _column, key in self._visits(covers, column_styles, styled_columns):
            counts[key] = counts.get(key, 0) + 1
            visited += 1
            if visited > budget:
                return None, 0, 0
        styles = {key: self._style(key, book) for key in counts}
        base = common_font((styles[key], count) for key, count in counts.items())

        def format_of(style: dict | None) -> dict | None:
            if style is None:
                return None
            fmt = style_from_xlsx(style, book.theme, base)
            code = number_format(style.get("numFmt"))
            if code:
                fmt["numberFormat"] = code
            return fmt or None

        mapped = {key: format_of(style) for key, style in styles.items()}
        lines: dict[int, tuple[dict | None, int]] = {}

        def line_format(style_id: int) -> tuple[dict | None, int]:
            if style_id not in lines:
                fmt = format_of(book.model(style_id)) if style_id else None
                lines[style_id] = (fmt, len(json.dumps(fmt)) + LINE_ENTRY_BYTES if fmt else 0)
            return lines[style_id]

        last_column = min(
            MAX_COLUMN,
            max(
                max(self.cell_columns, default=0),
                max((column_end + 1 for _, _, _, column_end in merges or ()), default=0),
                max(column_styles, default=0),
            ),
        )
        columns: dict[int, tuple[dict, int]] = {}

        def column_format(style_id: int) -> tuple[dict, int]:
            if style_id not in columns:
                fmt = {"valign": "bottom", **(line_format(style_id)[0] or {})}
                columns[style_id] = (fmt, len(json.dumps(fmt)) + LINE_ENTRY_BYTES)
            return columns[style_id]

        cost = sum(
            count * (len(json.dumps(mapped[key])) + CELL_ENTRY_BYTES)
            for key, count in counts.items()
            if mapped[key]
        )
        cost += sum(column_format(column_styles.get(column, 0))[1] for column in range(1, last_column + 1))
        cost += sum(line_format(self.row_styles[index])[1] for _number, index in self._row_order({}))
        if cost > max_bytes:
            return None, 0, 0
        cells: dict[str, dict] = {}
        for number, column, key in self._visits(covers, column_styles, styled_columns):
            if mapped[key]:
                cells[f"{column_label(column - 1)}{number}"] = mapped[key]
        cols = {
            str(column - 1): dict(column_format(column_styles.get(column, 0))[0])
            for column in range(1, last_column + 1)
        }
        rows = {}
        for number, index in self._row_order({}):
            fmt = line_format(self.row_styles[index])[0]
            if fmt:
                rows[str(number - 1)] = fmt
        return {"cells": cells, "cols": cols, "rows": rows}, visited, cost

    def _visits(self, covers, column_styles, styled_columns):
        """Every styled cell ExcelJS's `eachRow` and `eachCell` reach, in row then column order."""
        for number, index in self._row_order(covers):
            row_style = self.row_styles[index] if index >= 0 else 0
            present = self._present(index)
            spans = covers.get(number, ())
            length = max(max(present, default=0), max((right for _, right, _ in spans), default=0))
            is_slave = _slave_check(spans, number)
            if row_style:
                columns = range(1, length + 1)
            elif styled_columns:
                gaps = styled_columns[: bisect.bisect_right(styled_columns, length)]
                columns = sorted(set(present).union(gaps))
            else:
                columns = sorted(present)
            for column in columns:
                if spans and is_slave(column):
                    continue
                if column in present:
                    if present[column]:
                        yield number, column, ("cell", present[column])
                else:
                    column_style = column_styles.get(column, 0)
                    if row_style or column_style:
                        yield number, column, ("gap", row_style, column_style)

    def _row_order(self, covers):
        """(row number, index into the row arrays) in ascending order; -1 for a row only a merge makes.

        A row listed twice keeps its last listing, as ExcelJS does.
        """
        last = {number: index for index, number in enumerate(self.row_numbers)}
        for number in covers:
            last.setdefault(number, -1)
        return sorted(last.items())

    def _present(self, index: int) -> dict[int, int]:
        if index < 0:
            return {}
        end = self.row_starts[index + 1] if index + 1 < len(self.row_starts) else len(self.cell_columns)
        return {
            self.cell_columns[position]: self.cell_styles[position]
            for position in range(self.row_starts[index], end)
        }

    def _style(self, key: tuple, book: BookStyles) -> dict:
        if key[0] == "cell":
            return book.model(key[1]) or {}
        row_style = book.model(key[1]) if key[1] else None
        column_style = book.model(key[2]) if key[2] else None
        return _merged_style(row_style, column_style)

    def _column_styles(self) -> dict[int, int]:
        """ExcelJS's `Column.fromModel`: `<col>`s in `min` order, the first one to reach a column wins."""
        styles: dict[int, int] = {}
        count = 1
        for start, end, style in sorted(self.columns, key=lambda column: column[0]):
            count = max(count, start)
            while count <= end:
                styles[count] = style
                count += 1
        return styles


def _merge_covers(merges) -> dict[int, list[tuple[int, int, int]]]:
    """1-based row -> the merges over it, as (left, right, top) in 1-based columns and rows."""
    covers: dict[int, list[tuple[int, int, int]]] = {}
    for row_start, column_start, row_end, column_end in merges or ():
        for row in range(row_start + 1, row_end + 2):
            covers.setdefault(row, []).append((column_start + 1, column_end + 1, row_start + 1))
    return covers


def _slave_check(spans, row: int):
    """`is_slave(column)` for one row: a merge covers the cell and it is not that merge's top-left.

    Columns must be asked in ascending order. The spans are swept by their left
    edge with a heap of the open spans' right edges, so each ask costs a log of
    the row's merges, not a scan of them.
    """
    ordered = sorted(spans)
    masters: dict[int, int] = {}
    for left, _right, top in spans:
        if top == row:
            masters[left] = masters.get(left, 0) + 1
    open_rights: list[int] = []
    position = 0

    def is_slave(column: int) -> bool:
        nonlocal position
        while position < len(ordered) and ordered[position][0] <= column:
            heapq.heappush(open_rights, ordered[position][1])
            position += 1
        while open_rights and open_rights[0] < column:
            heapq.heappop(open_rights)
        return len(open_rights) > masters.get(column, 0)

    return is_slave


def column_label(index: int) -> str:
    """0 -> A, 25 -> Z, 26 -> AA. Mirrors `colLabel` and `cell_codec._col_label`."""
    label = ""
    index += 1
    while index > 0:
        index, remainder = divmod(index - 1, 26)
        label = chr(65 + remainder) + label
    return label


def column_index(label: str) -> int:
    index = 0
    for character in label:
        index = index * 26 + (ord(character) - 64)
    return index - 1
