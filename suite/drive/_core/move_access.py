"""How a move changes who can reach what moves, and whether the mover may change it."""

import dataclasses
from collections import defaultdict
from collections.abc import Iterable, Mapping
from copy import copy
from datetime import datetime
from functools import cached_property
from typing import NamedTuple, cast

import frappe
from frappe import _
from frappe.utils import now_datetime

from suite.drive._core.access import (
    EXPLAIN_SQL,
    Acc,
    admitted_by,
    chain_ids,
    holds_without_grant,
    subtree_values,
)
from suite.drive._core.errors import DriveForbidden
from suite.drive._core.principals import Principals
from suite.drive._core.roles import EDIT, MANAGE, NONE, UPLOAD
from suite.drive._core.roots import ACTIVE, PERSONAL, SHARED
from suite.utils.user import suite_guests

GRANTS_INSIDE_SQL = """
SELECT g.node, g.principal, g.role, g.expires_on, n.name, n.kind, n.root, n.path
FROM `tabDrive Grant` g
JOIN `tabDrive Node` n ON n.name = g.node
WHERE n.root = %(root)s
  AND n.path LIKE %(prefix)s
  AND (g.expires_on IS NULL OR g.expires_on > %(now)s)
"""

OTHER_CREATORS_SQL = """
SELECT 1 FROM `tabDrive Node` n
JOIN `tabDrive Node` parent ON parent.name = n.parent_node
WHERE n.root = %(root)s AND n.path LIKE %(prefix)s AND n.owner <> %(user)s
  AND parent.kind <> 'document'
LIMIT 1
"""


class Held(NamedTuple):
    """One grant on a path. A `locked` one still waits for a password the mover has not entered."""

    principal: str
    role: int
    expires_on: datetime | None
    locked: bool = False


Level = frozenset[Held]
Levels = tuple[Level, ...]


class Arrival(NamedTuple):
    """The grants on the path of an item once it has moved, and whether it needs an Edit grant for the mover."""

    path: Levels
    adds_mover_edit: bool


@dataclasses.dataclass(frozen=True)
class Change:
    """One subject's role before and after a move, now and once each expiry on either path has passed."""

    before: tuple[int, ...]
    after: tuple[int, ...]

    @property
    def gains(self) -> bool:
        return any(after > before for before, after in zip(self.before, self.after, strict=True))

    @property
    def loses(self) -> bool:
        return any(after < before for before, after in zip(self.before, self.after, strict=True))


