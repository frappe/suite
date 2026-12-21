"""What the server checks before a change lands (the sync plan, §4), from ids, lists and labels only.

`land` goes through a change step by step and answers the sheet's new lists with the change's labels, or raises
`Refused` at the first step that can't land. After `a`, `b`, `c`, `d` or `e` a browser gets the changes it missed,
adjusts its own and sends them again. The other reasons need another name, or go to its user.
"""

from collections.abc import Callable
from dataclasses import dataclass, replace

from suite.sheets.sync import ids
from suite.sheets.sync.changes import Change, Step
from suite.sheets.sync.ids import GRID, parse_id
from suite.sheets.sync.labels import (
    Label,
    Labels,
    add_labels,
    label,
    looks_of,
    meet,
    ranges_of,
    shortened,
    weight,
)
from suite.sheets.sync.lists import Tab, Tabs, is_layout, live, stepped, taken_by

TABS_MAX = 1000
LIST_RUNS_MAX = 300_000
WORK_MAX = 3_000_000
STEP_WORK = 100
RELAXED_AFTER = 2


class Refused(Exception):
    """The change can't land, because of its step `step` when that isn't None."""

    def __init__(self, reason: str, step: int | None = None) -> None:
        super().__init__(reason)
        self.reason = reason
        self.step = step


class TooMuch(Refused):
    """One push would keep the sheet locked for too long."""


class Work:
    """What one push may still make the server do while the sheet is locked.

    Going through lists and comparing with what a change missed are counted apart: a change that has too much to
    compare can land once its browser has caught up, and one that needs too much of the lists never can.
    """

    def __init__(self) -> None:
        self.lists = self.labels = WORK_MAX

    def on_lists(self, pieces: int) -> None:
        """Count pieces of lists and runs of ids."""
        self.lists -= pieces
        if self.lists < 0:
            raise TooMuch("size")

    def on_labels(self, parts: int) -> None:
        """Count parts of labels."""
        self.labels -= parts
        if self.labels < 0:
            raise TooMuch("a")


@dataclass(frozen=True)
class Sheet:
    """A sheet as a change finds it. `labels_since(rev)` answers the labels of the changes after `rev`, and
    `copied_tabs(rev)` the tabs of the saved copy at `rev`, or None without one."""

    tabs: Tabs
    head_rev: int
    trimmed_rev: int
    last_layout_rev: int
    labels_since: Callable[[int], list[Labels]]
    copied_tabs: Callable[[int], Tabs | None]
    work: Work


@dataclass(frozen=True)
class Sender:
    """The browser that sent a change: its number, the last counter it used in an id and how often this was refused."""

    browser: int
    last_id: int
    tries: int


@dataclass(frozen=True)
class Landed:
    """What a change leaves behind: the lists, its labels and the last counter its browser has used."""

    tabs: Tabs
    labels: Labels
    last_id: int


def land(change: Change, sheet: Sheet, sender: Sender) -> Landed:
    """Answer what the change leaves behind, or raise `Refused`."""
    if change.frame < sheet.trimmed_rev:
        raise Refused("old")

    if change.frame > sheet.head_rev:
        raise Refused("frame")

    tabs = sheet.tabs
    labels: Labels = {"layout": 0, "writes": [], "sorts": [], "tabs": [], "looks": []}
    for at, step in enumerate(change.steps):
        sheet.work.on_lists(STEP_WORK + step.runs + size_of_lists(tabs, step))
        check = Check(step, change.frame, tabs, sheet, sender, change.checked)
        reason = next((reason for rule in RULES if (reason := rule(check))), None)
        if reason:
            raise Refused(reason, at)

        if check.new_ids:
            _, first, count = check.new_ids
            sender = replace(sender, last_id=first + count - 1)

        add_labels(labels, step, tabs)
        tabs = stepped(tabs, step.op, sheet.copied_tabs)
        changed = tabs.get(step.op.get("sheet", ""))
        if changed and max(len(changed.rows.runs), len(changed.cols.runs)) > LIST_RUNS_MAX:
            raise Refused("size", at)

    return Landed(tabs, shortened(labels), sender.last_id)


