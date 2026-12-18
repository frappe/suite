"""Wire contracts for Sheets bodies and editor assistance, and the routes an agent writes cells with."""

import functools
from collections.abc import Callable
from typing import Literal, NotRequired, TypedDict

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit
from werkzeug.wrappers import Response

from suite import drive
from suite.composition.http import Route, refuse, skill_guide
from suite.sheets.api import ai_assist, get_ai_settings, get_conversion, get_sheet, save_ai_settings
from suite.sheets.content import agent
from suite.sheets.http.sync_routes import (
    SYNC_ROUTES,
    sync_changes_get,
    sync_changes_post,
    sync_copied_version_post,
    sync_copy_get,
    sync_get,
    sync_import_notes_get,
    sync_preview_get,
    sync_session_post,
    sync_version_post,
)
from suite.sheets.link_preview import get_link_preview


class SheetInput(TypedDict):
    name: str
    compressed: NotRequired[Literal[0, 1]]


class SheetBody(TypedDict):
    name: str
    title: str
    can_write: bool
    sheets_data: str | None
    owner: str
    node: str


class SheetConversion(TypedDict):
    state: Literal["converted", "pending", "refused"]
    outcome: NotRequired[str]
    reason: NotRequired[str]


class AISettings(TypedDict):
    enabled: bool
    model: str
    keyIsSet: bool


class SaveAISettings(TypedDict, total=False):
    api_key: str
    enabled: Literal[0, 1]
    model: str


class SheetDocument(TypedDict):
    name: str


class AssistInput(TypedDict):
    name: str
    prompt: str
    selection: str
    cells: NotRequired[str]
    date_order: NotRequired[Literal["dmy", "mdy"]]


class AssistResult(TypedDict):
    actions: list[dict[str, object]]
    model: str
    source: str


class LinkInput(TypedDict):
    url: str


class LinkPreview(TypedDict):
    title: str
    description: str
    favicon: str
    host: str


class LinkFailure(TypedDict):
    error: Literal[True]


Value = str | int | float | bool | None


class SheetCells(TypedDict):
    name: str
    rows: NotRequired[list[list[Value]]]


class AddSheet(SheetCells):
    key: NotRequired[str]


class CreateSpreadsheet(TypedDict):
    parent: str
    title: str
    sheets: list[SheetCells]
    key: NotRequired[str]


class WriteCells(TypedDict):
    sheet: str
    start: str
    rows: list[list[Value]]
    base_rev: NotRequired[int]
    key: NotRequired[str]


class AppendRows(TypedDict):
    sheet: str
    rows: list[list[Value]]
    key: NotRequired[str]


class RowHeights(TypedDict):
    sheet: str
    start: int
    heights: list[float | None]
    base_rev: NotRequired[int]
    key: NotRequired[str]


class ApplySteps(TypedDict):
    steps: list[dict[str, object]]
    base_rev: NotRequired[int]
    key: NotRequired[str]


class WrittenSpreadsheet(drive.NodeShape):
    """The spreadsheet's node as Drive answers it, and the revision the write made."""

    rev: int


class LineSizes(TypedDict):
    rows: dict[str, dict[str, float | bool]]
    cols: dict[str, dict[str, float | bool]]


class SheetObject(TypedDict):
    id: str
    type: str
    range: NotRequired[str]
    value: dict[str, object]


class TypedSheet(TypedDict):
    name: str
    rows: list[list[str]]
    start: NotRequired[str]
    formats: NotRequired[dict[str, dict[str, object]]]
    sizes: NotRequired[LineSizes]
    merges: NotRequired[list[str]]
    objects: NotRequired[list[SheetObject]]


class SpreadsheetCells(TypedDict):
    sheets: list[TypedSheet]
    rev: NotRequired[int]


class ReadQuery(TypedDict):
    range: NotRequired[str]
    include: NotRequired[str]


class Frozen(TypedDict):
    rows: int
    cols: int


class PlacedObject(TypedDict):
    id: str
    type: str
    range: NotRequired[str]


class SheetOutline(TypedDict):
    name: str
    used: str | None
    frozen: Frozen
    merges: list[str]
    protected: list[str]
    locked: bool
    objects: list[PlacedObject]


class SpreadsheetOutline(TypedDict):
    sheets: list[SheetOutline]
    rev: int


