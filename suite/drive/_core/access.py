"""Point access resolution for Drive nodes."""

import dataclasses
import hmac
import secrets
import string
import time
from collections.abc import Callable, Iterable, Mapping
from datetime import datetime, timedelta
from enum import Enum
from typing import Literal
from uuid import uuid4

import frappe
from frappe import _
from frappe.utils import get_datetime, get_email_address, now, now_datetime, validate_email_address
from frappe.utils.password import passlibctx

try:
    from frappe.utils.password import MAX_PASSWORD_SIZE
except ImportError:
    from frappe.auth import MAX_PASSWORD_SIZE

from suite.drive._core.errors import (
    DriveConflict,
    DriveForbidden,
    DriveLinkExpired,
    DriveLocked,
    DriveNotFound,
    rollback_savepoint,
)
from suite.drive._core.people import PersonOnNode, enabled_people
from suite.drive._core.principals import TICKET_TTL, Principals, make_ticket, ticket_ok
from suite.drive._core.roles import COMMENT, EDIT, MANAGE, NONE, READ, ROLES
from suite.drive._core.roots import lock_trees
from suite.drive._core.times import publish
from suite.suite_core.utils import public_links_allowed
from suite.utils.user import is_suite_guest, suite_guests

SAME_SHARE = timedelta(seconds=2)

POINT_SQL = """
SELECT node, principal, role, password_hash
FROM `tabDrive Grant`
WHERE node IN %(chain)s
  AND principal IN %(principals)s
  AND (expires_on IS NULL OR expires_on > %(now)s)
"""

EXPLAIN_SQL = """
SELECT node, principal, role, expires_on, password_hash
FROM `tabDrive Grant`
WHERE node IN %(chain)s
  AND (expires_on IS NULL OR expires_on > %(now)s)
"""

INHERITED_SQL = """
SELECT g.name, g.node, g.principal, g.role, g.expires_on, g.password_hash, g.sent_to,
       n.title AS source_title
FROM `tabDrive Grant` g
JOIN `tabDrive Node` n ON n.name = g.node
WHERE g.node IN %(chain)s
  AND (g.expires_on IS NULL OR g.expires_on > %(now)s)
"""

EXPIRED_LINK_SQL = """
SELECT node, principal, role, expires_on, password_hash
FROM `tabDrive Grant`
WHERE node IN %(chain)s
  AND principal IN %(principals)s
  AND expires_on IS NOT NULL
  AND expires_on <= %(now)s
"""

LINK_CAPABILITIES_SQL = """
SELECT g.name, g.node, g.principal, g.role, g.expires_on, g.password_hash
FROM `tabDrive Grant` g
JOIN `tabDrive Node` n ON n.name = g.node
WHERE g.principal = %(principal)s
  AND g.role > 0
  AND n.state <> 'Trashed'
ORDER BY g.name
"""

BASE62 = string.ascii_letters + string.digits
LINK_ROUTE = "/l/"
UNLOCK_FAILURE_LIMIT = 5
UNLOCK_WINDOW_SECONDS = 15 * 60
_UNLOCK_FAILURE_SCRIPT = """
local current = redis.call('GET', KEYS[1])
if current == 'locked' then
    return -1
end
local count = tonumber(current) or 0
count = count + 1
if count >= tonumber(ARGV[1]) then
    redis.call('SET', KEYS[1], 'locked', 'EX', ARGV[2])
    return count
end
local ttl = redis.call('TTL', KEYS[1])
if ttl < 1 then
    ttl = tonumber(ARGV[2])
end
redis.call('SET', KEYS[1], tostring(count), 'EX', ttl)
return count
"""


class Keep(Enum):
    """A grant field the caller did not send: the stored value stays."""

    KEEP = "keep"


KEEP = Keep.KEEP


def chain_ids(node: Mapping) -> list[str]:
    """Return a root-first chain without querying the database."""
    if node.get("kind") == "root":
        return [node.get("name")]

    ids = [node.get("root")]
    if node.get("path"):
        ids.extend(node.get("path").strip("/").split("/"))
    ids.append(node.get("name"))
    return ids


SITE_TIER = 2


def chain_root(depth: Mapping[str, int]) -> str | None:
    """Answer the root node of a chain given as each node's depth."""
    return next((node_id for node_id, at in depth.items() if at == 0), None)


def own_tier(principal: str, user: str) -> int:
    """Order own principals: the user, then groups, then the site principal."""
    if principal == user:
        return 0
    if principal.startswith("$GROUP:"):
        return 1
    return SITE_TIER


@dataclasses.dataclass(frozen=True)
class Offer:
    """One grant on a node's chain, as it counts for the person being resolved.

    `rank` only orders a grant against a deny: a nearer grant ranks above a
    farther one. Grants are never ordered against each other by it.
    """

    principal: str
    role: int
    depth: int
    rank: tuple[int, int]


def _deciding(offers: Iterable[Offer]) -> list[Offer]:
    """Answer the offers that set the role: the highest ones no deny cuts off.

    A deny cuts off every offer ranked at or below it. When it cuts off all of
    them, the deny itself decides.
    """
    offers = list(offers)
    deny = max((offer.rank for offer in offers if offer.role == NONE), default=None)
    standing = [offer for offer in offers if deny is None or offer.rank > deny]
    if not standing:
        return [offer for offer in offers if offer.role == NONE and offer.rank == deny]
    highest = max(offer.role for offer in standing)
    return [offer for offer in standing if offer.role == highest]


def _role_from(deciding: list[Offer]) -> int | None:
    return deciding[0].role if deciding else None


@dataclasses.dataclass
class Acc:
    """The grants one person holds on one node's chain, and the role they give.

    The highest grant wins, wherever on the chain it sits and whoever it names.
    A deny cuts off what it outranks: everything on the folders above it and,
    on its own node, what the same or a wider principal holds (the user, then
    groups, then `$GENERAL`). A grant below a deny lets the person back in.

    `root` is the root node of the chain being resolved. Every offer passes
    through `Principals.limit` for it, so a Guest holds at most Edit outside
    their own Personal root. Left unset, the cap applies everywhere.
    """

    root: str | None = None
    own_offers: list[Offer] = dataclasses.field(default_factory=list)
    open_offers: list[Offer] = dataclasses.field(default_factory=list)

    @classmethod
    def for_chain(cls, depth: Mapping[str, int]) -> Acc:
        """Start the state for the chain `depth` describes, capped by its root."""
        return cls(root=chain_root(depth))

    def offer(self, principal: str, role: int, depth: int, principals: Principals) -> None:
        role = principals.limit(self.root, role)
        if principal in principals.own:
            rank = (depth, -own_tier(principal, principals.user))
            self.own_offers.append(Offer(principal, role, depth, rank))
        elif principal in principals.open:
            self.open_offers.append(Offer(principal, role, depth, (depth, int(role > NONE))))

    def own(self) -> list[Offer]:
        """Answer the deciding offers among the person's own principals."""
        return _deciding(self.own_offers)

    def open(self) -> list[Offer]:
        """Answer the deciding offers among `$PUBLIC` and the presented links.

        A deny on the person or their group leaves none. A deny on `$GENERAL`
        blocks no one by name, so an open offer nearer the node passes it.
        """
        own = self.own()
        if _role_from(own) != NONE:
            return _deciding(self.open_offers)
        if self.is_denied_by_name():
            return []
        return _deciding(offer for offer in self.open_offers if offer.depth > own[0].depth)

    def is_denied_by_name(self) -> bool:
        """Whether a deny naming the person or one of their groups keeps them out."""
        named = _deciding(offer for offer in self.own_offers if offer.principal != "$GENERAL")
        return _role_from(named) == NONE

    def answer(self) -> int:
        return max(_role_from(self.own()) or NONE, _role_from(self.open()) or NONE)

    def winners(self) -> set[tuple[str, int]]:
        """Answer the `(principal, depth)` of each grant that gives the answer."""
        own, opened = self.own(), self.open()
        role = max(_role_from(own) or NONE, _role_from(opened) or NONE)
        if role == NONE and own:
            return {(offer.principal, offer.depth) for offer in own}
        return {(offer.principal, offer.depth) for offer in (*own, *opened) if offer.role == role}