def size_of_lists(tabs: Tabs, step: Step) -> int:
    """Count the pieces of the lists that the step changes or copies."""
    if not is_layout(step.op) and step.op["op"] != "tab":
        return 0

    named = (tabs.get(step.op.get(name) or "") for name in ("sheet", "from"))
    return len(tabs) + sum(len(tab.rows.runs) + len(tab.cols.runs) for tab in named if tab)


@dataclass(frozen=True)
class Check:
    """One step against the sheet as the steps before it leave it."""

    step: Step
    frame: int
    tabs: Tabs
    sheet: Sheet
    sender: Sender
    checked: bool = False

    @property
    def op(self) -> dict:
        """The step as it was sent."""
        return self.step.op

    @property
    def kind(self) -> str:
        """What the step does."""
        return self.step.op["op"]

    @property
    def tab(self) -> Tab | None:
        """The live tab it is for."""
        return live(self.tabs, self.op.get("sheet"))

    @property
    def new_ids(self) -> list[int] | None:
        """The run of ids that the step makes up."""
        if self.kind == "insert":
            return self.op["ids"]

        if self.kind == "tab" and self.op["do"] in {"add", "duplicate"}:
            return [*parse_id(self.op["sheet"]), 1]

        return None

    def missed(self, named: int = 1) -> list[Labels]:
        """The labels of the changes that the step was written without, to compare with `named` runs of ids."""
        labels = self.sheet.labels_since(self.frame)
        self.sheet.work.on_labels(len(labels))
        self.sheet.work.on_labels(named * sum(map(weight, labels)))
        return labels


def new_ids_are_new(check: Check) -> str | None:
    """Ids it makes up are the sender's own, and past every one it has used."""
    new_ids = check.new_ids
    if new_ids and (new_ids[0] != check.sender.browser or new_ids[1] <= check.sender.last_id):
        return "id"

    return None


def tab_name_is_free(check: Check) -> str | None:
    """No other tab has the name it gives, and the tab it renames still has the name its author saw."""
    op = check.op
    names_tab = check.kind == "tab" and op["do"] in {"add", "duplicate", "rename"}
    if names_tab or (check.kind == "restore" and not op.get("axis")):
        if taken_by(check.tabs, op["name"]) not in {None, op["sheet"]}:
            return "name"

    if names_tab and op["do"] == "rename" and check.tab and check.tab.name != op.get("was"):
        return "was"

    return None


def a_tab_is_left(check: Check) -> str | None:
    """It doesn't delete the last tab."""
    deletes = check.kind == "tab" and check.op["do"] == "delete" and check.tab
    if deletes and sum(tab.alive for tab in check.tabs.values()) == 1:
        return "last-tab"

    return None


def a_line_is_left(check: Check) -> str | None:
    """It doesn't delete every row or every column of a tab."""
    if check.kind != "delete" or not check.tab:
        return None

    line = check.tab.line(check.op["axis"])
    return "last-line" if ids.count_of(check.op["ids"]) >= line.length else None


def formulas_are_current(check: Check) -> str | None:
    """Rule a: no formula text is from before a layout change, and none kept as ids from before a move."""
    if check.step.formula is None:
        return None

    frame = check.frame
    if check.kind == "paste" and check.op.get("clip") is not None:
        frame = min(frame, check.op["clip"])

    if check.sheet.last_layout_rev <= frame:
        return None

    if check.step.formula == "text" or frame < check.sheet.trimmed_rev:
        return "a"

    missed = check.sheet.labels_since(frame)
    check.sheet.work.on_labels(len(missed))
    return "a" if any(labels["layout"] > 1 for labels in missed) else None


def cells_were_not_sorted(check: Check) -> str | None:
    """Rule b: no sort it missed moved a cell that it names, or a whole row that it names."""
    if check.sheet.last_layout_rev <= check.frame:
        return None

    named = named_by(check)
    if not named:
        return None

    named_runs = sum(1 + len(rows or ()) + len(cols or ()) for _, rows, cols, _ in named)
    for missed in check.missed(named_runs):
        for tab, rows, cols in missed["sorts"]:
            for named_tab, named_rows, named_cols, is_whole in named:
                same_cols = cols is None if is_whole else meet(named_cols, cols)
                if tab == named_tab and same_cols and meet(named_rows, rows):
                    return "b"

    return None