class SaveXlsx(TypedDict):
    parent: NotRequired[str]


WRITE_REFUSALS = (agent.SheetsRefused, agent.WriteRefused, agent.WriteBusy)

Given = str | int | float | bool | list | dict | None
WRITES_A_MINUTE = 30
write_limit = rate_limit(limit=WRITES_A_MINUTE, seconds=60, ip_based=False, user_based=True)
BODY_MAX = 1024 * 1024
READS_A_MINUTE = 60
read_limit = rate_limit(limit=READS_A_MINUTE, seconds=60, ip_based=False, user_based=True)
VALUES_A_MINUTE = 10
API_VERSION = 3
values_limit = rate_limit(limit=VALUES_A_MINUTE, seconds=60, ip_based=False, user_based=True)
XLSX_MIME = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def refusing(handler: Callable) -> Callable:
    """Throw a workflow's refusal again, as the answer carries the message of a thrown error only."""

    @functools.wraps(handler)
    def answered(*args: object, **kwargs: object) -> object:
        try:
            return handler(*args, **kwargs)
        except WRITE_REFUSALS as refusal:
            refuse(type(refusal), str(refusal), retry_ms=getattr(refusal, "retry_ms", None))
        except frappe.ValidationError as refusal:
            drive.throw_again(refusal)

    return answered


def bounded(handler: Callable) -> Callable:
    """Refuse a write whose body is over `BODY_MAX`, before its cells are checked or the converter is asked."""

    @functools.wraps(handler)
    def checked(*args: object, **kwargs: object) -> object:
        if frappe.request and len(frappe.request.get_data()) > BODY_MAX:
            raise agent.SheetsRefused(_("A write's body is over 1 MB. Send it in smaller writes."))

        return handler(*args, **kwargs)

    return checked


def text(value: Given, name: str) -> str:
    """Answer the body field `name` when it is a string, and refuse it by name when it is not."""
    if not isinstance(value, str):
        raise frappe.ValidationError(_("{0} must be a string").format(name))

    return value


@frappe.whitelist(methods=["POST"])
@write_limit
@refusing
@bounded
def spreadsheet_create(
    parent: Given = None, title: Given = None, sheets: Given = None, key: Given = None
) -> WrittenSpreadsheet:
    """Create a spreadsheet holding sheets of typed cells, as an agent does."""
    node, rev = agent.create(text(parent, "parent"), text(title, "title"), sheets, key)
    return {**drive.get_node(node), "rev": rev}


@frappe.whitelist(methods=["POST"])
@write_limit
@refusing
@bounded
def spreadsheet_cells_write(
    node: str,
    sheet: Given = None,
    start: Given = None,
    rows: Given = None,
    base_rev: Given = None,
    key: Given = None,
) -> WrittenSpreadsheet:
    """Type a block of cells into a sheet from one cell, leaving the cells around it."""
    rev = agent.write_cells(node, text(sheet, "sheet"), start, rows, base_rev, key)
    return {**drive.get_node(node), "rev": rev}


@frappe.whitelist(methods=["POST"])
@write_limit
@refusing
@bounded
def spreadsheet_rows_append(
    node: str, sheet: Given = None, rows: Given = None, key: Given = None
) -> WrittenSpreadsheet:
    """Type rows into a sheet below its last used row."""
    rev = agent.append_rows(node, text(sheet, "sheet"), rows, key)
    return {**drive.get_node(node), "rev": rev}


@frappe.whitelist(methods=["POST"])
@write_limit
@refusing
@bounded
def spreadsheet_sheet_add(
    node: str, name: Given = None, rows: Given = None, key: Given = None
) -> WrittenSpreadsheet:
    """Add a sheet after the others, empty or holding rows from A1."""
    rev = agent.add_sheet(node, name, rows, key)
    return {**drive.get_node(node), "rev": rev}


@frappe.whitelist(methods=["POST"])
@write_limit
@refusing
@bounded
def spreadsheet_row_heights_set(
    node: str,
    sheet: Given = None,
    start: Given = None,
    heights: Given = None,
    base_rev: Given = None,
    key: Given = None,
) -> WrittenSpreadsheet:
    """Size a sheet's rows from one row, each to its height in pixels, as a tab's drag does."""
    rev = agent.set_row_heights(node, text(sheet, "sheet"), start, heights, base_rev, key)
    return {**drive.get_node(node), "rev": rev}