def roles_by_principal(rows: Iterable[Mapping], chain: list[str]) -> dict[str, int]:
    """Map each principal to the role its own grants on `chain` give it, whoever holds it."""
    depth = {node_id: index for index, node_id in enumerate(chain)}
    offers: dict[str, list[Offer]] = {}
    for row in rows:
        at = depth.get(row["node"])
        if at is not None:
            offers.setdefault(row["principal"], []).append(Offer(row["principal"], row["role"], at, (at, 0)))
    return {principal: _role_from(_deciding(held)) or NONE for principal, held in offers.items()}


def holds_without_grant(need: int, principals: Principals) -> bool:
    """Whether `need` is met at every node before any grant is read (ADR 0001).

    Drive's own account holds every right. A Suite Admin holds Manage and
    nothing below it: they share, restore what others trashed, and delete for
    good anywhere, but read, comment, and edit only what a grant gives them.
    """
    return principals.is_system or (principals.is_admin and need >= MANAGE)


def effective_role(node: Mapping, principals: Principals) -> int:
    """Resolve one node from its materialized ancestry and current grant rows.

    A Suite Admin gets the role their grants give, not MANAGE: this is what an
    editor shows them. `check` and `require` add the admin's Manage on top.

    No share link reaches a Trashed node (`reaching`).
    """
    if principals.is_system:
        return MANAGE
    return _point_state(node, reaching(node, principals))[0]


def _allow_open(rows: Iterable[Mapping], principals: Principals) -> Principals:
    """Drop `$PUBLIC` and link principals when public links are off, asking only when an open row appears."""
    if not principals.open:
        return principals
    if not any(row.principal in principals.open for row in rows):
        return principals
    return principals if public_links_allowed() else principals.without_open()


def reaching(node: Mapping, principals: Principals) -> Principals:
    """Answer the caller's principals that count on `node`.

    A share link never reaches a Trashed node, whether the link sits on the
    node itself or on a folder above it (§6.10). Its grant row stays, so
    restoring the node makes the same link work again. Person, group,
    `$GENERAL` and `$PUBLIC` grants are untouched.

    While the workspace does not allow public links, neither `$PUBLIC` nor a
    link reaches any node. Their grant rows stay, so turning public links back
    on restores them as they were.

    A node read without its `state` costs one query, and only when the caller
    presents a link.
    """
    kept = principals.without_links()
    if kept is principals:
        return principals
    if not public_links_allowed():
        return principals.without_open()
    return kept if _state(node) == "Trashed" else principals


def _state(node: Mapping) -> str | None:
    """Answer a node's state, reading it only when the row or document does not carry it."""
    return node.get("state") or frappe.db.get_value("Drive Node", node.get("name"), "state")


def effective_roles(
    chain: list[str],
    child_rows: Mapping[str, list],
    chain_rows: list,
    principals: Principals,
) -> dict[str, int]:
    """Resolve a page of children from the two grant result sets.

    While the workspace does not allow public links, `$PUBLIC` and link rows count for nobody (`reaching`).
    """
    if principals.is_system:
        return dict.fromkeys(child_rows, MANAGE)
    principals = _allow_open(
        (*chain_rows, *(row for rows in child_rows.values() for row in rows)),
        principals,
    )

    ticket_results = {}
    depth = {node_id: index for index, node_id in enumerate(chain)}
    child_depth = len(chain)
    roles = {}
    for child_id, rows in child_rows.items():
        roles[child_id] = _resolve_rows(
            [*chain_rows, *rows],
            {**depth, child_id: child_depth},
            principals,
            ticket_results=ticket_results,
        )
    return roles


def _point_state(node: Mapping, principals: Principals):
    """Load current rows once and validate each protected link proof once."""

    chain = chain_ids(node)
    depth = {node_id: index for index, node_id in enumerate(chain)}
    if not principals.all():
        return NONE, [], depth, {}
    rows = frappe.db.sql(
        POINT_SQL,
        {"chain": chain, "principals": principals.all(), "now": now()},
        as_dict=True,
    )
    ticket_results = {}
    role = _resolve_rows(rows, depth, principals, ticket_results=ticket_results)
    return role, rows, depth, ticket_results


def _resolve_rows(
    rows,
    depth: Mapping[str, int],
    principals: Principals,
    *,
    unlock=False,
    ticket_results=None,
) -> int:
    principals = _allow_open(rows, principals)
    ticket_results = ticket_results if ticket_results is not None else {}
    acc = Acc.for_chain(depth)
    for row in rows:
        if not unlock and not _grant_is_unlocked(row, principals, ticket_results):
            continue
        acc.offer(row.principal, row.role, depth[row.node], principals)
    return acc.answer()


def _grant_is_unlocked(row: Mapping, principals: Principals, ticket_results=None) -> bool:
    password_hash = row.get("password_hash")
    if not password_hash or not row.principal.startswith("$LINK:"):
        return True
    proof = principals.ticket_for(row.principal)
    if not proof:
        return False
    exp, mac = proof
    ticket_results = ticket_results if ticket_results is not None else {}
    key = (row.principal, password_hash, exp, mac)
    if key not in ticket_results:
        ticket_results[key] = ticket_ok(row.principal.removeprefix("$LINK:"), password_hash, exp, mac)
    return ticket_results[key]


def locked_link_in_play(node: Mapping, principals: Principals, need: int) -> bool:
    """Return whether unlocking a current password link would satisfy this check."""
    principals = reaching(node, principals)
    links = tuple(principal for principal in principals.open if principal.startswith("$LINK:"))
    if not links:
        return False
    _role, rows, depth, ticket_results = _point_state(node, principals)
    return _locked_link_in_rows(rows, depth, principals, need, ticket_results)


def _locked_link_in_rows(rows, depth, principals, need, ticket_results) -> bool:
    links = tuple(principal for principal in principals.open if principal.startswith("$LINK:"))
    if not links or not public_links_allowed():
        return False
    locked = any(
        row.principal in links
        and row.get("password_hash")
        and not _grant_is_unlocked(row, principals, ticket_results)
        for row in rows
    )
    return locked and _resolve_rows(rows, depth, principals, unlock=True) >= need


def expired_link_in_play(node: Mapping, principals: Principals, need: int) -> bool:
    """Return whether a presented expired link would otherwise satisfy this check."""
    principals = reaching(node, principals)
    links = tuple(principal for principal in principals.open if principal.startswith("$LINK:"))
    if not links:
        return False
    _role, current_rows, depth, ticket_results = _point_state(node, principals)
    return _expired_link_in_rows(node, principals, need, current_rows, depth, ticket_results)


def _expired_link_in_rows(node, principals, need, current_rows, depth, ticket_results) -> bool:
    links = tuple(principal for principal in principals.open if principal.startswith("$LINK:"))
    if not links or not public_links_allowed():
        return False
    chain = chain_ids(node)
    expired_rows = frappe.db.sql(
        EXPIRED_LINK_SQL,
        {"chain": chain, "principals": links, "now": now()},
        as_dict=True,
    )
    hypothetical_expired = [frappe._dict(row, password_hash=None) for row in expired_rows]
    return (
        bool(expired_rows)
        and _resolve_rows(
            [*current_rows, *hypothetical_expired],
            depth,
            principals,
            ticket_results=ticket_results,
        )
        >= need
    )


def check(node: Mapping, need: int, principals: Principals) -> bool:
    return holds_without_grant(need, principals) or effective_role(node, principals) >= need


def require(node: Mapping, need: int, principals: Principals) -> str | None:
    """Require a role and return the link principal that supplied it, if any.

    A caller's own grant wins attribution when it is independently sufficient.
    This lets write workflows bind a Guest/link-authorized operation to the
    exact capability that made it possible without issuing another grant query.
    """
    if holds_without_grant(need, principals):
        return None
    principals = reaching(node, principals)
    role, rows, depth, ticket_results = _point_state(node, principals)
    principals = _allow_open(rows, principals)
    if role >= need:
        return _authorizing_link(rows, depth, principals, need, ticket_results)
    if _expired_link_in_rows(node, principals, need, rows, depth, ticket_results):
        raise DriveLinkExpired(_("This Drive link has expired"))
    if _locked_link_in_rows(rows, depth, principals, need, ticket_results):
        raise DriveLocked(_("This Drive link requires a password"))
    if role < READ:
        raise DriveNotFound(_("Drive node {0} was not found").format(node.get("name")))
    raise _forbidden(node)