def checked_cells_were_not_written(check: Check) -> str | None:
    """A checked change's cells were not written by a change it missed, as their text then isn't what it checked."""
    if not check.checked or check.kind not in {"set", "paste"} or check.frame == check.sheet.head_rev:
        return None

    named = named_by(check)
    named_runs = sum(1 + len(rows or ()) + len(cols or ()) for _, rows, cols, _ in named)
    for missed in check.missed(named_runs):
        for tab, rows, cols, _ in missed["writes"]:
            for named_tab, named_rows, named_cols, _ in named:
                if tab in {None, named_tab} and meet(rows, named_rows) and meet(cols, named_cols):
                    return "written"

    return None


def checked_looks_were_not_changed(check: Check) -> str | None:
    """A checked change's formats, sizes and objects were not changed by a change it missed, as a step that finds them
    other than it expects would land only in part."""
    if (
        not check.checked
        or check.kind not in {"format", "size", "put"}
        or check.frame == check.sheet.head_rev
    ):
        return None

    named = looks_of(check.step)
    for missed in check.missed(sum(1 + len(rows) + len(cols) for _, rows, cols, _ in named)):
        if None in missed["tabs"]:
            return "looks"

        for tab, rows, cols, what in missed.get("looks", []):
            for named_tab, named_rows, named_cols, named_what in named:
                same_look = tab == named_tab and what == named_what
                if (
                    same_look
                    and meet(rows or None, named_rows or None)
                    and meet(cols or None, named_cols or None)
                ):
                    return "looks"

    return None


def named_ids_are_alive(check: Check) -> str | None:
    """Rule c: every row, column and tab it names is alive. What a restore names is deleted instead."""
    if check.kind != "restore":
        return None if is_alive(check) else "c"

    axis = check.op.get("axis")
    if axis:
        is_deleted = bool(check.tab and check.tab.line(axis).all_are(0, check.op["ids"]))
    else:
        tab = check.tabs.get(check.op["sheet"])
        is_deleted = bool(tab and not tab.alive)

    replaced_since = is_deleted and any(None in missed["tabs"] for missed in check.missed())
    return None if is_deleted and not replaced_since else "restore"


def copy_exists(check: Check) -> str | None:
    """The saved copy it loads is there."""
    return "copy" if check.kind == "load" and check.sheet.copied_tabs(check.op["rev"]) is None else None


def grid_has_room(check: Check) -> str | None:
    """The tab stays within the grid, and the sheet within `TABS_MAX` tabs."""
    if check.kind == "tab" and check.new_ids and len(check.tabs) >= TABS_MAX:
        return "grid"

    if not check.tab or check.kind not in {"insert", "restore"} or not check.op.get("axis"):
        return None

    axis = check.op["axis"]
    added = check.op["ids"][2] if check.kind == "insert" else ids.count_of(check.op["ids"])
    return "grid" if check.tab.line(axis).length + added > GRID[axis] else None


def sorted_rows_are_current(check: Check) -> str | None:
    """Rule d: a sort's rows are still the rows between its ends, and nothing it missed wrote in them.

    A sort that was refused `RELAXED_AFTER` times no longer minds cell text, or it would never land on a busy sheet.
    """
    if check.kind != "sort" or not check.tab:
        return None

    rows, cols = check.op["rows"], check.op.get("cols")
    start = check.tab.rows.position(f"{rows[0][0]}.{rows[0][1]}")
    if start is None or check.tab.rows.between(start, start + ids.count_of(rows)) != ids.joined(rows):
        return "d"

    is_relaxed = check.sender.tries >= RELAXED_AFTER
    sorted_rows, sorted_cols = label(rows), label(cols)
    for missed in check.missed(1 + len(sorted_rows or ()) + len(sorted_cols or ())):
        for tab, written_rows, written_cols, is_text in missed["writes"]:
            if is_relaxed and is_text:
                continue

            same_tab = tab is None or tab == check.op["sheet"]
            if same_tab and meet(written_rows, sorted_rows) and meet(written_cols, sorted_cols):
                return "d"

    return None


