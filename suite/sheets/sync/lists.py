"""The tabs of a sheet with their lists of rows and columns, and what one step of a change does to them."""

from collections.abc import Callable, Iterable, Mapping
from dataclasses import dataclass, replace

from suite.sheets.sync import ids
from suite.sheets.sync.ids import Line


@dataclass(frozen=True)
class Tab:
    """One tab, alive or deleted. A name is compared without case, as the formula engine does."""

    name: str
    alive: int
    rows: Line
    cols: Line

    def line(self, axis: str) -> Line:
        """Answer the tab's rows or its columns."""
        return self.rows if axis == "row" else self.cols

    def with_line(self, axis: str, line: Line) -> Tab:
        """Answer the tab with other rows or columns."""
        return replace(self, rows=line) if axis == "row" else replace(self, cols=line)


type Tabs = Mapping[str, Tab]


def live(tabs: Tabs, tab_id: str | None) -> Tab | None:
    """Answer a tab that isn't deleted."""
    tab = tabs.get(tab_id or "")
    return tab if tab and tab.alive else None


def taken_by(tabs: Tabs, name: str) -> str | None:
    """Answer the id of the live tab that has this name."""
    wanted = name.lower()
    return next((tab_id for tab_id, tab in tabs.items() if tab.alive and tab.name.lower() == wanted), None)


def stepped(tabs: Tabs, op: dict, copied_tabs: Callable[[int], Tabs | None]) -> Tabs:
    """Answer the tabs after one step. `copied_tabs(rev)` answers those of the saved copy at `rev`."""
    if op["op"] == "load":
        return copied_tabs(op["rev"]) or tabs

    tab = changed_tab(tabs, op)
    return tabs if tab is None else {**tabs, op["sheet"]: tab}


def replayed(tabs: Tabs, changes: Iterable[dict], copied_tabs: Callable[[int], Tabs | None]) -> Tabs:
    """Answer the tabs after these changes."""
    for change in changes:
        for op in change["ops"]:
            tabs = stepped(tabs, op, copied_tabs)

    return tabs


def changed_tab(tabs: Tabs, op: dict) -> Tab | None:
    """Answer the tab that a step adds or changes, or None when it leaves the lists as they are."""
    kind = op["op"]
    axis = op.get("axis") or ""
    if kind == "tab" and op["do"] == "add":
        rows, cols = (Line([[0, 1, ids.NEW_TAB[axis], 1]]) for axis in ("row", "col"))
        return Tab(op["name"], 1, rows, cols)

    if kind == "tab" and op["do"] == "duplicate":
        source = tabs.get(op["from"])
        return source and replace(source, name=op["name"], alive=1)

    if kind == "restore" and not axis:
        deleted = tabs.get(op["sheet"])
        return deleted and replace(deleted, name=op["name"], alive=1)

    tab = live(tabs, op.get("sheet"))
    if tab is None:
        return None

    if kind == "tab":
        return {"delete": replace(tab, alive=0), "rename": replace(tab, name=op.get("name", ""))}.get(
            op["do"]
        )

    if kind not in {"insert", "delete", "restore", "move"}:
        return None

    line = tab.line(axis)
    if kind == "insert":
        line = line.insert([op["ids"]], op.get("before"))
    elif kind == "move":
        line = line.move(op["ids"], op.get("before"))
    else:
        line = line.mark(op["ids"], int(kind == "restore"))

    return tab.with_line(axis, line)


def is_layout(op: dict) -> bool:
    """Whether the step can change what the references in a formula point at."""
    if op["op"] == "tab":
        return op["do"] in {"rename", "delete"}

    if op["op"] == "name":
        return op.get("before") is not None and (op.get("formula") is None or op.get("to") is not None)

    return op["op"] in {"insert", "delete", "move", "restore", "sort", "load"}