def _authorizing_link(
    rows: list,
    depth: Mapping[str, int],
    principals: Principals,
    need: int,
    ticket_results: dict,
) -> str | None:
    """Return a deterministic deciding link when own principals are insufficient."""
    acc = Acc.for_chain(depth)
    for row in rows:
        if _grant_is_unlocked(row, principals, ticket_results):
            acc.offer(row.principal, row.role, depth[row.node], principals)

    opened = acc.open()
    open_role = _role_from(opened) or NONE
    if open_role < need or (_role_from(acc.own()) or NONE) >= open_role:
        return None

    candidates = sorted(offer.principal for offer in opened if offer.principal.startswith("$LINK:"))
    return candidates[0] if candidates else None


def require_link(
    node: Mapping,
    need: int,
    principals: Principals,
    link: str,
) -> None:
    """Require current access through one exact presented link capability."""
    require(node, need, principals)
    if link not in principals.open or not link.startswith("$LINK:"):
        raise DriveForbidden(_("The required Drive link was not presented"))
    tickets = tuple(ticket for ticket in principals.link_tickets if ticket[0] == link)
    link_only = Principals(
        user=principals.user,
        own=(),
        open=(link,),
        is_admin=False,
        link_tickets=tickets,
    )
    if require(node, need, link_only) != link:
        raise DriveForbidden(_("The required Drive link is no longer authorized"))


def require_from_rows(
    node: Mapping,
    need: int,
    principals: Principals,
    rows: list,
) -> None:
    """Apply require semantics to already-loaded current rows.

    Successful listing checks stay inside their fixed query budget. A denied
    check may issue the expired-link probe needed to distinguish its error.
    """
    if holds_without_grant(need, principals):
        return
    principals = reaching(node, principals)
    depth = {node_id: index for index, node_id in enumerate(chain_ids(node))}
    ticket_results = {}
    role = _resolve_rows(rows, depth, principals, ticket_results=ticket_results)
    if role >= need:
        return
    if _expired_link_in_rows(node, principals, need, rows, depth, ticket_results):
        raise DriveLinkExpired(_("This Drive link has expired"))
    if _locked_link_in_rows(rows, depth, principals, need, ticket_results):
        raise DriveLocked(_("This Drive link requires a password"))
    if role < READ:
        raise DriveNotFound(_("Drive node {0} was not found").format(node.get("name")))
    raise _forbidden(node)


def add_creator_grant(
    node: Mapping,
    parent: Mapping,
    principals: Principals,
    *,
    via_link: str | None = None,
) -> bool:
    """Give a signed-in non-link creator EDIT when the parent gives less than EDIT."""
    if principals.user == "Guest" or via_link or effective_role(parent, principals) >= EDIT:
        return False

    frappe.get_doc(
        {
            "doctype": "Drive Grant",
            "node": node.get("name"),
            "principal": principals.user,
            "role": EDIT,
        }
    ).insert(ignore_permissions=True)
    return True


def describe(node: Mapping, principals: Principals) -> dict:
    """Answer §11.3's `access` expansion from the resolution `require` runs.

    Same rows, same accumulator, same deciding-link rule, so an
    adapter never re-implements policy to show a caller why they got in. It
    reports; it never refuses. A caller below READ is not this function's
    problem: `require` has already raised by the time an expansion is built.
    """
    if principals.is_system:
        return _system_description()
    principals = reaching(node, principals)
    if not principals.all():
        return _empty_description()

    _role, rows, depth, ticket_results = _point_state(node, principals)
    return _describe_rows(rows, depth, principals, ticket_results)


def describe_page(
    chain: list[str],
    child_rows: Mapping[str, list],
    chain_rows: list,
    principals: Principals,
) -> dict[str, dict]:
    """Describe a page of children from the rows the folder page already read.

    §5.3 buys the whole page in three queries and `effective_roles` spends them
    on the role alone. The deciding row is in the same result set, so an
    `?expand=access` list costs no query that a plain list did not already run.
    """
    if principals.is_system:
        return {child_id: _system_description() for child_id in child_rows}
    principals = _allow_open(
        (*chain_rows, *(row for rows in child_rows.values() for row in rows)),
        principals,
    )
    if not principals.all():
        return {child_id: _empty_description() for child_id in child_rows}

    ticket_results = {}
    depth = {node_id: index for index, node_id in enumerate(chain)}
    child_depth = len(chain)
    return {
        child_id: _describe_rows(
            [*chain_rows, *rows],
            {**depth, child_id: child_depth},
            principals,
            ticket_results,
        )
        for child_id, rows in child_rows.items()
    }


def _describe_rows(
    rows: list, depth: Mapping[str, int], principals: Principals, ticket_results: dict
) -> dict:
    principals = _allow_open(rows, principals)
    unlocked = [row for row in rows if _grant_is_unlocked(row, principals, ticket_results)]
    acc = Acc.for_chain(depth)
    for row in unlocked:
        acc.offer(row.principal, row.role, depth[row.node], principals)
    role = acc.answer()

    deciding = acc.winners()
    winners = sorted(
        (row for row in unlocked if (row.principal, depth[row.node]) in deciding),
        key=lambda row: (
            row.principal not in principals.own,
            -depth[row.node],
            own_tier(row.principal, principals.user),
            row.principal,
        ),
    )
    winner = winners[0] if winners else None
    return {
        "role": role,
        "via_link": _authorizing_link(rows, depth, principals, role, ticket_results) if role else None,
        "own_role": _role_from(acc.own()) or NONE,
        "source_node": winner.node if winner else None,
        "source_principal": winner.principal if winner else None,
        "can_manage": role >= MANAGE or holds_without_grant(MANAGE, principals),
    }


def _system_description() -> dict:
    return {
        "role": MANAGE,
        "via_link": None,
        "own_role": MANAGE,
        "source_node": None,
        "source_principal": None,
        "can_manage": True,
    }


def _empty_description() -> dict:
    return {
        "role": NONE,
        "via_link": None,
        "own_role": NONE,
        "source_node": None,
        "source_principal": None,
        "can_manage": False,
    }


def chain_roles(node: Mapping, principals: Principals) -> dict[str, int]:
    """Resolve the caller's role at every id on one node's chain, root first.

    One grant query over the whole chain, then the same pass per prefix. A breadcrumb trail needs to know where a caller's sight begins, and
    the chain is capped at depth 40 (§3.1), so the repeated pass is bounded.
    A Trashed node's chain is read without the caller's links, as the node
    itself is (`reaching`).
    """
    chain = chain_ids(node)
    if principals.is_system:
        return dict.fromkeys(chain, MANAGE)
    principals = reaching(node, principals)
    if not principals.all():
        return dict.fromkeys(chain, NONE)

    depth = {node_id: index for index, node_id in enumerate(chain)}
    rows = frappe.db.sql(
        POINT_SQL,
        {"chain": chain, "principals": principals.all(), "now": now()},
        as_dict=True,
    )
    ticket_results = {}
    return {
        node_id: _resolve_rows(
            [row for row in rows if depth[row.node] <= index],
            depth,
            principals,
            ticket_results=ticket_results,
        )
        for index, node_id in enumerate(chain)
    }


