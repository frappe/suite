"""Pictures an old drawing still embeds as data URLs, moved into Drive files below it.

A collaborative drawing holds at most `suite.content.capacity.STATE_MAX` bytes, and embedded pictures can
fill it. `store_pictures` gives each data URL its own media node and repoints the scene; a scene with none
left is not written, so a rerun changes nothing. Migrate runs it for every drawing with no log
(`patches/store_pictures_in_drive.py`, again in `patches/store_remaining_pictures.py`). Drive refuses to
store below a node that is not Active, so a trashed drawing keeps its data URLs until it is restored and
opened: `queue_move` then moves them in a job and converts the drawing, which the move lets fit.
"""

import base64
import binascii
import io
import json
import re

import frappe

from suite import content, drive
from suite.content import convert, scheduling
from suite.draw.content import APP

DATA_URL = re.compile(r"data:image/(png|jpe?g|gif|webp);base64,(.*)", re.I | re.S)
QUEUED_FOR_S = 60
FAILED_FOR_S = 24 * 60 * 60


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


def embeds_pictures(raw: object) -> bool:
    """Whether an old scene still names a picture by data URL."""
    if isinstance(raw, str):
        if "data:image/" not in raw:
            return False
        try:
            raw = json.loads(raw)
        except ValueError:
            return False

    if not isinstance(raw, dict):
        return False

    for shape in raw.get("rectangles") or ():
        source = shape.get("src") if isinstance(shape, dict) else None
        if isinstance(source, str) and DATA_URL.fullmatch(source):
            return True

    return False


def queue_move(docname: str, node: str, raw: object) -> bool:
    """Ask for the move of an opened drawing's embedded pictures; whether one is under way."""
    if not embeds_pictures(raw) or frappe.cache.get_value(failed_key(node)):
        return False

    if frappe.db.get_value("Drive Node", node, "state") != "Active":
        return False

    key = queued_key(node)
    if frappe.cache.get_value(key):
        return True

    frappe.cache.set_value(key, 1, expires_in_sec=QUEUED_FOR_S)
    try:
        scheduling.enqueue(
            "suite.draw.pictures.move_opened", key, timeout=convert.TIMEOUT, docname=docname, node=node
        )
    except Exception:
        frappe.log_error(title="Draw: could not queue the move of a drawing's pictures", message=node)
        return False

    return True


def move_opened(docname: str, node: str) -> None:
    """Move an opened drawing's embedded pictures into Drive, then convert it; as the queued job.

    It runs as Administrator, as the conversion an open queues does: a reader's open moves them too.
    """
    from suite.content import conversions
    from suite.draw.content import CONVERSION

    frappe.set_user("Administrator")
    if content.find(APP, node) or frappe.db.get_value("Drive Node", node, "state") != "Active":
        return

    try:
        store_pictures(docname, node)
        frappe.db.commit()
    except Exception:
        frappe.db.rollback()
        frappe.log_error(title=f"Draw: could not move the pictures of {docname} to Drive", message=node)

    if embeds_pictures(frappe.db.get_value("Drawing", docname, "content")):
        frappe.cache.set_value(failed_key(node), 1, expires_in_sec=FAILED_FOR_S)
        return

    conversions.run_one(APP, CONVERSION, node, opened=True)


def queued_key(node: str) -> str:
    return f"suite-draw-move-pictures-{node}"


def failed_key(node: str) -> str:
    return f"suite-draw-move-pictures-failed-{node}"
