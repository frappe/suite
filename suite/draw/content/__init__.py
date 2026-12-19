"""Draw's editor: what the content layer needs to know about a drawing's collab doc.

The doc's layout is frontend/src/apps/draw/collab/scene.ts: two open roots, `rectangles` and `lines`, each
holding one map per shape under the shape's id, its fields as plain values. schema.json names every field
and must change with scene.ts. Collaboration is turned on at install and migrate and stays on. A drawing
with no log yet is read from its row until it converts.
"""

import json
from pathlib import Path

import pycrdt

from suite import content
from suite.content.log import set_mode
from suite.draw.content import files
from suite.draw.content.conversion import (
    CheckedDrawing,
    OldDrawing,
    check,
    fix_up,
    read_fingerprint,
    read_old,
)

APP = "draw"
PART_MAP = {"rectangles": pycrdt.Map, "lines": pycrdt.Map}
CHECKER_BUILD = Path(__file__).with_name("dist") / "checker.cjs"
CONVERTER_BUILD = Path(__file__).with_name("dist") / "converter.cjs"
CONVERTER_VERSION = json.loads(Path(__file__).with_name("converter-version.json").read_text())["version"]
DECLARED = json.loads(Path(__file__).with_name("schema.json").read_text())
OPEN_ROOTS = frozenset(PART_MAP)
SCHEMA = content.EditorSchema(
    DECLARED["schema"],
    DECLARED["features"],
    content_refs=frozenset({0, 1, 7, 8}),
    shared_types=frozenset({1}),
    nodes=frozenset(DECLARED["nodes"]),
    marks=frozenset(DECLARED["marks"]),
    open_roots=OPEN_ROOTS,
)

CONVERSION: content.Conversion[OldDrawing, CheckedDrawing] = content.Conversion(
    build=CONVERTER_BUILD,
    version=CONVERTER_VERSION,
    read_old=read_old,
    read_fingerprint=read_fingerprint,
    check=check,
    fix_up=fix_up,
)

EDITOR = content.EditorSpec(
    app=APP,
    doctype="Drawing",
    body_field="body",
    part_map=PART_MAP,
    schema=SCHEMA,
    checker_build=CHECKER_BUILD,
    readable_copy=None,
    media=content.MediaReferences(
        node_ids=lambda state: files.node_ids(PART_MAP, state), value_rewriter=files.value_rewriter
    ),
    always_on=True,
    conversion=CONVERSION,
)


def turn_on() -> None:
    """Turn Draw's collaboration on, which it then stays."""
    set_mode(APP, "on")