def explain(node: Mapping, principals: Principals, *, subject: Principals | None = None) -> dict:
    """Return current grant candidates and mark the rows deciding the answer.

    §5.8 needs MANAGE at the node, like the share dialog it feeds. That is a
    condition on the *caller*: `subject` names whoever is being explained, and
    a stranger is the ordinary case, so their own role decides nothing about
    who may ask. `require` supplies the refusal, which means a caller below
    READ gets 404 rather than a 403 confirming the node exists (§5.2).

    Expired rows are absent, because `EXPLAIN_SQL` filters them: §6.4 keeps an
    expired grant on disk and makes it inert, and an inert row is not a
    candidate for anything. Rows the subject does not hold are present, marked
    `held: false`, because "why can this person not reach it" is the other half
    of the question the dialog asks.
    """
    require(node, MANAGE, principals)
    _refuse_guest_sharing(principals)
    subject = reaching(node, subject or principals)
    if subject.is_system:
        return {"role": MANAGE, "source": "system", "rows": []}

    chain = chain_ids(node)
    depth = {node_id: index for index, node_id in enumerate(chain)}
    rows = frappe.db.sql(
        EXPLAIN_SQL,
        {"chain": chain, "now": now()},
        as_dict=True,
    )
    subject = _allow_open(rows, subject)
    acc = Acc.for_chain(depth)
    ticket_results = {}
    for row in rows:
        if row.principal in subject.all() and _grant_is_unlocked(row, subject, ticket_results):
            acc.offer(row.principal, row.role, depth[row.node], subject)

    answer = acc.answer()
    deciding = acc.winners()
    target_node = chain[-1]
    has_ancestor_link = any(row.node != target_node and row.principal.startswith("$LINK:") for row in rows)
    caller_roles = chain_roles(node, principals) if has_ancestor_link else {}

    def _is_redacted(row: Mapping) -> bool:
        return (
            row.node != target_node and row.principal.startswith("$LINK:") and caller_roles[row.node] < MANAGE
        )

    out = []
    for row in sorted(
        rows,
        key=lambda candidate: (
            -depth[candidate.node],
            "$LINK" if _is_redacted(candidate) else candidate.principal,
        ),
    ):
        held = row.principal in subject.all()
        out.append(
            {
                "node": row.node,
                "depth": depth[row.node],
                "principal": "$LINK" if _is_redacted(row) else row.principal,
                "role": row.role,
                "expires_on": row.expires_on,
                "pass": 1 if row.principal in subject.own else 2,
                "held": held,
                "winner": (row.principal, depth[row.node]) in deciding,
            }
        )
    return {"role": answer, "source": "grant" if answer else "none", "rows": out}


def people_on(node_id: str, principals: Principals, users: Iterable[str]) -> dict[str, PersonOnNode]:
    """Answer who can read a node, for a picker there: the users it names, and `users`.

    A named user who can't read is left out, so a deny or an expiry looks like never having been
    named. Needs COMMENT, the right to mention anyone here. Never answers a role or its source: that
    stays with MANAGE and the share dialog (§7.2). Only a manager learns who is blocked.
    """
    from suite.drive.framework import principals_for

    node = _node_or_not_found(node_id)
    require(node, COMMENT, principals)
    access = {user: check(node, READ, principals_for(user)) for user in dict.fromkeys(users)}
    for user in named_on(node):
        if user not in access and check(node, READ, principals_for(user)):
            access[user] = True
    if not can_share(node, principals):
        return {user: {"has_access": has_access} for user, has_access in access.items()}
    return {
        user: {
            "has_access": has_access,
            "is_blocked": not has_access and is_blocked(node, principals_for(user)),
        }
        for user, has_access in access.items()
    }


def named_on(node: Mapping) -> list[str]:
    """The users a node names: its creator and those its live grants and its ancestors' give Read or more."""
    rows = frappe.db.sql(EXPLAIN_SQL, {"chain": chain_ids(node), "now": now()}, as_dict=True)
    named = [row.principal for row in rows if row.role >= READ and not row.principal.startswith("$")]
    return list(dict.fromkeys([node.owner, *named]))


def mentionable_on(node: Mapping, ids: Iterable[str]) -> list[str]:
    """The people among `ids` a picker on this node offers: the directory, and the named who can read it."""
    from suite.drive.framework import principals_for

    found = enabled_people(ids)
    named = () if all(found.values()) else named_on(node)
    return [
        user
        for user, in_directory in found.items()
        if in_directory or (user in named and check(node, READ, principals_for(user)))
    ]


def is_blocked(node: Mapping, principals: Principals) -> bool:
    """Whether a deny naming this person or one of their groups keeps them out.

    A deny on `$GENERAL` only restricts the node, so it is ordinary lack of access. Leaving it
    out also finds a person's own deny on a folder above a node that `$GENERAL` denies nearer.
    """
    role, rows, depth, _tickets = _point_state(node, reaching(node, principals))
    acc = Acc.for_chain(depth)
    for row in rows:
        acc.offer(row.principal, row.role, depth[row.node], principals)
    return role == NONE and acc.is_denied_by_name()


def grants_for(
    node_id: str,
    principals: Principals,
    *,
    inherited: bool = False,
    resolve_subject: Callable[[], Principals] | None = None,
) -> dict:
    """Answer one node's share dialog: its local grants, and one explanation.

    `grants` holds local rows only, because §5.10 keeps removal and denial
    apart: a list that merged in an ancestor's rows would promise an unshare
    it did not perform. `inherited` asks for those rows separately, each with
    the ancestor it sits on, nearest ancestor first. It is one read over the
    chain, `EXPLAIN_SQL` without the node itself, so only live rows appear. A
    deny on the node itself is local and stays in `grants`.

    With `inherited` the answer also carries `access`: for every person,
    group, `$GENERAL` and `$PUBLIC` those two lists name, the role they really
    hold here and the grant that gives it. A row says what was shared; a
    higher grant elsewhere, or a deny, is why the two can differ.

    Expired rows are listed. §6.4 retains them and makes them inert, and a
    dialog that hid one would offer to create a duplicate of a row that is
    still there. Their `expires_on` is the whole difference between an expired
    row and a live one. `password_hash` never leaves this function; the listed
    row says `has_password` instead.

    The subject arrives as a *callable*, not as a value, and that is the point.
    §11.2 requires MANAGE on the target before another principal is evaluated,
    so whoever `?principal=` named is resolved here, after the gate. Resolving
    them at the call site would answer "that names no user" to a caller with no
    right to ask anything about this node at all.

    `owner` is the id of the user whose Personal root holds the node, or None
    in the Shared root. Their access comes from the root's anchor grant, and
    `grant` refuses to deny them, so the dialog lists them first as Owner with
    no actions.
    """
    node = _node_or_not_found(node_id)
    require(node, MANAGE, principals)
    _refuse_guest_sharing(principals)
    rows = frappe.get_all(
        "Drive Grant",
        filters={"node": node.name},
        fields=["name", "node", "principal", "role", "expires_on", "password_hash", "sent_to"],
        order_by="principal asc",
    )
    answer = {
        "grants": [_grant_result(row) for row in rows],
        "owner": _personal_root_owner(node),
    }
    if inherited:
        answer["inherited"] = _inherited_grants(node, principals)
        named = [row.principal for row in rows]
        named += [entry["grant"]["principal"] for entry in answer["inherited"]]
        answer["access"] = _access_of(node, named)
    if resolve_subject is not None:
        answer["explain"] = explain(node, principals, subject=resolve_subject())
    return answer


def _inherited_grants(node: Mapping, principals: Principals) -> list[dict]:
    """Answer the ancestors' live grants, with link secrets kept to their managers.

    A link row's principal is its token, and its `url` and `sent_to` name the
    secret and the outsider it went to. MANAGE here does not imply MANAGE on
    the ancestor, and an unprotected ancestor link reaches that ancestor's
    whole subtree, siblings included. So a link row on an ancestor the caller
    does not manage is `redacted`: it says a link exists, with its role,
    expiry, and whether it has a password, and nothing that would open it.
    """
    ancestors = chain_ids(node)[:-1]
    if not ancestors:
        return []
    depth = {node_id: index for index, node_id in enumerate(ancestors)}
    rows = frappe.db.sql(INHERITED_SQL, {"chain": ancestors, "now": now()}, as_dict=True)
    rows.sort(key=lambda row: (-depth[row.node], row.principal))
    roles = chain_roles(node, principals)
    answer = []
    for row in rows:
        redacted = row.principal.startswith("$LINK:") and roles[row.node] < MANAGE
        answer.append(
            {
                "grant": _redacted_link(row) if redacted else _grant_result(row),
                "redacted": redacted,
                "source_node": row.node,
                "source_title": row.source_title,
            }
        )
    return answer