def undone_lines_are_untouched(check: Check) -> str | None:
    """The undo of an insert or a new tab missed nothing that names what it deletes."""
    if not check.op.get("if_empty") or check.kind not in {"tab", "delete"}:
        return None

    tab_id = check.op["sheet"]
    if check.kind == "tab":
        touched = any(tab in {None, tab_id} for missed in check.missed() for tab in missed["tabs"])
        return "e" if touched else None

    deleted = label(check.op["ids"])
    for missed in check.missed(1 + len(deleted or ())):
        for tab, rows, cols, _ in missed["writes"]:
            if tab in {None, tab_id} and meet(rows if check.op["axis"] == "row" else cols, deleted):
                return "e"

    return None


RULES: tuple[Callable[[Check], str | None], ...] = (
    new_ids_are_new,
    tab_name_is_free,
    a_tab_is_left,
    formulas_are_current,
    cells_were_not_sorted,
    checked_cells_were_not_written,
    checked_looks_were_not_changed,
    named_ids_are_alive,
    a_line_is_left,
    copy_exists,
    grid_has_room,
    sorted_rows_are_current,
    undone_lines_are_untouched,
)


def is_alive(check: Check) -> bool:
    """Whether every row, column and tab that the step names is alive."""
    op, tab = check.op, check.tab
    if check.kind in {"name", "load"} or (check.kind == "put" and op.get("sheet") is None):
        return True

    if check.kind == "tab":
        named = {"add": None, "duplicate": op.get("from")}.get(op["do"], op["sheet"])
        return all(one is None or live(check.tabs, one) for one in (op.get("before"), named))

    if tab is None:
        return False

    if check.kind in {"set", "paste"}:
        return all(are_alive(check.tabs, cells.tab, cells.rows, cells.cols) for cells in check.step.cells)

    if check.kind == "format":
        return all(are_alive(check.tabs, op["sheet"], rows, cols) for rows, cols in op["ranges"])

    if check.kind == "sort":
        return are_alive(check.tabs, op["sheet"], op["rows"], op.get("cols"))

    if check.kind == "put":
        corners = (op.get("value") or {}).get("range")
        return not corners or is_range_alive(tab, corners)

    line = tab.line(op["axis"])
    before = op.get("before")
    if before is not None and not line.has(before):
        return False

    if check.kind == "insert":
        return True

    moves_before_itself = (
        check.kind == "move" and before is not None and ids.meet(op["ids"], [[*parse_id(before), 1]])
    )
    return not moves_before_itself and line.all_are(1, op["ids"])


def are_alive(tabs: Tabs, tab_id: str, rows: Label, cols: Label) -> bool:
    """Whether a tab and these rows and columns of it are alive; None names none."""
    tab = live(tabs, tab_id)
    return bool(
        tab and (rows is None or tab.rows.all_are(1, rows)) and (cols is None or tab.cols.all_are(1, cols))
    )


def is_range_alive(tab: Tab, corners: list[str]) -> bool:
    """Whether the rows and columns of a range's corners are alive."""
    return all(tab.rows.has(row) for row in corners[::2]) and all(tab.cols.has(col) for col in corners[1::2])


def named_by(check: Check) -> list[tuple[str, Label, Label, bool]]:
    """Answer the cells that the step names, as tab, rows, columns and whether it names whole rows."""
    op = check.op
    if check.kind in {"set", "paste"}:
        return [(cells.tab, label(cells.rows), label(cells.cols), False) for cells in check.step.cells]

    if check.kind == "format":
        return [
            (op["sheet"], label(rows), label(cols), False) for rows, cols in op["ranges"] if rows and cols
        ]

    if check.kind == "put":
        return [(tab, rows, cols, False) for tab, rows, cols in ranges_of(op, check.tabs)]

    if check.kind in {"insert", "delete", "move"} and op["axis"] == "row":
        rows = [] if check.kind == "insert" else list(op["ids"])
        if op.get("before") is not None:
            rows.append([*parse_id(op["before"]), 1])

        return [(op["sheet"], label(rows), None, True)]

    return []