class MoveAccess:
    """The access on both sides of one move, read in a fixed number of queries.

    `levels` are the grants on each node of a path, the root first. A node with
    no grants of its own has the access of the nearest one above it that has
    some, so only the moved node and what holds grants inside it are compared.
    A share link counts whether or not it lets anyone in now, except in what
    the preview tells the mover of themselves: there, `mover` has no link while
    public links are off, and a `locked` grant still waits for its password. `destination_link` is
    the link that let the mover into the destination, if one did.
    """

    def __init__(
        self,
        node: Mapping,
        destination: Mapping,
        principals: Principals,
        *,
        destination_link: str | None = None,
    ) -> None:
        self.node = node
        self.destination = destination
        self.principals = principals
        self.destination_link = destination_link
        self.source_root = chain_ids(node)[0]
        self.destination_root = chain_ids(destination)[0]
        self._read_grants(node, destination)
        self._read_roots()
        self.arrivals = self._arrivals()

    def _read_grants(self, node: Mapping, destination: Mapping) -> None:
        self.now = now_datetime()
        above, below = chain_ids(node)[:-1], chain_ids(destination)
        rows = frappe.db.sql(
            EXPLAIN_SQL, {"chain": [*above, *below, node["name"]], "now": self.now}, as_dict=True
        )
        inside = frappe.db.sql(GRANTS_INSIDE_SQL, {**subtree_values(node), "now": self.now}, as_dict=True)
        grants = defaultdict(set)
        self.mover, locked_rows = admitted_by(rows, self.principals)
        locked = {(row["node"], row["principal"]) for row in locked_rows}
        for row in (*rows, *inside):
            is_locked = (row.node, row.principal) in locked
            grants[row.node].add(Held(row.principal, row.role, row.expires_on, is_locked))

        def levels(chain: Iterable[str]) -> Levels:
            return tuple(frozenset(grants[node_id]) for node_id in chain if node_id in grants)

        self.above_source = levels(above)
        self.above_destination = levels(below)
        self.moved = levels([node["name"]])
        self.levels_of = {
            node["name"]: self.moved,
            **{row.node: levels(chain_ids(row)[len(above) :]) for row in inside},
        }
        self.inside = set(self.levels_of.values()) - {self.moved}
        self.named = {grant.principal for held in grants.values() for grant in held}

    def _read_roots(self) -> None:
        self.roots = {
            row.name: row
            for row in frappe.get_all(
                "Drive Root",
                filters={"name": ("in", [self.source_root, self.destination_root])},
                fields=["name", "kind", "state", "user"],
            )
        }
        self.home_of = {
            row.user: name
            for name, row in self.roots.items()
            if row.kind == PERSONAL and row.state == ACTIVE and row.user != "Administrator"
        }
        self.links = tuple(sorted(name for name in self.named if name.startswith("$LINK:")))
        self.groups = sorted(name for name in self.named if name.startswith("$GROUP:"))

    @cached_property
    def people(self) -> dict[str, Principals]:
        """Everyone but the mover whom either side names, by themselves, through a group or as its owner."""
        groups_of = defaultdict(list)
        if self.groups:
            for row in frappe.get_all(
                "User Group Member",
                filters={
                    "parenttype": "User Group",
                    "parent": ("in", [group.removeprefix("$GROUP:") for group in self.groups]),
                },
                fields=["parent", "user"],
            ):
                groups_of[row.user].append(f"$GROUP:{row.parent}")
        users = {name for name in self.named if not name.startswith("$")}
        users |= groups_of.keys() | self.home_of.keys()
        users -= {self.principals.user, "Administrator", "Guest"}
        guests = suite_guests(sorted(users))
        return {
            user: Principals(
                user=user,
                own=(user, *groups_of.get(user, ()), *(() if user in guests else ("$GENERAL",))),
                open=("$PUBLIC",),
                is_guest=user in guests,
                home=self.home_of.get(user),
            )
            for user in sorted(users)
        }

    def require_allowed(self) -> None:
        """Refuse a move out of a drive, or one that changes access, that is not the mover's to make."""
        if holds_without_grant(MANAGE, self.principals) or self.principals.owns(self.source_root):
            return
        if self.source_root != self.destination_root:
            if self.roots[self.source_root].kind == PERSONAL:
                raise DriveForbidden(_("Only the drive's owner or an admin can move this out of the drive"))
            if not self._is_managed(self.moved):
                raise DriveForbidden(_("You need full access to move this out of the drive"))
            if not all(self._is_managed(levels) for levels in self.inside):
                raise _contains_unmovable()
            return
        if self.above_source == self.above_destination:
            return
        refused = next(
            (levels for levels in (self.moved, *self.inside) if not self._may_change(levels)), None
        )
        if refused is None or self._may_move_own():
            return
        if refused == self.moved:
            raise DriveForbidden(_("This move would change who has access"))
        raise _contains_unmovable()

    def _is_managed(self, levels: Levels) -> bool:
        subject = self.principals.without_open()
        return self._role(subject, self.source_root, (*self.above_source, *levels), self.now) >= MANAGE

    def _may_change(self, levels: Levels) -> bool:
        """Whether the mover manages the item, or its move takes access from nobody but the mover."""
        if self._is_managed(levels):
            return True
        mover = dataclasses.replace(self.principals, open=self.principals.open or ("$PUBLIC",))
        if any(self._mover_gains(self._change(subject, levels)) for subject in self._with_links(mover)):
            return False
        return not any(
            change.gains or change.loses
            for standing in self._others(levels)
            for subject in self._with_links(standing)
            for change in (self._change(subject, levels),)
        )

    def _mover_gains(self, change: Change) -> bool:
        """Whether a move gives its mover more, now or later.

        Keeping a lower role than they hold now, once that one expires, is what
        the destination gives them. It counts when the item leaves a closed folder.
        """
        left = tuple(level for level in self.above_source if level not in self.above_destination)
        least = NONE if _is_closed(left) else change.before[0]
        return any(
            after > before and after >= least
            for before, after in zip(change.before, change.after, strict=True)
        )

    def _may_move_own(self) -> bool:
        """Whether the mover created all that moves, inside the Shared drive, and it opens nothing closed.

        Their own access must allow the move: what a link or the public gives them does not count.
        """
        if self.roots[self.source_root].kind != SHARED or self.principals.user == "Guest":
            return False
        own = self.principals.without_open()
        if self._role(own, self.source_root, (*self.above_source, *self.moved), self.now) < EDIT:
            return False
        if self._role(own, self.destination_root, self.above_destination, self.now) < UPLOAD:
            return False
        if any(_is_closed(levels) for levels in (self.moved, *self.inside)):
            return False
        if any(self._opens_what_is_closed_above(levels) for levels in (self.moved, *self.inside)):
            return False
        return self._created_everything()

    def _created_everything(self) -> bool:
        """Whether the mover created all that moves. The media in a document counts as the document's."""
        user = self.principals.user
        if self.node["owner"] != user:
            return False
        return not frappe.db.sql(OTHER_CREATORS_SQL, {**subtree_values(self.node), "user": user})

    def _opens_what_is_closed_above(self, levels: Levels) -> bool:
        """Whether someone gains access that a deny on a folder above the item now keeps from them."""
        if not _is_closed(self.above_source):
            return False
        without_denies = tuple(
            frozenset(grant for grant in level if grant.role != NONE) for level in self.above_source
        )
        for standing in (self.principals, *self._others(levels)):
            for subject in self._with_links(standing):
                for moment in self._moments(levels):
                    now = self._role(subject, self.source_root, (*self.above_source, *levels), moment)
                    after = self._role(subject, self.destination_root, self.arrivals[levels].path, moment)
                    if after <= now:
                        continue
                    if now == NONE and self._is_denied_above(subject, moment):
                        return True
                    if self._role(subject, self.source_root, (*without_denies, *levels), moment) > now:
                        return True
        return False

    def _is_denied_above(self, subject: Principals, moment: datetime) -> bool:
        held = subject.all()
        return any(
            grant.role == NONE and grant.principal in held and _is_live(grant, moment)
            for level in self.above_source
            for grant in level
        )

    @property
    def mover_edit_nodes(self) -> list[str]:
        """The nodes that need an Edit grant for the mover to keep Edit on everything they move.

        Only for the owner of the Personal drive it leaves, as they would get by
        uploading it to the Shared drive, when no link let them in.
        """
        return [
            node_id for node_id, levels in self.levels_of.items() if self.arrivals[levels].adds_mover_edit
        ]

    def _arrivals(self) -> dict[Levels, Arrival]:
        return {levels: self._arrival(levels) for levels in (self.moved, *self.inside)}

    def _arrival(self, levels: Levels) -> Arrival:
        if not self._owner_enters_shared_drive():
            return Arrival((*self.above_destination, *levels), adds_mover_edit=False)
        path = self.above_destination
        item = self.moved or (frozenset(),)
        for level in (*item, *levels[len(self.moved) :]):
            kept = self._with_mover_edit(path, level)
            path = (*path, kept) if kept else path
        return Arrival(path, adds_mover_edit=kept != level)

    def _owner_enters_shared_drive(self) -> bool:
        return (
            self.principals.owns(self.source_root)
            and not self.destination_link
            and self.roots[self.destination_root].kind == SHARED
        )

    def _with_mover_edit(self, above: Levels, level: Level) -> Level:
        """Answer the grants on one item, with Edit for the mover when they would hold less there.

        Access through a link or the public does not count, nor does a grant naming them that expires.
        """
        user = self.principals.user
        lasting = frozenset(
            grant
            for grant in level
            if grant.principal != user or grant.role == NONE or grant.expires_on is None
        )
        own = self.principals.without_open()
        if self._role(own, self.destination_root, (*above, lasting), self.now) >= EDIT:
            return level
        return frozenset({*(grant for grant in level if grant.principal != user), Held(user, EDIT, None)})

    def _may_move_back(self) -> bool:
        """Whether the mover's access would let them undo this move straight after making it."""
        if self.node["state"] != ACTIVE:
            return False
        if self.principals.is_system:
            return True
        back = self._reversed()
        item = self._unlocked((*back.above_source, *back.moved))
        if self._role(self.mover, back.source_root, item, self.now) < EDIT:
            return False
        origin = self._unlocked(back.above_destination)
        if self._role(self.mover, back.destination_root, origin, self.now) < UPLOAD:
            return False
        try:
            back.require_allowed()
        except DriveForbidden:
            return False
        return True

    def _reversed(self) -> MoveAccess:
        back = copy(self)
        back.source_root, back.destination_root = self.destination_root, self.source_root
        back.above_source, back.above_destination = self.above_destination, self.above_source
        back.destination_link = None
        arrived = len(self.above_destination)
        back.moved = self.arrivals[self.moved].path[arrived:]
        back.inside = {self.arrivals[levels].path[arrived:] for levels in self.inside} - {back.moved}
        back.arrivals = back._arrivals()
        return back

    def _others(self, levels: Levels) -> list[Principals]:
        """Answer everyone but the mover, one for each set of principals that `levels` tells apart."""
        on_path = {
            grant.principal
            for level in (*self.above_source, *self.above_destination, *levels)
            for grant in level
        }
        alike: dict[tuple[tuple[str, ...], bool, str | None], Principals] = {}
        for person in self.people.values():
            held = tuple(principal for principal in person.own if principal in on_path)
            alike.setdefault((held, person.is_guest, person.home), person)
        links = [_presenting(link) for link in self.links if link in on_path]
        return [*alike.values(), _holding("$GENERAL"), _presenting(), *links]

    def _with_links(self, subject: Principals) -> tuple[Principals, Principals]:
        """Answer a subject as they are, and presenting every link on either path."""
        opened = tuple(dict.fromkeys((*subject.open, *self.links)))
        return subject, dataclasses.replace(subject, open=opened)

    def _change(self, subject: Principals, levels: Levels) -> Change:
        before, after = (*self.above_source, *levels), self.arrivals[levels].path
        return self._compare(subject, before, after, self._moments(levels))

    def _own_change(self) -> Change:
        """Answer what the move changes for the mover, by the access that lets them in now."""
        if self.principals.is_system:
            return Change((MANAGE,), (MANAGE,))
        before = self._unlocked((*self.above_source, *self.moved))
        after = self._unlocked(self.arrivals[self.moved].path)
        return self._compare(self.mover, before, after, self._moments(self.moved))

    @staticmethod
    def _unlocked(levels: Levels) -> Levels:
        return tuple(frozenset(grant for grant in level if not grant.locked) for level in levels)

    def _compare(
        self, subject: Principals, before: Levels, after: Levels, moments: tuple[datetime, ...]
    ) -> Change:
        return Change(
            tuple(self._role(subject, self.source_root, before, moment) for moment in moments),
            tuple(self._role(subject, self.destination_root, after, moment) for moment in moments),
        )

    def _moments(self, levels: Levels) -> tuple[datetime, ...]:
        """Answer now and each time a grant on either path expires."""
        paths = (*self.above_source, *self.above_destination, *levels)
        expiries = {grant.expires_on for level in paths for grant in level if grant.expires_on}
        return (self.now, *sorted(expiries))

    def _role(self, subject: Principals, root: str, levels: Levels, moment: datetime) -> int:
        acc = Acc(root=root, owner=subject.user if subject.owns(root) else None)
        for depth, level in enumerate(levels):
            for grant in level:
                if _is_live(grant, moment):
                    acc.offer(grant.principal, grant.role, depth, subject)
        return acc.answer()

    def preview(self) -> dict:
        """Answer what the move changes, for a mover it is allowed to."""
        mover = self._own_change()
        new_owner = self._new_owner()
        changes = self._named_changes(skip=new_owner)
        return {
            "gains": _shown((row for row in changes if row[1].gains), largest="role_after"),
            "losses": _shown((row for row in changes if row[1].loses), largest="role_before"),
            "mover": {
                "role_before": mover.before[0],
                "role_after": mover.after[0],
                "gains": mover.gains,
                "loses": mover.loses,
            },
            "new_owner": new_owner,
            "changes_closed_items": any(self._opens_or_shuts(levels) for levels in self.inside),
            "can_move_back": self._may_move_back(),
        }

    def _new_owner(self) -> str | None:
        if self.source_root == self.destination_root:
            return None
        return next(
            (
                user
                for user, root in self.home_of.items()
                if root == self.destination_root and user != self.principals.user
            ),
            None,
        )

    def _named_changes(self, *, skip: str | None) -> list[tuple[str, Change]]:
        """Answer each principal the move changes, leaving out one that a wider principal already tells of."""
        public = self._change(_presenting(), self.moved)
        everyone = self._change(_holding("$GENERAL"), self.moved)
        people = {
            user: self._change(person, self.moved) for user, person in self.people.items() if user != skip
        }
        shown = {"$PUBLIC": public}
        if everyone != public:
            shown["$GENERAL"] = everyone
        for group in self.groups:
            change = self._change(_holding(group, "$GENERAL"), self.moved)
            members = [people[user] for user in people if group in self.people[user].own]
            if change not in (public, everyone) and all(member == change for member in members):
                shown[group] = change
        for user, change in people.items():
            wider = [public, *(shown[name] for name in self.people[user].own if name in shown)]
            if change not in wider:
                shown[user] = change
        for link in self.links:
            change = self._change(_presenting(link), self.moved)
            if change != public:
                shown[link] = change
        return [(principal, change) for principal, change in shown.items() if change.gains or change.loses]

    def _opens_or_shuts(self, levels: Levels) -> bool:
        """Whether an item closed to someone inside what moves changes for anyone."""
        if not _is_closed(levels):
            return False
        return any(
            change.gains or change.loses
            for standing in (self.principals, *self._others(levels))
            for subject in self._with_links(standing)
            for change in (self._change(subject, levels),)
        )


def _is_closed(levels: Levels) -> bool:
    return any(grant.role == NONE for level in levels for grant in level)


def _is_live(grant: Held, moment: datetime) -> bool:
    return grant.expires_on is None or grant.expires_on > moment


def _holding(*own: str) -> Principals:
    return Principals(user=own[0], own=own, open=("$PUBLIC",))


def _presenting(*links: str) -> Principals:
    return Principals(user="Guest", own=(), open=("$PUBLIC", *links))


def _shown(changes: Iterable[tuple[str, Change]], *, largest: str) -> list[dict]:
    """Answer changes as rows, with every share link as one `$LINK`, because a token is a secret."""
    rows: dict[str, dict[str, object]] = {}
    for principal, change in changes:
        name = "$LINK" if principal.startswith("$LINK:") else principal
        row: dict[str, object] = {
            "principal": name,
            "role_before": change.before[0],
            "role_after": change.after[0],
        }
        previous = rows.get(name)
        if previous is None or cast(int, row[largest]) > cast(int, previous[largest]):
            rows[name] = row
    return [rows[name] for name in sorted(rows)]


def _contains_unmovable() -> DriveForbidden:
    return DriveForbidden(_("This contains something you can't move"))