def _access_of(node: Mapping, named: Iterable[str]) -> list[dict]:
    """Answer the role each named principal holds on `node`, and the grant that gives it.

    A person is resolved with the groups the chain's grants name, `$GENERAL`
    and `$PUBLIC`, whatever their number in three queries. Any other principal
    is resolved as `principals_for_principal` builds it: what its own grants
    confer on whoever holds it. Share links are left out, since a link gives
    exactly what its row says.
    """
    principals = [name for name in dict.fromkeys(named) if not name.startswith("$LINK")]
    chain = chain_ids(node)
    rows = frappe.db.sql(INHERITED_SQL, {"chain": chain, "now": now()}, as_dict=True)
    titles = {row.node: row.source_title for row in rows}
    users = [name for name in principals if not name.startswith("$")]
    guests = suite_guests(users)
    groups = _groups_among(users, {row.principal for row in rows})
    answer = []
    for principal in principals:
        if principal == "$PUBLIC":
            own: tuple[str, ...] = ()
        elif principal.startswith("$"):
            own = (principal,)
        else:
            own = (principal, *groups[principal], *(() if principal in guests else ("$GENERAL",)))
        subject = Principals(principal, own, ("$PUBLIC",), is_guest=principal in guests)
        held = [row for row in rows if row.principal in subject.all()]
        found = _describe_rows(held, {node_id: at for at, node_id in enumerate(chain)}, subject, {})
        answer.append(
            {
                "principal": principal,
                "role": found["role"],
                "source_principal": found["source_principal"],
                "source_node": found["source_node"],
                "source_title": titles.get(found["source_node"]),
            }
        )
    return answer


def _groups_among(users: list[str], principals: set[str]) -> dict[str, list[str]]:
    """Answer which of the `$GROUP:` principals in `principals` each user carries, in one query."""
    groups = [name.removeprefix("$GROUP:") for name in principals if name.startswith("$GROUP:")]
    carried: dict[str, list[str]] = {user: [] for user in users}
    if not users or not groups:
        return carried
    for row in frappe.get_all(
        "User Group Member",
        filters={"parenttype": "User Group", "parent": ("in", groups), "user": ("in", users)},
        fields=["parent", "user"],
    ):
        carried[row.user].append(f"$GROUP:{row.parent}")
    return carried


def _redacted_link(row: Mapping) -> dict:
    """Describe a link row without its token, URL, grant id, or address."""
    return {
        "node": row["node"],
        "principal": "$LINK",
        "role": row["role"],
        "expires_on": row["expires_on"],
        "has_password": bool(row["password_hash"]),
    }


def resolve_link(token: str) -> dict:
    """Answer which node one share-link token addresses (§6.2).

    The website route `/l/<token>` has to name a node before the SPA can
    ask for anything, so this resolves the grant and stops there. It does not
    check a role and it does not ask for a password: a password link's holder
    needs the node id in order to be told, by the ordinary node route, that it
    is locked (§4.8). Everything the token then authorizes is decided by
    `require` on each request, from the token presented in `X-Drive-Links`.

    Refuses an unknown or malformed token with `DriveNotFound`, and a token
    whose every capability row is past `expires_on` with `DriveLinkExpired`, so
    an expired link stays distinguishable from one that never existed (§6.4).
    A token whose node is in Trash is refused as unknown (§6.10), and so is
    every token while the workspace does not allow public links, before any
    row is read.
    """
    if not public_links_allowed():
        raise DriveNotFound(_("Drive link was not found"))
    if not isinstance(token, str) or not _valid_link_token(token):
        raise DriveNotFound(_("Drive link was not found"))
    principal = f"$LINK:{token}"
    capabilities = _link_capabilities(principal)
    if not capabilities:
        raise DriveNotFound(_("Drive link was not found"))
    current = [
        row for row in capabilities if not row.expires_on or get_datetime(row.expires_on) > now_datetime()
    ]
    if not current:
        raise DriveLinkExpired(_("This Drive link has expired"))
    row = current[0]
    return {
        "token": token,
        "principal": principal,
        "node": row.node,
        "role": row.role,
        "expires_on": row.expires_on,
        "has_password": bool(row.password_hash),
    }


def grant(
    node_id: str,
    principal: str,
    role: int,
    principals: Principals,
    *,
    expires_on: datetime | str | None = None,
    password: str | None | Keep = KEEP,
    send_to: str | None = None,
    notify: bool = False,
    tell_target: bool = True,
) -> dict:
    """Create or update one local grant after the ordered refusal checks.

    `role` and `expires_on` are replaced on every write; `expires_on=None`
    clears the expiry. `password` is patched: `KEEP` leaves the stored hash,
    `None` clears it, and a string sets it (§5.9 step 3).

    `send_to` mails a new link to one address and stores the address on the
    row. `notify` mails a user principal. Both mails are queued after commit
    and never fail the grant (§9.5). `tell_target=False` leaves the person's
    bell to whatever else tells them, as the comment that mentions them does.

    While the workspace does not allow public links, a new link and any grant
    that opens a node to `$PUBLIC` or a link are refused. A deny is not, and
    neither is `revoke`, so a manager can still clear away what is paused.
    """
    node = _node_or_not_found(node_id)
    require_share(node, principals)
    if type(role) is not int or role not in ROLES:
        frappe.throw(_("Drive grant role is invalid"), frappe.ValidationError)

    principal_kind = _principal_kind(principal)
    if not principal_kind:
        frappe.throw(_("Drive grant principal is invalid"), frappe.ValidationError)
    _validate_principal_target(principal, principal_kind)
    if _opens_to_public(principal, principal_kind, role) and not public_links_allowed():
        raise DriveForbidden(_("Public links are disabled for this workspace"))

    if principal_kind == "user" and role > EDIT and is_suite_guest(principal):
        raise DriveForbidden(_("A Guest can be given Edit access at most"))
    if principal == "$PUBLIC" and role > READ:
        raise DriveForbidden(_("Public Drive access cannot exceed Read"))
    if principal == "$PUBLIC" and node.kind == "root":
        raise DriveForbidden(_("A Drive root cannot be public"))
    if principal_kind == "link" and node.kind == "root":
        raise DriveForbidden(_("A Drive root cannot have a share link"))
    if principal_kind == "link" and role > EDIT:
        raise DriveForbidden(_("A Drive share link cannot exceed Edit"))
    if isinstance(password, str) and principal_kind != "link":
        raise DriveForbidden(_("Only a Drive share link can have a password"))
    if role == NONE and _is_personal_root_owner(node, principal):
        raise DriveForbidden(_("A Personal Drive root owner cannot be denied"))
    _refuse_owner_loss(node, principal, role=role, expires_on=expires_on)
    if principal.startswith("$LINK:"):
        _refuse_borrowed_link_token(node, principal, role)

    normalized_expiry = _future_expiry(expires_on)
    if send_to is not None:
        if principal != "$LINK":
            frappe.throw(_("Only a new Drive share link can be sent to an address"), frappe.ValidationError)
        if not _single_address(send_to):
            frappe.throw(_("A Drive share link is sent to exactly one address"), frappe.ValidationError)
    if notify and principal_kind != "user":
        frappe.throw(_("Only a Drive grant to a user can notify by email"), frappe.ValidationError)
    stored_principal = _mint_link_principal() if principal == "$LINK" else principal

    savepoint = f"drive_grant_{uuid4().hex[:12]}"
    frappe.db.savepoint(savepoint)
    try:
        node = _lock_node_tree(node_id)
        existing = frappe.db.get_value(
            "Drive Grant",
            {"node": node_id, "principal": stored_principal},
            ["name", "role", "expires_on", "password_hash", "sent_to", "modified"],
            as_dict=True,
            for_update=True,
        )
        if node.state != "Active" and not _only_takes_access_away(
            existing, principal, role, normalized_expiry, password, notify
        ):
            raise DriveForbidden(_("A trashed Drive node cannot gain access"))
        changes = {"role": role, "expires_on": normalized_expiry}
        if password is not KEEP:
            if password is not None and len(password) > MAX_PASSWORD_SIZE:
                frappe.throw(_("Password size exceeded the maximum allowed size."), frappe.ValidationError)
            changes["password_hash"] = passlibctx.hash(password) if password is not None else None
        if existing:
            if existing.role == role and now_datetime() - existing.modified < SAME_SHARE:
                notify = False
            frappe.db.set_value("Drive Grant", existing.name, changes)
            grant_name = existing.name
            action = "share_edit"
            old_role = existing.role
            password_hash = changes.get("password_hash", existing.password_hash)
            sent_to = existing.sent_to
        else:
            row = frappe.get_doc(
                {
                    "doctype": "Drive Grant",
                    "node": node_id,
                    "principal": stored_principal,
                    "sent_to": send_to,
                    **changes,
                }
            ).insert(ignore_permissions=True)
            grant_name = row.name
            action = "share_add"
            old_role = None
            password_hash = row.password_hash
            sent_to = send_to
        _write_activity(
            node_id,
            action,
            principals,
            {
                "principal": stored_principal,
                "old_role": old_role,
                "new_role": role,
                "expires_on": _json_datetime(normalized_expiry),
                "has_password": bool(password_hash),
            },
            tell_target=tell_target,
        )
        _keep_owner_manage(node, principal_kind)
    except Exception as exc:
        rollback_savepoint(savepoint, exc)
        raise
    else:
        frappe.db.release_savepoint(savepoint)
    announce_access(node)

    written = _grant_result(
        frappe._dict(
            name=grant_name,
            node=node_id,
            principal=stored_principal,
            role=role,
            expires_on=normalized_expiry,
            password_hash=password_hash,
            sent_to=sent_to,
        )
    )
    if send_to is not None or notify:
        from suite.drive._core.activity import queue_share_email
        from suite.drive._core.nodes import node_url

        recipient, path = (
            (send_to, written["url"])
            if send_to is not None
            else (get_email_address(principal), node_url(node_id))
        )
        if recipient:
            queue_share_email(node_id, recipient, role, path, principals.user)
    return written


