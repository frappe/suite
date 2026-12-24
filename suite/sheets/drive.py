"""Sheets' one declaration to Drive (§10.7).

Drive owns a sheet's title, place, grants, lifecycle, versions, comments, and
byte charge. Sheets owns the body. Every new sheet, import and copy starts on
Sheets' own sync (`suite.sheets.sync`), with an empty log on the content layer
marked moved, so that layer never converts it, and no `sheets_data`. A sheet
made before the new sync keeps its old body until the convert moves it:
`sheets_data`, or its collaborative document on the content layer
(`suite.sheets.content`, wrapped round `SPEC` by `with_content`). The callbacks
below still read and write that old body for such a sheet. Everything Drive
needs is the `SPEC` below, registered through the `drive_content_types` hook.

Every callable here takes and returns names, never documents, and reaches Drive
only through `from suite import drive` (ARCHITECTURE.md, rule 2.2).

## What a sheet costs

The body is free. `Sheet.sheets_data` is a column, not a blob, so a sheet's own
bytes are never admitted against a root (§7.1). A version is not free:
`version_bytes` hands Drive one JSON envelope, Drive stores it with `put_blob`
and admits its size, and `delete_version` releases it again.

## Versions

A sheet has no satellites. Its versions are `Drive Node Version` rows, written
through `version_bytes` and put back through `restore_version`.

## Media

A sheet body names no media node today: there is no image cell, no chart image,
and no attachment. `used_nodes` still answers, and it answers wide. It walks
every string in the decoded workbook at every depth and reports every whole
token that could be a node id, because §10.6 removes what the app does not
report. Over-reporting only keeps media alive; under-reporting loses a picture.

`remap_media` is deliberately **not** declared. `nodes._copy_document_media`
copies a document's media only for an app that can rewrite its own references,
and a Sheets body has no reference to rewrite. Declaring a no-op would let a
copy carry media nodes that nothing names, charge the destination root for them,
and have §10.6 remove them seven days later. When Sheets grows an image cell,
that ticket declares `remap_media` and narrows `used_nodes` with it.

## Transactions

Drive runs every callback inside the savepoint of the workflow that calls it, so
any refusal rolls the node and the sheet back together. A
callback that cannot honour its contract raises rather than half-writing, and
none of them commits. `content.call_app` and `content.call_app_stream` enforce
that last part.
"""

import calendar
import csv
import dataclasses
import datetime
import io
import itertools
import json
import math
import re
import zipfile
from typing import IO, NamedTuple

import frappe
from frappe import _

from suite import drive
from suite.content import logged, with_content
from suite.sheets import xlsx_style
from suite.sheets.content import APP
from suite.sheets.doctype.sheet.storage import (
    MAX_SHEETS_DATA_BYTES,
    decode_sheets_data,
    encode_sheets_data,
)
from suite.sheets.sync import contents, converts, copies, imports, reads, rows, starts
from suite.sheets.time_zone import date_order, user_time_zone

DOCTYPE = "Sheet"


class ArrayAnchor(NamedTuple):
    row: int
    column: int
    waits: bool


MIME = "frappe/sheet"
NODE_FIELD = "node"

EMPTY_WORKBOOK = "{}"

VERSION_SCHEMA = "sheet/1"
VERSION_MIME = "application/json"

PACK_VERSION = 2
DEFAULT_SUB_SHEET = "Sheet1"

MEDIA_ID = re.compile(r"[A-Za-z0-9_-]{1,140}")
NUMERIC_DATE = re.compile(r"([0-9]{1,2})([-/.])([0-9]{1,2})\2([0-9]{4}|[0-9]{2})")
NAMED_DATE = re.compile(r"([0-9]{1,2})([ -])([a-z]+)\2([0-9]{4}|[0-9]{2})", re.I)
ISO_DATE = re.compile(r"([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})")
SLASHED_NAME = re.compile(r"(?:([0-9]{1,2})/([a-z]+)|([a-z]+)/([0-9]{1,2}))/([0-9]{4}|[0-9]{2})", re.I)
READ_AS_VALUE = re.compile(
    r"^[-=+']|^#[A-Z0/_]+[!?]?\Z|^\s*(?:true|false)\s*\Z|^[0-9\s.,+\-$€₹£%e]*[0-9][0-9\s.,+\-$€₹£%e]*\Z", re.I
)
MONTHS = "january february march april may june july august september october november december".split()

MAX_IMPORT_BYTES = 40 * 1024 * 1024
MAX_IMPORT_CELLS = 2_000_000
CSV_SAMPLE_ROWS = 20
CSV_SEPARATORS = (";", "\t", "|", ",")
MAX_IMPORT_SHEETS = 200

MAX_IMPORT_UNZIPPED = 400 * 1024 * 1024
MAX_IMPORT_SLOTS = 4_000_000
MAX_IMPORT_MERGED = 500_000
MAX_IMPORT_MERGE_RANGES = 50_000
MAX_IMPORT_ROWS = xlsx_style.MAX_ROW
MAX_IMPORT_COLUMNS = xlsx_style.MAX_COLUMN
MAX_IMPORT_SIZED_ROWS = 1_048_576

DEFAULT_ROW_PX = 26
DEFAULT_TOTAL_ROWS = 1000
DEFAULT_COL_PX = 100
MIN_ROW_PX = 16
MIN_COL_PX = 30
XLSX_DEFAULT_COL_CHARS = 9.0

MAX_VERSION_BYTES = MAX_SHEETS_DATA_BYTES + 1024 * 1024


class UnreadableWorkbook(frappe.ValidationError):
    """One xlsx openpyxl refused to read."""


