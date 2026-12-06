"""The record of the tenant API methods the mail app calls, as Mailroom and Suite Cloud define them.

``tenant_apis.json`` lists, for each service, every method that the mail app's code names and the
fake answers, with the verb the method answers and the parameters it takes. ``record`` writes it
from the code and the API reference of the two apps checked out beside Suite, so a method enters
the record only by existing there:

    bench execute suite.mail.tests.tenant_apis.record
"""

import ast
import json
import re
from fnmatch import filter as filter_names
from pathlib import Path

from suite.mail.tests.fake_suite_cloud import RECORD, FakeSuiteCloud, get_handler_name

SUITE = Path(__file__).resolve().parents[2]
APPS = SUITE.parents[1]
NAMESPACES = {"mailroom": ("tenant", "mail"), "suite_cloud": ("tenant", "email")}
METHOD_NAME = re.compile(r"mail\.[\w*]+\.[\w*]+|tenant\.[\w*]+|email\.[\w*]+")


class TenantApiGapError(Exception):
    """The mail app calls a method that the service does not define or does not document."""


def find_named_methods() -> set[str]:
    """Every tenant API method that Suite's code names, tests aside.

    A name built in an f-string has ``*`` for each part that is filled in when the code runs.
    """

    names = set()
    for path in SUITE.rglob("*.py"):
        folders = path.relative_to(SUITE).parts[:-1]
        if path.name.startswith("test_") or "tests" in folders or "test" in folders:
            continue
        for node in ast.walk(ast.parse(path.read_text())):
            name = None
            if isinstance(node, ast.JoinedStr):
                name = "".join(part.value if isinstance(part, ast.Constant) else "*" for part in node.values)
            elif isinstance(node, ast.Constant) and isinstance(node.value, str):
                name = node.value
            if name and METHOD_NAME.fullmatch(name):
                names.add(name)
    return names


def read_service(service: str) -> dict[str, dict] | None:
    """Every method of the service's tenant API as its code defines it, or ``None`` when the
    service is not checked out beside Suite."""

    api = APPS / service / service / "api"
    if not api.is_dir():
        return None
    methods = {}
    for namespace in NAMESPACES[service]:
        for path in (api / namespace).rglob("*.py"):
            module = ".".join(path.relative_to(api).with_suffix("").parts).removesuffix(".__init__")
            for node in ast.parse(path.read_text()).body:
                if isinstance(node, ast.FunctionDef) and (verb := get_verb(node)):
                    methods[f"{module}.{node.name}"] = {"verb": verb, **get_parameters(node)}
    return methods


def get_verb(function: ast.FunctionDef) -> str | None:
    """The one verb that a whitelisted function answers, or ``None`` for any other function."""

    for decorator in function.decorator_list:
        if isinstance(decorator, ast.Call) and ast.unparse(decorator.func) == "frappe.whitelist":
            (verb,) = next(ast.literal_eval(k.value) for k in decorator.keywords if k.arg == "methods")
            return verb
    return None


def get_parameters(function: ast.FunctionDef) -> dict[str, list[str]]:
    arguments = function.args
    positional = [argument.arg for argument in arguments.args]
    keyword_only = dict(zip(arguments.kwonlyargs, arguments.kw_defaults, strict=True))
    required = positional[: len(positional) - len(arguments.defaults)]
    required += [argument.arg for argument, default in keyword_only.items() if default is None]
    return {"parameters": positional + [argument.arg for argument in keyword_only], "required": required}


def build(service: str) -> dict[str, dict] | None:
    """What the record holds for the service: each named method that the fake answers for it, as
    the service defines it. ``None`` when the service is not checked out beside Suite.

    The fake decides whose a ``tenant`` method is, since both services have that namespace. A
    ``*`` in a name stands for whatever the service has there.
    """

    defined = read_service(service)
    if defined is None:
        return None
    reference = "\n".join(page.read_text() for page in (APPS / service / "docs" / "api").glob("*.md"))
    called = {}
    for name in find_named_methods():
        for method in filter_names(defined, name) if "*" in name else [name]:
            is_served = method.split(".")[0] in NAMESPACES[service]
            if not (is_served and hasattr(FakeSuiteCloud, get_handler_name(service, method))):
                continue
            if method not in defined:
                raise TenantApiGapError(f"Suite calls {method}, which {service} does not define.")
            if not re.search(rf"\b{re.escape(method)}\b", reference):
                raise TenantApiGapError(f"Suite calls {method}, which {service} does not document.")
            called[method] = defined[method]
    return called


def record() -> None:
    """Writes the record with one method to a line, so that a change to it reads as one line."""

    services = []
    for service in NAMESPACES:
        methods = build(service)
        if methods is None:
            raise FileNotFoundError(f"{service} is not checked out at {APPS / service}.")
        lines = (f"    {json.dumps(name)}: {json.dumps(methods[name])}" for name in sorted(methods))
        services.append(f"  {json.dumps(service)}: {{\n" + ",\n".join(lines) + "\n  }")
    RECORD.write_text("{\n" + ",\n".join(services) + "\n}\n")
