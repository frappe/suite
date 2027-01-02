"""The §11.3 node shape as types.

They stand apart from `shapes` so that Drive's package root exports `NodeShape`
without loading the node workflows `shapes` imports.
"""

from typing import NotRequired, TypedDict

from suite.drive._core.node_details import AccessShape, AudienceShape, BreadcrumbShape, PreviewShape
from suite.drive._core.people import Person


class NodeShape(TypedDict):
    name: str
    title: str
    kind: str
    parent_node: str | None
    root: str
    state: str
    trash_root: str | None
    trashed_at: str | None
    size: int
    mime: str | None
    url: str | None
    content_doctype: str | None
    content_docname: str | None
    is_template: int
    owner: Person
    creation: str | None
    modified: str | None
    content_modified: str | None
    access: NotRequired[AccessShape]
    audience: NotRequired[AudienceShape]
    breadcrumbs: NotRequired[list[BreadcrumbShape]]
    contents_size: NotRequired[int]
    preview: NotRequired[PreviewShape | None]
    opened_at: NotRequired[str | None]
    favourite: NotRequired[bool]
