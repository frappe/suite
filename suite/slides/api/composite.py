"""Load a composite deck's references in authorized groups (§6.2, §6.6).

A composite deck names other decks and renders them as one. Each referenced
deck is authorized on its own, and a reference the caller reaches only through
a share link needs that link's code in `X-Drive-Links`. One request carries at
most 20 codes (§4.7), so a composite with more separately shared references
than that cannot be loaded in one call. This module is how it is loaded in
several.

This is a Slides operation. Drive gains no route and no permission rule from
it: every answer below comes from `drive.check(node, drive.READ)`, the same
point check the whole-deck read path already runs.

## The two calls

    composite_manifest(name)                -> the reference list, no content
    composite_group(name, references)       -> content for one bounded group

The manifest costs one point check on the composite plus one per referenced
deck. The group costs one on the composite plus one per requested reference. Neither call is ever
answered from a remembered client association: the client names references, and
the server resolves each one to a deck and a node itself.

## Request

`composite_manifest`

| Field | Type | Rule |
|---|---|---|
| `name` | string | the composite deck's docname |

`composite_group`

| Field | Type | Rule |
|---|---|---|
| `name` | string | the composite deck's docname |
| `references` | list of strings, or its JSON text | 1 to `GROUP_LIMIT` ids, no repeats |

Each id is at most `REFERENCE_ID_LIMIT` characters, the width of a docname, and
the JSON text as a whole is at most `REQUEST_TEXT_LIMIT`. Both bounds are read
before the text is parsed.

`references` is annotated `object`, and that is the contract, not a gap in it.
`suite` sets `require_type_annotated_api_methods`, so frappe validates every
whitelisted argument against its annotation before the body runs. A transport
decides the type this argument arrives as: a JSON body hands over the real
list, a form or a query string hands over its text. Any narrower annotation
would refuse some shapes itself, in frappe's words and with frappe's status,
so a client sending `{"references": 5}` and one sending `references=5` would
read two different refusals for one mistake. `object` passes every value to
`_requested_references` unchanged, which is the single reader the refusals
below are written on.

A reference id is the `Reference Presentation` row's own name, as the manifest
gave it. It is not a deck docname and not a node id, and neither is accepted in
its place: both fail the membership check.

## Response

`composite_manifest`

```json
{"presentation": "deck-7", "node": "a1b2c3d4e5",
 "modified": "2026-09-06 11:04:12.882913",
 "group_limit": 19, "reference_count": 21,
 "references": [{"reference": "b7c1…", "index": 1, "presentation": "deck-8",
                 "node": "f9e8d7c6b5"}]}
```

`composite_group`

```json
{"presentation": "deck-7", "node": "a1b2c3d4e5",
 "references": [
   {"reference": "b7c1…", "index": 1, "presentation": "deck-8",
    "readable": true, "node": "f9e8d7c6b5", "composite": false, "slides": [...]},
   {"reference": "c2d3…", "index": 2, "presentation": "deck-9",
    "readable": false, "node": null, "composite": null, "slides": null}]}
```

The `references` list holds exactly one entry per requested id, in the order
they were requested, never reordered and never dropped. An unreadable reference
carries `readable: false` and no content at all: no node id and no slides. The client decides
whether to draw a placeholder (§6.6).

A manifest reference names the referenced deck's `node` only when the caller
can read that deck: with their own grants, or with a code the manifest request
carried in `X-Drive-Links`. The client sends every code it holds, up to the 20
the header allows, and selects the one code for each group by the node ids the
manifest answered (§6.6). A reference the caller cannot read gets `null`, the
same as a row that names no deck, so the manifest never names a node the
caller could not open and cannot be used to match private decks across
composites. Every group still runs its own point check.

`presentation` is the referenced deck's docname, and it crosses for an
unreadable reference too: the client needs no permission to hold a name it
cannot open, and the whole-deck read path already answers the same way. It is
`null` when the reference row names no deck at all, in the manifest and in a
group alike. Such a row is always `readable: false`.

`slides` is the referenced deck's `Slide` child rows as frappe serializes them,
the same shape and the same key set `get_composite_presentation` already
answers. That includes frappe's own row metadata, `owner` among it.

## The bound, and why it is 19

`GROUP_LIMIT` is `LINK_HEADER_LIMIT - 1`. §6.6 says to count the composite's
own code when a group needs it, so the worst honest group is one code for the
composite plus one for each of 19 references, which is the 20 the header
allows. The server bounds the group whether or not codes were sent, because it
cannot know which references the client reached through a link and must not
answer a request the client could not have authorized in full.

Supplied ids are counted before duplicates are removed, the way §4.7 counts
header items, so repeating an id cannot buy a larger group.

## Refusals

| Cause | Raised |
|---|---|
| `references` is not a list of 1+ non-empty strings | `frappe.ValidationError` |
| more than `GROUP_LIMIT` ids supplied | `frappe.ValidationError` |
| an id supplied twice | `frappe.ValidationError` |
| an id that is not one of this composite's references | `frappe.ValidationError` |
| an id longer than a docname, or `references` text over the text bound | `frappe.ValidationError` |
| more than 20 items in `X-Drive-Links` | `frappe.ValidationError` (from Drive) |
| `name` is not a non-empty string | `frappe.PermissionError`, one message |
| the name is not a composite, is not in Drive, or is unreadable | `frappe.PermissionError`, one message |

The request-shape refusals run before the composite is resolved. They describe
the request, disclose nothing about the site, and keep a malformed call off the
database.

These are Slides methods, not Drive routes, so frappe answers a
`frappe.ValidationError` as HTTP **417** and a `frappe.PermissionError` as
**403**. §4.7 maps the `X-Drive-Links` limit error to 400 on a Drive route; the
same refusal reaches a client of these two calls as 417. A client must accept
both for that one error.

`REFUSED` is the whole-deck read path's message, unchanged. Both routes are
guest-reachable, so "no such deck", "not a composite", and "a composite you
cannot read" are one answer with one text (§5.4).

Membership is checked after authorization. A caller who cannot read the
composite learns nothing about which ids belong to it.

## Groups are independent

Nothing is remembered between groups. Each call re-reads the reference list and
re-runs every check, so a grant revoked between two groups makes the reference
unreadable in the second one, and a grant added between them makes it readable.
A reference id keeps its value and its place across those changes, so a
placeholder the client drew for an unreadable reference does not move.

## A reference that is itself a composite

It is answered and marked `composite: true`. Its `slides` list is its own slide
table, whatever that holds: `create_empty` gives every new deck one slide, so an
ordinary deck later flagged composite still carries it. What the list never
holds is a slide belonging to the inner deck's own references. There is no
recursion. Ticket 18 left the semantics here; the rule is that one call resolves
one level, and a client that wants the inner deck's references asks for its
manifest, which runs that deck's own checks.
"""

