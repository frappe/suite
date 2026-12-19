"""Move pictures older drawings embed as data URLs into Drive media nodes below each drawing.

A collaborative drawing holds at most `suite.content.capacity.STATE_MAX` bytes, and embedded pictures would
fill it, so before any drawing converts, each data URL an old scene names becomes a media node holding
its bytes, and the scene names the node instead. The row is written in place: the scene is the same
drawing, so no version is taken.

A drawing that fails rolls back alone and keeps its data URLs, and the migrate carries on; its conversion
then keeps them if they fit and is refused if they don't. Each failure lands in the Error Log, and the retry
is `bench --site <site> execute suite.draw.patches.store_pictures_in_drive.execute`. A drawing that already
has a log is skipped: its log is the drawing now. So is one whose node is not Active, which Drive
refuses to store below; it converts with its data URLs if they fit.
"""

import base64
import binascii
import io
import json
import re

import frappe

from suite import drive
from suite.content import log, tables
from suite.draw.content import APP

DATA_URL = re.compile(r"data:image/(png|jpe?g|gif|webp);base64,(.*)", re.I | re.S)


def execute() -> None:
    retry = f"bench --site {frappe.local.site} execute suite.draw.patches.store_pictures_in_drive.execute"
    has_logs = tables.table(APP, "doc") in frappe.db.get_tables(cached=False)
    failed = []
    for drawing in frappe.get_all("Drawing", filters={"node": ("is", "set")}, fields=["name", "node"]):
        if has_logs and log.find(APP, drawing.node):
            continue
        if frappe.db.get_value("Drive Node", drawing.node, "state") != "Active":
            continue

        try:
            store_pictures(drawing.name, drawing.node)
            frappe.db.commit()
        except Exception as error:
            frappe.db.rollback()
            frappe.log_error(
                f"Draw: could not move the pictures of {drawing.name} to Drive",
                f"{error!r}\n\nRetry with: {retry}\n\n{frappe.get_traceback()}",
            )
            frappe.db.commit()
            failed.append(drawing.name)

    if failed:
        names = ", ".join(failed)
        print(
            f"Draw: could not move the pictures of {names} to Drive. See the Error Log. Retry with: {retry}"
        )


def store_pictures(docname: str, node: str) -> int:
    """Give each data URL the drawing's scene embeds its own media node, and repoint the scene; answer how many."""
    raw = frappe.db.get_value("Drawing", docname, "content")
    scene = json.loads(raw) if isinstance(raw, str) else raw
    if not isinstance(scene, dict):
        return 0

    stored: dict[str, str] = {}
    for shape in scene.get("rectangles") or ():
        source = shape.get("src") if isinstance(shape, dict) else None
        found = DATA_URL.fullmatch(source) if isinstance(source, str) else None
        if not found:
            continue

        if source not in stored:
            try:
                picture = base64.b64decode("".join(found.group(2).split()), validate=True)
            except (binascii.Error, ValueError):
                continue

            extension = found.group(1).lower().replace("jpeg", "jpg")
            stored[source] = drive.store_file(node, f"Picture.{extension}", io.BytesIO(picture))

        shape["src"] = stored[source]

    if stored:
        content = json.dumps(scene, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
        frappe.db.set_value("Drawing", docname, "content", content, update_modified=False)

    return len(stored)
