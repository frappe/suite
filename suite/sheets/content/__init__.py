"""Sheets' editor: what the content layer needs to know about a sheet's collab doc.

The doc's layout is frontend/src/apps/sheets/collab/schema.ts; PART_MAP and schema.json name its roots
and must change with it. Collaboration is always on: the editor reads and writes only the room, and a
sheet still holding its old body (`sheets_data`) is converted when it is opened.
"""

import json
from pathlib import Path

import pycrdt

from suite import content
from suite.content.log import set_mode
from suite.sheets.content.conversion import (
    CheckedSheet,
    OldSheet,
    check,
    fix_up,
    read_fingerprint,
    read_old,
)
from suite.sheets.content.readable_copy import is_html_complete, render
from suite.sheets.sync.tables import ensure_tables

APP = "sheets"
PART_MAP = {
    "meta": pycrdt.Map,
    "sheets": pycrdt.Array,
    "sheetMeta": pycrdt.Map,
    "rows": pycrdt.Map,
    "cols": pycrdt.Map,
    "inputs": pycrdt.Map,
    "formats": pycrdt.Map,
    "rowFormats": pycrdt.Map,
    "colFormats": pycrdt.Map,
    "charts": pycrdt.Map,
    "pivots": pycrdt.Map,
    "condFormats": pycrdt.Map,
    "validations": pycrdt.Map,
    "comments": pycrdt.Map,
    "slicers": pycrdt.Map,
    "names": pycrdt.Map,
    "sheetState": pycrdt.Map,
    "tails": pycrdt.Map,
}
CHECKER_BUILD = Path(__file__).with_name("dist") / "checker.cjs"
CONVERTER_BUILD = Path(__file__).with_name("dist") / "converter.cjs"
CONVERTER_VERSION = json.loads(Path(__file__).with_name("converter-version.json").read_text())["version"]
DECLARED = json.loads(Path(__file__).with_name("schema.json").read_text())
OPEN_ROOTS = frozenset(
    {
        "sheetMeta",
        "rows",
        "cols",
        "inputs",
        "formats",
        "rowFormats",
        "colFormats",
        "charts",
        "pivots",
        "condFormats",
        "validations",
        "comments",
        "slicers",
        "names",
        "sheetState",
        "tails",
    }
)
SCHEMA = content.EditorSchema(
    DECLARED["schema"],
    DECLARED["features"],
    content_refs=frozenset({0, 1, 7, 8}),
    shared_types=frozenset({0}),
    nodes=frozenset(DECLARED["nodes"]),
    marks=frozenset(DECLARED["marks"]),
    open_roots=OPEN_ROOTS,
)

CONVERSION: content.Conversion[OldSheet, CheckedSheet] = content.Conversion(
    build=CONVERTER_BUILD,
    version=CONVERTER_VERSION,
    read_old=read_old,
    read_fingerprint=read_fingerprint,
    check=check,
    fix_up=fix_up,
)


EDITOR = content.EditorSpec(
    app=APP,
    doctype="Sheet",
    body_field="content",
    part_map=PART_MAP,
    schema=SCHEMA,
    checker_build=CHECKER_BUILD,
    readable_copy=content.HtmlCopy(field="html", is_html_complete=is_html_complete, render=render),
    media=None,
    always_on=True,
    conversion=CONVERSION,
)


def turn_on() -> None:
    """Turn Sheets' collaboration on, which it then stays, and make the tables of its new sync."""
    ensure_tables()
    set_mode(APP, "on")