def _opens_to_public(principal: str, principal_kind: str, role: int) -> bool:
    """Whether this grant would mint a share link or give `$PUBLIC` or a link a role."""
    return principal == "$LINK" or (role > NONE and principal_kind in ("open", "link"))


def _only_takes_access_away(
    existing: Mapping | None,
    principal: str,
    role: int,
    expires_on: datetime | None,
    password: str | None | Keep,
    notify: bool,
) -> bool:
    """Whether a grant write on a trashed node only removes or lowers access.

    A deny always does. Any other write must lower an existing row's role and
    change nothing that would widen it: no new link, no password change, no
    later expiry, and no share email.
    """
    if principal == "$LINK" or notify:
        return False
    if role == NONE:
        return True
    if not existing or role >= existing["role"] or password is not KEEP:
        return False
    if existing["expires_on"] is None:
        return True
    return expires_on is not None and expires_on <= existing["expires_on"]


def revoke(node_id: str, principal: str, principals: Principals) -> int:
    """Delete only the named local grant; inherited rows remain untouched.

    Answers the rows removed: 1, or 0 when no local row named the principal.
    Removing nothing is not an error, because the caller's intent - that no
    local row remains - already holds.
    """
    node = _node_or_not_found(node_id)
    require_share(node, principals)
    _refuse_owner_loss(node, principal)
    savepoint = f"drive_revoke_{uuid4().hex[:12]}"
    frappe.db.savepoint(savepoint)
    try:
        _lock_node_tree(node_id)
        existing = frappe.db.get_value(
            "Drive Grant",
            {"node": node_id, "principal": principal},
            ["name", "role"],
            as_dict=True,
            for_update=True,
        )
        if not existing:
            frappe.db.release_savepoint(savepoint)
            return 0
        frappe.db.delete("Drive Grant", {"name": existing.name})
        _write_activity(
            node_id,
            "share_remove",
            principals,
            {"principal": principal, "old_role": existing.role, "new_role": None},
        )
    except Exception as exc:
        rollback_savepoint(savepoint, exc)
        raise
    else:
        frappe.db.release_savepoint(savepoint)
    announce_access(node)
    return 1


def update_grant(
    grant_id: str,
    principals: Principals,
    *,
    role: int,
    expires_on: datetime | str | None = None,
    password: str | None | Keep = KEEP,
) -> dict:
    """Rewrite one existing grant, addressed by its id (§11.2).

    This is `grant` on the row's own node and principal, so every refusal of
    §5.9 applies unchanged. It exists so a share link is changed by its grant
    id and its token never travels in a URL: a path is logged by proxies and
    kept in browser history, and the token is the whole credential.
    """
    row = _grant_or_not_found(grant_id)
    return grant(row.node, row.principal, role, principals, expires_on=expires_on, password=password)


def revoke_grant(grant_id: str, principals: Principals) -> int:
    """Delete one grant, addressed by its id; `revoke` with the row's own names."""
    row = _grant_or_not_found(grant_id)
    return revoke(row.node, row.principal, principals)


def _grant_or_not_found(grant_id: str) -> frappe._dict:
    row = frappe.db.get_value("Drive Grant", grant_id, ["name", "node", "principal"], as_dict=True)
    if not row:
        raise DriveNotFound(_("Drive grant {0} was not found").format(grant_id))
    return row


def revoke_below(node_id: str, principal: str, principals: Principals) -> int:
    """Delete a principal's grant at the origin and throughout its subtree."""
    node = _node_or_not_found(node_id)
    require_share(node, principals)
    _refuse_owner_loss(node, principal)

    savepoint = f"drive_revoke_below_{uuid4().hex[:12]}"
    frappe.db.savepoint(savepoint)
    try:
        _lock_node_tree(node_id)
        frappe.db.sql(
            """
            DELETE FROM `tabDrive Grant`
            WHERE principal = %(principal)s
              AND node IN (
                SELECT n.name
                FROM `tabDrive Node` n
                WHERE n.name = %(node)s
                   OR (n.root = %(root)s AND (%(is_root)s OR n.path LIKE %(prefix)s))
              )
            """,
            {"principal": principal, **subtree_values(node)},
        )
        deleted = frappe.db._cursor.rowcount
        _write_activity(
            node.name,
            "share_remove",
            principals,
            {"principal": principal, "scope": "below", "rows": deleted},
        )
    except Exception as exc:
        rollback_savepoint(savepoint, exc)
        raise
    else:
        frappe.db.release_savepoint(savepoint)
    announce_access(node)
    return deleted


def rotate_link(grant_id: str, principals: Principals) -> dict:
    """Rotate a link principal in place, preserving all link settings."""
    existing = frappe.db.get_value(
        "Drive Grant",
        grant_id,
        ["name", "node", "principal", "role", "expires_on", "password_hash"],
        as_dict=True,
    )
    if not existing:
        raise DriveNotFound(_("Drive grant {0} was not found").format(grant_id))
    node = _node_or_not_found(existing.node)
    require_share(node, principals)
    if not existing.principal.startswith("$LINK:"):
        frappe.throw(_("Only a Drive share link can be rotated"), frappe.ValidationError)
    if not public_links_allowed():
        raise DriveForbidden(_("Public links are disabled for this workspace"))

    new_principal = _mint_link_principal()
    savepoint = f"drive_rotate_{uuid4().hex[:12]}"
    frappe.db.savepoint(savepoint)
    try:
        _lock_node_tree(existing.node)
        locked = frappe.db.get_value(
            "Drive Grant",
            grant_id,
            ["name", "node", "principal", "role", "expires_on", "password_hash", "sent_to"],
            as_dict=True,
            for_update=True,
        )
        if not locked:
            raise DriveNotFound(_("Drive grant {0} was not found").format(grant_id))
        if not locked.principal.startswith("$LINK:"):
            frappe.throw(_("Only a Drive share link can be rotated"), frappe.ValidationError)
        frappe.db.set_value("Drive Grant", grant_id, "principal", new_principal)
        _write_activity(
            locked.node,
            "share_edit",
            principals,
            {
                "old_principal": locked.principal,
                "new_principal": new_principal,
                "new_role": locked.role,
                "expires_on": _json_datetime(locked.expires_on),
                "has_password": bool(locked.password_hash),
            },
        )
    except Exception as exc:
        rollback_savepoint(savepoint, exc)
        raise
    else:
        frappe.db.release_savepoint(savepoint)
    announce_access(node)

    return _grant_result(frappe._dict(locked, principal=new_principal))