def _read_bounded(stream, limit: int, what: str) -> bytes:
    """Read one stream, refusing at `limit` rather than after it.

    One byte past the bound is enough to know, so nothing larger is ever held.
    """
    raw = stream.read(limit + 1)
    if len(raw) > limit:
        frappe.throw(
            _("That {0} is larger than {1} MB and cannot be read").format(what, limit // (1024 * 1024)),
            frappe.ValidationError,
        )
    return raw


def create_empty(node: str) -> str:
    """Insert one empty sheet bound to `node`."""
    return _insert_sheet(node, EMPTY_WORKBOOK)


def duplicate(source_docname: str, node: str) -> str:
    """Copy one workbook under a new node, for copy and new-from-template.

    The old body is carried and none of its old tables' rows: §8.9 gives a copy
    no history. A converted sheet's collaborative document is copied by the
    content layer (`with_content`), not here.
    """
    stored = frappe.db.get_value(DOCTYPE, source_docname, "sheets_data")
    if stored is None and not frappe.db.exists(DOCTYPE, source_docname):
        frappe.throw(_("The sheet to copy was not found"), frappe.DoesNotExistError)
    return _insert_sheet(node, decode_sheets_data(stored))


def import_from_file(file_node: str, node: str) -> str:
    """Turn one xlsx or CSV file node into a sheet bound to `node` (§10.1).

    Drive has already checked READ on the file and UPLOAD on the destination.
    The bytes come back through `drive.read_file`, because only Sheets can parse
    a workbook and no app reads a `Drive Node` blob itself.

    The import mirrors the browser importer
    (`frontend/src/apps/sheets/components/SheetEditor/useExportImport.js`): every
    worksheet becomes a sub-sheet, each cell carries its value or formula and its
    number format, and the worksheet's merges, row heights, and column widths
    come across. Cell, row, and column styles come across as the browser maps
    them (`suite/sheets/xlsx_style.py`): borders, pattern fills, fonts (bold,
    italic, underline, strike, colour, size, family), horizontal and vertical
    alignment, and wrap. So do hidden gridlines and tab colours. Conditional
    formats and charts are not read. Styles are decoration: a sheet whose
    styles would pass what is left of `MAX_IMPORT_CELLS` styled cells or of the
    size limit keeps only its number formats, and the sheets before it keep
    theirs. If the styles fit but the whole workbook then passes the size
    limit, every sheet keeps only its number formats. Hidden gridlines and tab
    colours are always kept. Losing decoration is recoverable; losing a formula
    or a merge is not, and neither is dropped here. A CSV becomes one sub-sheet
    of its values, as the browser's CSV import types them in. The body names
    the file it came from, for the editor's notice after the first open.
    """
    return _insert_sheet(node, imported_workbook(file_node))


def imported_workbook(file_node: str) -> str:
    """Read one xlsx or CSV file node as the `sheets_data` JSON `import_from_file` describes."""
    stream, _mime = drive.read_file(file_node)
    try:
        raw = _read_bounded(stream, MAX_IMPORT_BYTES, _("spreadsheet"))
    finally:
        stream.close()
    is_xlsx = zipfile.is_zipfile(io.BytesIO(raw))
    source_title = drive.node_title(file_node)
    return _workbook_from_xlsx(raw, source_title) if is_xlsx else _workbook_from_csv(raw, source_title)


def version_bytes(docname: str) -> tuple[io.BytesIO, str]:
    """Return the bytes Drive stores as one immutable version.

    The envelope carries the head seq beside the workbook so a restore can say
    which point in the op log it is putting back.
    """
    row = frappe.db.get_value(DOCTYPE, docname, ("sheets_data", "head_seq"), as_dict=True)
    if not row:
        frappe.throw(_("That sheet was not found"), frappe.DoesNotExistError)
    payload = {
        "schema": VERSION_SCHEMA,
        "sheets_data": decode_sheets_data(row.sheets_data),
        "head_seq": int(row.head_seq or 0),
    }
    return io.BytesIO(json.dumps(payload).encode("utf-8")), VERSION_MIME


def restore_version(docname: str, stream) -> None:
    """Put one stored version back into the body.

    Drive has already taken a version of the current state, so this is not
    destructive. A payload that is not a `sheet/1` envelope is refused rather
    than half-applied: a truncated workbook would read as an empty one. The
    content layer refuses a restore into a converted sheet, so this only ever
    writes the old body of one it hasn't converted.
    """
    payload = _version_payload(_read_bounded(stream, MAX_VERSION_BYTES, _("sheet version")))
    if not frappe.db.exists(DOCTYPE, docname):
        frappe.throw(_("That sheet was not found"), frappe.DoesNotExistError)
    frappe.db.set_value(DOCTYPE, docname, "sheets_data", encode_sheets_data(payload["sheets_data"]))


def on_purge(docname: str) -> None:
    """Delete the sheet. The versions are Drive's and go with the node.

    `delete_permanently` is what makes a purge a purge. Without it Frappe keeps
    the whole row as JSON in `Deleted Document`
    (`frappe/model/delete_doc.py:add_to_deleted_document`), so the workbook would
    outlive the §8.8 purge that was meant to remove it.
    """
    frappe.delete_doc(
        DOCTYPE,
        docname,
        force=1,
        ignore_permissions=True,
        ignore_missing=True,
        delete_permanently=True,
    )


def used_nodes(docname: str) -> set[str]:
    """Answer the media node ids this workbook could still name (§10.6).

    Wide on purpose. Every string in the decoded body is read at every depth and
    every whole id-shaped token is reported, so no body shape Sheets has not
    anticipated can make this answer "names nothing" and let the daily sweep
    trash a live picture. A cell holding the word `total` is reported too, which
    costs the sweep nothing.

    A body that will not decode reports nothing it can read rather than raising:
    the sweep must not stop for one bad row, and `_workbook_strings` already
    falls back to the stored text.
    """
    stored = frappe.db.get_value(DOCTYPE, docname, "sheets_data")
    if stored is None and not frappe.db.exists(DOCTYPE, docname):
        return set()
    found: set[str] = set()
    for text in _workbook_strings(stored):
        if MEDIA_ID.fullmatch(text):
            found.add(text)
    return found


def _never_called(*_args) -> None:
    """Stand in for a callback `with_content` requires and Sheets doesn't have; SPEC drops it again."""
    raise NotImplementedError("Sheets has no export and moves no pictures")


_ROW_SPEC = drive.ContentTypeSpec(
    doctype=DOCTYPE,
    mime=MIME,
    node_field=NODE_FIELD,
    listing_type="spreadsheet",
    default_export=None,
    export_formats=(),
    create_empty=create_empty,
    duplicate=duplicate,
    import_from_file=import_from_file,
    export=_never_called,
    version_bytes=version_bytes,
    restore_version=restore_version,
    pushes_preview=False,
    on_purge=on_purge,
    used_nodes=used_nodes,
    remap_media=_never_called,
    legacy_fields=(),
)


def access_changed(node: str) -> None:
    """Move the sheet's open tabs to new rooms, on both syncs, so one that lost access hears no more changes."""
    logged.access_changed(APP, node)
    reads.close_rooms(node)


_LOGGED_SPEC = with_content(_ROW_SPEC)


def create_started(node: str) -> str:
    """Insert one empty sheet bound to `node`, on the new sync."""
    docname = _insert_sheet(node, None)
    starts.start(node, contents.beginning(copies.empty_copy()))
    return docname


def import_started(file_node: str, node: str) -> str:
    """Import one file into a sheet bound to `node`, which waits for its cells before it starts on the new sync."""
    docname = _insert_sheet(node, None)
    imports.wait(node, imported_workbook(file_node))
    return docname


def duplicate_started(source_docname: str, node: str) -> str:
    """Copy one sheet under a new node, on the new sync, or waiting for the cells its source waits for; refused for a
    sheet still on today's sync, which a tab can't open: it says whether the sheet is still being moved or never will be."""
    source_node = node_of(source_docname) or ""
    if imports.is_waiting(source_node):
        docname = _insert_sheet(node, None)
        imports.wait(node, imports.waited_workbook(source_node) or EMPTY_WORKBOOK)
        return docname

    source = synced_doc(source_docname)
    if source is None and converts.is_given_up(source_node):
        raise drive.DriveConflict(
            _("This sheet couldn't be moved to the new version. Download it as Excel, then import it again.")
        )
    if source is None:
        raise drive.DriveConflict(
            _("This sheet is still being moved to the new version. Try again in an hour.")
        )

    docname = _insert_sheet(node, None)
    starts.start(node, contents.read(source.id))
    text = frappe.db.get_value(DOCTYPE, source_docname, "html")
    frappe.db.set_value(DOCTYPE, docname, "html", text, update_modified=False)
    return docname


def versioned_bytes(docname: str) -> tuple[IO[bytes], str]:
    """Answer the sheet as it is now, in the form of the sync it is on, for Drive to keep as a version."""
    doc = synced_doc(docname)
    if doc is None:
        return _LOGGED_SPEC.version_bytes(docname)

    return io.BytesIO(contents.to_file(contents.read(doc.id))), VERSION_MIME


def synced_doc(docname: str) -> frappe._dict | None:
    """Load the control row of a sheet on the new sync, or None; refused while it waits for its first cells."""
    node = node_of(docname) or ""
    if imports.is_waiting(node):
        raise drive.DriveConflict(_("This sheet is still being imported. Try again in a moment."))

    return rows.find_doc(node)


def purge_sheet(docname: str) -> None:
    """Delete the sheet and everything both syncs and the import table have of it."""
    node = node_of(docname) or ""
    starts.purge(node)
    imports.forget(node)
    _LOGGED_SPEC.on_purge(docname)


def threads_changed(node: str) -> None:
    """Tell the sheet's open tabs, on either sync, to read its comment threads again."""
    logged.threads_changed(APP, node)
    reads.announce_threads(node)


SPEC = dataclasses.replace(
    _LOGGED_SPEC,
    export=None,
    remap_media=None,
    create_empty=create_started,
    import_from_file=import_started,
    duplicate=duplicate_started,
    version_bytes=versioned_bytes,
    on_purge=purge_sheet,
    threads_changed=threads_changed,
    access_changed=access_changed,
)


def node_of(docname: str) -> str | None:
    """Return the Drive node one sheet carries, or None when no such sheet exists."""
    return frappe.db.get_value(DOCTYPE, docname, NODE_FIELD) or None


def require_sheet(docname: str, *, write: bool = False) -> None:
    """Raise unless the caller may read, or write, one sheet's body.

    The answer is Drive's, with this request's link credentials, so a Guest
    who holds a link reaches it the way Drive does. Drive opens a trashed node
    read-only and refuses a write to it. A name no sheet carries is refused
    the way Drive refuses a node the caller may not see (§5.4): the reply
    never says whether the sheet exists.
    """
    node = node_of(docname)
    if not node:
        raise drive.DriveNotFound(_("That sheet was not found"))
    drive.check(node, drive.EDIT if write else drive.READ)


def may_write_sheet(docname: str) -> bool:
    """True when `require_sheet(docname, write=True)` would pass."""
    try:
        require_sheet(docname, write=True)
    except drive.DriveError:
        return False
    return True


def docname_for_node(node: str) -> str | None:
    """Return the sheet bound to this Drive node, or None.

    The reverse of `node_of`. `drive.create_document` hands back the node id,
    never the document name, so an app-facing create endpoint that must answer
    with a sheet id reads it back through the reciprocal link `_link_document`
    guarantees.
    """
    return frappe.db.get_value(DOCTYPE, {NODE_FIELD: node}, "name") or None


def typed_workbook(rows: list[list[str | None]], number_formats: dict[str, str]) -> str:
    """The `sheets_data` JSON for one sub-sheet of typed cells (`suite.sheets.fill_new_sheet`)."""
    packed = {str(index): list(row) for index, row in enumerate(rows) if any(row)}
    formats = {DEFAULT_SUB_SHEET: _cell_formats(number_formats)} if number_formats else {}
    return _workbook_json({DEFAULT_SUB_SHEET: {"rows": packed}}, formats, {})


def _cell_formats(number_formats: dict[str, str]) -> dict:
    cells = {cell: {"numberFormat": number_format} for cell, number_format in number_formats.items()}
    return {"cells": cells, "cols": {}, "rows": {}}


def _insert_sheet(node: str, plain: str | None) -> str:
    """Insert one sheet bound to `node`, with `plain` as its old body, or none."""
    document = frappe.new_doc(DOCTYPE)
    document.set(NODE_FIELD, node)
    document.sheets_data = None if plain is None else encode_sheets_data(plain)
    document.head_seq = 0
    document.insert(ignore_permissions=True)
    return document.name


def _version_payload(raw: bytes) -> dict:
    try:
        payload = json.loads(raw.decode("utf-8"))
    except (UnicodeDecodeError, ValueError):
        payload = None
    if not isinstance(payload, dict) or payload.get("schema") != VERSION_SCHEMA:
        frappe.throw(
            _("This sheet version predates Drive history and cannot be restored"),
            frappe.ValidationError,
        )
    workbook = payload.get("sheets_data")
    if not isinstance(workbook, str) or not workbook:
        frappe.throw(_("This sheet version cannot be read"), frappe.ValidationError)
    try:
        json.loads(workbook)
    except ValueError:
        frappe.throw(_("This sheet version cannot be read"), frappe.ValidationError)
    head_seq = payload.get("head_seq")
    return {"sheets_data": workbook, "head_seq": int(head_seq) if isinstance(head_seq, int) else 0}


def _workbook_strings(stored: str | None):
    """Yield every string in one stored workbook, at every depth.

    A body that will not decode or will not parse yields the stored text itself,
    so an unreadable row still reports whatever it names rather than reporting
    nothing at all.
    """
    if not stored:
        return
    plain = stored
    try:
        plain = decode_sheets_data(stored)
        parsed = json.loads(plain)
    except Exception:
        yield from MEDIA_ID.findall(plain)
        return
    stack = [parsed]
    while stack:
        value = stack.pop()
        if isinstance(value, str):
            yield value
        elif isinstance(value, dict):
            stack.extend(value.keys())
            stack.extend(value.values())
        elif isinstance(value, list | tuple):
            stack.extend(value)


def _validate_package(raw: bytes) -> None:
    """Refuse an xlsx package before anything inflates it.

    Two things `MAX_IMPORT_BYTES` cannot see, because it measures the file on
    the wire:

    Zip expansion. The members' declared uncompressed sizes are read from the
    central directory, which costs nothing, and a package that claims more than
    `MAX_IMPORT_UNZIPPED` is refused without inflating a byte.

    Entity expansion. `xml.etree.ElementTree` expands internal entities, so a
    worksheet part carrying a nested `<!ENTITY>` chain is a billion-laughs bomb
    against both openpyxl's parser and `_worksheet_layout`. A spreadsheet has no
    document type declaration, so the presence of one is the refusal.
    """
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as package:
            declared = sum(max(0, item.file_size) for item in package.infolist())
            if declared > MAX_IMPORT_UNZIPPED:
                frappe.throw(
                    _("That spreadsheet expands to more than {0} MB and cannot be imported").format(
                        MAX_IMPORT_UNZIPPED // (1024 * 1024)
                    ),
                    frappe.ValidationError,
                )
            for item in package.infolist():
                if not item.filename.endswith(".xml") and not item.filename.endswith(".rels"):
                    continue
                with package.open(item) as handle:
                    if b"<!DOCTYPE" in handle.read(_DTD_PROBE_BYTES):
                        raise UnreadableWorkbook(_("That file is not a spreadsheet Sheets can read"))
    except (zipfile.BadZipFile, KeyError, RuntimeError, EOFError) as unreadable:
        raise UnreadableWorkbook(_("That file is not a spreadsheet Sheets can read")) from unreadable


_DTD_PROBE_BYTES = 8192


def _workbook_from_xlsx(raw: bytes, source_title: str = "") -> str:
    """Parse one xlsx into the workbook JSON the client reads.

    openpyxl is loaded read-only, so the whole workbook is never materialised in
    memory. Read-only worksheets carry no merge ranges and no row or column
    sizes, so those are read from the package XML directly — the same place
    openpyxl reads them from. Styles come from the same pass and from
    `xl/styles.xml`, through `xlsx_style`.
    """
    from openpyxl import load_workbook
    from openpyxl.utils.exceptions import InvalidFileException

    _validate_package(raw)
    source = io.BytesIO(raw)
    try:
        book = load_workbook(source, read_only=True, data_only=False)
    except (InvalidFileException, zipfile.BadZipFile, KeyError, ValueError) as unreadable:
        raise UnreadableWorkbook(_("That file is not a spreadsheet Sheets can read")) from unreadable

    try:
        names = list(book.sheetnames)[:MAX_IMPORT_SHEETS]
        merges, views, sheet_styles, open_at, active_at = _worksheet_layout(
            raw, _worksheet_parts(book, names)
        )
        packed: dict[str, dict] = {}
        formats: dict[str, dict] = {}
        merged: dict[str, dict] = {}
        kept: dict[str, list[ArrayAnchor]] = {}
        seen = 0
        slots = 0
        order = date_order(user_time_zone())
        for name in names:
            later: list[ArrayAnchor] = []
            rows, cell_formats, seen, slots = _read_worksheet(book[name], seen, slots, order, later)
            packed[name] = {"rows": rows}
            if later:
                kept[name] = later
            if cell_formats:
                formats[name] = {"cells": cell_formats, "cols": {}, "rows": {}}
            slice_ = _merge_slice(merges.get(name) or ())
            if slice_:
                merged[name] = slice_
    finally:
        book.close()

    array_values, array_fallbacks = _saved_values(raw, kept, packed, order) if kept else ({}, {})
    with zipfile.ZipFile(io.BytesIO(raw)) as package:
        book_styles = xlsx_style.read_book_styles(package)
    styled, settings = _styled_formats(names, formats, merges, sheet_styles, book_styles)
    if array_values:
        settings["arrayValues"] = array_values
    if array_fallbacks:
        settings["arrayFallbacks"] = array_fallbacks
    return _workbook_json(
        packed,
        styled,
        merged,
        source_title,
        views,
        settings={
            **settings,
            **({"openAt": open_at} if open_at else {}),
            **({"activeAt": active_at} if active_at else {}),
        },
        plain_formats=formats,
    )


def _styled_formats(
    names: list[str],
    formats: dict[str, dict],
    merges: dict[str, tuple],
    sheet_styles: dict[str, xlsx_style.SheetStyles],
    book_styles: xlsx_style.BookStyles,
) -> tuple[dict[str, dict], dict[str, dict]]:
    """Each sheet's formats with its cell, row and column styles, and its gridlines and tab colour.

    A value cell's number format from `_read_worksheet` wins over its style's.
    Styled cells are bounded by `MAX_IMPORT_CELLS` across the workbook, and
    their JSON by `MAX_SHEETS_DATA_BYTES`: a sheet past either bound keeps only
    its number formats, as every sheet did before, and its styles are never
    built. The values' JSON is not counted here, so `_workbook_json` can still
    drop styles that fit on their own.
    """
    styled: dict[str, dict] = {}
    hidden: dict[str, bool] = {}
    tab_colors: dict[str, str] = {}
    budget = MAX_IMPORT_CELLS
    space = MAX_SHEETS_DATA_BYTES
    for name in names:
        sheet = sheet_styles.get(name)
        sheet_formats = None
        if sheet is not None:
            if sheet.gridlines_hidden:
                hidden[name] = True
            color = sheet.tab_hex(book_styles)
            if color:
                tab_colors[name] = color
            sheet_formats, used, size = sheet.formats(merges.get(name) or (), book_styles, budget, space)
            budget -= used
            space -= size
        if sheet_formats is None:
            if name in formats:
                styled[name] = formats[name]
            continue
        cells = sheet_formats["cells"]
        for cell, fmt in formats.get(name, {}).get("cells", {}).items():
            cells[cell] = {**cells.get(cell, {}), **fmt}
        if cells or sheet_formats["cols"] or sheet_formats["rows"]:
            styled[name] = sheet_formats
    settings: dict[str, dict] = {}
    if hidden:
        settings["hiddenGridlines"] = hidden
    if tab_colors:
        settings["tabColors"] = tab_colors
    return styled, settings


def _workbook_from_csv(raw: bytes, source_title: str = "") -> str:
    """Parse one CSV into the workbook JSON the client reads: one sub-sheet, every value as typed.

    Text with no row of two or more values is not a table, and binary is not
    text: both are refused.
    """
    unreadable = UnreadableWorkbook(_("That file is not a spreadsheet Sheets can read"))
    if b"\0" in raw:
        raise unreadable
    try:
        text = _decode_csv(raw)
        records = csv.reader(io.StringIO(text, newline=""), delimiter=_csv_separator(text))
        rows: dict[str, list] = {}
        seen = 0
        is_table = False
        for index, record in enumerate(records):
            is_table = is_table or len(record) > 1
            seen += len(record)
            if seen > MAX_IMPORT_CELLS:
                frappe.throw(
                    _("That spreadsheet has more than {0} cells and cannot be imported").format(
                        MAX_IMPORT_CELLS
                    ),
                    frappe.ValidationError,
                )
            if any(record):
                rows[str(index)] = [value if value != "" else None for value in record]
    except (UnicodeDecodeError, csv.Error) as error:
        raise unreadable from error
    if not is_table:
        raise unreadable
    return _workbook_json({DEFAULT_SUB_SHEET: {"rows": rows}}, {}, {}, source_title)


def _decode_csv(raw: bytes) -> str:
    """UTF-8 if it is valid, else Windows-1252, which is what Excel saves. Strict, so binary still fails."""
    try:
        return raw.decode("utf-8-sig")
    except UnicodeDecodeError:
        return raw.decode("cp1252")


def _csv_separator(text: str) -> str:
    """The separator that gives the first rows the most columns in every row; a comma if none splits them all.

    Every row must split, so one column or free text stays with the comma. A
    semicolon file often has decimal commas, so on a tie the comma comes last.
    """
    sample = list(itertools.islice(io.StringIO(text, newline=""), CSV_SAMPLE_ROWS))
    best, most = ",", 1
    for separator in CSV_SEPARATORS:
        rows = [row for row in csv.reader(sample, delimiter=separator) if any(row)]
        columns = min((len(row) for row in rows), default=0)
        if columns > most:
            best, most = separator, columns
    return best


def _workbook_json(
    packed: dict[str, dict],
    formats: dict[str, dict],
    merged: dict[str, dict],
    source_title: str = "",
    views: dict[str, dict] | None = None,
    settings: dict[str, dict] | None = None,
    plain_formats: dict[str, dict] | None = None,
) -> str:
    """The `sheets_data` JSON for imported sub-sheets, refused over the workbook limit.

    `settings` adds `hiddenGridlines`, `tabColors`, `openAt` and `activeAt`, each
    `{sheet name: value}`.
    When the styled `formats` put the workbook over the limit and
    `plain_formats` is given, the workbook is written with those instead.
    """
    workbook = {
        "sheet": {
            "v": PACK_VERSION,
            "current": next(iter(packed), DEFAULT_SUB_SHEET),
            "sheets": packed,
        },
        "formats": formats,
        "merge": merged or None,
        "view": views or {},
        "imported_from": source_title,
        "time_zone": user_time_zone(),
        **(settings or {}),
    }
    plain = json.dumps(workbook)
    too_big = len(plain.encode("utf-8")) > MAX_SHEETS_DATA_BYTES
    if too_big and plain_formats is not None:
        return _workbook_json(packed, plain_formats, merged, source_title, views, settings=settings)
    if too_big:
        frappe.throw(
            _("That spreadsheet is over the {0} MB workbook limit").format(
                MAX_SHEETS_DATA_BYTES // (1024 * 1024)
            ),
            frappe.ValidationError,
        )
    return plain


def _read_worksheet(
    worksheet, seen: int, slots: int, order: str = "mdy", kept: list[ArrayAnchor] | None = None
) -> tuple[dict, dict, int, int]:
    """Pack one worksheet into row arrays plus its per-cell number formats.

    An array formula that fills one cell keeps its formula, which the engine
    works out. One that fills a range, and a data table, can't be worked out
    the same way: its anchor is added to `kept` with `waits` set, 0-based,
    for `_saved_values` to replace with the value Excel saved. Until then an
    array formula holds its formula and a data table holds nothing. A one-cell
    array formula is added with `waits` unset: its saved value goes to the
    import as a fallback, for a result that would spill.

    `seen` counts cells that carry a value; `slots` counts what the packing
    actually allocates. They are not the same number, and only the second one
    bounds memory: a row is stored as a dense list, so a single cell at column
    XFD costs 16384 slots. 20000 such cells is 327 million of them, which is a
    100 KB file that exhausts a worker.
    """
    rows: dict[str, list] = {}
    formats: dict[str, str] = {}
    for row in worksheet.iter_rows():
        for cell in row:
            if cell.value is None:
                continue
            seen += 1
            if seen > MAX_IMPORT_CELLS:
                frappe.throw(
                    _("That spreadsheet has more than {0} cells and cannot be imported").format(
                        MAX_IMPORT_CELLS
                    ),
                    frappe.ValidationError,
                )
            row_index = int(cell.row) - 1
            column_index = int(cell.column) - 1
            value = cell.value
            waits = False
            if cell.data_type == "f" and not isinstance(value, str):
                value, waits = _formula_input(value, cell.coordinate)
                if kept is not None and (waits or value):
                    kept.append(ArrayAnchor(row_index, column_index, waits))
            value = _cell_value(value)
            if value == "" and not waits:
                continue
            if cell.data_type == "s":
                value = _text_input(value, order)
            packed = rows.setdefault(str(row_index), [])
            slots += max(0, column_index + 1 - len(packed))
            if slots > MAX_IMPORT_SLOTS:
                frappe.throw(
                    _("That spreadsheet is too sparse to import: it spans more than {0} cells").format(
                        MAX_IMPORT_SLOTS
                    ),
                    frappe.ValidationError,
                )
            while len(packed) <= column_index:
                packed.append(None)
            packed[column_index] = value or None
            number_format = xlsx_style.number_format(getattr(cell, "number_format", None))
            if number_format:
                formats[f"{xlsx_style.column_label(column_index)}{row_index + 1}"] = {
                    "numberFormat": number_format
                }
    return rows, formats, seen, slots


def _formula_input(formula, coordinate: str) -> tuple[str, bool]:
    """The input for an openpyxl array or data table formula, and whether it waits for the value Excel saved."""
    from openpyxl.worksheet.formula import ArrayFormula

    text = (formula.text or "") if isinstance(formula, ArrayFormula) else ""
    if text and (formula.ref or coordinate).replace("$", "") in (coordinate, f"{coordinate}:{coordinate}"):
        return text, False
    return text, True


def _saved_values(
    raw: bytes, kept: dict[str, list[ArrayAnchor]], packed: dict[str, dict], order: str
) -> tuple[dict[str, list[str]], dict[str, dict[str, str]]]:
    """Put the value Excel saved into each `kept` cell of `packed` that waits for it.

    Answers the cells it put a value in, by sheet, and the saved values of the
    other `kept` cells, by sheet and cell label.

    openpyxl reads a formula or its saved value, never both, so the saved values
    are read in a second pass over the sheets that need them, up to the last
    row that does. A cell with no saved value keeps what `_read_worksheet` gave it.
    """
    from openpyxl import load_workbook

    changed: dict[str, list[str]] = {}
    fallbacks: dict[str, dict[str, str]] = {}
    book = load_workbook(io.BytesIO(raw), read_only=True, data_only=True)
    try:
        for name, cells in kept.items():
            wanted = {(a.row, a.column): a.waits for a in cells}
            rows = packed[name]["rows"]
            last = max(a.row for a in cells) + 1
            for line in book[name].iter_rows(min_row=1, max_row=last):
                for cell in line:
                    if cell.value is None:
                        continue
                    at = (int(cell.row) - 1, int(cell.column) - 1)
                    if at not in wanted:
                        continue
                    value = _cell_value(cell.value)
                    if value == "":
                        continue
                    if cell.data_type == "s":
                        value = _text_input(value, order)
                    label = f"{xlsx_style.column_label(at[1])}{at[0] + 1}"
                    if wanted[at]:
                        rows[str(at[0])][at[1]] = value
                        changed.setdefault(name, []).append(label)
                    else:
                        fallbacks.setdefault(name, {})[label] = value
    finally:
        book.close()
    return changed, fallbacks


def _text_input(text: str, order: str) -> str:
    """The input that reads back as this text cell's text in a sheet with this date order.

    The same rule as File > Import (`importedText` in
    `frontend/src/apps/sheets/core/date-order.ts`): text that reads as a date in
    this order, or as a number, logical, error, formula or a leading `'`, gets
    the `'` that typed text carries. Other text stays as it is.
    """
    iso = ISO_DATE.fullmatch(text)
    as_date = (
        (_swapped_date(text, month_first=True) if order == "mdy" else _day_first_date(text))
        or _slashed_name_date(text)
        or (iso and _is_day(iso.group(3), iso.group(2), iso.group(1)))
    )
    return f"'{text}" if as_date or READ_AS_VALUE.search(text) else text


def _is_day(day: str, month: str, year: str) -> bool:
    """`isDay` in `core/date-order.ts`: whether day, month and year name a real date."""
    full_year = int(f"20{year}" if len(year) == 2 else year) or 2000
    month_number, day_number = int(month), int(day)
    return 1 <= month_number <= 12 and 1 <= day_number <= calendar.monthrange(full_year, month_number)[1]


def _swapped_date(text: str, month_first: bool) -> bool:
    """`swapMonthFirst` / `swapDayFirst`: whether a numeric date is real read month-first or day-first."""
    match = NUMERIC_DATE.fullmatch(text)
    if not match:
        return False
    first, _, second, year = match.groups()
    return _is_day(second, first, year) if month_first else _is_day(first, second, year)


def _day_first_date(text: str) -> bool:
    """`monthFirst`: whether a numeric or named date is real read day-first."""
    if NUMERIC_DATE.fullmatch(text):
        return _swapped_date(text, month_first=False)
    match = NAMED_DATE.fullmatch(text)
    at = _month_at(match.group(3)) if match else -1
    return at >= 0 and _is_day(match.group(1), str(at + 1), match.group(4))


def _slashed_name_date(text: str) -> bool:
    """`slashedName`: whether `25/Dec/2026` or `Dec/25/2026` is a real date."""
    match = SLASHED_NAME.fullmatch(text)
    if not match:
        return False
    day_before, name_after, name_before, day_after, year = match.groups()
    at = _month_at(name_after or name_before)
    return at >= 0 and _is_day(day_before or day_after, str(at + 1), year)


def _month_at(name: str) -> int:
    """`monthAt`: the index of an English month name, its first three letters or `sept`, else -1."""
    typed = name.lower()
    if len(name) < 3:
        return -1
    return next(
        (
            at
            for at, month in enumerate(MONTHS)
            if typed in (month, month[:3]) or (typed == "sept" and month[0] == "s")
        ),
        -1,
    )


def _cell_value(value) -> str:
    """Render one openpyxl value the way the engine stores it.

    Mirrors `fromXlsxCell` (`frontend/src/apps/sheets/engine/xlsx-io.js`): a
    formula keeps its leading `=`, a date becomes the ISO text `_toDate` reads
    back, a boolean becomes `TRUE`/`FALSE`, and everything else is text.
    """
    if isinstance(value, bool):
        return "TRUE" if value else "FALSE"
    if isinstance(value, datetime.datetime):
        if value.hour or value.minute or value.second:
            return value.strftime("%Y-%m-%d %H:%M:%S")
        return value.strftime("%Y-%m-%d")
    if isinstance(value, datetime.date):
        return value.strftime("%Y-%m-%d")
    if isinstance(value, datetime.time):
        return value.strftime("%H:%M:%S")
    if isinstance(value, float):
        return str(int(value)) if value.is_integer() else repr(value)
    return str(value)


def _merge_slice(ranges) -> dict:
    """Build one sheet's merge slice, the shape the merge engine restores.

    Every range is expanded cell by cell into `slave_map`, so the expansion is
    what has to be bounded rather than the number of ranges. `A1:XFD1048576` is
    one legal range covering 17 billion cells, and the file that declares it is
    4 KB. A workbook whose merges exceed `MAX_IMPORT_MERGED` is refused whole,
    not truncated: a half-applied merge map draws the wrong grid.
    """
    master_map: dict[str, dict] = {}
    slave_map: dict[str, str] = {}
    covered = 0
    for row_start, column_start, row_end, column_end in ranges:
        covered += (row_end - row_start + 1) * (column_end - column_start + 1)
        if covered > MAX_IMPORT_MERGED:
            frappe.throw(
                _("That spreadsheet merges more than {0} cells and cannot be imported").format(
                    MAX_IMPORT_MERGED
                ),
                frappe.ValidationError,
            )
        if row_start == row_end and column_start == column_end:
            continue
        master = f"{xlsx_style.column_label(column_start)}{row_start + 1}"
        master_map[master] = {
            "rowSpan": row_end - row_start + 1,
            "colSpan": column_end - column_start + 1,
            "r": row_start,
            "c": column_start,
        }
        for row in range(row_start, row_end + 1):
            for column in range(column_start, column_end + 1):
                if row == row_start and column == column_start:
                    continue
                slave_map[f"{xlsx_style.column_label(column)}{row + 1}"] = master
    if not master_map:
        return {}
    return {"masterMap": master_map, "slaveMap": slave_map}


_MERGE_REF = re.compile(r"^([A-Z]{1,3})([0-9]{1,7}):([A-Z]{1,3})([0-9]{1,7})$")
_TOP_LEFT = re.compile(r"\$?([A-Za-z]{1,3})\$?([1-9][0-9]{0,6})")


def _worksheet_parts(book, names: list[str]) -> dict[str, str]:
    """Map each worksheet name onto the package part that holds it.

    Part numbering does not track tab order. Excel leaves `sheet1.xml` where it
    is when a tab is moved or deleted, so pairing `book.sheetnames` with the
    parts sorted by their numeric suffix attributes a merge to the wrong
    worksheet. The authority is `xl/workbook.xml` through
    `xl/_rels/workbook.xml.rels`, which openpyxl has already resolved:
    `ReadOnlyWorksheet._worksheet_path` is the part it read the sheet from
    (openpyxl 3.1.5). A worksheet that does not expose it contributes no
    mapping, so its merges are dropped rather than given to a neighbour.
    """
    parts: dict[str, str] = {}
    for name in names:
        path = getattr(book[name], "_worksheet_path", None)
        if isinstance(path, str) and path:
            parts[name] = path.lstrip("/")
    return parts


def _worksheet_layout(
    raw: bytes, parts: dict[str, str]
) -> tuple[
    dict[str, tuple], dict[str, dict], dict[str, xlsx_style.SheetStyles], dict[str, str], dict[str, str]
]:
    """Read every worksheet's merge ranges and layout out of the xlsx package.

    openpyxl's read-only worksheet carries none of it, and loading the workbook
    in write mode to get it would materialise the whole thing. The package
    stores it inside each worksheet part as `<mergeCell ref="A1:B2"/>`,
    `<row r="2" ht="30" hidden="1">`, `<col min="2" max="2" width="20">`,
    `<pane xSplit="1" ySplit="2" state="frozen"/>` and
    `<sheetFormatPr defaultRowHeight="30" defaultColWidth="20">`, so it is read
    from there in one streamed pass per part — from the part `_worksheet_parts`
    named, never from a guess at the order.

    The layout becomes the per-sheet view the browser importer writes
    (`_ingestWorksheet` in `useExportImport.js`): `rowH` and `colW` in grid
    pixels, `manualRows` for the rows whose height Excel marks as set by hand,
    `hiddenRows`, `hiddenCols`, the freeze, and the sheet's own default sizes.
    Sizes are decoration, so a workbook that sizes more than
    `MAX_IMPORT_SIZED_ROWS` rows keeps the first ones and imports the rest at
    the default height instead of being refused.

    The same pass collects each part's cell, row, and column style ids, its
    `<sheetView showGridLines>` and its `<tabColor>` into an
    `xlsx_style.SheetStyles`, and the cell its first `<sheetView topLeftCell>`
    was saved scrolled to, for a sheet without a frozen pane, with the
    `<selection activeCell>` of that view. Those cells go beside the views, not
    in them: the browser shows them on the first open and never saves them
    (`savedTopLeft` and `savedActiveCell` in `xlsx-style.ts` read them the same way).

    The schema puts `<sheetViews>` and `<sheetFormatPr>` before `<cols>` and
    `<sheetData>`, so the default sizes are known before the first row or
    column is measured against them. A `<pane>` after `<sheetData>` belongs to
    a custom view, which ExcelJS does not read either.
    """
    from xml.etree import ElementTree

    merges: dict[str, tuple] = {}
    views: dict[str, dict] = {}
    styles: dict[str, xlsx_style.SheetStyles] = {}
    open_at: dict[str, str] = {}
    active_at: dict[str, str] = {}
    sized = 0
    try:
        with zipfile.ZipFile(io.BytesIO(raw)) as package:
            members = set(package.namelist())
            for name, part in parts.items():
                if part not in members:
                    continue
                ranges = []
                heights: dict[int, tuple[int, bool]] = {}
                hidden_rows: set[int] = set()
                shown_rows: set[int] = set()
                last_row = 0
                columns = []
                layout = _SheetLayout()
                sheet = styles[name] = xlsx_style.SheetStyles(MAX_IMPORT_SLOTS)
                row = 0
                with package.open(part) as handle:
                    for _event, element in ElementTree.iterparse(handle, ("end",)):
                        tag = element.tag.rpartition("}")[2]
                        if tag == "c":
                            sheet.add_cell(element.get("r"), element.get("s"))
                        elif tag in ("v", "t", "f", "r"):
                            sheet.note_value(tag, element)
                        elif tag == "row":
                            row = _row_number(element.get("r"), row)
                            sheet.end_row(row, element.get("s"))
                            layout.in_data = True
                            height = _row_height(element, layout.row_px)
                            if height and row <= MAX_IMPORT_ROWS and sized < MAX_IMPORT_SIZED_ROWS:
                                if row - 1 not in heights:
                                    sized += 1
                                heights[row - 1] = height
                            if row <= MAX_IMPORT_ROWS:
                                last_row = max(last_row, row)
                                if xlsx_style.flag(element.get("hidden")):
                                    hidden_rows.add(row - 1)
                                    shown_rows.discard(row - 1)
                                else:
                                    hidden_rows.discard(row - 1)
                                    if layout.zero_height:
                                        shown_rows.add(row - 1)
                        elif tag == "col" and len(columns) < MAX_IMPORT_COLUMNS:
                            column = _column_size(element, layout.col_px)
                            if column:
                                columns.append(column)
                            sheet.add_column(element.get("min"), element.get("max"), element.get("style"))
                        elif tag == "sheetView":
                            sheet.read_view(element.get("showGridLines"))
                            if not layout.in_data and layout.top_left is None:
                                layout.top_left = _saved_top_left(element.get("topLeftCell"))
                        elif tag == "selection":
                            if not layout.in_data and layout.top_left is None and layout.active is None:
                                layout.active = _cell_ref(element.get("activeCell"))
                        elif tag == "tabColor":
                            sheet.read_tab_color(element)
                        elif tag == "sheetData":
                            layout.in_data = True
                        elif tag == "pane" and not layout.in_data and layout.freeze is None:
                            if element.get("state") in ("frozen", "frozenSplit"):
                                layout.freeze = (
                                    _leading_int(element.get("ySplit")),
                                    _leading_int(element.get("xSplit")),
                                )
                        elif tag == "sheetFormatPr":
                            layout.read_defaults(element)
                        elif tag == "mergeCell":
                            parsed = _parse_merge_ref(element.get("ref"))
                            if parsed:
                                ranges.append(parsed)
                            if len(ranges) > MAX_IMPORT_MERGE_RANGES:
                                frappe.throw(
                                    _(
                                        "That spreadsheet declares more than {0} merged ranges "
                                        "and cannot be imported"
                                    ).format(MAX_IMPORT_MERGE_RANGES),
                                    frappe.ValidationError,
                                )
                        element.clear()
                if ranges:
                    merges[name] = tuple(ranges)
                if layout.zero_height:
                    hidden_rows = set(range(max(DEFAULT_TOTAL_ROWS, last_row))) - shown_rows
                view = _sheet_view(heights, columns, hidden_rows, layout)
                if view:
                    views[name] = view
                if layout.top_left and layout.freeze is None:
                    open_at[name] = layout.top_left
                    if layout.active:
                        active_at[name] = layout.active
    except (zipfile.BadZipFile, KeyError, ElementTree.ParseError):
        return {}, {}, {}, {}, {}
    return merges, views, styles, open_at, active_at


def _row_number(ref: str | None, previous: int) -> int:
    """A `<row>`'s 1-based number: its `r`, or the next one when `r` is absent, as openpyxl reads it."""
    try:
        return int(ref)
    except (TypeError, ValueError):
        return previous + 1


@dataclasses.dataclass
class _SheetLayout:
    """What one worksheet part says about its layout besides its rows and columns.

    `row_px` and `col_px` are the size a row or column without its own takes:
    the grid's, or the sheet's own default once `<sheetFormatPr>` sets one.
    `default_row` and `default_col` are that default, only when the sheet sets it.
    """

    row_px: int = DEFAULT_ROW_PX
    col_px: int = DEFAULT_COL_PX
    default_row: int | None = None
    default_col: int | None = None
    freeze: tuple[int, int] | None = None
    top_left: str | None = None
    active: str | None = None
    in_data: bool = False
    zero_height: bool = False

    def read_defaults(self, element) -> None:
        """Mirrors `_sheetDefaults` in `useExportImport.js`.

        Every Excel file carries `defaultRowHeight`, the natural height of its
        font, so it counts only with `customHeight`, Excel's mark that the
        default was changed. `defaultColWidth` is written only when a default
        is set, so it counts whenever it is present.
        """
        self.zero_height = xlsx_style.flag(element.get("zeroHeight"))
        if xlsx_style.flag(element.get("customHeight")):
            pixels = xlsx_style.round_half_up((_finite(element.get("defaultRowHeight")) or 0) * 4 / 3)
            if pixels and pixels != DEFAULT_ROW_PX:
                self.default_row = self.row_px = max(MIN_ROW_PX, pixels)
        chars = _finite(element.get("defaultColWidth"))
        if chars:
            pixels = xlsx_style.round_half_up(chars * 7 + 5)
            if pixels and pixels != DEFAULT_COL_PX:
                self.default_col = self.col_px = max(MIN_COL_PX, pixels)


def _row_height(element, default: int = DEFAULT_ROW_PX) -> tuple[int, bool] | None:
    """One `<row>`'s height in grid pixels and whether it was set by hand, or None for the default.

    Mirrors `_ingestWorksheet`: ExcelJS takes `ht` in points whenever it is set,
    and `customHeight` decides only whether the row is manual.
    """
    points = _finite(element.get("ht"))
    if not points:
        return None
    pixels = xlsx_style.round_half_up(points * 4 / 3)
    if not pixels or pixels == default or (xlsx_style.flag(element.get("hidden")) and pixels < MIN_ROW_PX):
        return None
    return max(MIN_ROW_PX, pixels), xlsx_style.flag(element.get("customHeight"))


def _column_size(element, default: int = DEFAULT_COL_PX) -> tuple[int, int, int | None, bool] | None:
    """One `<col>` as `(min, max, pixels, hidden)`, pixels None when it sets no width; None if unreadable.

    A `<col>` with no width still claims its columns: ExcelJS lays the ranges
    out in order of `min` and the first range to reach a column owns it.
    """
    try:
        low = int(element.get("min") or "0")
        high = int(element.get("max") or "0")
    except ValueError:
        return None
    hidden = xlsx_style.flag(element.get("hidden"))
    width = element.get("width")
    pixels = None
    if width is not None:
        chars = _finite(width or "0")
        if chars is not None and chars != XLSX_DEFAULT_COL_CHARS:
            pixels = xlsx_style.round_half_up(chars * 7 + 5)
            if not pixels or pixels == default or (hidden and pixels < MIN_COL_PX):
                pixels = None
            else:
                pixels = max(MIN_COL_PX, pixels)
    return low, high, pixels, hidden


def _sheet_view(
    heights: dict[int, tuple[int, bool]],
    columns: list[tuple],
    hidden_rows: set[int],
    layout: _SheetLayout,
) -> dict:
    """One sheet's view in the shape `_ingestWorksheet` writes, or `{}` when the sheet sets no layout.

    Only what the sheet sets is written, so a sheet with no hidden rows, no
    freeze and no default sizes keeps the view it had before those were read.
    """
    widths: dict[str, int] = {}
    hidden_cols: list[int] = []
    count = 1
    for low, high, pixels, hidden in sorted(columns, key=lambda column: column[0]):
        count = max(count, low)
        last = min(high, MAX_IMPORT_COLUMNS)
        if pixels is not None:
            for column in range(count, last + 1):
                widths[str(column - 1)] = pixels
        if hidden:
            hidden_cols.extend(range(count - 1, last))
        count = max(count, last + 1)
    rows = sorted(heights.items())
    view: dict = {}
    if rows or widths:
        view = {
            "colW": widths,
            "rowH": {str(row): pixels for row, (pixels, _manual) in rows},
            "manualRows": [row for row, (_pixels, manual) in rows if manual],
        }
    if hidden_rows:
        view["hiddenRows"] = sorted(hidden_rows)
    if hidden_cols:
        view["hiddenCols"] = hidden_cols
    if layout.freeze and any(layout.freeze):
        view["freezeRows"], view["freezeCols"] = layout.freeze
    if layout.default_row:
        view["defaultRowH"] = layout.default_row
    if layout.default_col:
        view["defaultColW"] = layout.default_col
    return view


def _cell_ref(ref: str | None) -> str:
    """A cell reference like `$c$7` as a plain cell id like `C7`, or `""` when unreadable."""
    found = _TOP_LEFT.fullmatch(ref or "")
    return f"{found.group(1).upper()}{found.group(2)}" if found else ""


def _saved_top_left(ref: str | None) -> str:
    """A `topLeftCell` as a plain cell id like `A50`, or `""` for A1 or anything unreadable."""
    cell = _cell_ref(ref)
    return "" if cell == "A1" else cell


def _leading_int(text: str | None) -> int:
    """`parseInt(text, 10) || 0`, as ExcelJS reads a pane's split, never below zero."""
    return max(0, xlsx_style.parse_int(text) or 0)


def _finite(text: str | None) -> float | None:
    try:
        value = float(text) if text else None
    except ValueError:
        return None
    return value if value is not None and math.isfinite(value) else None


def _parse_merge_ref(ref: str | None) -> tuple | None:
    found = _MERGE_REF.fullmatch((ref or "").strip().upper())
    if not found:
        return None
    column_start = xlsx_style.column_index(found.group(1))
    row_start = int(found.group(2)) - 1
    column_end = xlsx_style.column_index(found.group(3))
    row_end = int(found.group(4)) - 1
    if row_start > row_end or column_start > column_end:
        return None
    return (row_start, column_start, row_end, column_end)
