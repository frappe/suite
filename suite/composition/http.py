"""Translate Suite resource URLs onto Frappe's v2 method API."""

from __future__ import annotations

import re
from collections.abc import Callable
from dataclasses import dataclass
from functools import cache, lru_cache, wraps
from pathlib import Path
from typing import Any, Literal, NoReturn

import frappe
from frappe.utils import get_url
from werkzeug.wrappers import Response

PREFIX = "/api/suite/"
V2_PREFIX = "/api/v2/method/"
ORIGINAL_PATH = "suite.original_path"
SKILLS = Path(__file__).parents[2] / "skills"
GUIDE_SITE = "https://suite.example.com"

_FIELD = re.compile(r"\{([A-Za-z_][A-Za-z0-9_]*)(?::(path))?\}")


RouteKind = Literal["query", "mutation"]


class BadRequest(frappe.ValidationError):
    http_status_code = 400


def refusals_as_bad_request[F: Callable[..., Any]](handler: F) -> F:
    """Answer a business rule's plain ValidationError (Frappe's 417) as a 400 with its message.

    Shared rules raise ValidationError wherever they run; a route answers with the statuses its
    contract declares, so it names BadRequest and lets this translate. A refusal of any status is
    answered without a traceback, as ``refuse`` answers one.
    """

    @wraps(handler)
    def wrapper(*args: Any, **kwargs: Any) -> Any:
        try:
            return handler(*args, **kwargs)
        except frappe.ValidationError as error:
            frappe.local.flags.disable_traceback = True
            if getattr(error, "http_status_code", None) != frappe.ValidationError.http_status_code:
                raise
            refusal = BadRequest(*error.args)
            stamp_field = "__frappe_exc_id"
            if stamp := getattr(error, stamp_field, None):
                setattr(refusal, stamp_field, stamp)
            raise refusal from error

    return wrapper  # type: ignore[return-value]


def refuse(kind: type[Exception], message: str, **fields: object) -> NoReturn:
    """Throw `kind` so the v2 envelope carries its message, and each of `fields` that has a value."""
    frappe.local.flags.disable_traceback = True
    extra = {name: value for name, value in fields.items() if value is not None}
    try:
        frappe.throw(message, kind)
    except kind as thrown:
        refusal = thrown

    stamp = getattr(refusal, "__frappe_exc_id", object())
    stamped = [entry for entry in frappe.local.message_log if entry.get("__frappe_exc_id") == stamp]
    for entry in stamped:
        entry.update(extra)

    raise refusal


def skill_guide(skill: str) -> Response:
    """Answer a skill's agent guide with this site's address in its calls."""
    guide = (SKILLS / skill / "agent-guide.md").read_text(encoding="utf-8")
    return Response(guide.replace(GUIDE_SITE, get_url()), mimetype="text/markdown")


@dataclass(frozen=True)
class Route:
    """One row of an owner's table: the address, the handler, and what travels.

    `body`, `query` and `output` are the TypedDicts the contract exports.
    `stream` marks a row whose bytes are not JSON: a PUT that receives raw
    bytes, or a GET that sends them. A stream row declares no `body`, and a
    GET stream row no `output`; its query and errors are declared as usual.
    """

    method: str
    path: str
    handler: str
    body: Any = None
    errors: tuple[type[Exception], ...] = ()
    allow_guest: bool = False
    query: Any = None
    output: Any = None
    entity: dict[str, str] | None = None
    stream: bool = False
    response_bytes: bool = False
    kind: RouteKind | None = None
    public_name: str | dict[str, str] | None = None
    page: dict[str, str] | None = None
    id: str | None = None
    envelope: Literal["data", "message"] = "data"


@dataclass(frozen=True)
class HttpOwner:
    """One product-owned route table and its Frappe handler module."""

    owner: str
    prefix: str
    target: str
    routes: tuple[Route, ...]
    unknown: str = "unknown"
    strip_owner: bool = True
    contract_routes: tuple[Route, ...] = ()


@dataclass(frozen=True)
class _Matcher:
    pattern: re.Pattern[str]
    names: tuple[str, ...]


@cache
def compile_template(template: str) -> _Matcher:
    """Compile a route template without letting literals become regex."""

    pieces: list[str] = []
    names: list[str] = []
    position = 0
    for field in _FIELD.finditer(template):
        pieces.append(re.escape(template[position : field.start()]))
        name, converter = field.groups()
        if name in names:
            raise ValueError(f"Duplicate route parameter {name}")
        names.append(name)
        pieces.append("(.+)" if converter == "path" else "([^/]+)")
        position = field.end()
    pieces.append(re.escape(template[position:]))
    if "{" in template or "}" in template:
        consumed = _FIELD.sub("", template)
        if "{" in consumed or "}" in consumed:
            raise ValueError(f"Invalid route template {template}")
    return _Matcher(re.compile("^" + "".join(pieces) + "$"), tuple(names))


def match_route(route: Route, path: str) -> dict[str, str] | None:
    """Return path parameters when one method-independent path matches."""

    matcher = compile_template(route.path)
    match = matcher.pattern.match(path)
    if match is None:
        return None
    return dict(zip(matcher.names, match.groups(), strict=True))


def handle_before_request() -> None:
    """Select an owner and translate its resource path."""

    request = getattr(frappe.local, "request", None)
    if request is None or not request.path.startswith(PREFIX) or request.method == "OPTIONS":
        return

    relative = request.path[len(PREFIX) :]
    first = relative.split("/", 1)[0]

    from suite.composition.registrations import HTTP_OWNERS

    target = HTTP_OWNERS.get(first)
    if target is None:
        return
    registration = frappe.get_attr(target)
    dispatch(registration, request=request)


def dispatch(registration: HttpOwner, *, request=None) -> None:
    """Translate a request through one already-selected owner table."""

    request = request or getattr(frappe.local, "request", None)
    if request is None or request.method == "OPTIONS":
        return
    if not request.path.startswith(registration.prefix):
        return

    relative = request.path[len(registration.prefix) :].rstrip("/")
    if registration.strip_owner:
        owner, separator, relative = relative.partition("/")
        if owner != registration.owner or not separator:
            return

    for route in registration.routes:
        if route.method != request.method:
            continue
        parameters = match_route(route, relative)
        if parameters is None:
            continue
        frappe.local.form_dict.update(parameters)
        _rewrite(request, registration.target + "." + route.handler)
        return

    _rewrite(request, registration.target + "." + registration.unknown)


def _rewrite(request, target: str) -> None:
    """Rewrite both path representations used by Frappe's API router."""

    frappe.local.form_dict.pop("cmd", None)
    v2_target = V2_PREFIX + target
    request.environ.setdefault(ORIGINAL_PATH, request.path)
    request.environ["PATH_INFO"] = v2_target
    request.path = v2_target
    for cached in ("full_path", "url", "base_url"):
        request.__dict__.pop(cached, None)


def original_path() -> str | None:
    """Return the client path after translation."""

    request = getattr(frappe.local, "request", None)
    return request.environ.get(ORIGINAL_PATH) if request is not None else None
