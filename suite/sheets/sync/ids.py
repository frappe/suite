"""Row and column ids, `<browser number>.<counter>`, and the ordered list a tab keeps of them.

Ids travel as runs `[browser, first, count]`. A `Line` keeps every row or column of a tab as runs with a fourth
part, 1 while those ids are alive and 0 once deleted, so a deleted id keeps its place.
"""

from bisect import bisect_left, bisect_right
from collections import defaultdict
from collections.abc import Iterable, Iterator
from functools import cached_property
from itertools import accumulate, pairwise
from operator import itemgetter

GRID = {"row": 1_048_576, "col": 16_384}
NEW_TAB = {"row": 500_000, "col": 8_192}

type Runs = list[list[int]]


def parse_id(text: str) -> tuple[int, int]:
    """Read an id as its browser number and counter."""
    browser, _, counter = text.partition(".")
    return int(browser), int(counter)


def runs_of(ids: Iterable[str]) -> Runs:
    """Answer the distinct `ids` as runs, sorted."""
    return joined([browser, counter, 1] for browser, counter in sorted({parse_id(text) for text in ids}))


def joined(runs: Iterable[Iterable[int]]) -> Runs:
    """Join each run that continues the one before it."""
    out: Runs = []
    for browser, first, count, *alive in runs:
        last = out[-1] if out else None
        if last and last[0] == browser and last[1] + last[2] == first and last[3:] == alive:
            last[2] += count
        else:
            out.append([browser, first, count, *alive])

    return out


def count_of(runs: Runs) -> int:
    """Count the ids in `runs`."""
    return sum(run[2] for run in runs)


def meet(one: Runs, other: Runs) -> bool:
    """Whether an id is in both."""
    return any(a[0] == b[0] and a[1] < b[1] + b[2] and b[1] < a[1] + a[2] for a in one for b in other)


def repeats(runs: Runs) -> bool:
    """Whether an id is in `runs` twice."""
    in_order = sorted(runs)
    return any(a[0] == b[0] and b[1] < a[1] + a[2] for a, b in pairwise(in_order))


class Spans:
    """Runs that name each id once, looked up by browser number and counter."""

    def __init__(self, runs: Iterable[list[int]]) -> None:
        self.by_browser: dict[int, list[tuple[int, int, int]]] = defaultdict(list)
        for at, (browser, first, count, *_) in enumerate(runs):
            self.by_browser[browser].append((first, first + count, at))

        for spans in self.by_browser.values():
            spans.sort()

    def within(self, browser: int, first: int, end: int) -> Iterator[tuple[int, int, int]]:
        """Answer the parts of `first` to `end` that are in a run, as first, end and that run's place."""
        spans = self.by_browser.get(browser, [])
        at = max(bisect_right(spans, first, key=itemgetter(0)) - 1, 0)
        while at < len(spans) and spans[at][0] < end:
            low, high = max(first, spans[at][0]), min(end, spans[at][1])
            if low < high:
                yield low, high, spans[at][2]

            at += 1


class Line:
    """The rows or columns of one tab, in order. It never changes: an edit answers a new one."""

    def __init__(self, runs: Iterable[Iterable[int]]) -> None:
        self.runs = joined(runs)

    @cached_property
    def spans(self) -> Spans:
        """The runs, looked up by id."""
        return Spans(self.runs)

    @cached_property
    def starts(self) -> list[int]:
        """The count of live ids before each run, and before the end."""
        return list(accumulate((count if alive else 0 for _, _, count, alive in self.runs), initial=0))

    @property
    def length(self) -> int:
        """How many live ids there are."""
        return self.starts[-1]

    @cached_property
    def states(self) -> Runs:
        """The runs in order of id, so that ids in a row with one state are one run."""
        return joined(sorted(self.runs))

    def all_are(self, alive: int, runs: Runs) -> bool:
        """Whether every id in `runs` is in the line, alive (1) or deleted (0)."""
        for browser, first, count in runs:
            at = bisect_right(self.states, [browser, first], key=itemgetter(slice(2))) - 1
            found = self.states[at] if at >= 0 else [browser, first, 0, alive]
            if found[0] != browser or found[3] != alive or first + count > found[1] + found[2]:
                return False

        return True

    def has(self, text: str) -> bool:
        """Whether the id is alive."""
        return self.all_are(1, [[*parse_id(text), 1]])

    def position(self, text: str) -> int | None:
        """Count the live ids before a live id; None when it isn't alive."""
        browser, counter = parse_id(text)
        for _, _, at in self.spans.within(browser, counter, counter + 1):
            _, first, _, alive = self.runs[at]
            return self.starts[at] + counter - first if alive else None

        return None

    def pieces(self, start: int, end: int) -> int:
        """Count the runs from position `start` up to `end`."""
        return bisect_left(self.starts, end) - bisect_right(self.starts, start) + 1

    def between(self, start: int, end: int) -> Runs:
        """Answer the live ids from position `start` up to `end`, as runs."""
        out: Runs = []
        for at in range(bisect_right(self.starts, start) - 1, len(self.runs)):
            before = self.starts[at]
            if before >= end:
                break

            browser, first, count, alive = self.runs[at]
            low, high = max(start, before), min(end, before + count)
            if alive and low < high:
                out.append([browser, first + low - before, high - low])

        return joined(out)

    def insert(self, runs: Runs, before: str | None) -> Line:
        """Put new ids before an id, or at the end."""
        return self.placed([[*run, 1] for run in runs], before)

    def mark(self, runs: Runs, alive: int) -> Line:
        """Make the ids in `runs` alive (1) or deleted (0)."""
        return Line([*run[:3], run[3] if place is None else alive] for run, place in self.cut(runs))

    def move(self, runs: Runs, before: str | None) -> Line:
        """Put the ids in `runs`, in that order, before an id or at the end."""
        taken: list[tuple[int, list[int]]] = []
        left: Runs = []
        for run, place in self.cut(runs):
            if place is None:
                left.append(run)
            else:
                taken.append((place, run))

        taken.sort(key=lambda piece: (piece[0], piece[1][1]))
        return Line(left).placed([run for _, run in taken], before)

    def forget(self, runs: Runs) -> Line:
        """Drop the deleted ids in `runs`."""
        return Line(run for run, place in self.cut(runs) if place is None or run[3])

    def placed(self, runs: Runs, before: str | None) -> Line:
        """Put `runs` before an id, alive or deleted, or at the end."""
        if before is None:
            return Line([*self.runs, *runs])

        out: Runs = []
        waiting = runs
        for run, place in self.cut([[*parse_id(before), 1]]):
            if place is not None:
                out += waiting
                waiting = []

            out.append(run)

        return Line([*out, *waiting])

    def cut(self, runs: Runs) -> Iterator[tuple[list[int], int | None]]:
        """Answer the line cut where `runs` begin and end, each piece with its place in `runs`, if it is in one."""
        spans = Spans(runs)
        for browser, first, count, alive in self.runs:
            at = first
            for low, high, place in spans.within(browser, first, first + count):
                if at < low:
                    yield [browser, at, low - at, alive], None

                yield [browser, low, high - low, alive], place
                at = high

            if at < first + count:
                yield [browser, at, first + count - at, alive], None
