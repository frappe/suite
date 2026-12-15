"""Authenticated reads of a drawing's old scene, for one that has not converted yet."""

from typing import NotRequired, TypedDict

import frappe

from suite.content.conversions import ConversionStatus


class DrawingBody(TypedDict):
    name: str
    node: str
    content: str
    modified: str
    conversion: NotRequired[ConversionStatus]


class DrawingNotFound(frappe.ValidationError):
    http_status_code = 404


def get_drawing(node: str) -> DrawingBody:
    from suite.draw.documents import read

    return read(node)
