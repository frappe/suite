"""Starting a new drawing from a scene, for starter boards."""

import pycrdt

from suite import content
from suite.content import checkpoints
from suite.draw.content import APP, EDITOR, PART_MAP


def fill(node: str, scene: dict) -> None:
    """Replace the start of `node`'s log with `scene`."""
    log = content.find(APP, node)
    if log is None:
        raise RuntimeError(f"Draw collaboration must be on to fill {node!r}")
    checkpoints.replace_start(APP, log.id, scene_state(scene), EDITOR.schema.version)


def scene_state(scene: dict) -> bytes:
    """Encode `scene` as the Yjs state the canvas binds to: one map per shape under its id, by root."""
    ydoc: pycrdt.Doc = pycrdt.Doc()
    for root in PART_MAP:
        shapes = ydoc.get(root, type=pycrdt.Map)
        for shape in scene.get(root, ()):
            fields = {key: value for key, value in shape.items() if key != "id"}
            shapes[shape["id"]] = pycrdt.Map(fields)
    return ydoc.get_update()
