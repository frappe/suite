"""What is kept about a change that landed, for the changes that were written before they had seen it.

Labels name ranges of ids. Too many ranges become None, which means all of them: that can refuse a change needlessly,
never let one through.
"""

from typing import NotRequired, TypedDict

from suite.sheets.sync import ids
from suite.sheets.sync.changes import Step
from suite.sheets.sync.ids import Runs
from suite.sheets.sync.lists import Tab, Tabs, is_layout, live

LABEL_RUNS = 32
LABEL_PARTS = 64

type Label = Runs | None
type Look = tuple[str, Runs, Runs, str]


class Labels(TypedDict):
    """`layout` is 2 when the change also alters what a formula kept as ids means. `writes` are `[tab, rows, cols,
    is only cell text]`, `sorts` are `[tab, rows, cols]` and `tabs` the tabs it names, where None is all of them.

    `looks` are `[tab, rows, cols, what]` for the formats ("format", which writing a cell can change too), sizes ("row",
    "col") and objects ("put <type>") that it changes, where no runs is all of them; changes saved before they were
    kept have none.
    """

    layout: int
    writes: list[tuple[str | None, Label, Label, int]]
    sorts: list[tuple[str, Label, Label]]
    tabs: list[str | None]
    looks: NotRequired[list[Look]]


EVERYTHING: Labels = {"layout": 2, "writes": [(None, None, None, 0)], "sorts": [], "tabs": [None]}


def ranges_of(op: dict, tabs: Tabs) -> list[tuple[str, Label, Label]]:
    """Answer the cells in an object's range, before and after the step."""
    tab = live(tabs, op["sheet"])
    out: list[tuple[str, Label, Label]] = []
    for value in (op.get("value"), op.get("before")):
        corners = (value or {}).get("range")
        if corners:
            rows = label_between(tab, "row", corners[0], corners[2])
            out.append((op["sheet"], rows, label_between(tab, "col", corners[1], corners[3])))

    return out


def label_between(tab: Tab | None, axis: str, one: str, other: str) -> Label:
    """Label the rows or columns from one id to another; None when either isn't alive."""
    if tab is None:
        return None

    ends = [tab.line(axis).position(one), tab.line(axis).position(other)]
    if ends[0] is None or ends[1] is None:
        return None

    start, end = sorted((ends[0], ends[1]))
    if tab.line(axis).pieces(start, end + 1) > LABEL_PARTS:
        return None

    return label(tab.line(axis).between(start, end + 1))


def looks_of(step: Step) -> list[Look]:
    """Answer the formats, sizes and objects that a step changes. They are kept without null, which marks the changes
    that every read looks into."""
    op, kind = step.op, step.op["op"]
    if kind == "format":
        return [(op["sheet"], every(rows), every(cols), "format") for rows, cols in op["ranges"]]

    if kind == "size":
        runs = every(op["ids"])
        return [(op["sheet"], runs, [], "row")] if op["axis"] == "row" else [(op["sheet"], [], runs, "col")]

    if kind == "put":
        return [(op.get("sheet") or "", [], [], f"put {op['type']}")]

    if kind in {"set", "paste"}:
        return [(cells.tab, every(cells.rows), every(cells.cols), "format") for cells in step.cells]

    return []


def every(runs: Label) -> Runs:
    """Answer the runs as a look keeps them: none for all of them."""
    return label(runs) or []


def add_labels(labels: Labels, step: Step, tabs: Tabs) -> None:
    """Add what one step does to its change's labels, with the lists as they are before it."""
    op, kind = step.op, step.op["op"]
    labels.setdefault("looks", []).extend(looks_of(step))
    if is_layout(op):
        labels["layout"] = max(labels["layout"], 2 if kind in {"move", "name"} else 1)

    named = {"load": None, "name": ""}.get(kind, op.get("sheet") or "")
    if named not in labels["tabs"]:
        labels["tabs"].append(named)

    if kind in {"set", "paste"}:
        is_text = int(kind == "set")
        labels["writes"] += [
            (cells.tab, label(cells.rows), label(cells.cols), is_text) for cells in step.cells
        ]
    elif kind == "put":
        labels["writes"] += [(tab, rows, cols, 0) for tab, rows, cols in ranges_of(op, tabs)]
    elif kind == "restore":
        runs = label(op.get("ids"))
        axis = op.get("axis")
        labels["writes"].append(
            (op["sheet"], runs if axis == "row" else None, runs if axis == "col" else None, 0)
        )
    elif kind == "load":
        labels["writes"].append((None, None, None, 0))
    elif kind == "sort":
        rows, cols = label(op["rows"]), label(op.get("cols"))
        labels["sorts"].append((op["sheet"], rows, cols))
        labels["writes"].append((op["sheet"], rows, cols, 0))


def shortened(labels: Labels) -> Labels:
    """Answer labels that others are checked against quickly: too many parts become the whole of each tab they are in.
    Looks are shortened apart, so that they never widen the cells a change wrote.

    The tabs keep their names: None among them means that a saved copy replaced everything, which nothing else may say.
    """
    looks = labels.get("looks", [])
    if parts_of(looks) > LABEL_PARTS:
        looks = [(tab, [], [], what) for tab, what in dict.fromkeys((tab, what) for tab, _, _, what in looks)]

    labels = {**labels, "looks": looks}
    if weight(labels) - parts_of(looks) <= LABEL_PARTS:
        return labels

    texts: dict[str | None, int] = {}
    for tab, _, _, is_text in labels["writes"]:
        texts[tab] = min(is_text, texts.get(tab, 1))

    writes: list[tuple[str | None, Label, Label, int]] = [
        (tab, None, None, text) for tab, text in texts.items()
    ]
    sorts: list[tuple[str, Label, Label]] = [
        (tab, None, None) for tab in {tab for tab, _, _ in labels["sorts"]}
    ]
    return {**labels, "writes": writes, "sorts": sorts}


def weight(labels: Labels) -> int:
    """Count the parts that a check against these labels can have to look at."""
    cells = [(rows, cols) for _, rows, cols, _ in labels["writes"]]
    cells += [(rows, cols) for _, rows, cols in labels["sorts"]]
    return (
        len(labels["tabs"])
        + parts_of(labels.get("looks", []))
        + sum(1 + len(rows or ()) + len(cols or ()) for rows, cols in cells)
    )


def parts_of(looks: list[Look]) -> int:
    """Count the parts of looks."""
    return sum(1 + len(rows) + len(cols) for _, rows, cols, _ in looks)


def label(runs: Label) -> Label:
    """Answer the runs as a label: None, which means all, when there are too many."""
    return runs if runs is None or len(runs) <= LABEL_RUNS else None


def meet(one: Label, other: Label) -> bool:
    """Whether two labels have an id in common."""
    return one is None or other is None or ids.meet(one, other)