def unlock_link(token: str, password: str) -> dict:
    """Verify one link password and return a stateless, 30-day proof.

    A link whose node is in Trash is refused as unknown before any password is
    checked, so its holder learns nothing about it (§6.10). Every link is,
    while the workspace does not allow public links.
    """
    if not public_links_allowed():
        raise DriveNotFound(_("Drive link was not found"))
    if not _valid_link_token(token):
        raise DriveNotFound(_("Drive link was not found"))
    capabilities = _link_capabilities(f"$LINK:{token}")
    current = [
        row for row in capabilities if not row.expires_on or get_datetime(row.expires_on) > now_datetime()
    ]
    protected = [row for row in current if row.password_hash]
    if len(protected) > 1:
        raise DriveForbidden(_("This Drive link has ambiguous password grants"))
    if protected:
        row = protected[0]
    elif not capabilities:
        raise DriveNotFound(_("Drive link was not found"))
    elif not current:
        raise DriveLinkExpired(_("This Drive link has expired"))
    else:
        raise DriveForbidden(_("This Drive link does not require a password"))

    canonical_token = row.principal.removeprefix("$LINK:")
    cache_key = f"drive:link_unlock:{canonical_token}"
    cache = frappe.cache()
    raw_cache_key = cache.make_key(cache_key)
    raw_lock_key = cache.make_key(f"drive:link_unlock:lock:{canonical_token}")
    outcome = _verify_link_password(
        cache,
        raw_cache_key,
        raw_lock_key,
        password,
        row.password_hash,
    )
    if outcome.kind == "locked":
        lockout = frappe.RateLimitExceededError()
        lockout.retry_after = outcome.retry_after
        frappe.throw(_("Too many failed Drive link unlock attempts; try again later"), lockout)
    if outcome.kind == "busy":
        frappe.throw(_("Drive link unlock is busy; try again"), frappe.ValidationError)
    if outcome.kind == "failed":
        raise DriveLocked(_("The Drive link password is incorrect"))
    expires = int(time.time()) + TICKET_TTL
    return {
        "ticket": make_ticket(canonical_token, row.password_hash, expires),
        "expires": expires,
    }


def _link_capabilities(principal: str) -> list[frappe._dict]:
    """Answer one link principal's rows that give a role, leaving out those on a Trashed node."""
    rows = frappe.db.sql(LINK_CAPABILITIES_SQL, {"principal": principal}, as_dict=True)
    return [row for row in rows if hmac.compare_digest(row.principal, principal)]


@dataclasses.dataclass(frozen=True)
class UnlockOutcome:
    """What one password attempt decided, under the per-token lock."""

    kind: Literal["success", "failed", "locked", "busy"]
    retry_after: int = 0


def _locked_out(cache, raw_cache_key: bytes) -> UnlockOutcome:
    """Answer a lockout with the seconds left in the bucket that refused.

    Called under the per-token lock. Once the lock is released, the lockout
    can expire and another failure can open a fresh counter in its key, so a
    later read would describe that counter instead. The bucket can also
    expire between the refusal and this read, and redis then answers -2. The
    caller was refused all the same, so it waits one second.
    """
    return UnlockOutcome("locked", max(int(cache.ttl(raw_cache_key)), 1))


def _unlock_bucket_locked(cache, raw_cache_key: bytes) -> bool:
    value = cache.get(raw_cache_key)
    return value == b"locked" or value == "locked"


def _verify_link_password(
    cache,
    raw_cache_key: bytes,
    raw_lock_key: bytes,
    password: str,
    password_hash: str,
) -> UnlockOutcome:
    """Serialize check, passlib verification, and bucket mutation per token."""
    lock = cache.lock(raw_lock_key, timeout=30)
    if not lock.acquire(blocking=True, blocking_timeout=10):
        return UnlockOutcome("busy")
    try:
        if _unlock_bucket_locked(cache, raw_cache_key):
            return _locked_out(cache, raw_cache_key)
        if len(password) <= MAX_PASSWORD_SIZE and passlibctx.verify(password, password_hash):
            cache.delete(raw_cache_key)
            return UnlockOutcome("success")
        failures = _record_unlock_failure(cache, raw_cache_key)
        if failures < 0 or failures >= UNLOCK_FAILURE_LIMIT:
            return _locked_out(cache, raw_cache_key)
        return UnlockOutcome("failed")
    finally:
        lock.release()


def _record_unlock_failure(cache, raw_cache_key: bytes) -> int:
    """Atomically count one failure and turn the fifth into a lockout bucket."""
    return int(
        cache.eval(
            _UNLOCK_FAILURE_SCRIPT,
            1,
            raw_cache_key,
            UNLOCK_FAILURE_LIMIT,
            UNLOCK_WINDOW_SECONDS,
        )
    )


def _node_or_not_found(node_id: str, *, for_update: bool = False) -> frappe._dict:
    node = frappe.db.get_value(
        "Drive Node",
        node_id,
        ["name", "root", "path", "kind", "state", "owner"],
        as_dict=True,
        for_update=for_update,
    )
    if not node:
        raise DriveNotFound(_("Drive node {0} was not found").format(node_id))
    return node


def _lock_node_tree(node_id: str) -> frappe._dict:
    """Take the node's tree lock before any grant row, and return the locked node.

    A grant write locks its grant rows, and a purge of the same tree deletes
    them under the tree lock, so the grant takes the tree lock first too. The
    node is read again under the lock: a trash that committed while this call
    waited is what decides whether the node may still gain access.
    """
    tree = _tree(_node_or_not_found(node_id))
    lock_trees(tree)
    node = _node_or_not_found(node_id, for_update=True)
    if _tree(node) != tree:
        raise DriveConflict(_("The Drive tree changed; retry the operation"))
    return node


def _tree(node: Mapping) -> str:
    return node.get("name") if node.get("kind") == "root" else node.get("root")


def subtree_values(node: Mapping) -> dict[str, object]:
    """The SQL values that match `node` and everything below it in its tree."""
    is_root = node.get("kind") == "root"
    prefix = "" if is_root else f"{node.get('path') or '/'}{node.get('name')}/%"
    return {"node": node.get("name"), "root": _tree(node), "is_root": is_root, "prefix": prefix}


def _forbidden(node: Mapping, *, named: bool = True) -> DriveForbidden:
    """Build the refusal, naming the node by title; pass `named=False` for a caller who cannot read it."""
    name = node.get("name")
    title = (node.get("title") or frappe.db.get_value("Drive Node", name, "title")) if named else None
    return DriveForbidden(_("You do not have the required access to {0}").format(title or name))


def _require_manage(node: Mapping, principals: Principals) -> None:
    if not check(node, MANAGE, principals):
        raise _forbidden(node, named=check(node, READ, principals))


def can_share(node: Mapping, principals: Principals) -> bool:
    """Whether the caller may change or read who has access to `node`: Manage, and not a Guest.

    A Guest keeps Manage in their own Personal root for what is theirs to do
    there, such as deleting or restoring a version, but shares nothing.
    """
    return not principals.is_guest and check(node, MANAGE, principals)


def require_share(node: Mapping, principals: Principals) -> None:
    """Refuse a caller who may not share `node`, the way `_require_manage` refuses a non-manager."""
    _require_manage(node, principals)
    _refuse_guest_sharing(principals)


def _refuse_guest_sharing(principals: Principals) -> None:
    if principals.is_guest:
        raise DriveForbidden(_("A Guest cannot share Drive items"))


def _principal_kind(principal: str) -> str | None:
    if not isinstance(principal, str) or not principal or len(principal) > 200:
        return None
    if principal in ("$GENERAL", "$PUBLIC"):
        return "open" if principal == "$PUBLIC" else "general"
    if principal == "$LINK":
        return "link"
    if principal.startswith("$LINK:"):
        return "link" if _valid_link_token(principal.removeprefix("$LINK:")) else None
    if principal.startswith("$GROUP:"):
        return "group" if principal.removeprefix("$GROUP:") else None
    if principal.startswith("$"):
        return None
    return None if principal in frappe.STANDARD_USERS else "user"


def _validate_principal_target(principal: str, principal_kind: str) -> None:
    if principal_kind == "user" and not frappe.db.exists("User", principal):
        frappe.throw(_("Drive grant user does not exist"), frappe.ValidationError)
    if principal_kind == "group" and not frappe.db.exists("User Group", principal.removeprefix("$GROUP:")):
        frappe.throw(_("Drive grant user group does not exist"), frappe.ValidationError)