@frappe.whitelist(methods=["POST"])
@write_limit
@refusing
@bounded
def spreadsheet_steps_apply(
    node: str, steps: Given = None, base_rev: Given = None, key: Given = None
) -> WrittenSpreadsheet:
    """Apply a list of steps to a spreadsheet as one change: every step, or none of them."""
    rev = agent.apply_steps(node, steps, base_rev, key)
    return {**drive.get_node(node), "rev": rev}


@frappe.whitelist(methods=["GET"])
@read_limit
@refusing
def spreadsheet_read(node: str, range: Given = None, include: Given = None) -> SpreadsheetCells:
    """Answer a spreadsheet's sheets as the cells typed in them, in the form a write takes."""
    return agent.read(node, range, include)


@frappe.whitelist(methods=["GET"])
@values_limit
@refusing
def spreadsheet_values(node: str, range: Given = None, include: Given = None) -> SpreadsheetCells:
    """Answer a spreadsheet's sheets as a tab shows them, a formula as its result."""
    return agent.values(node, range, include)


@frappe.whitelist(methods=["GET"])
@read_limit
@refusing
def spreadsheet_describe(node: str) -> SpreadsheetOutline:
    """Answer how a spreadsheet's sheets are laid out, without their cells."""
    return agent.describe(node)


@frappe.whitelist(methods=["GET"])
@values_limit
@refusing
def spreadsheet_xlsx(node: str) -> Response:
    """Answer a spreadsheet as an .xlsx file, as the browser's Download makes it."""
    name, data = agent.xlsx(node)
    response = Response(data, status=200, mimetype=XLSX_MIME)
    response.headers.set("Content-Disposition", "attachment", **drive.download_disposition(name))
    return response


@frappe.whitelist(methods=["POST"])
@values_limit
@refusing
def spreadsheet_xlsx_save(node: str, parent: Given = None) -> drive.NodeShape:
    """Keep a spreadsheet's .xlsx file in Drive, for a caller such as MCP that can't take a file, and answer it."""
    folder = None if parent is None else text(parent, "parent")
    return drive.get_node(agent.save_xlsx(node, folder))


@frappe.whitelist(allow_guest=True, methods=["GET"], rate_limit=None)
def agent_guide() -> Response:
    """Answer the agent guide with this site's address in its calls, and the API version it is for. It holds no data,
    so a guest reads it."""
    guide = skill_guide("suite-sheets")
    guide.headers["X-Sheets-Api-Version"] = str(API_VERSION)
    return guide


@frappe.whitelist(
    allow_guest=True, methods=["GET", "HEAD", "POST", "PUT", "PATCH", "DELETE"], rate_limit=None
)
def unknown() -> None:
    """Answer an address no route names as not found."""
    raise frappe.DoesNotExistError(_("That Sheets address does not exist"))


DRIVE_ERRORS = (
    drive.DriveError,
    frappe.RateLimitExceededError,
    drive.DriveNotFound,
    drive.DriveForbidden,
    drive.DriveLocked,
    drive.DriveLinkExpired,
)
SHEETS_ERRORS = (*DRIVE_ERRORS, *WRITE_REFUSALS)
DOWNLOAD_ERRORS = (*DRIVE_ERRORS, agent.SheetsRefused, agent.WriteBusy)

