"""The Drive files a drawing's state names, and how a copy renames them.

An image shape's `src` is a bare Drive node id once its picture is stored below the drawing, or a data URL
an older drawing kept. Only `src` names a file, so only its values count. A copy's rewrite maps every
stored string through the mapping, which holds node ids alone, so no other value can match it.
"""

import re
from collections.abc import Callable, Mapping

import pycrdt

from suite.content import compaction

MEDIA_ID = re.compile(r"[A-Za-z0-9_-]{1,140}")
SOURCE = "src"


def node_ids(part_map: Mapping[str, type], state: bytes) -> set[str]:
    """Find the node ids the image shapes of `state` name; bytes that don't read as a drawing raise."""
    doc: pycrdt.Doc = compaction.load_doc([state])
    found: set[str] = set()
    for root in part_map:
        shapes = doc.get(root, type=pycrdt.Map)
        for shape in shapes.values():
            if not isinstance(shape, pycrdt.Map):
                continue

            source = shape.get(SOURCE)
            if isinstance(source, str) and MEDIA_ID.fullmatch(source):
                found.add(source)

    return found


def scene_node_ids(scene: object) -> set[str]:
    """Find the node ids the image shapes of an old scene name."""
    if not isinstance(scene, dict):
        return set()

    found: set[str] = set()
    for shape in scene.get("rectangles") or ():
        source = shape.get(SOURCE) if isinstance(shape, dict) else None
        if isinstance(source, str) and MEDIA_ID.fullmatch(source):
            found.add(source)

    return found


def value_rewriter(mapping: Mapping[str, str]) -> Callable[[str], str]:
    """Make the rewrite for a copy's stored values: a bare id becomes its new id."""

    def rewrite(value: str) -> str:
        return mapping.get(value, value)

    return rewrite
