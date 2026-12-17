"""One change as a browser sends it: its shape is checked, and what its steps name is worked out from their contents.

This is everything that takes time on a big change, so a save does it before it locks the sheet. What a browser says
about its own change is never read: no label, no list and no claim that a text is or isn't a formula.
"""

import re
from collections.abc import Callable, Iterable
from dataclasses import dataclass
from typing import Any, Literal

from suite.sheets.sync import ids
from suite.sheets.sync.ids import Line, Runs, parse_id

VERSION = 1
ID = re.compile(r"(0|[1-9]\d{0,9})\.([1-9]\d{0,14})", re.ASCII)
NUMBER = re.compile(r"[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?%?", re.ASCII)
BROWSER_MAX = 2**32 - 1
COUNTER_MAX = 10**15
REV_MAX = 2**53
NAME_MAX = 140
TEXT_FIELDS = ("op", "sheet", "from", "axis", "do", "type")
WHOLE_SHEET_TYPES = {"dateOrder"}

type Formula = Literal["text", "ids"]


class Malformed(Exception):
    """A step without the fields its kind has."""


@dataclass(frozen=True)
class Cells:
    """Cells of one tab, as the rows and the columns they are in."""

    tab: str
    rows: Runs
    cols: Runs


@dataclass(frozen=True)
class Step:
    """One step with what its contents name: its cells, and whether they hold formulas as text or as ids."""

    op: dict
    cells: tuple[Cells, ...] = ()
    formula: Formula | None = None

    @property
    def runs(self) -> int:
        """Count the runs of ids that it names."""
        named = [self.op.get(name) or () for name in ("ids", "rows", "cols")]
        named += [runs or () for one in self.op.get("ranges") or () for runs in one]
        return sum(1 + len(runs) for runs in named) + sum(len(one.rows) + len(one.cols) for one in self.cells)


@dataclass(frozen=True)
class Change:
    """One user action, which lands whole or not at all. A `checked` one carries the text its cells had at `frame`."""

    frame: int
    steps: tuple[Step, ...]
    checked: bool = False


def read_change(change: dict) -> Change:
    """Check a change's shape and read what its steps name, or raise `Malformed`."""
    ops: Any = change.get("ops")
    require(is_count(change.get("frame")) and isinstance(ops, list))
    return Change(change["frame"], tuple(read_step(op) for op in ops), change.get("checked") == 1)


def read_step(op: Any) -> Step:
    """Check one step's shape and read what it names."""
    require(isinstance(op, dict))
    require(all(op.get(name) is None or isinstance(op[name], str) for name in TEXT_FIELDS))
    require(op.get("op") in READERS)
    is_setting = op["op"] == "put" and op.get("sheet") is None and op.get("type") in WHOLE_SHEET_TYPES
    require(is_setting or op["op"] in {"name", "load"} or is_id(op.get("sheet")))

    return READERS[op["op"]](op)


def read_cells(op: dict) -> Step:
    """`set` and `paste`: cells one by one, or a block of rows and columns with its texts row by row."""
    if "cells" in op:
        require(not op.keys() & {"rows", "cols", "texts"})
        check_cells(op["cells"])
        named = [named_cells(op["sheet"], op["cells"])]
        texts = [part for cell in op["cells"] for part in (cell[2], cell[4] if len(cell) > 4 else None)]
    else:
        require(is_runs(op.get("rows")) and is_runs(op.get("cols")))
        shape = ids.count_of(op["rows"]), ids.count_of(op["cols"])
        require(is_block(op.get("texts"), shape))
        blocks = [op["texts"]]
        for name in ("fmts", "before"):
            if op.get(name) is not None:
                require(is_block(op[name], shape))

        if op.get("before") is not None:
            blocks.append(op["before"])

        named = [Cells(op["sheet"], op["rows"], op["cols"])]
        texts = [text for block in blocks for row in block for text in row]

    cut = op.get("cut")
    if cut is not None:
        require(op["op"] == "paste" and isinstance(cut, dict) and is_id(cut.get("sheet")))
        check_cells(cut.get("cells"))
        texts += [cell[2] for cell in cut["cells"]]
        named.append(named_cells(cut["sheet"], cut["cells"]))

    require(op.get("clip") is None or is_count(op["clip"]))
    return Step(op, tuple(named), formula_in(texts))


def read_format(op: dict) -> Step:
    """`format`: ranges of rows and columns, where none means all."""
    ranges: Any = op.get("ranges")
    require(isinstance(ranges, list) and isinstance(op.get("set"), dict))
    for one in ranges:
        require(
            isinstance(one, list) and len(one) == 2 and all(runs is None or is_runs(runs) for runs in one)
        )

    expect = op.get("expect")
    require(expect is None or (isinstance(expect, dict) and isinstance(expect.get("prop"), str)))
    return Step(op)


def read_lines(op: dict) -> Step:
    """`size`, `delete` and `move`: rows or columns."""
    require(op.get("axis") in ids.GRID and is_runs(op.get("ids")))
    require(is_id_or_none(op, "before"))
    return Step(op)


def read_insert(op: dict) -> Step:
    """`insert`: one run of new ids."""
    require(op.get("axis") in ids.GRID and is_runs([op.get("ids")]) and is_id_or_none(op, "before"))
    return Step(op)


