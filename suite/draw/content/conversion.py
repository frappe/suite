"""Turn an old drawing into a collaborative one.

The layer's `convert_document` (suite.content.conversions) runs the converter
(frontend/src/apps/draw/collab/conversion.ts) on what `read_old` answers and installs the answer in one
transaction under the row's lock. The old scene stays in the row's `content`, never written again, so a
drawing converted wrongly can be converted again from it.
"""

import hashlib
import json
from dataclasses import dataclass, field
from datetime import datetime

import frappe

from suite.content import capacity, compaction, convert, updates
from suite.content.conversions import ConversionRefused

DOCTYPE = "Drawing"


@dataclass(frozen=True)
class OldDrawing:
    docname: str
    legacy: dict = field(repr=False)
    fingerprint: str
    modified: datetime


@dataclass(frozen=True)
class CheckedDrawing:
    html: str = field(default="", repr=False)
    dropped: list[dict] = field(default_factory=list)


def old_row(node: str, *, lock: bool = False) -> frappe._dict | None:
    """Load `node`'s row, the lowest name of any it has, or None when it has none."""
    row = frappe.qb.DocType(DOCTYPE)
    query = (
        frappe.qb.from_(row)
        .select(row.name, row.content, row.modified)
        .where(row.node == node)
        .orderby(row.name)
        .limit(1)
    )
    if lock:
        query = query.for_update()

    found = query.run(as_dict=True)
    return found[0] if found else None


def fingerprint_of(row: frappe._dict | None) -> str:
    """Hash the old scene and when it last changed, so a changed drawing is converted again."""
    material = [None, None] if row is None else [row.content, str(row.modified)]
    return hashlib.sha256(json.dumps(material, default=str).encode()).hexdigest()


def read_fingerprint(node: str) -> str:
    """Hash `node`'s old scene as `fingerprint_of` does, from the row alone; a gone row hashes as empty."""
    return fingerprint_of(old_row(node))


def read_old(node: str, *, lock: bool = False) -> OldDrawing | None:
    """Read the old scene as the converter's input, or None once the row is gone; with `lock`, lock it first."""
    row = old_row(node, lock=lock)
    if row is None:
        return None

    return OldDrawing(
        row.name, {"scene": parsed_scene(row.content), "collab": 0}, fingerprint_of(row), row.modified
    )


def parsed_scene(value: object) -> object:
    """Read a row's scene: JSON text parses, an unreadable one goes to the converter as None, which refuses it."""
    if not isinstance(value, str):
        return value

    try:
        return json.loads(value)
    except ValueError:
        return None


def check(node: str, old: OldDrawing, converted: convert.Converted) -> CheckedDrawing:
    """Refuse a state the layer can't take whole, before anything writes."""
    check_state(converted.state)
    return CheckedDrawing()


def check_state(state: bytes) -> None:
    """Refuse a converted state the layer can't take whole."""
    from suite.draw import content as draw_content

    if len(state) > capacity.STATE_MAX:
        raise ConversionRefused("too_large")

    try:
        if not compaction.compact(state, [], draw_content.PART_MAP).integrated:
            raise ConversionRefused("check", "fallback")
    except compaction.CompactionFailed as failed:
        raise ConversionRefused("check", failed.reason) from None

    schema = draw_content.SCHEMA
    if not schema.allows(updates.parse(state), schema.version):
        raise ConversionRefused("check", "schema")


def fix_up(node: str, old: OldDrawing, checked: CheckedDrawing) -> None:
    """Nothing to move: the old scene stays in the row as it was."""
