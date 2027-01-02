"""Export product HTTP tables as frontend transport contracts."""

from __future__ import annotations

import inspect
import json
import re
import types
from importlib import import_module
from pathlib import Path
from typing import Union, get_args, get_origin, get_type_hints

import frappe
from pydantic import TypeAdapter

from suite.composition.http import HttpOwner, compile_template
from suite.composition.registrations import HTTP_OWNERS

REPO = Path(__file__).resolve().parents[2]
LINE_WIDTH = 100
ANNOTATIONS = {"title", "description", "default"}


def write_all() -> dict[str, str]:
    """Write one committed contract input per registered owner."""

    written: dict[str, str] = {}
    for registration in _owners():
        path = _contract_path(registration.owner)
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(_dump(export(registration)) + "\n")
        written[registration.owner] = str(path)
    return written


def export(registration: HttpOwner) -> dict:
    """Describe an owner's operations, leaving out a fact that is empty or can be read off the path."""
    operations = []
    definitions: dict[str, dict] = {}
    public_names: set[str] = set()
    operation_ids: set[str] = set()
    handlers = import_module(registration.target)
    for route in (*registration.routes, *registration.contract_routes):
        handler = inspect.unwrap(getattr(handlers, route.handler))
        output = route.output or get_type_hints(handler).get("return")
        bodies = _union_members(route.body)
        for body in bodies or (None,):
            if route.kind not in ("query", "mutation"):
                raise ValueError(f"{registration.owner}.{route.handler}: missing operation kind")
            public_name = (
                route.public_name.get(body.__name__)
                if isinstance(route.public_name, dict) and body
                else route.public_name
            )
            if not isinstance(public_name, str) or not re.fullmatch(
                r"[A-Za-z]\w*(\.[A-Za-z]\w*)+", public_name
            ):
                raise ValueError(f"{registration.owner}.{route.handler}: missing public name")
            if any(
                public_name == name
                or public_name.startswith(name + ".")
                or name.startswith(public_name + ".")
                for name in public_names
            ):
                raise ValueError(f"Duplicate or overlapping public name: {registration.owner}.{public_name}")
            public_names.add(public_name)
            operation_id = route.id or route.handler
            if len(bodies) > 1 and body is not None:
                operation_id += "." + _snake_case(body.__name__)
            if operation_id in operation_ids:
                raise ValueError(f"Duplicate operation ID: {registration.owner}.{operation_id}")
            operation_ids.add(operation_id)
            answers_bytes = route.response_bytes or (route.stream and route.method == "GET")
            query_schema, body_schema, output_schema = (
                _input_schema(route.query, definitions),
                _input_schema(body, definitions),
                None if answers_bytes else _schema(output, definitions),
            )
            _check_page(route, query_schema, body_schema, output_schema)
            compile_template(route.path)
            operation = {
                "id": operation_id,
                "kind": route.kind,
                "publicName": public_name,
                "method": route.method,
                "path": route.path,
                "page": route.page,
                "entity": route.entity,
                "envelope": "message" if route.envelope == "message" else None,
                "stream": route.stream,
                "bytes": answers_bytes,
                "query": query_schema,
                "body": body_schema,
                "output": output_schema,
                "errors": [error.__name__ for error in route.errors],
            }
            operations.append({key: value for key, value in operation.items() if value})
    return {
        "owner": registration.owner,
        "prefix": registration.prefix,
        "$defs": definitions,
        "operations": operations,
    }


def _owners() -> list[HttpOwner]:
    owners: list[HttpOwner] = []
    seen: set[str] = set()
    for target in HTTP_OWNERS.values():
        registration = frappe.get_attr(target)
        if registration.owner not in seen:
            seen.add(registration.owner)
            owners.append(registration)
    return owners


def _contract_path(owner: str) -> Path:
    if owner == "suite":
        return REPO / "frontend/src/platform/transport/contract.json"
    return REPO / f"frontend/src/apps/{owner}/client/contract.json"


def _union_members(annotation) -> tuple:
    if annotation is None:
        return ()
    if get_origin(annotation) in (types.UnionType, Union):
        return tuple(member for member in get_args(annotation) if member is not type(None))
    return (annotation,)


def _schema(annotation, definitions: dict[str, dict]) -> dict | None:
    """Export a type, moving the types it names into the owner's shared `definitions`."""
    if annotation is None:
        return None
    try:
        schema = _without_annotations(TypeAdapter(annotation).json_schema())
    except Exception as error:
        raise ValueError(f"Cannot export schema for {annotation}") from error
    for name, definition in schema.pop("$defs", {}).items():
        if definitions.setdefault(name, definition) != definition:
            raise ValueError(f"Two different types are named {name}; rename one")
    return schema


def _input_schema(annotation, definitions: dict[str, dict]) -> dict | None:
    """Export a query or body, whose fields the client joins with the path's into one flat input."""
    schema = _schema(annotation, definitions)
    if schema and (schema.get("type") != "object" or schema.get("additionalProperties")):
        raise ValueError(f"A query or body must list its fields: {annotation}")
    return schema


def _without_annotations(schema):
    if isinstance(schema, list):
        return [_without_annotations(item) for item in schema]
    if not isinstance(schema, dict):
        return schema
    return {
        key: {name: _without_annotations(item) for name, item in value.items()}
        if key in ("properties", "$defs")
        else _without_annotations(value)
        for key, value in schema.items()
        if key not in ANNOTATIONS
    }


def _dump(value, indent: str = "") -> str:
    """Write JSON with each object or list on one line where it fits."""
    line = json.dumps(value)
    if not isinstance(value, dict | list) or len(indent) + len(line) <= LINE_WIDTH:
        return line
    inner = indent + "  "
    if isinstance(value, dict):
        rows = [f"{json.dumps(key)}: {_dump(item, inner)}" for key, item in value.items()]
        opening, closing = "{", "}"
    else:
        rows = [_dump(item, inner) for item in value]
        opening, closing = "[", "]"
    return f"{opening}\n{inner}" + f",\n{inner}".join(rows) + f"\n{indent}{closing}"


def _check_page(route, query: dict | None, body: dict | None, output: dict | None) -> None:
    page = route.page
    if page is None:
        return
    fields = {**(query or {}).get("properties", {}), **(body or {}).get("properties", {})}
    result = (output or {}).get("properties", {})
    cursor = (
        set(page) == {"cursor", "rows", "next"}
        and fields.get(page.get("cursor"), {}).get("type") == "string"
        and page.get("next") in result
    )
    offset = (
        set(page) == {"offset", "rows", "total"}
        and fields.get(page.get("offset"), {}).get("type") == "integer"
        and result.get(page.get("total"), {}).get("type") == "integer"
    )
    more = (
        set(page) == {"offset", "rows", "more"}
        and fields.get(page.get("offset"), {}).get("type") == "integer"
        and result.get(page.get("more"), {}).get("type") == "boolean"
    )
    valid = (
        route.kind == "query"
        and all(isinstance(name, str) and name for name in page.values())
        and result.get(page.get("rows"), {}).get("type") == "array"
        and (cursor or offset or more)
    )
    if not valid:
        raise ValueError(f"{route.handler}: invalid page metadata")


def _snake_case(name: str) -> str:
    return re.sub(r"(?<!^)(?=[A-Z])", "_", name).lower()