def _refuse_borrowed_link_token(node: Mapping, principal: str, role: int) -> None:
    """Keep a share-link token the server's to mint and one node's to address.

    §5.9 step 1 and §11.2 both say the server mints the 22-char token, so a
    caller writing `$LINK:<token>` is naming a link that already exists, never
    creating one. Two rules follow, and without them a `PUT` on any node the
    caller manages reaches a link they do not own.

    1. The token must already name a row. Otherwise a caller could publish
       `$LINK:aaaaaaaaaaaaaaaaaaaaaa` and call the guessable result a secret.
    2. At most one row per token may carry a capability. §6.1 gives a token one
       row that grants and, below it, ordinary deny rows; §5.11's `unlock_link`
       and §6.2's `resolve_link` both read a token as one grant. A second
       capability row elsewhere makes a password link answer "ambiguous" for
       everyone holding it, and makes `/l/<token>` resolve to whichever
       node sorts first.

    A deny (role NONE) stays legal on any node, because that is exactly §6.1's
    "a deny naming a link principal on a child is an ordinary grant row", and a
    row that confers nothing is invisible to both readers above.
    """
    rows = frappe.get_all(
        "Drive Grant",
        filters={"principal": principal},
        fields=["node", "role"],
    )
    if not rows:
        frappe.throw(
            _("A Drive share link is created with the principal $LINK, and its token is minted"),
            frappe.ValidationError,
        )
    if role > NONE and any(row.node != node.get("name") and row.role > NONE for row in rows):
        raise DriveForbidden(_("That Drive share link already addresses another node"))


def _personal_root_owner(node: Mapping) -> str | None:
    """Answer the user whose Personal root holds `node`, or None in the Shared root."""
    root_id = node.get("name") if node.get("kind") == "root" else node.get("root")
    root = frappe.db.get_value("Drive Root", root_id, ["kind", "user"], as_dict=True)
    return root.user if root and root.kind == "Personal" else None


def _refuse_owner_loss(
    node: Mapping, principal: str, *, role: int | None = None, expires_on: datetime | str | None = None
) -> None:
    """Refuse a grant write that would lock a Personal root's user out of it.

    The root's `user` keeps MANAGE through the anchor grant on the root:
    removing that row, lowering it, or giving it an expiry would lock them out
    of their own files. `role=None` is a removal. Every other row, including
    the creator grant on a node someone uploaded, is an ordinary grant that
    whoever manages the node may change.
    """
    if node.get("kind") != "root" or not _is_personal_root_owner(node, principal):
        return
    if role is None or role < MANAGE or expires_on is not None:
        raise DriveForbidden(_("The owner of a Personal Drive root keeps Manage on their own files"))


def _keep_owner_manage(node: Mapping, principal_kind: str) -> None:
    """Keep a Personal root's user at Manage on a node inside it after a grant write.

    A deny on `$GENERAL` or on a group the user is in, written on a node
    inside their root, cuts off the anchor grant on the root (§5.1). Without
    this, closing a document to everyone at the organization would shut its
    owner out too. The user's own grant on the node outranks the deny beside
    it, so it keeps their Manage there and on everything below. When the user already has a
    row on the node below Manage, or one that has expired, that row is raised
    to Manage with no expiry; otherwise a new row is written. Neither writes
    an activity entry: the owner's own access is not news.

    Administrator's root, which holds the shipped templates (§8.10), needs
    nothing: Administrator holds every right without a grant row, and no row
    can name it.
    """
    if node.get("kind") == "root" or principal_kind not in ("general", "group"):
        return
    owner = _personal_root_owner(node)
    if not owner or owner == "Administrator":
        return
    from suite.drive.framework import principals_for_principal

    if effective_role(node, principals_for_principal(owner)) >= MANAGE:
        return
    own = frappe.db.get_value("Drive Grant", {"node": node.get("name"), "principal": owner}, "name")
    if own:
        frappe.db.set_value("Drive Grant", own, {"role": MANAGE, "expires_on": None})
        return
    frappe.get_doc(
        {"doctype": "Drive Grant", "node": node.get("name"), "principal": owner, "role": MANAGE}
    ).insert(ignore_permissions=True)


def _is_personal_root_owner(node: Mapping, principal: str) -> bool:
    owner = _personal_root_owner(node)
    return owner is not None and owner == principal


def _future_expiry(expires_on: datetime | str | None) -> datetime | None:
    if expires_on is None:
        return None
    try:
        expiry = get_datetime(expires_on)
        if expiry is None:
            raise ValueError
        is_past = expiry < now_datetime()
    except TypeError, ValueError, OverflowError:
        frappe.throw(_("Drive grant expiry is invalid"), frappe.ValidationError)
    if is_past:
        frappe.throw(_("Drive grant expiry cannot be in the past"), frappe.ValidationError)
    return expiry


def _valid_link_token(token: str) -> bool:
    return len(token) == 22 and token.isascii() and token.isalnum()


def _mint_link_principal() -> str:
    while True:
        token = "".join(secrets.choice(BASE62) for _ in range(22))
        principal = f"$LINK:{token}"
        if not frappe.db.exists("Drive Grant", {"principal": principal}):
            return principal


def _write_activity(
    node: str,
    action: str,
    principals: Principals,
    detail: dict,
    *,
    tell_target: bool = True,
) -> None:
    from suite.drive._core.activity import notify_users, record, supersede_share_notices

    activity = record(principals, node, action, detail=detail)
    targets = tuple(
        target
        for key in ("principal", "old_principal", "new_principal")
        if isinstance((target := detail.get(key)), str) and target
    )
    from suite.drive._core.changes import emit_for_principals

    emit_for_principals(targets)
    target = detail.get("principal")
    if tell_target and isinstance(target, str) and target and not target.startswith("$"):
        supersede_share_notices(node, principals.user, target)
        notify_users(activity, (target,))


def announce_access(node: Mapping) -> None:
    """Call `access_changed` for each document at or below `node` once this write commits."""
    from suite.drive._core.content import call_app_after_commit, registry

    callbacks = {doctype: spec.access_changed for doctype, spec in registry().items() if spec.access_changed}
    if not callbacks:
        return
    documents = frappe.db.sql(
        """
        SELECT name, content_doctype FROM `tabDrive Node`
        WHERE content_doctype IN %(doctypes)s
          AND (name = %(node)s OR (root = %(root)s AND (%(is_root)s OR path LIKE %(prefix)s)))
        """,
        {"doctypes": tuple(callbacks), **subtree_values(node)},
    )
    for name, doctype in documents:
        call_app_after_commit(callbacks[doctype], name, "access")


def announce_public_link_access() -> None:
    """Call `access_changed` for every document reached by a `$PUBLIC` or `$LINK:` grant once this write commits."""
    from suite.drive._core.content import call_app_after_commit, registry

    callbacks = {doctype: spec.access_changed for doctype, spec in registry().items() if spec.access_changed}
    if not callbacks:
        return
    grant_nodes = frappe.db.sql(
        """
        SELECT DISTINCT n.name, n.kind, n.root, n.path
        FROM `tabDrive Grant` g
        JOIN `tabDrive Node` n ON n.name = g.node
        WHERE (g.principal = '$PUBLIC' OR g.principal LIKE '$LINK:%')
          AND g.role > 0
        """,
        as_dict=True,
    )
    announced: set[str] = set()
    for grant_node in grant_nodes:
        documents = frappe.db.sql(
            """
            SELECT name, content_doctype FROM `tabDrive Node`
            WHERE content_doctype IN %(doctypes)s
              AND (name = %(node)s OR (root = %(root)s AND (%(is_root)s OR path LIKE %(prefix)s)))
            """,
            {"doctypes": tuple(callbacks), **subtree_values(grant_node)},
        )
        for name, doctype in documents:
            if name in announced:
                continue
            announced.add(name)
            call_app_after_commit(callbacks[doctype], name, "access")


def _single_address(value) -> bool:
    """Answer whether `value` is one bare email address and nothing else.

    `validate_email_address` accepts a list split on commas and newlines, and
    a `Name <address>` form. One link is minted for one outsider (unified
    frontend spec §7.8), so only the bare address itself passes.
    """
    if not isinstance(value, str) or any(ch in value for ch in ',;<>"') or value.split() != [value]:
        return False
    return validate_email_address(value) == value


def _json_datetime(value) -> str | None:
    return publish(value) if value else None


def _grant_result(row: Mapping) -> dict:
    """Publish one stored grant row; `password_hash` never leaves `_core`."""
    principal = row["principal"]
    result = {
        "name": row["name"],
        "node": row["node"],
        "principal": principal,
        "role": row["role"],
        "expires_on": row["expires_on"],
        "has_password": bool(row["password_hash"]),
        "sent_to": row.get("sent_to"),
    }
    if principal.startswith("$LINK:"):
        result["url"] = LINK_ROUTE + principal.removeprefix("$LINK:")
    return result