def read_restore(op: dict) -> Step:
    """`restore`: deleted rows, columns or a tab, with their contents."""
    if op.get("axis") is None:
        require(is_name(op.get("name")))
    else:
        require(op["axis"] in ids.GRID and is_runs(op.get("ids")))
        require(all(op.get(name) is None or is_count(op[name]) for name in ("inside", "kept")))

    cells = op.get("cells") or []
    check_cells(cells)
    if op.get("axis"):
        restored = ids.runs_of({cell[0 if op["axis"] == "row" else 1] for cell in cells})
        require(Line([*run, 1] for run in op["ids"]).all_are(1, restored))

    return Step(op, formula=formula_in(cell[2] for cell in cells))


def read_sort(op: dict) -> Step:
    """`sort`: rows, the columns that move with them or none for all, and the new order."""
    cols = op.get("cols")
    order: Any = op.get("order")
    require(is_runs(op.get("rows")) and (cols is None or is_runs(cols)) and isinstance(order, list))
    require(all(type(at) is int for at in order))
    require(len(order) == ids.count_of(op["rows"]) and sorted(order) == list(range(len(order))))
    return Step(op)


def read_tab(op: dict) -> Step:
    """`tab`: add, delete, rename, duplicate or move one."""
    require(op.get("do") in {"add", "delete", "rename", "duplicate", "move"} and is_id_or_none(op, "before"))
    if op["do"] in {"add", "rename", "duplicate"}:
        require(is_name(op.get("name")))

    if op["do"] == "duplicate":
        require(is_id(op.get("from")))

    return Step(op)


def read_name(op: dict) -> Step:
    """`name`: a defined name, whose formula counts as formula text."""
    require(isinstance(op.get("name"), str))
    return Step(op, formula="text")


def read_put(op: dict) -> Step:
    """`put`: one object, which can have a formula and, unless it is for the whole sheet, a range between corners."""
    texts = []
    for name in ("value", "before"):
        value = op.get(name)
        if value is None:
            continue

        require(isinstance(value, dict))
        texts.append(value.get("formula"))
        corners = value.get("range")
        require(corners is None or op.get("sheet") is not None)
        require(
            corners is None or (isinstance(corners, list) and len(corners) == 4 and all(map(is_id, corners)))
        )

    for name in ("added", "taken"):
        lines: Any = op.get(name)
        require(
            lines is None
            or (
                isinstance(lines, dict)
                and all(axis in ids.GRID and is_runs(runs) for axis, runs in lines.items())
            )
        )
    return Step(op, formula=formula_in(texts))


def read_load(op: dict) -> Step:
    """`load`: replace everything with a saved copy."""
    require(is_count(op.get("rev")))
    return Step(op)


READERS: dict[str, Callable[[dict], Step]] = {
    "set": read_cells,
    "paste": read_cells,
    "format": read_format,
    "size": read_lines,
    "insert": read_insert,
    "delete": read_lines,
    "move": read_lines,
    "restore": read_restore,
    "sort": read_sort,
    "tab": read_tab,
    "name": read_name,
    "put": read_put,
    "load": read_load,
}


def formula_in(texts: Iterable[object]) -> Formula | None:
    """Whether the texts hold a formula as text, or only as a list of ids; raise `Malformed` for another value."""
    found: Formula | None = None
    for text in texts:
        if isinstance(text, str):
            if text[:1] in {"=", "+", "-"} and found != "text" and not NUMBER.fullmatch(text):
                found = "text"
        elif text is not None:
            require(isinstance(text, list))
            found = found or "ids"

    return found


def named_cells(tab: str, cells: list) -> Cells:
    """Answer the rows and the columns that single cells are in."""
    return Cells(tab, ids.runs_of({cell[0] for cell in cells}), ids.runs_of({cell[1] for cell in cells}))


def require(is_right: object) -> None:
    """Raise `Malformed` unless the check holds."""
    if not is_right:
        raise Malformed


def check_cells(cells: Any) -> None:
    """Raise `Malformed` unless each cell is `[row, column, text, ...]`."""
    require(isinstance(cells, list))
    seen_ids: set[object] = set()
    for cell in cells:
        require(isinstance(cell, list) and 3 <= len(cell) <= 5)
        require(isinstance(cell[0], str) and isinstance(cell[1], str))
        seen_ids.update(cell[:2])

    require(all(map(is_id, seen_ids)))


def is_block(block: object, shape: tuple[int, int]) -> bool:
    """Whether a block holds one value for each row and column."""
    rows, cols = shape
    return (
        isinstance(block, list)
        and len(block) == rows
        and all(isinstance(row, list) and len(row) == cols for row in block)
    )


def is_runs(runs: object) -> bool:
    """Whether these are runs of ids, each id once."""
    return isinstance(runs, list) and bool(runs) and all(map(is_run, runs)) and not ids.repeats(runs)


def is_run(run: object) -> bool:
    """Whether this is `[browser, first, count]`."""
    if not isinstance(run, list) or len(run) != 3 or any(type(part) is not int for part in run):
        return False

    browser, first, count = run
    return 0 <= browser <= BROWSER_MAX and first >= 1 and count >= 1 and first + count <= COUNTER_MAX


def is_id(text: object) -> bool:
    """Whether this is an id, written in its one form."""
    return isinstance(text, str) and bool(ID.fullmatch(text)) and parse_id(text)[0] <= BROWSER_MAX


def is_id_or_none(op: dict, name: str) -> bool:
    """Whether the step has this field as an id or null."""
    return op.get(name) is None or is_id(op[name])


def is_name(text: object) -> bool:
    """Whether this can be a tab's name."""
    return isinstance(text, str) and 0 < len(text) <= NAME_MAX


def is_count(number: object) -> bool:
    """Whether this is a whole number that a browser can hold exactly."""
    return type(number) is int and 0 <= number < REV_MAX