import json
from typing import NoReturn

import frappe
from frappe import _

from suite import drive
from suite.slides import drive as slides_drive

DOCTYPE = slides_drive.DOCTYPE
NODE_FIELD = slides_drive.NODE_FIELD

# One code for the composite plus one per reference has to fit the 20 items
# §4.7 allows in `X-Drive-Links`. `suite/drive/_core/principals.py` owns that
# 20; `test_composite_groups` pins this number to it so the two cannot drift.
GROUP_LIMIT = 19

# A reference id is a docname, so it fits frappe's `name` column, and the whole
# request is a short JSON list of them. Both bounds are checked before the text
# is parsed: `composite_group` is guest-reachable and reads the request before
# it authorizes anything, so a malformed call must cost the site nothing.
REFERENCE_ID_LIMIT = 140
REQUEST_TEXT_LIMIT = 8192

# The whole-deck read path's refusal, word for word. A guest-reachable route
# that answered a different text for a name that is a composite would say which
# names are composites (§5.4).
REFUSED = "Presentation is not public"


@frappe.whitelist(allow_guest=True, methods=["GET", "POST"])  # nosemgrep: guest-whitelisted-method
def composite_manifest(name: str) -> dict:
    """Answer the composite's reference list, with no reference content.

    One point check on the composite, and one READ check per referenced deck,
    so a reference carries its node id only for a caller who can open it.
    """
    docname, node, modified = _authorized_composite(name)
    rows = _with_readable_nodes(slides_drive.composite_reference_rows(docname))
    return {
        "presentation": docname,
        "node": node,
        # The client's cue that a held reference list has gone stale. A save
        # that rewrites the table mints new ids, and this moves with it. Read in
        # the same row the point check needed, not in a second query.
        "modified": str(modified),
        "group_limit": GROUP_LIMIT,
        "reference_count": len(rows),
        "references": rows,
    }


@frappe.whitelist(allow_guest=True, methods=["GET", "POST"])  # nosemgrep: guest-whitelisted-method
def composite_group(name: str, references: object = None) -> dict:
    """Answer one bounded group of this composite's references.

    The order is the request's, the count is the request's, and every entry
    states whether the caller may read it. Nothing is dropped and nothing
    unreadable carries content.
    """
    requested = _requested_references(references)
    docname, node, _modified = _authorized_composite(name)
    members = {row["reference"]: row for row in slides_drive.composite_reference_rows(docname)}
    _refuse_non_members(requested, members)
    return {
        "presentation": docname,
        "node": node,
        "references": [_answer(members[reference]) for reference in requested],
    }


