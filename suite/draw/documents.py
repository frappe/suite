"""Read a drawing's old scene under its current Drive grant, with how its conversion stands."""

import json

import frappe
from frappe import _

from suite import content, drive
from suite.content.conversions import conversion_status
from suite.draw import DrawingBody, DrawingNotFound
from suite.draw.content import APP


def read(node: str) -> DrawingBody:
    document = frappe.get_doc("Drawing", _drawing_name(node))
    document.drive_check(drive.READ)
    body = _body(document)
    if not content.find(APP, node):
        body["conversion"] = conversion_status(APP, node)
    return body


def _drawing_name(node: str) -> str:
    if frappe.session.user == "Guest":
        raise frappe.PermissionError(_("Sign in to open drawings."))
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
