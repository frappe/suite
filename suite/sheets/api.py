from typing import Literal

import frappe
from frappe import _
from frappe.rate_limiter import rate_limit

from suite import drive
from suite.content import jobs, log
from suite.content.conversions import refused_attempt, status_of
from suite.sheets import content as sheets_content
from suite.sheets import drive as sheets_drive
from suite.sheets.doctype.sheet.storage import decode_sheets_data, encode_sheets_data
from suite.sheets.drive import DOCTYPE, NODE_FIELD, docname_for_node
from suite.sheets.sync import imports
from suite.sheets.sync.systems import system_of

MAX_TITLE_LEN = 280
read_limit = rate_limit(limit=300, seconds=60, ip_based=True, user_based=True)


@frappe.whitelist(allow_guest=True, methods=["GET"])
@read_limit
def get_sheet(name: str, compressed: int = 0) -> dict:
    """Answer the workbook of a sheet that is not on the new sync: the one it waits for, or its old body."""
    sheets_drive.require_sheet(name)
    doc = frappe.get_doc("Sheet", name)
    node = doc.get(NODE_FIELD)
    if system_of(node) == "new":
        raise drive.DriveConflict(_("This sheet has moved. Reload the page to open it."))

    waited = imports.waited_workbook(node) if imports.is_waiting(node) else None
    raw = doc.sheets_data if waited is None else encode_sheets_data(waited)
    return {
        "name": doc.name,
        "title": doc.node_title,
        "can_write": sheets_drive.may_write_sheet(name),
        "sheets_data": raw if frappe.utils.cint(compressed) else decode_sheets_data(raw),
        "owner": doc.owner,
        "node": doc.get(NODE_FIELD),
    }


@frappe.whitelist(allow_guest=True, methods=["GET"])
@read_limit
def get_conversion(name: str) -> dict:
    """Answer whether the sheet is converted, waits for its conversion, or was refused; the reason for System Managers.

    A page waiting on the sheet asks this every few seconds, so asking also requests the conversion again if its
    job failed.

    A refusal names its outcome, a fixed code such as `too_large` or `check` and never the sheet's data, so
    every reader can be told what kind of refusal it is.
    """
    sheets_drive.require_sheet(name)
    node = frappe.db.get_value(DOCTYPE, name, NODE_FIELD)
    if log.find(sheets_content.APP, node):
        return {"state": "converted"}

    held = refused_attempt(sheets_content.APP, node)
    if held is None:
        jobs.request_conversion(sheets_content.APP, node)

    status = status_of(sheets_content.APP, node, held)
    answer = {"state": status["state"]}
    if held is not None:
        answer["outcome"] = held.outcome
    if "reason" in status:
        answer["reason"] = status["reason"]

    return answer


@frappe.whitelist(methods=["POST"])
def create_sheet(title: str = "", parent: str = "") -> str:
    parent_node = parent or _home_folder()
    node = drive.create_document(parent_node, _clean_title(title), content_doctype=DOCTYPE)
    docname = docname_for_node(node)
    if not docname:
        frappe.throw(_("The new sheet could not be found"), frappe.ValidationError)
    return docname


def _home_folder() -> str:
    """The caller's own Drive root, provisioned on first use.

    A fresh user has no Personal root until something asks for one, and Guest
    and Administrator never get one.
    """
    user = frappe.session.user
    home = drive.personal_root_for(user) or drive.ensure_personal_root(user)
    if not home:
        frappe.throw(_("A Drive folder is required"), frappe.ValidationError)
    return home


AI_SETTINGS = "Sheets AI Settings"
DEFAULT_AI_MODEL = "claude-opus-4-8"


def _ai_key(doc) -> str:
    """Return the decrypted API key, or '' if none is stored.

    `get_password` raises when the field is empty unless `raise_exception` is
    off — coerce the absent case to '' so callers can treat it as a plain bool.
    """
    return doc.get_password("api_key", raise_exception=False) or ""


@frappe.whitelist()
def get_ai_settings() -> dict:
    doc = frappe.get_cached_doc(AI_SETTINGS)
    return {
        "enabled": bool(doc.enabled),
        "model": doc.model or DEFAULT_AI_MODEL,
        "keyIsSet": bool(_ai_key(doc)),
    }