ROUTES = (
    Route(
        "POST",
        "spreadsheets",
        "spreadsheet_create",
        body=CreateSpreadsheet,
        output=WrittenSpreadsheet,
        errors=(*SHEETS_ERRORS, drive.DriveConflict),
        kind="mutation",
        public_name="spreadsheets.create",
    ),
    Route(
        "POST",
        "spreadsheets/{node}/cells",
        "spreadsheet_cells_write",
        body=WriteCells,
        output=WrittenSpreadsheet,
        errors=SHEETS_ERRORS,
        kind="mutation",
        public_name="spreadsheets.writeCells",
    ),
    Route(
        "POST",
        "spreadsheets/{node}/rows",
        "spreadsheet_rows_append",
        body=AppendRows,
        output=WrittenSpreadsheet,
        errors=SHEETS_ERRORS,
        kind="mutation",
        public_name="spreadsheets.appendRows",
    ),
    Route(
        "POST",
        "spreadsheets/{node}/sheets",
        "spreadsheet_sheet_add",
        body=AddSheet,
        output=WrittenSpreadsheet,
        errors=SHEETS_ERRORS,
        kind="mutation",
        public_name="spreadsheets.addSheet",
    ),
    Route(
        "POST",
        "spreadsheets/{node}/row-heights",
        "spreadsheet_row_heights_set",
        body=RowHeights,
        output=WrittenSpreadsheet,
        errors=SHEETS_ERRORS,
        kind="mutation",
        public_name="spreadsheets.setRowHeights",
    ),
    Route(
        "POST",
        "spreadsheets/{node}/steps",
        "spreadsheet_steps_apply",
        body=ApplySteps,
        output=WrittenSpreadsheet,
        errors=SHEETS_ERRORS,
        kind="mutation",
        public_name="spreadsheets.applySteps",
    ),
    Route(
        "GET",
        "spreadsheets/{node}",
        "spreadsheet_read",
        query=ReadQuery,
        output=SpreadsheetCells,
        errors=SHEETS_ERRORS,
        kind="query",
        public_name="spreadsheets.read",
    ),
    Route(
        "GET",
        "spreadsheets/{node}/values",
        "spreadsheet_values",
        query=ReadQuery,
        output=SpreadsheetCells,
        errors=SHEETS_ERRORS,
        kind="query",
        public_name="spreadsheets.readValues",
    ),
    Route(
        "GET",
        "spreadsheets/{node}/describe",
        "spreadsheet_describe",
        output=SpreadsheetOutline,
        errors=SHEETS_ERRORS,
        kind="query",
        public_name="spreadsheets.describe",
    ),
    Route(
        "GET",
        "spreadsheets/{node}/xlsx",
        "spreadsheet_xlsx",
        stream=True,
        errors=DOWNLOAD_ERRORS,
        kind="query",
        public_name="spreadsheets.downloadXlsx",
    ),
    Route(
        "POST",
        "spreadsheets/{node}/xlsx",
        "spreadsheet_xlsx_save",
        body=SaveXlsx,
        output=drive.NodeShape,
        errors=(*DOWNLOAD_ERRORS, drive.DriveConflict),
        kind="mutation",
        public_name="spreadsheets.saveXlsx",
    ),
    Route(
        "GET",
        "agent-guide",
        "agent_guide",
        stream=True,
        kind="query",
        public_name="agentGuide.read",
        allow_guest=True,
    ),
    *SYNC_ROUTES,
)

CONTRACT_ROUTES = (
    Route(
        "GET",
        "/api/method/suite.sheets.api.get_sheet",
        "get_sheet",
        query=SheetInput,
        output=SheetBody,
        kind="query",
        public_name="documents.get",
        allow_guest=True,
        envelope="message",
    ),
    Route(
        "GET",
        "/api/method/suite.sheets.api.get_conversion",
        "get_conversion",
        query=SheetDocument,
        output=SheetConversion,
        kind="query",
        public_name="documents.conversion",
        allow_guest=True,
        envelope="message",
    ),
    Route(
        "GET",
        "/api/method/suite.sheets.api.get_ai_settings",
        "get_ai_settings",
        output=AISettings,
        kind="query",
        public_name="assistant.settings",
        allow_guest=False,
        envelope="message",
    ),
    Route(
        "POST",
        "/api/method/suite.sheets.api.save_ai_settings",
        "save_ai_settings",
        body=SaveAISettings,
        output=AISettings,
        kind="mutation",
        public_name="assistant.updateSettings",
        allow_guest=False,
        envelope="message",
    ),
    Route(
        "POST",
        "/api/method/suite.sheets.api.ai_assist",
        "ai_assist",
        body=AssistInput,
        output=AssistResult,
        kind="query",
        public_name="assistant.ask",
        allow_guest=False,
        envelope="message",
    ),
    Route(
        "GET",
        "/api/method/suite.sheets.link_preview.get_link_preview",
        "get_link_preview",
        query=LinkInput,
        output=LinkPreview | LinkFailure,
        kind="query",
        public_name="links.preview",
        envelope="message",
    ),
)
