"""The §11.3 node shape as types.

They stand apart from `shapes` so that Drive's package root exports `NodeShape`
without loading the node workflows `shapes` imports.
"""

from typing import NotRequired, TypedDict

from suite.drive._core.audience import AudienceKind
from suite.drive._core.people import Person


class AccessShape(TypedDict, total=False):
    role: int
    via_link: str | None
    own_role: int
    source_node: str | None
    source_principal: str | None
    can_manage: bool


class AudienceShape(TypedDict):
    """How widely a node is shared. It names nobody, so any reader may see it."""

    kind: AudienceKind
    people: int


class BreadcrumbShape(TypedDict):
    name: str
    title: str
    kind: str
    role: int


class PreviewShape(TypedDict):
    url: str
    expires: int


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