@frappe.whitelist(methods=["POST"])
def save_ai_settings(api_key: str = "", enabled: int = 0, model: str = "") -> dict:
    if "System Manager" not in frappe.get_roles():
        frappe.throw("Not permitted to change AI settings", frappe.PermissionError)
    doc = frappe.get_doc(AI_SETTINGS)
    doc.enabled = 1 if int(enabled or 0) else 0
    if model:
        doc.model = model
    if api_key:
        doc.api_key = api_key
    doc.save(ignore_permissions=True)
    frappe.clear_document_cache(AI_SETTINGS, AI_SETTINGS)
    return get_ai_settings()


MAX_PROMPT_LEN = 2000
MAX_CONTEXT_CELLS = 2000
MAX_CONTEXT_VALUE_LEN = 500


@frappe.whitelist(methods=["POST"])
@rate_limit(limit=30, seconds=60, ip_based=False, user_based=True)
def ai_assist(
    name: str, prompt: str, selection: str, cells: str = "", date_order: Literal["dmy", "mdy"] = "mdy"
) -> dict:
    """Turn a plain-language request into a validated spreadsheet action plan.

    `selection` is a JSON string describing the active selection
    ({sheet, r0, c0, r1, c1, active}). `cells` is a JSON object of the
    selection's sheet as the editor shows it ({cellId: value}): the live room
    holds the sheet, and only the browser has formula results, so the server
    never reads `sheets_data` for it. `date_order` is the order the sheet
    shows dates in: "dmy" or "mdy". A compact context is assembled from it,
    and the model is asked for actions — which are validated here before
    returning. We do NOT mutate the sheet: the
    frontend applies the actions through the engine, as one undoable edit
    the live room saves.
    """
    frappe.has_permission("Sheet", doc=name, ptype="write", throw=True)

    prompt = (prompt or "").strip()
    if not prompt:
        frappe.throw("Type what you'd like to do first.")
    if len(prompt) > MAX_PROMPT_LEN:
        frappe.throw("That request is too long.")
    if date_order not in ("dmy", "mdy"):
        frappe.throw(_("The date order must be dmy or mdy."))

    cfg = frappe.get_cached_doc(AI_SETTINGS)
    if not cfg.enabled:
        frappe.throw("AI Assist isn't enabled for this site.")
    model = cfg.model or DEFAULT_AI_MODEL

    sel = frappe.parse_json(selection) if selection else {}
    if not isinstance(sel, dict):
        sel = {}
    sheet_name = sel.get("sheet") or "Sheet1"

    cell_map = _context_cells(cells)

    from suite.sheets.ai import context as ai_context
    from suite.sheets.ai import heuristics as ai_heuristics
    from suite.sheets.ai import validate as ai_validate

    ctx = ai_context.build_context(cell_map, sheet_name, sel, date_order)

    raw = ai_heuristics.resolve(prompt, ctx, sel)
    source = "heuristic"
    if raw is None:
        if model.strip().lower() in ("mock", "demo"):
            raw = [{"type": "answer", "text": _DEMO_HINT}]
            source = "demo"
        else:
            key = _ai_key(cfg)
            if not key:
                frappe.throw("No Anthropic API key is configured.")
            from suite.sheets.ai import client as ai_client

            raw = ai_client.generate_actions(prompt, ctx, key, model)
            source = "model"

    return {"actions": ai_validate.clean_actions(raw), "model": model, "source": source}


_DEMO_HINT = (
    "Local demo (no API key). I can do: sum / average / count / min / max / median over a "
    "selection, running totals and percent-of-total down a column, and text transforms "
    "(uppercase, lowercase, proper case, trim, length, email domain, first/last name). "
    "For anything beyond that, add an Anthropic API key in AI settings."
)


def _context_cells(cells: str) -> dict[str, str]:
    """The editor's context cells, as {cellId: text}, refused when they aren't that shape."""
    try:
        parsed = frappe.parse_json(cells) if cells else {}
    except ValueError:
        parsed = None
    if not isinstance(parsed, dict) or len(parsed) > MAX_CONTEXT_CELLS:
        frappe.throw(_("The sheet's cells could not be read."))
    return {
        str(cid): str(value)[:MAX_CONTEXT_VALUE_LEN]
        for cid, value in parsed.items()
        if isinstance(value, str | int | float) and value != ""
    }


def _clean_title(title: str) -> str:
    title = (title or "").strip() or "Untitled Spreadsheet"
    if len(title) > MAX_TITLE_LEN:
        title = title[:MAX_TITLE_LEN]
    return title
