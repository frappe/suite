"""Read a drawing's old scene under its current Drive grant, with how its conversion stands."""

import json

import frappe
from frappe import _

from suite import content, drive
from suite.content import conversions
from suite.draw import DrawingBody, DrawingNotFound, pictures
from suite.draw.content import APP


def read(node: str) -> DrawingBody:
    if drive.check(node, drive.READ) != "Drawing":
        raise DrawingNotFound(_("The drawing could not be found."))
    document = frappe.get_doc("Drawing", _drawing_name(node))
    body = _body(document)
    if not content.find(APP, node):
        body["conversion"] = _conversion(document.name, node, document.content)
    return body


def _conversion(docname: str, node: str, scene: object) -> conversions.ConversionStatus:
    """How the conversion stands: pending while embedded pictures move; a too_large refusal's reason for every reader."""
    if pictures.queue_move(docname, node, scene):
        return conversions.status_of(APP, node, None)

    refused = conversions.refused_attempt(APP, node)
    status = conversions.status_of(APP, node, refused)
    if refused is not None and refused.outcome == "too_large":
        status["reason"] = "too_large"
    return status


def _drawing_name(node: str) -> str:
    name = frappe.db.get_value("Drawing", {"node": node}, "name")
    if not name:
        raise DrawingNotFound(_("The drawing could not be found."))
    return name


def _body(document) -> DrawingBody:
    scene = document.content
    if not isinstance(scene, str):
        scene = json.dumps(scene, ensure_ascii=False, separators=(",", ":"), allow_nan=False)
    return {
        "name": document.name,
        "node": document.node,
        "content": scene,
        "modified": str(document.modified),
    }
