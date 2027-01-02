"""The details a workflow adds to a node, in the shape §11.3 publishes them.

They stand apart from the workflows that build them, so that the node shape can
name them without loading those workflows.
"""

from typing import Literal, TypedDict

AudienceKind = Literal["public", "organization", "link", "people"]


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