def _with_readable_nodes(rows: list[dict]) -> list[dict]:
    """Add each referenced deck's node id where this caller can read the deck.

    The client needs it to select the share-link code that reaches the deck.
    The ids come from one query, and the READ check runs once per distinct
    node. An unreadable deck and a row with no deck both answer `None`.
    """
    decks = list({row["presentation"] for row in rows if row["presentation"]})
    nodes = (
        dict(
            frappe.get_all(
                DOCTYPE, filters={"name": ["in", decks]}, fields=["name", NODE_FIELD], as_list=True
            )
        )
        if decks
        else {}
    )
    readable = {node for node in set(nodes.values()) if node and slides_drive.node_is_readable(node)}
    answered = []
    for row in rows:
        node = nodes.get(row["presentation"])
        answered.append({**row, "node": node if node in readable else None})
    return answered


def _requested_references(references) -> list[str]:
    """Read the requested ids, or refuse the request before touching the site.

    Every refusal here is about the request itself. None of them depends on the
    composite, so none of them can be used to ask a question about it.
    """
    if isinstance(references, str):
        # Length first. `json.loads` answers `RecursionError` for deeply nested
        # text, which is not a `ValueError`, so a 20 KB body of open brackets
        # used to escape this reader as an uncaught 500 and one `Error Log` row
        # per call, on a route that had not authorized anything yet.
        if len(references) > REQUEST_TEXT_LIMIT:
            _refuse_shape()
        try:
            references = json.loads(references)
        except (ValueError, RecursionError):
            _refuse_shape()
    if not isinstance(references, list) or not references:
        _refuse_shape()
    if not all(
        isinstance(reference, str) and reference and len(reference) <= REFERENCE_ID_LIMIT
        for reference in references
    ):
        _refuse_shape()
    # Counted as supplied, before the duplicates come out. §4.7 counts header
    # items the same way, so that filtering cannot buy a larger set.
    if len(references) > GROUP_LIMIT:
        frappe.throw(
            _("A composite group takes at most {0} references").format(GROUP_LIMIT),
            frappe.ValidationError,
        )
    if len(set(references)) != len(references):
        frappe.throw(
            _("A composite group cannot name the same reference twice"),
            frappe.ValidationError,
        )
    return list(references)


def _refuse_shape() -> NoReturn:
    frappe.throw(
        _("A composite group is a list of reference ids"),
        frappe.ValidationError,
    )


def _authorized_composite(name: str) -> tuple[str, str, object]:
    """Refuse unless `name` is a linked composite this caller may read.

    The point check is not wrapped in an access-swallowing helper on purpose.
    `drive.check` raises a `DriveError` for every access answer, and anything
    else it raises is not an access answer: an oversized `X-Drive-Links` header
    is a bare `frappe.ValidationError` from `parse_link_header`, and §6.2 wants
    that refusal stated rather than turned into "you cannot read this".
    """
    # A docname, never a filter. `frappe.db.get_value` reads a dict or a list in
    # this position as filters, so a caller who sent one would be choosing the
    # query rather than naming a deck, on a guest-reachable route.
    if not isinstance(name, str) or not name:
        _refuse()
    row = frappe.db.get_value(DOCTYPE, name, ["name", NODE_FIELD, "is_composite", "modified"], as_dict=True)
    if not row or not row.get("is_composite") or not row.get(NODE_FIELD):
        _refuse()
    try:
        drive.check(row[NODE_FIELD], drive.READ)
    except drive.DriveError:
        _refuse()
    return row["name"], row[NODE_FIELD], row["modified"]


def _refuse() -> NoReturn:
    frappe.throw(REFUSED, frappe.PermissionError)


def _refuse_non_members(requested: list[str], members: dict[str, dict]) -> None:
    """Refuse a request naming anything that is not this composite's reference.

    A deck docname, a Drive node id, and a reference id from another composite
    all land here. Remembered client associations confer no authority (§6.2):
    the only handle this call accepts is one this composite's own table
    supplies, and the answer is the same for an id that never existed and one
    that belongs somewhere else.
    """
    if any(reference not in members for reference in requested):
        frappe.throw(
            _("A composite group may only name this presentation's own references"),
            frappe.ValidationError,
        )


def _answer(row: dict) -> dict:
    """Answer one reference: its content, or the fact that it has none for you."""
    node = frappe.db.get_value(DOCTYPE, row["presentation"], NODE_FIELD) if row["presentation"] else None
    answer = {
        "reference": row["reference"],
        "index": row["index"],
        "presentation": row["presentation"],
        "readable": False,
        "node": None,
        "composite": None,
        "slides": None,
    }
    if not node or not slides_drive.node_is_readable(node):
        return answer

    deck = frappe.get_cached_doc(DOCTYPE, row["presentation"])
    answer["readable"] = True
    answer["node"] = node
    answer["composite"] = bool(deck.is_composite)
    answer["slides"] = [slide.as_dict() for slide in deck.slides]
    return answer
