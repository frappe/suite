# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and Contributors
# See license.txt
"""Sheets' adoption of the Drive content contract (ticket 19, §6.7, §10.7, §14.6).

Adoption was an expand phase. Sheets declared its `ContentTypeSpec` at ticket
19 and `Sheet` gained the `node` Link; ticket 28 linked every row, and ticket
29 made the registry entry and the hook changes together. So `suite/hooks.py`
now names `suite.sheets.drive.SPEC` and points `Sheet`, `Sheet Op Log`, and
`Sheet Collab State` at `suite.drive.framework`. A sheet's history is
`Drive Node Version`; the legacy snapshot doctype is gone.

The classes here:

`TestSheetsDeclaration`   the declaration itself, and the hook entries the app
                          ships. No rows and no database.
`TestSheetsWorkbook`      the xlsx importer, the version envelope, and the media
                          scan, exercised as the pure functions they are.
`TestSheetsAfterActivation`
                          what activation settled: a sheet needs its node.
`TestSheetsInDrive`       the Drive-native lifecycle, versions, purge, media,
                          and satellites.

**A sheet with no node cannot exist any more.** `require_node` holds §5.13 for
a registered doctype (`content.py:757-770`), so the legacy-sheet cases this
module used to carry are gone with the state they described. `activated()`
stays as a name so every call site reads the same, and it is now only the
registry cache drop.

The first two classes are plain `unittest.TestCase`: they mock `frappe.db` where
they need it and run without a site. The last two need real rows.
"""

from __future__ import annotations

import dataclasses
import datetime
import inspect
import io
import json
import pathlib
import random
import time
import unittest
import zipfile
from contextlib import contextmanager
from unittest import mock

import frappe
from frappe.tests import IntegrationTestCase

from suite import drive
from suite import hooks as suite_hooks
from suite.content import log, tables
from suite.drive._core.access import grant
from suite.drive._core.content import clear_registry_cache, governs, spec_for
from suite.drive._core.errors import DriveConflict, DriveForbidden, DriveNotFound
from suite.drive._core.nodes import create_file, create_folder, purge, update
from suite.drive._core.principals import Principals
from suite.drive._core.roots import create_root, purge_root, update_root
from suite.drive._core.versions import restore_version
from suite.drive.framework import satellite_has_permission, satellite_query_conditions
from suite.sheets import content as sheets_content
from suite.sheets import drive as sheets
from suite.sheets import xlsx_style
from suite.sheets.doctype.sheet.storage import decode_sheets_data, encode_sheets_data
from suite.sheets.sync import imports
from suite.sheets.sync.tests.support import keep_new_sheets_on_todays_sync
from suite.sheets.time_zone import user_time_zone
from suite.tests.utils import begin_mcp_call, delete_error_logs, end_mcp_call, ensure_user

USER = "sheets-adoption-user@example.com"
OTHER = "sheets-adoption-other@example.com"

DOCTYPE = "Sheet"
OP_LOG = "Sheet Op Log"
COLLAB_STATE = "Sheet Collab State"


@contextmanager
def activated():
    """Read the registry `suite/hooks.py` ships, and leave nothing behind.

    Ticket 29 registered `suite.sheets.drive.SPEC` and moved the permission
    hooks with it, so there is nothing to inject. The registry is built from
    `drive_content_types` and cached per request, and the cache is dropped on
    the way in and on the way out.
    """
    clear_registry_cache()
    try:
        yield
    finally:
        clear_registry_cache()


def workbook_bytes(build) -> bytes:
    """Render one openpyxl workbook `build` filled in, as xlsx bytes."""
    from openpyxl import Workbook

    book = Workbook()
    build(book)
    output = io.BytesIO()
    book.save(output)
    return output.getvalue()


def sheet_doctype_json() -> dict:
    """The shipped `Sheet` DocType JSON, read from disk rather than a site."""
    path = pathlib.Path(sheets.__file__).parent / "doctype" / "sheet" / "sheet.json"
    return json.loads(path.read_text())


def _doc_perm(role: str) -> dict:
    for row in sheet_doctype_json()["permissions"]:
        if row.get("role") == role:
            return row
    raise AssertionError(f"no DocPerm row for role {role}")


def simple_workbook() -> bytes:
    def build(book):
        sheet = book.active
        sheet.title = "Data"
        sheet["A1"] = "Name"
        sheet["B1"] = "Amount"
        sheet["A2"] = "Widget"
        sheet["B2"] = 42.0
        sheet["B3"] = "=SUM(B2:B2)"

    return workbook_bytes(build)


def engine_fixture(name: str) -> dict:
    """A JSON fixture the editor's xlsx tests also read, from frontend/src/apps/sheets/engine."""
    root = pathlib.Path(__file__).resolve().parents[3]
    return json.loads((root / "frontend/src/apps/sheets/engine" / name).read_text())


def respliced_workbook(**parts: bytes) -> bytes:
    """A real xlsx package with named members replaced verbatim.

    openpyxl writes a valid package; this swaps one part for a hostile one, so
    every test below starts from a file Excel would open.
    """
    book = workbook_bytes(lambda book: book.active.__setitem__("A1", "x"))
    source = zipfile.ZipFile(io.BytesIO(book))
    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as package:
        for item in source.namelist():
            package.writestr(item, parts.get(item, source.read(item)))
    return output.getvalue()


def _reordered_tabs(raw: bytes, order: list[str]) -> bytes:
    """Rewrite `xl/workbook.xml` so the tab order differs from the part order.

    Excel does this whenever a tab is dragged: the `<sheet>` elements move and
    `sheet1.xml` stays where it is.
    """
    from xml.etree import ElementTree

    namespace = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    ElementTree.register_namespace("", namespace)
    source = zipfile.ZipFile(io.BytesIO(raw))
    tree = ElementTree.fromstring(source.read("xl/workbook.xml"))
    sheets_element = tree.find(f"{{{namespace}}}sheets")
    by_name = {element.get("name"): element for element in list(sheets_element)}
    for element in list(sheets_element):
        sheets_element.remove(element)
    for name in order:
        sheets_element.append(by_name[name])
    rewritten = ElementTree.tostring(tree, encoding="UTF-8", xml_declaration=True)

    output = io.BytesIO()
    with zipfile.ZipFile(output, "w", zipfile.ZIP_DEFLATED) as package:
        for item in source.namelist():
            package.writestr(item, rewritten if item == "xl/workbook.xml" else source.read(item))
    return output.getvalue()


def worksheet_xml(body: str) -> bytes:
    return (
        '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>'
        '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
        f"{body}</worksheet>"
    ).encode()


class TestSheetsDeclaration(unittest.TestCase):
    """What §10.7 fixes about Sheets, and the hook entries ticket 29 installed."""

    def test_a_sheet_has_no_default_export_and_no_export_at_all(self):
        """§10.7: Sheets stays hidden over WebDAV for this release."""
        self.assertIsNone(sheets.SPEC.default_export)
        self.assertIsNone(sheets.SPEC.export)
        self.assertEqual(sheets.SPEC.export_formats, ())

    def test_no_remap_media_because_a_body_names_no_media_yet(self):
        """Declaring a no-op would let a copy carry media nothing names (§8.9)."""
        self.assertIsNone(sheets.SPEC.remap_media)

    def test_the_open_baseline_row_still_carries_every_legacy_right(self):
        """§10.4 needs the row open; it does not need it narrower than before.

        A Frappe permission hook can only deny, so the owner rule comes from
        the MANAGE grant Build wrote on the owner's own node, and
        `doc_has_permission` reads it. A right this row drops is a right no
        hook can return: `share_sheet` asks `ptype="share"` and
        `frappe.share.check_share_permission` asks it again
        (`frappe/share.py:239`), so dropping `share` here refuses the owner.
        """
        baseline = _doc_perm("All")
        for right in ("read", "write", "create", "delete", "share", "export", "print", "email", "report"):
            self.assertEqual(baseline.get(right), 1, f"the `All` row must keep `{right}`")

    def test_the_open_baseline_row_no_longer_restricts_itself_to_the_owner(self):
        self.assertNotIn("if_owner", _doc_perm("All"))

    def test_guest_reads_only_through_a_link_grant(self):
        guest = _doc_perm("Guest")
        self.assertEqual(guest.get("read"), 1)
        for right in ("write", "create", "delete", "share"):
            self.assertNotIn(right, guest)

    def test_the_declaration_is_registered(self):
        """README execution rules: stage the registry after the node links
        exist. Ticket 28 wrote them and `refuse_unlinked_documents` is what
        holds the ordering on a real migration."""
        self.assertIn("suite.sheets.drive.SPEC", suite_hooks.drive_content_types)

    def test_both_sheet_permission_hooks_are_now_the_framework_s(self):
        self.assertEqual(suite_hooks.has_permission[DOCTYPE], "suite.drive.framework.doc_has_permission")
        self.assertEqual(
            suite_hooks.permission_query_conditions[DOCTYPE],
            "suite.drive.framework.doc_query_conditions",
        )

    def test_both_satellites_take_the_framework_s_satellite_hooks(self):
        """`Sheet Collab State` had no entry at all before ticket 29, so it
        gains both rather than moving them."""
        for doctype in (OP_LOG, COLLAB_STATE):
            with self.subTest(doctype=doctype):
                self.assertEqual(
                    suite_hooks.has_permission[doctype],
                    "suite.drive.framework.satellite_has_permission",
                )
                self.assertEqual(
                    suite_hooks.permission_query_conditions[doctype],
                    "suite.drive.framework.satellite_query_conditions",
                )

    def test_the_registry_answers_with_exactly_this_declaration(self):
        with activated():
            self.assertTrue(governs(DOCTYPE))
            self.assertIs(spec_for(DOCTYPE), sheets.SPEC)

    def test_the_declaration_is_frozen_so_nothing_can_edit_it_at_runtime(self):
        with self.assertRaises(dataclasses.FrozenInstanceError):
            sheets.SPEC.default_export = "xlsx"

    def test_the_drive_entry_points_keep_the_argument_order_this_module_calls(self):
        """Pin the leading positionals, because a swap here is silent.

        `nodes` and `versions` take `Principals` first; `grant` takes it
        fourth; the two framework hooks take `user` first because Frappe calls
        them that way (`frappe/model/db_query.py:1343`). Passing a node where
        `Principals` belongs reaches the database as a filter and fails deep
        inside the query builder, far from the call that made the mistake.
        """
        expected = {
            create_file: ["principals", "parent", "title"],
            create_folder: ["principals", "parent", "title"],
            update: ["principals", "node"],
            purge: ["principals", "node"],
            restore_version: ["principals", "node", "seq"],
            grant: ["node_id", "principal", "role", "principals"],
            satellite_query_conditions: ["user", "doctype"],
            satellite_has_permission: ["doc", "ptype", "user", "debug"],
        }
        for function, leading in expected.items():
            with self.subTest(function=function.__name__):
                parameters = list(inspect.signature(function).parameters)
                self.assertEqual(parameters[: len(leading)], leading)


class TestSheetsWorkbook(unittest.TestCase):
    """The importer, the version envelope, and the media scan. No database."""

    def _frappe(self, **db):
        """Replace `suite.sheets.drive.frappe` — nothing here reads a row.

        `frappe.db` is an unbound proxy outside a request, so the module's own
        reference is what gets replaced, exactly as the other Sheets unit tests
        do it.
        """
        patcher = mock.patch("suite.sheets.drive.frappe")
        patched = patcher.start()
        self.addCleanup(patcher.stop)
        patched.ValidationError = ValueError
        patched.DoesNotExistError = LookupError
        patched.throw.side_effect = lambda msg, exc=Exception: (_ for _ in ()).throw(exc(msg))
        for name, value in db.items():
            getattr(patched.db, name).return_value = value
        return patched

    def test_version_bytes_carries_the_workbook_and_the_head_seq(self):
        self._frappe(get_value=frappe._dict(sheets_data=None, head_seq=7))
        stream, mime = sheets.version_bytes("SH-1")
        self.assertEqual(mime, "application/json")
        payload = json.loads(stream.read())
        self.assertEqual(payload["schema"], "sheet/1")
        self.assertEqual(payload["head_seq"], 7)
        self.assertEqual(payload["sheets_data"], "{}")

    def test_version_bytes_decodes_the_stored_envelope(self):
        stored = encode_sheets_data(json.dumps({"sheet": {"v": 2}}))
        self._frappe(get_value=frappe._dict(sheets_data=stored, head_seq=1))
        stream, _mime = sheets.version_bytes("SH-1")
        payload = json.loads(stream.read())
        self.assertEqual(json.loads(payload["sheets_data"]), {"sheet": {"v": 2}})

    def test_a_payload_that_is_not_a_sheet_envelope_is_refused_whole(self):
        """A truncated workbook would read as an empty one, so it is refused."""
        self._frappe()
        for raw in (
            b"",
            b"not json",
            json.dumps({"sheets_data": "{}"}).encode(),
            json.dumps({"schema": "deck/1", "sheets_data": "{}"}).encode(),
        ):
            with self.subTest(raw=raw), self.assertRaises(Exception):
                sheets._version_payload(raw)

    def test_a_payload_whose_workbook_is_not_json_is_refused(self):
        self._frappe()
        raw = json.dumps({"schema": "sheet/1", "sheets_data": "{oops"}).encode()
        with self.assertRaises(Exception):
            sheets._version_payload(raw)

    def test_a_valid_payload_survives_the_round_trip(self):
        self._frappe()
        raw = json.dumps({"schema": "sheet/1", "sheets_data": '{"a":1}', "head_seq": 3}).encode()
        self.assertEqual(sheets._version_payload(raw), {"sheets_data": '{"a":1}', "head_seq": 3})

    def test_a_missing_head_seq_reads_as_zero_rather_than_failing(self):
        self._frappe()
        raw = json.dumps({"schema": "sheet/1", "sheets_data": "{}"}).encode()
        self.assertEqual(sheets._version_payload(raw)["head_seq"], 0)

    def _used(self, body: dict | str) -> set[str]:
        stored = encode_sheets_data(body if isinstance(body, str) else json.dumps(body))
        self._frappe(get_value=stored)
        return sheets.used_nodes("SH-1")

    def test_it_reports_every_id_shaped_token_at_every_depth(self):
        found = self._used({"sheet": {"sheets": {"Data": {"rows": {"0": ["nodeone", {"src": "nodetwo"}]}}}}})
        self.assertIn("nodeone", found)
        self.assertIn("nodetwo", found)

    def test_it_over_reports_rather_than_letting_the_sweep_trash_live_media(self):
        """§10.6 trashes what the app does not report, so a plain word costs nothing."""
        self.assertIn("total", self._used({"sheet": {"sheets": {"Data": {"rows": {"0": ["total"]}}}}}))

    def test_a_token_no_node_id_can_be_is_not_reported(self):
        found = self._used({"cells": ["=SUM(A1:A2)", "https://example.com/x", "a b", ""]})
        self.assertNotIn("=SUM(A1:A2)", found)
        self.assertNotIn("https://example.com/x", found)
        self.assertNotIn("a b", found)

    def test_an_unreadable_body_reports_what_it_can_read_instead_of_raising(self):
        """One bad row must not stop the daily pass."""
        self._frappe(get_value="{oops nodeone")
        self.assertIn("nodeone", sheets.used_nodes("SH-1"))

    def test_a_sheet_that_is_gone_names_nothing(self):
        self._frappe(get_value=None, exists=False)
        self.assertEqual(sheets.used_nodes("SH-1"), set())

    def _import(self, raw: bytes) -> dict:
        self._frappe()
        return json.loads(sheets._workbook_from_xlsx(raw))

    def test_it_writes_the_version_two_pack_the_client_reads(self):
        packed = self._import(simple_workbook())["sheet"]
        self.assertEqual(packed["v"], 2)
        self.assertEqual(packed["current"], "Data")
        self.assertEqual(list(packed["sheets"]), ["Data"])

    def test_cells_arrive_row_major_at_their_own_columns(self):
        rows = self._import(simple_workbook())["sheet"]["sheets"]["Data"]["rows"]
        self.assertEqual(rows["0"], ["Name", "Amount"])
        self.assertEqual(rows["1"], ["Widget", "42"])

    def test_a_formula_keeps_its_leading_equals(self):
        rows = self._import(simple_workbook())["sheet"]["sheets"]["Data"]["rows"]
        self.assertEqual(rows["2"], [None, "=SUM(B2:B2)"])

    def test_every_worksheet_becomes_a_sub_sheet(self):
        def build(book):
            book.active.title = "First"
            book.active["A1"] = "a"
            second = book.create_sheet("Second")
            second["A1"] = "b"

        packed = self._import(workbook_bytes(build))["sheet"]
        self.assertEqual(list(packed["sheets"]), ["First", "Second"])
        self.assertEqual(packed["current"], "First")

    def test_a_whole_float_arrives_as_an_integer_string_like_the_browser(self):
        def build(book):
            book.active["A1"] = 42.0
            book.active["A2"] = 42.5

        rows = self._import(workbook_bytes(build))["sheet"]["sheets"]["Sheet"]["rows"]
        self.assertEqual(rows["0"], ["42"])
        self.assertEqual(rows["1"], ["42.5"])

    def test_a_boolean_arrives_as_the_engine_spells_it(self):
        def build(book):
            book.active["A1"] = True
            book.active["A2"] = False

        rows = self._import(workbook_bytes(build))["sheet"]["sheets"]["Sheet"]["rows"]
        self.assertEqual([rows["0"][0], rows["1"][0]], ["TRUE", "FALSE"])

    def test_a_date_arrives_as_the_iso_text_the_engine_reads_back(self):
        def build(book):
            book.active["A1"] = datetime.datetime(2026, 9, 6)
            book.active["A2"] = datetime.datetime(2026, 9, 6, 13, 30, 5)

        rows = self._import(workbook_bytes(build))["sheet"]["sheets"]["Sheet"]["rows"]
        self.assertEqual(rows["0"], ["2026-09-06"])
        self.assertEqual(rows["1"], ["2026-09-06 13:30:05"])

    def test_merges_come_across_as_the_master_and_slave_maps(self):
        def build(book):
            sheet = book.active
            sheet.title = "Data"
            sheet["A1"] = "banner"
            sheet.merge_cells("A1:C2")

        merged = self._import(workbook_bytes(build))["merge"]["Data"]
        self.assertEqual(merged["masterMap"], {"A1": {"rowSpan": 2, "colSpan": 3, "r": 0, "c": 0}})
        self.assertEqual(sorted(merged["slaveMap"]), ["A2", "B1", "B2", "C1", "C2"])
        self.assertEqual(set(merged["slaveMap"].values()), {"A1"})

    def test_a_workbook_with_no_merges_writes_null_like_the_client_does(self):
        self.assertIsNone(self._import(simple_workbook())["merge"])

    def test_merges_stay_with_their_own_worksheet(self):
        def build(book):
            first = book.active
            first.title = "First"
            first["A1"] = "x"
            second = book.create_sheet("Second")
            second["A1"] = "y"
            second.merge_cells("A1:B1")

        merged = self._import(workbook_bytes(build))["merge"]
        self.assertEqual(list(merged), ["Second"])

    def test_a_number_format_travels_as_the_engine_s_format_string(self):
        def build(book):
            sheet = book.active
            sheet.title = "Data"
            sheet["A1"] = 0.125
            sheet["A1"].number_format = "0.00%"
            sheet["A2"] = datetime.datetime(2026, 9, 6)
            sheet["A2"].number_format = "yyyy-mm-dd"
            sheet["A3"] = "text"
            sheet["A3"].number_format = "@"

        cells = self._import(workbook_bytes(build))["formats"]["Data"]["cells"]
        self.assertEqual(cells["A1"], {"numberFormat": "percentage"})
        self.assertEqual(cells["A2"], {"numberFormat": "date:ymd"})
        self.assertEqual(cells["A3"], {"numberFormat": "text"})

    def test_a_general_format_is_not_recorded_at_all(self):
        self.assertEqual(self._import(simple_workbook())["formats"]["Data"]["cells"], {})

    def test_an_unknown_format_code_is_preserved_verbatim(self):
        def build(book):
            book.active.title = "Data"
            book.active["A1"] = 1
            book.active["A1"].number_format = '"€"#,##0.00'

        cells = self._import(workbook_bytes(build))["formats"]["Data"]["cells"]
        self.assertEqual(cells["A1"], {"numberFormat": 'custom:"€"#,##0.00'})

    def test_a_file_openpyxl_cannot_read_is_refused_with_a_plain_message(self):
        self._frappe()
        with self.assertRaises(sheets.UnreadableWorkbook):
            sheets._workbook_from_xlsx(b"this is not a spreadsheet")

    def test_a_zip_that_is_not_a_workbook_is_refused_too(self):
        self._frappe()
        buffer = io.BytesIO()
        with zipfile.ZipFile(buffer, "w") as package:
            package.writestr("hello.txt", "hi")
        with self.assertRaises(sheets.UnreadableWorkbook):
            sheets._workbook_from_xlsx(buffer.getvalue())

    def test_the_number_format_table_maps_both_ways_the_client_does(self):
        cases = {
            "": "",
            "General": "",
            "@": "text",
            "dd/mm/yyyy": "date:dmy",
            "hh:mm:ss": "time:hms",
            "yyyy-mm-dd hh:mm": "datetime:ymd_hm",
            "0.00%": "percentage",
            "0.0%": "percentage:1",
            "#,##0": "number",
            "#,##0.00": "number:2",
        }
        for code, expected in cases.items():
            with self.subTest(code=code):
                self.assertEqual(xlsx_style.number_format(code), expected)

    def test_a_quoted_or_escaped_percent_does_not_scale_the_value(self):
        self.assertTrue(xlsx_style.number_format('#,##0"%"').startswith("custom:"))
        self.assertTrue(xlsx_style.number_format("#,##0\\%").startswith("custom:"))

    def test_one_merge_range_cannot_expand_into_the_whole_grid(self):
        """`A1:XFD1048576` is legal, is 4 KB on the wire, and covers 17e9 cells.

        Before the bound, `_merge_slice` wrote one `slaveMap` entry for each of
        them: measured, that took a worker past 2 GB in 20 seconds.
        """
        evil = respliced_workbook(
            **{
                "xl/worksheets/sheet1.xml": worksheet_xml(
                    '<sheetData><row r="1"><c r="A1" t="inlineStr">'
                    "<is><t>x</t></is></c></row></sheetData>"
                    '<mergeCells count="1"><mergeCell ref="A1:XFD1048576"/></mergeCells>'
                )
            }
        )
        self._frappe()
        with self.assertRaises(ValueError) as refusal:
            sheets._workbook_from_xlsx(evil)
        self.assertIn("merges more than", str(refusal.exception))

    def test_a_sparse_row_cannot_allocate_the_columns_it_skips(self):
        """A row is a dense list, so one cell at XFD costs 16384 slots.

        `MAX_IMPORT_CELLS` counts values, not slots, so 20000 cells in a 105 KB
        file allocated 327 million of them: measured, past 2 GB in 8 seconds.
        """
        rows = "".join(
            f'<row r="{r}"><c r="XFD{r}" t="inlineStr"><is><t>v</t></is></c></row>' for r in range(1, 501)
        )
        evil = respliced_workbook(
            **{"xl/worksheets/sheet1.xml": worksheet_xml(f"<sheetData>{rows}</sheetData>")}
        )
        self._frappe()
        with self.assertRaises(ValueError) as refusal:
            sheets._workbook_from_xlsx(evil)
        self.assertIn("too sparse", str(refusal.exception))

    def test_a_wide_but_honest_row_is_not_refused(self):
        def build(book):
            for column in range(1, 51):
                book.active.cell(row=1, column=column, value=column)

        rows = self._import(workbook_bytes(build))["sheet"]["sheets"]["Sheet"]["rows"]
        self.assertEqual(len(rows["0"]), 50)

    def test_a_package_that_claims_to_expand_past_the_bound_is_refused(self):
        """A zip bomb is small on the wire and large once inflated."""
        evil = respliced_workbook(
            **{"xl/worksheets/sheet1.xml": worksheet_xml("<sheetData/>") + b" " * (2 * 1024 * 1024)}
        )
        self._frappe()
        with mock.patch.object(sheets, "MAX_IMPORT_UNZIPPED", 64 * 1024):
            with self.assertRaises(ValueError) as refusal:
                sheets._workbook_from_xlsx(evil)
        self.assertIn("expands to more than", str(refusal.exception))

    def test_a_part_carrying_a_document_type_declaration_is_refused(self):
        """`xml.etree.ElementTree` expands internal entities, so a DTD is a bomb.

        A spreadsheet never carries one, so its presence is the whole check.
        """
        bomb = (
            b'<?xml version="1.0"?>'
            b'<!DOCTYPE worksheet [<!ENTITY a "aaaaaaaaaa">'
            b'<!ENTITY b "&a;&a;&a;&a;&a;&a;&a;&a;&a;&a;">]>'
            b'<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">'
            b"<sheetData/></worksheet>"
        )
        evil = respliced_workbook(**{"xl/worksheets/sheet1.xml": bomb})
        self._frappe()
        with self.assertRaises(sheets.UnreadableWorkbook):
            sheets._workbook_from_xlsx(evil)

    def test_a_merge_lands_on_its_own_worksheet_whatever_the_part_order(self):
        """Part numbering does not track tab order once a tab is moved.

        Pairing `sheetnames` with the parts sorted by suffix gave Beta's merge
        to Gamma. The workbook's own relationship is the authority.
        """

        def build(book):
            book.active.title = "Gamma"
            book.active["A1"] = "g"
            book.create_sheet("Alpha")["A1"] = "a"
            beta = book.create_sheet("Beta")
            beta["A1"] = "b"
            beta.merge_cells("A1:B1")

        raw = workbook_bytes(build)
        source = zipfile.ZipFile(io.BytesIO(raw))
        merged = self._import(_reordered_tabs(raw, ["Beta", "Gamma", "Alpha"]))["merge"]
        self.assertIn("xl/worksheets/sheet3.xml", source.namelist())
        self.assertEqual(list(merged), ["Beta"])
        self.assertEqual(merged["Beta"]["slaveMap"]["B1"], "A1")

    def test_a_workbook_that_declares_too_many_merge_ranges_is_refused(self):
        many = "".join(f'<mergeCell ref="A{r}:B{r}"/>' for r in range(1, 12))
        evil = respliced_workbook(
            **{
                "xl/worksheets/sheet1.xml": worksheet_xml(
                    '<sheetData><row r="1"><c r="A1" t="inlineStr">'
                    "<is><t>x</t></is></c></row></sheetData>"
                    f'<mergeCells count="11">{many}</mergeCells>'
                )
            }
        )
        self._frappe()
        with mock.patch.object(sheets, "MAX_IMPORT_MERGE_RANGES", 10):
            with self.assertRaises(ValueError) as refusal:
                sheets._workbook_from_xlsx(evil)
        self.assertIn("merged ranges", str(refusal.exception))

    def test_custom_row_heights_arrive_in_the_editor_s_pixels(self):
        def build(book):
            sheet = book.active
            sheet.title = "Data"
            sheet["A1"] = "x"
            sheet.row_dimensions[2].height = 30
            sheet.row_dimensions[3].height = 60

        view = self._import(workbook_bytes(build))["view"]["Data"]
        self.assertEqual(view["rowH"], {"1": 40, "2": 80})
        self.assertEqual(view["manualRows"], [1, 2])

    def test_custom_column_widths_arrive_in_the_editor_s_pixels(self):
        def build(book):
            sheet = book.active
            sheet.title = "Data"
            sheet["A1"] = "x"
            sheet.column_dimensions["B"].width = 20
            sheet.column_dimensions["D"].width = 5

        view = self._import(workbook_bytes(build))["view"]["Data"]
        self.assertEqual(view["colW"], {"1": 145, "3": 40})

    def test_a_workbook_with_no_sizes_writes_no_view_for_the_sheet(self):
        self.assertEqual(self._import(simple_workbook())["view"], {})

    def test_sizes_follow_the_editor_s_rules(self):
        """The rules `_ingestWorksheet` applies to what ExcelJS reads.

        A height counts whenever `ht` is set and is manual only with
        `customHeight`. A width counts whenever `width` is set and is not
        Excel's default of 9 characters. A size that rounds to the grid's default
        is left out, a hidden size under the grid's minimum is dropped, and any
        other is raised to that minimum.
        """
        evil = respliced_workbook(
            **{
                "xl/worksheets/sheet1.xml": worksheet_xml(
                    "<cols>"
                    '<col min="1" max="3" width="20" customWidth="1"/>'
                    '<col min="5" max="5" width="9" customWidth="1"/>'
                    '<col min="6" max="6" style="0"/>'
                    '<col min="7" max="7" width="1" hidden="1"/>'
                    '<col min="8" max="8" width="2"/>'
                    '<col min="9" max="9" width="16.43"/>'
                    "</cols>"
                    "<sheetData>"
                    '<row r="1" ht="21"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row>'
                    '<row r="2" ht="30"/>'
                    '<row r="3" ht="5" hidden="1" customHeight="1"/>'
                    '<row r="4" ht="6" customHeight="true"/>'
                    '<row r="5" ht="0" customHeight="1"/>'
                    "</sheetData>"
                )
            }
        )
        view = self._import(evil)["view"]["Sheet"]
        self.assertEqual(view["colW"], {"0": 145, "1": 145, "2": 145, "7": 30})
        self.assertEqual(view["rowH"], {"1": 40, "3": 16})
        self.assertEqual(view["manualRows"], [3])

    def test_overlapping_columns_take_the_first_range_like_exceljs(self):
        evil = respliced_workbook(
            **{
                "xl/worksheets/sheet1.xml": worksheet_xml(
                    '<cols><col min="3" max="4" width="30"/><col min="1" max="3" width="20"/></cols>'
                    '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row></sheetData>'
                )
            }
        )
        view = self._import(evil)["view"]["Sheet"]
        self.assertEqual(view["colW"], {"0": 145, "1": 145, "2": 145, "3": 215})

    def test_a_column_range_cannot_reach_past_the_last_column(self):
        evil = respliced_workbook(
            **{
                "xl/worksheets/sheet1.xml": worksheet_xml(
                    '<cols><col min="1" max="999999999" width="20"/></cols>'
                    '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row></sheetData>'
                )
            }
        )
        view = self._import(evil)["view"]["Sheet"]
        self.assertEqual(len(view["colW"]), 16384)

    def test_sizes_past_the_bounds_are_dropped_and_the_file_still_imports(self):
        evil = respliced_workbook(
            **{
                "xl/worksheets/sheet1.xml": worksheet_xml(
                    '<cols><col min="1" max="1" width="20"/><col min="2" max="2" width="20"/>'
                    '<col min="3" max="3" width="20"/></cols>'
                    '<sheetData><row r="1" ht="30"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row>'
                    '<row r="1" ht="45"/><row r="2" ht="30"/><row r="3" ht="30"/></sheetData>'
                )
            }
        )
        with (
            mock.patch.object(sheets, "MAX_IMPORT_SIZED_ROWS", 2),
            mock.patch.object(sheets, "MAX_IMPORT_COLUMNS", 2),
        ):
            workbook = self._import(evil)
        view = workbook["view"]["Sheet"]
        self.assertEqual(view["rowH"], {"0": 60, "1": 40})
        self.assertEqual(view["colW"], {"0": 145, "1": 145})
        self.assertEqual(workbook["sheet"]["sheets"]["Sheet"]["rows"]["0"], ["x"])

    def test_sizes_stay_with_their_own_worksheet_whatever_the_part_order(self):
        def build(book):
            book.active.title = "Gamma"
            book.active["A1"] = "g"
            book.create_sheet("Alpha")["A1"] = "a"
            beta = book.create_sheet("Beta")
            beta["A1"] = "b"
            beta.row_dimensions[1].height = 45

        views = self._import(_reordered_tabs(workbook_bytes(build), ["Beta", "Gamma", "Alpha"]))["view"]
        self.assertEqual(list(views), ["Beta"])
        self.assertEqual(views["Beta"]["rowH"], {"0": 60})

    def _layout(self, body: str) -> dict:
        return self._import(respliced_workbook(**{"xl/worksheets/sheet1.xml": worksheet_xml(body)}))["view"]

    def test_hidden_rows_and_columns_arrive_as_the_editor_reads_them(self):
        view = self._layout(
            '<cols><col min="2" max="3" hidden="1"/><col min="3" max="4" width="20" hidden="true"/>'
            '<col min="6" max="6" width="20"/></cols>'
            '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row>'
            '<row r="3" hidden="1"/><row r="5" ht="30" hidden="true"/><row r="6" hidden="0"/></sheetData>'
        )["Sheet"]
        self.assertEqual(view["hiddenCols"], [1, 2, 3])
        self.assertEqual(view["hiddenRows"], [2, 4])
        self.assertEqual(view["rowH"], {"4": 40})
        self.assertEqual(view["colW"], {"3": 145, "5": 145})

    def test_a_frozen_pane_arrives_as_the_freeze(self):
        def build(book):
            sheet = book.active
            sheet.title = "Data"
            sheet["A1"] = "x"
            sheet.freeze_panes = "C4"

        view = self._import(workbook_bytes(build))["view"]["Data"]
        self.assertEqual((view["freezeRows"], view["freezeCols"]), (3, 2))

    def test_only_a_frozen_pane_freezes_and_the_first_one_wins(self):
        cell = '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row></sheetData>'
        split = self._layout(
            '<sheetViews><sheetView workbookViewId="0"><pane xSplit="1200" ySplit="900"/></sheetView></sheetViews>'
            + cell
        )
        self.assertEqual(split, {})
        frozen = self._layout(
            '<sheetViews><sheetView workbookViewId="0"><pane ySplit="2" state="frozenSplit"/></sheetView>'
            '<sheetView workbookViewId="1"><pane xSplit="4" ySplit="5" state="frozen"/></sheetView></sheetViews>'
            + cell
        )["Sheet"]
        self.assertEqual((frozen["freezeRows"], frozen["freezeCols"]), (2, 0))

    def test_the_cell_a_sheet_was_saved_scrolled_to_comes_beside_its_view(self):
        cell = '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row></sheetData>'

        def imported(views: str) -> dict:
            return self._import(
                respliced_workbook(**{"xl/worksheets/sheet1.xml": worksheet_xml(views + cell)})
            )

        def viewed(attrs: str, inner: str = "") -> str:
            return f'<sheetViews><sheetView workbookViewId="0"{attrs}>{inner}</sheetView></sheetViews>'

        scrolled = imported(viewed(' topLeftCell="A50"', '<selection activeCell="B52"/>'))
        self.assertEqual(scrolled["openAt"], {"Sheet": "A50"})
        self.assertEqual(scrolled["activeAt"], {"Sheet": "B52"})
        self.assertEqual(scrolled["view"], {})
        self.assertEqual(imported(viewed(' topLeftCell="$c$7"'))["openAt"], {"Sheet": "C7"})
        self.assertNotIn("activeAt", imported(viewed(' topLeftCell="$c$7"')))
        two = (
            '<sheetViews><sheetView workbookViewId="0" topLeftCell="A50"/>'
            '<sheetView workbookViewId="1"><selection activeCell="B52"/></sheetView></sheetViews>'
        )
        self.assertNotIn("activeAt", imported(two))

        frozen = imported(viewed(' topLeftCell="A50"', '<pane ySplit="2" topLeftCell="A60" state="frozen"/>'))
        self.assertEqual(frozen["view"]["Sheet"]["freezeRows"], 2)
        second = '<sheetViews><sheetView workbookViewId="0"/><sheetView workbookViewId="1" topLeftCell="A50"/></sheetViews>'
        for workbook in (
            frozen,
            imported(""),
            imported(viewed(' topLeftCell="A1"')),
            imported(viewed(' topLeftCell="nowhere"')),
            imported(second),
            imported(viewed("", '<selection activeCell="B52"/>')),
        ):
            self.assertNotIn("openAt", workbook)
            self.assertNotIn("activeAt", workbook)

    def test_a_default_row_height_counts_only_when_excel_marks_it_changed(self):
        cell = '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row></sheetData>'
        self.assertEqual(self._layout('<sheetFormatPr defaultRowHeight="30"/>' + cell), {})
        self.assertEqual(self._layout('<sheetFormatPr defaultRowHeight="21" customHeight="1"/>' + cell), {})
        view = self._layout('<sheetFormatPr defaultRowHeight="30" customHeight="1"/>' + cell)["Sheet"]
        self.assertEqual(view, {"defaultRowH": 40})

    def test_a_default_column_width_counts_whenever_the_file_sets_one(self):
        cell = '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row></sheetData>'
        self.assertEqual(self._layout('<sheetFormatPr defaultRowHeight="15"/>' + cell), {})
        self.assertEqual(
            self._layout('<sheetFormatPr defaultRowHeight="15" defaultColWidth="16.43"/>' + cell), {}
        )
        view = self._layout('<sheetFormatPr defaultRowHeight="15" defaultColWidth="2"/>' + cell)["Sheet"]
        self.assertEqual(view, {"defaultColW": 30})

    def test_rows_hidden_by_default_hide_every_row_the_file_does_not_list(self):
        view = self._layout(
            '<sheetFormatPr defaultRowHeight="15" zeroHeight="1"/>'
            '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row>'
            '<row r="3" ht="30" customHeight="1"/><row r="4" hidden="1"/><row r="6"/></sheetData>'
        )["Sheet"]
        self.assertEqual(view["hiddenRows"], [r for r in range(1000) if r not in (0, 2, 5)])
        self.assertEqual(view["rowH"], {"2": 40})

    def test_rows_hidden_by_default_reach_the_last_row_the_file_lists(self):
        view = self._layout(
            '<sheetFormatPr defaultRowHeight="15" zeroHeight="true"/>'
            '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row>'
            '<row r="1500"/></sheetData>'
        )["Sheet"]
        self.assertEqual(view["hiddenRows"], [r for r in range(1500) if r not in (0, 1499)])

    def test_the_layout_fixture_imports_as_the_editor_imports_it(self):
        fixture = engine_fixture("xlsx-layout.fixture.json")
        self.assertEqual(self._layout(fixture["worksheet"])["Sheet"], fixture["view"])

    def test_the_style_fixture_imports_as_the_editor_imports_it(self):
        fixture = engine_fixture("xlsx-style.fixture.json")
        imported = self._import(self._style_fixture_workbook())
        self.assertEqual(
            {
                "formats": imported["formats"]["Sheet"],
                "hiddenGridlines": imported.get("hiddenGridlines"),
                "tabColors": imported.get("tabColors"),
            },
            fixture["imported"],
        )

    def _style_fixture_workbook(self) -> bytes:
        fixture = engine_fixture("xlsx-style.fixture.json")
        return respliced_workbook(
            **{
                "xl/styles.xml": fixture["styles"].encode(),
                "xl/theme/theme1.xml": fixture["theme"].encode(),
                "xl/worksheets/sheet1.xml": worksheet_xml(fixture["worksheet"]),
            }
        )

    def test_a_file_with_no_styles_imports_only_excels_bottom_alignment(self):
        imported = self._import(simple_workbook())
        self.assertNotIn("hiddenGridlines", imported)
        self.assertNotIn("tabColors", imported)
        self.assertEqual(
            imported["formats"],
            {
                "Data": {
                    "cells": {},
                    "cols": {"0": {"valign": "bottom"}, "1": {"valign": "bottom"}},
                    "rows": {},
                }
            },
        )

    def test_a_cell_with_no_vertical_alignment_sits_at_the_bottom(self):
        formats = self._styled_sheet(
            '<cols><col min="2" max="3" width="9" style="4"/></cols>'
            '<sheetData><row r="1"><c r="A1" s="1"><v>1</v></c><c r="B1"><v>1</v></c>'
            '<c r="C1" s="5"><v>1</v></c><c r="D1" s="4"><v>1</v></c><c r="E1"><v>1</v></c></row></sheetData>'
        )
        self.assertEqual(
            formats["cols"],
            {
                "0": {"valign": "bottom"},
                "1": {"align": "center", "valign": "middle", "textWrap": "wrap"},
                "2": {"align": "center", "valign": "middle", "textWrap": "wrap"},
                "3": {"valign": "bottom"},
                "4": {"valign": "bottom"},
            },
        )
        self.assertNotIn("valign", formats["cells"]["A1"])
        self.assertEqual(formats["cells"]["C1"]["valign"], "top")
        self.assertEqual(formats["cells"]["D1"]["valign"], "middle")

    def test_styles_that_put_the_workbook_over_the_limit_are_dropped(self):
        styled = sheets._workbook_from_xlsx(self._style_fixture_workbook())
        with mock.patch.object(sheets, "MAX_SHEETS_DATA_BYTES", len(styled.encode()) - 1):
            imported = self._import(self._style_fixture_workbook())
        self.assertEqual(
            imported["formats"]["Sheet"],
            {"cells": {"C2": {"numberFormat": "percentage:1"}}, "cols": {}, "rows": {}},
        )
        self.assertEqual(imported["hiddenGridlines"], {"Sheet": True})
        self.assertEqual(imported["tabColors"], {"Sheet": "#00b050"})

    def test_styles_past_the_cell_bound_are_dropped(self):
        with mock.patch.object(sheets, "MAX_IMPORT_CELLS", 10):
            imported = self._import(self._style_fixture_workbook())
        self.assertEqual(
            imported["formats"]["Sheet"],
            {"cells": {"C2": {"numberFormat": "percentage:1"}}, "cols": {}, "rows": {}},
        )

    def test_styles_whose_json_would_not_fit_are_never_built(self):
        """A styled row reaches every column up to its last cell, so a small file can style many cells."""
        rows = "".join(
            f'<row r="{r}" s="7" customFormat="1"><c r="CV{r}" t="inlineStr"><is><t>v</t></is></c></row>'
            for r in range(1, 1001)
        )
        raw = respliced_workbook(
            **{
                "xl/styles.xml": engine_fixture("xlsx-style.fixture.json")["styles"].encode(),
                "xl/worksheets/sheet1.xml": worksheet_xml(f"<sheetData>{rows}</sheetData>"),
            }
        )
        with (
            mock.patch.object(sheets, "MAX_SHEETS_DATA_BYTES", 2_000_000),
            mock.patch.object(sheets, "_workbook_json", wraps=sheets._workbook_json) as written,
        ):
            imported = self._import(raw)
        self.assertEqual(written.call_count, 1)
        self.assertEqual(imported["formats"], {})

    def test_row_styles_whose_json_would_not_fit_are_never_built(self):
        """A styled row with no cells costs nothing in the cell bound, but its row format still takes JSON."""
        rows = "".join(f'<row r="{r}" s="7" customFormat="1"/>' for r in range(1, 2001))
        raw = respliced_workbook(
            **{
                "xl/styles.xml": engine_fixture("xlsx-style.fixture.json")["styles"].encode(),
                "xl/worksheets/sheet1.xml": worksheet_xml(f"<sheetData>{rows}</sheetData>"),
            }
        )
        with (
            mock.patch.object(sheets, "MAX_SHEETS_DATA_BYTES", 20_000),
            mock.patch.object(sheets, "_workbook_json", wraps=sheets._workbook_json) as written,
        ):
            imported = self._import(raw)
        self.assertEqual(written.call_count, 1)
        self.assertEqual(imported["formats"], {})

    def test_a_styled_sheet_with_a_merge_per_column_imports_quickly(self):
        """Each cell's merge check costs a log of the row's merges, not a scan of all 16,384."""
        merges = "".join(
            f'<mergeCell ref="{xlsx_style.column_label(c)}1:{xlsx_style.column_label(c)}30"/>'
            for c in range(xlsx_style.MAX_COLUMN)
        )
        raw = respliced_workbook(
            **{
                "xl/styles.xml": engine_fixture("xlsx-style.fixture.json")["styles"].encode(),
                "xl/worksheets/sheet1.xml": worksheet_xml(
                    '<cols><col min="1" max="16384" width="9" style="8"/></cols>'
                    '<sheetData><row r="1"><c r="A1"><v>1</v></c></row></sheetData>'
                    f'<mergeCells count="{xlsx_style.MAX_COLUMN}">{merges}</mergeCells>'
                ),
            }
        )
        started = time.perf_counter()
        cells = self._import(raw)["formats"]["Sheet"]["cells"]
        self.assertLess(time.perf_counter() - started, 30)
        self.assertIn("XFD1", cells)
        self.assertEqual({ref.lstrip("ABCDEFGHIJKLMNOPQRSTUVWXYZ") for ref in cells}, {"1"})

    def test_the_merge_sweep_agrees_with_a_scan_of_every_merge(self):
        chance = random.Random(101)
        for _ in range(300):
            row = chance.randint(1, 4)
            spans = []
            for _ in range(chance.randint(0, 6)):
                left = chance.randint(1, 12)
                spans.append((left, chance.randint(left, 14), chance.randint(1, 4)))
            is_slave = xlsx_style._slave_check(spans, row)
            for column in range(1, 16):
                expected = any(
                    left <= column <= right and (row, column) != (top, left) for left, right, top in spans
                )
                with self.subTest(spans=spans, row=row, column=column):
                    self.assertEqual(is_slave(column), expected)

    def _styled_sheet(self, body: str) -> dict | None:
        raw = respliced_workbook(
            **{
                "xl/styles.xml": engine_fixture("xlsx-style.fixture.json")["styles"].encode(),
                "xl/worksheets/sheet1.xml": worksheet_xml(body),
            }
        )
        return self._import(raw)["formats"].get("Sheet")

    def test_an_empty_unstyled_cell_is_not_a_cell(self):
        """ExcelJS drops a `<c>` with no value, no formula and style 0, so its row ends earlier."""
        formats = self._styled_sheet(
            '<sheetData><row r="2" s="7" customFormat="1">'
            '<c r="A2"><v>1</v></c><c r="D2"/><c r="E2"><v/></c>'
            "</row></sheetData>"
        )
        self.assertEqual(formats["cells"], {})

    def test_a_column_style_reaches_an_empty_unstyled_cell(self):
        formats = self._styled_sheet(
            '<cols><col min="2" max="2" width="9" style="8"/></cols>'
            '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1" s="0"/><c r="C1"><v>2</v></c></row>'
            "</sheetData>"
        )
        self.assertIn("B1", formats["cells"])

    def test_a_cell_with_only_a_formula_is_still_a_cell(self):
        formats = self._styled_sheet(
            '<cols><col min="2" max="2" width="9" style="8"/></cols>'
            '<sheetData><row r="1"><c r="A1"><v>1</v></c><c r="B1"><f>A1</f></c></row></sheetData>'
        )
        self.assertNotIn("B1", formats["cells"])

    def test_a_row_numbered_zero_keeps_no_styles(self):
        formats = self._styled_sheet(
            '<sheetData><row r="0" s="7" customFormat="1"><c r="A0" s="1"/></row></sheetData>'
        )
        self.assertIsNone(formats)

    def test_a_style_id_past_32_bits_imports_as_an_unknown_style(self):
        formats = self._styled_sheet(
            '<cols><col min="2" max="2" width="9" style="-99999999999"/></cols>'
            '<sheetData><row r="1" s="99999999999" customFormat="1">'
            '<c r="A1"><v>1</v></c><c r="C1" s="1"><v>2</v></c>'
            "</row></sheetData>"
        )
        self.assertEqual(sorted(formats["cells"]), ["C1"])

    def test_an_empty_rich_text_run_is_still_a_cell(self):
        formats = self._styled_sheet(
            '<sheetData><row r="1" s="7" customFormat="1">'
            '<c r="A1"><v>1</v></c><c r="D1" t="inlineStr"><is><r><rPr><b/></rPr></r></is></c>'
            "</row></sheetData>"
        )
        self.assertEqual(sorted(formats["cells"]), ["B1", "C1"])

    def test_a_styles_part_past_its_bound_keeps_gridlines_and_tab_colour(self):
        with mock.patch.object(xlsx_style, "MAX_STYLES_BYTES", 10):
            imported = self._import(self._style_fixture_workbook())
        self.assertEqual(
            imported["formats"]["Sheet"],
            {
                "cells": {"C2": {"numberFormat": "percentage:1"}},
                "cols": {str(column): {"valign": "bottom"} for column in range(6)},
                "rows": {},
            },
        )
        self.assertEqual(imported["hiddenGridlines"], {"Sheet": True})
        self.assertEqual(imported["tabColors"], {"Sheet": "#00b050"})

    def test_column_labels_match_the_client_and_the_cell_codec(self):
        from suite.sheets.doctype.sheet.cell_codec import _col_label

        for index in (0, 1, 25, 26, 27, 51, 52, 701, 702):
            with self.subTest(index=index):
                self.assertEqual(xlsx_style.column_label(index), _col_label(index))
                self.assertEqual(xlsx_style.column_index(xlsx_style.column_label(index)), index)


class TestSheetsAfterActivation(IntegrationTestCase):
    """A sheet needs its node.

    A sheet with no node cannot exist here: `require_node` holds §5.13 for a
    registered doctype (`content.py:757-770`), so the legacy-sheet cases this
    class used to carry describe a state Build and ticket 29 removed together.
    """

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(USER)
        _purge_fixture_roots()
        frappe.db.commit()
        cls.addClassCleanup(_drop_fixture_users)

    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        self.addCleanup(self._remove_fixture_rows)
        self.addCleanup(frappe.set_user, "Administrator")

    def _remove_fixture_rows(self):
        frappe.set_user("Administrator")
        _purge_fixture_roots()
        frappe.db.commit()

    def _linked_sheet(self) -> tuple[str, str]:
        """One sheet linked the way Build links it: through Drive, then read back."""
        with activated():
            root = create_root(kind="Personal", title="Sheets Root", user=USER)
            node = drive.create_document(root.node, "adoption-linked", content_doctype=DOCTYPE)
        return node, frappe.db.get_value("Drive Node", node, "content_docname")

    def test_a_sheet_with_no_node_is_refused_on_insert(self):
        """The state every deleted case in this class described. Registration
        is what makes the node mandatory, and `DriveContent.before_insert` is
        where the refusal lands (`content.py:606-607`)."""
        with self.assertRaises(DriveConflict):
            frappe.get_doc({"doctype": DOCTYPE, "sheets_data": "{}"}).insert()


def _old_op_row(docname: str) -> str:
    """An op row as the old save path left one: nothing writes them now."""
    row = {"doctype": OP_LOG, "sheet": docname, "seq": 1, "op_type": "save", "summary": "Saved"}
    return frappe.get_doc(row).insert(ignore_permissions=True).name


class TestSheetsInDrive(IntegrationTestCase):
    """Create, copy, import, version, restore, purge, media, and satellites.

    Every test runs under `activated()`, which is now the registry cache drop
    alone: ticket 29 registered the declaration these workflows read.
    """

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        ensure_user(USER)
        ensure_user(OTHER)
        _purge_fixture_roots()
        frappe.db.commit()
        cls.addClassCleanup(_drop_fixture_users)

    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        self._blobs_before = set(frappe.get_all("File Blob", pluck="name"))
        keep_new_sheets_on_todays_sync(self)
        activation = activated()
        activation.__enter__()
        self.addCleanup(activation.__exit__, None, None, None)
        self.addCleanup(self._remove_fixture_rows)
        self.root = create_root(kind="Personal", title="Sheets Root", user=USER)
        self.other_root = create_root(kind="Personal", title="Sheets Other", user=OTHER)
        self.admin = Principals("Administrator", ("Administrator",), (), is_admin=True, is_system=True)
        self.person = Principals(USER, (USER, "$GENERAL"), ("$PUBLIC",))

    def _remove_fixture_rows(self):
        frappe.set_user("Administrator")
        _purge_fixture_roots()
        for blob in set(frappe.get_all("File Blob", pluck="name")) - self._blobs_before:
            frappe.delete_doc("File Blob", blob, force=1, ignore_permissions=True, ignore_missing=True)
        frappe.db.commit()

    def _sheet(self, title="Sheet", parent=None, **kwargs) -> str:
        return drive.create_document(parent or self.root.node, title, content_doctype=DOCTYPE, **kwargs)

    def _docname(self, node: str) -> str:
        return frappe.db.get_value("Drive Node", node, "content_docname")

    def _body(self, node: str) -> str:
        return decode_sheets_data(frappe.db.get_value(DOCTYPE, self._docname(node), "sheets_data"))

    def _write_body(self, node: str, body: dict) -> None:
        frappe.db.set_value(DOCTYPE, self._docname(node), "sheets_data", encode_sheets_data(json.dumps(body)))

    def _old_op(self, node: str) -> str:
        return _old_op_row(self._docname(node))

    def _unconverted(self, node: str) -> str:
        """The sheet as one made before collaboration: its old body and no log.

        Drive restores a version only into such a sheet; a converted one is
        restored through its room.
        """
        doc = log.find(sheets_content.APP, node)
        if doc:
            for kind in ("update", "session", "stage", "checkpoint", "copy"):
                frappe.db.sql(f"DELETE FROM `{tables.table('sheets', kind)}` WHERE `doc_id` = %s", doc.id)
            frappe.db.sql(f"DELETE FROM `{tables.table('sheets', 'doc')}` WHERE `id` = %s", doc.id)
        return node

    def _ops(self, node: str) -> list[dict]:
        return frappe.get_all(
            OP_LOG,
            filters={"sheet": self._docname(node)},
            fields=["seq", "op_type", "summary"],
            order_by="seq asc",
        )

    def _xlsx_node(self, raw: bytes, title="book.xlsx") -> str:
        from frappe.storage.blob import put_blob

        blob = put_blob(io.BytesIO(raw), is_private=True, filename=title)
        return create_file(
            self.admin, self.root.node, title, blob=blob.name, size=blob.file_size, mime=blob.mime_type
        )

    def _as(self, user: str):
        frappe.set_user(user)
        self.addCleanup(frappe.set_user, "Administrator")

    def test_a_new_sheet_carries_its_node_and_its_node_carries_it(self):
        node = self._sheet(title="Budget")
        row = frappe.db.get_value(
            "Drive Node", node, ("kind", "mime", "title", "content_doctype", "content_docname"), as_dict=True
        )
        self.assertEqual(row.kind, "document")
        self.assertEqual(row.mime, "frappe/sheet")
        self.assertEqual(row.title, "Budget")
        self.assertEqual(row.content_doctype, DOCTYPE)
        self.assertEqual(frappe.db.get_value(DOCTYPE, row.content_docname, "node"), node)

    def test_a_new_sheet_starts_empty_and_is_titled_on_its_node(self):
        node = self._sheet(title="Budget")
        sheet = frappe.get_doc(DOCTYPE, self._docname(node))
        self.assertEqual(sheet.node_title, "Budget")
        self.assertEqual(decode_sheets_data(sheet.sheets_data), "{}")

    def test_a_new_sheet_writes_no_op_log_and_takes_no_seq(self):
        """The content layer keeps a sheet's history now."""
        node = self._sheet()
        self.assertEqual(self._ops(node), [])
        self.assertFalse(frappe.db.exists("Sheet Seq", self._docname(node)))

    def test_mcp_writes_no_old_table_as_a_plain_document(self):
        old_row = {"doctype": OP_LOG, "sheet": self._docname(self._sheet()), "seq": 1, "op_type": "save"}
        self.addCleanup(end_mcp_call)
        begin_mcp_call("create_document", {"doctype": OP_LOG, "data": old_row})
        self.assertRaisesRegex(
            DriveForbidden, "call_method", frappe.get_doc(old_row).insert, ignore_permissions=True
        )

        end_mcp_call()
        kept = frappe.get_doc(old_row).insert(ignore_permissions=True)
        begin_mcp_call("delete_document", {"doctype": OP_LOG, "name": kept.name})
        self.assertRaises(DriveForbidden, kept.delete, ignore_permissions=True)

        begin_mcp_call("call_method", {"method": "suite.sheets.http.routes.spreadsheet_create", "args": {}})
        kept.delete(ignore_permissions=True)
        self.assertFalse(frappe.db.exists(OP_LOG, kept.name))

    def test_a_sheet_cannot_be_repointed_at_another_node(self):
        first = self._sheet(title="One")
        second = self._sheet(title="Two")
        sheet = frappe.get_doc(DOCTYPE, self._docname(first))
        sheet.node = second
        with self.assertRaises(DriveConflict):
            sheet.save(ignore_permissions=True)

    def test_a_copy_carries_the_body(self):
        node = self._sheet(title="Source")
        self._write_body(node, {"sheet": {"v": 2, "current": "Data", "sheets": {}}})
        copy = drive.copy(node, self.root.node, title="Copy")
        self.assertEqual(json.loads(self._body(copy))["sheet"]["current"], "Data")

    def test_a_copy_does_not_inherit_the_source_s_old_ops(self):
        """§8.9: a copy starts clean."""
        node = self._sheet(title="Source")
        self._old_op(node)
        copy = drive.copy(node, self.root.node, title="Copy")
        self.assertEqual(self._ops(copy), [])

    def test_a_copy_gets_its_own_collaborative_document(self):
        """Inheriting the source's Y.Doc would rebase every editor onto the copy."""
        node = self._sheet(title="Source")
        frappe.get_doc(
            {"doctype": COLLAB_STATE, "sheet": self._docname(node), "ydoc_state": "AAA", "byte_size": 3}
        ).insert(ignore_permissions=True)
        copy = drive.copy(node, self.root.node, title="Copy")
        self.assertFalse(frappe.db.exists(COLLAB_STATE, self._docname(copy)))

    def test_a_copy_has_a_title_only_on_its_node(self):
        node = self._sheet(title="Source")
        copy = drive.copy(node, self.root.node, title="Copy")
        self.assertEqual(frappe.db.get_value("Drive Node", copy, "title"), "Copy")

    def test_an_xlsx_becomes_a_sheet_under_the_folder_the_caller_chose(self) -> None:
        source = self._xlsx_node(simple_workbook())
        source_fields = ("parent_node", "state", "blob")
        before = frappe.db.get_value("Drive Node", source, source_fields, as_dict=True)
        folder = create_folder(self.admin, self.root.node, "Imports")

        node = drive.import_document(folder, "Imported", content_doctype=DOCTYPE, from_node=source)

        row = frappe.db.get_value("Drive Node", node, ("parent_node", "kind", "mime", "title"), as_dict=True)
        self.assertEqual(row.parent_node, folder)
        self.assertEqual(row.kind, "document")
        self.assertEqual(row.mime, "frappe/sheet")
        self.assertEqual(row.title, "Imported")
        rows = json.loads(self._body(node))["sheet"]["sheets"]["Data"]["rows"]
        self.assertEqual(rows["0"], ["Name", "Amount"])
        self.assertEqual(self._ops(node), [])
        self.assertEqual(frappe.db.get_value("Drive Node", source, source_fields, as_dict=True), before)

    def test_an_import_waits_for_the_new_sync_where_new_sheets_start_on_it(self):
        source = self._xlsx_node(simple_workbook())
        with mock.patch.dict(frappe.local.conf, sheets_new_sync="new"):
            node = drive.import_document(self.root.node, "Waits", content_doctype=DOCTYPE, from_node=source)

        self.assertTrue(imports.is_waiting(node))

    def test_a_caller_who_cannot_read_the_file_cannot_import_it(self):
        source = self._xlsx_node(simple_workbook())
        self._as(OTHER)
        with self.assertRaises((DriveNotFound, DriveForbidden)):
            drive.import_document(self.other_root.node, "Imported", content_doctype=DOCTYPE, from_node=source)

    def test_a_csv_becomes_one_sheet_of_its_values(self):
        source = self._xlsx_node(b'Item,Cost\r\nRent,900\r\n"Food, drink",120\r\n', title="q4.csv")
        node = drive.import_document(self.root.node, "Imported", content_doctype=DOCTYPE, from_node=source)
        body = json.loads(self._body(node))
        sheet = body["sheet"]
        self.assertEqual(body["imported_from"], "q4.csv")
        self.assertEqual(body["time_zone"], user_time_zone())
        self.assertEqual(sheet["current"], "Sheet1")
        self.assertEqual(
            sheet["sheets"]["Sheet1"]["rows"],
            {"0": ["Item", "Cost"], "1": ["Rent", "900"], "2": ["Food, drink", "120"]},
        )

    def _csv_rows(self, raw: bytes) -> dict:
        return json.loads(sheets._workbook_from_csv(raw))["sheet"]["sheets"]["Sheet1"]["rows"]

    def test_a_csv_is_read_with_the_separator_it_uses(self):
        expected = {"0": ["Item", "Cost"], "1": ["Rent", "1,50"], "2": ["Food", "2,75"]}
        cases = {
            "semicolon with decimal commas": b"Item;Cost\nRent;1,50\nFood;2,75\n",
            "no final line break": b"Item;Cost\nRent;1,50\nFood;2,75",
            "tab": b"Item\tCost\nRent\t1,50\nFood\t2,75\n",
            "pipe": b"Item|Cost\nRent|1,50\nFood|2,75\n",
            "comma with quotes": b'Item,Cost\nRent,"1,50"\nFood,"2,75"\n',
        }
        for label, raw in cases.items():
            with self.subTest(label):
                self.assertEqual(self._csv_rows(raw), expected)

    def test_a_comma_csv_with_semicolons_in_a_column_stays_split_on_commas(self):
        self.assertEqual(
            self._csv_rows(b"Name,Note\nAda,x;y\nGrace,z;w\n"),
            {"0": ["Name", "Note"], "1": ["Ada", "x;y"], "2": ["Grace", "z;w"]},
        )

    def test_rows_of_uneven_length_still_find_their_separator(self):
        self.assertEqual(
            self._csv_rows(b"a;b;c\n1;2\n3;4;5\n"),
            {"0": ["a", "b", "c"], "1": ["1", "2"], "2": ["3", "4", "5"]},
        )

    def test_a_csv_that_is_not_utf8_is_read_as_windows_1252(self):
        self.assertEqual(
            self._csv_rows("Café;Prix\nThé;2,50 €\n".encode("cp1252")),
            {"0": ["Café", "Prix"], "1": ["Thé", "2,50 €"]},
        )

    def test_utf8_wins_over_windows_1252(self):
        self.assertEqual(
            self._csv_rows("\ufeffCafé,Prix\nThé,2\n".encode()),
            {"0": ["Café", "Prix"], "1": ["Thé", "2"]},
        )

    def test_a_single_column_or_free_text_is_still_not_a_table(self):
        cases = {
            "one column": b"Names\nAda\nGrace\n",
            "prose": b"Dear reader\nThis is a note\nThe end\n",
            "a stray semicolon": b"Dear reader; hello\nThis is a note\n",
            "binary": b"\x81\x8d\x8f\x90\x9d",
        }
        for label, raw in cases.items():
            with self.subTest(label), self.assertRaises(sheets.UnreadableWorkbook):
                sheets._workbook_from_csv(raw)

    def test_a_file_that_is_not_a_workbook_is_refused_and_leaves_no_node(self):
        source = self._xlsx_node(b"not a spreadsheet", title="notes.txt")
        before = frappe.db.count("Drive Node")
        with self.assertRaises(Exception):
            drive.import_document(self.root.node, "Imported", content_doctype=DOCTYPE, from_node=source)
        self.assertEqual(frappe.db.count("Drive Node"), before)

    def test_a_version_stores_the_workbook_and_the_head_seq(self):
        node = self._sheet()
        self._write_body(node, {"sheet": {"v": 2, "current": "Data", "sheets": {}}})
        seq = drive.take_version(node, kind="named", label="Before the edit")
        self.assertTrue(frappe.db.exists("Drive Node Version", {"node": node, "seq": seq}))

    def test_a_sheet_body_is_free_and_a_version_is_charged(self):
        """§7.1: the body is a column, so only the version blob is admitted."""
        node = self._sheet()
        self._write_body(node, {"sheet": {"v": 2, "current": "Data", "sheets": {}}})
        before = frappe.db.get_value("Drive Root", self.root.name, "used_bytes")
        drive.take_version(node)
        after = frappe.db.get_value("Drive Root", self.root.name, "used_bytes")
        self.assertGreater(after, before, "a version blob is charged")

        self._write_body(node, {"sheet": {"v": 2, "current": "Other", "sheets": {}}})
        self.assertEqual(
            frappe.db.get_value("Drive Root", self.root.name, "used_bytes"),
            after,
            "the body itself costs the root nothing",
        )

    def test_a_restore_puts_the_body_back_and_versions_what_it_replaces(self) -> None:
        node = self._unconverted(self._sheet())
        first = {"sheet": {"v": 2, "current": "First", "sheets": {}}}
        second = {"sheet": {"v": 2, "current": "Second", "sheets": {}}}
        self._write_body(node, first)
        seq = drive.take_version(node, kind="named", label="First")
        self._write_body(node, second)

        captured = restore_version(self.admin, node, seq)

        self.assertEqual(json.loads(self._body(node)), first)
        self.assertEqual(self._ops(node), [])
        with drive.read_version(node, captured) as stream:
            version = json.load(stream)
        self.assertEqual(json.loads(version["sheets_data"]), second)

    def test_a_purge_takes_the_sheet_and_every_app_owned_row_with_it(self):
        node = self._sheet()
        docname = self._docname(node)
        self._old_op(node)
        frappe.get_doc(
            {"doctype": COLLAB_STATE, "sheet": docname, "ydoc_state": "AAA", "byte_size": 3}
        ).insert(ignore_permissions=True)

        update(self.admin, node, state="Trashed")
        purge(self.admin, node)

        self.assertFalse(frappe.db.exists(DOCTYPE, docname))
        self.assertFalse(frappe.db.exists(OP_LOG, {"sheet": docname}))
        self.assertFalse(frappe.db.exists(COLLAB_STATE, docname))
        self.assertFalse(frappe.db.exists("Sheet Seq", docname))

    def test_a_purge_leaves_no_copy_of_the_workbook_behind(self):
        """`delete_permanently` is what makes a purge a purge."""
        node = self._sheet()
        docname = self._docname(node)
        update(self.admin, node, state="Trashed")
        purge(self.admin, node)
        self.assertFalse(frappe.db.exists("Deleted Document", {"deleted_name": docname}))

    def test_the_sweep_is_told_every_id_a_body_still_names(self):
        node = self._sheet()
        media = self._media_node("picture.png")
        self._write_body(node, {"sheet": {"sheets": {"Data": {"rows": {"0": [media]}}}}})
        self.assertIn(media, sheets.used_nodes(self._docname(node)))

    def _media_node(self, title: str) -> str:
        from frappe.storage.blob import put_blob

        blob = put_blob(io.BytesIO(b"\x89PNG payload"), is_private=True, filename=title)
        with mock.patch("suite.drive._core.previews.enqueue_render"):
            return create_file(
                self.admin, self.root.node, title, blob=blob.name, size=blob.file_size, mime="image/png"
            )

    def test_the_op_log_takes_its_rights_from_the_sheet_s_node(self):
        node = self._sheet()
        op = self._old_op(node)

        self._as(OTHER)
        self.assertFalse(satellite_has_permission(frappe.get_doc(OP_LOG, op), "read", OTHER))

    def test_a_reader_of_the_sheet_may_read_its_op_log(self):
        node = self._sheet()
        op = self._old_op(node)
        grant(node, OTHER, drive.READ, self.admin)

        self._as(OTHER)
        self.assertTrue(satellite_has_permission(frappe.get_doc(OP_LOG, op), "read", OTHER))

    def test_the_op_log_list_is_scoped_to_readable_sheets(self):
        mine = self._sheet(title="Mine")
        theirs = self._sheet(title="Theirs")
        self._old_op(mine)
        self._old_op(theirs)
        grant(mine, OTHER, drive.READ, self.admin)

        self._as(OTHER)
        condition = satellite_query_conditions(OTHER, OP_LOG)
        listed = frappe.get_list(OP_LOG, pluck="sheet", limit_page_length=0)
        self.assertTrue(condition, "a non-admin gets a predicate")
        self.assertIn(self._docname(mine), listed)
        self.assertNotIn(self._docname(theirs), listed)
        self.assertEqual(self._ops_matching(condition), set(listed))

    def _ops_matching(self, predicate: str) -> set[str]:
        """The sheets the raw predicate admits, as `get_list` would apply it."""
        rows = frappe.db.sql(f"SELECT `sheet` FROM `tabSheet Op Log` WHERE {predicate}")
        return {row[0] for row in rows}

    def test_the_collaborative_document_takes_the_same_rights(self):
        node = self._sheet()
        state = frappe.get_doc(
            {"doctype": COLLAB_STATE, "sheet": self._docname(node), "ydoc_state": "AAA", "byte_size": 3}
        ).insert(ignore_permissions=True)

        self._as(OTHER)
        self.assertFalse(satellite_has_permission(state, "read", OTHER))

    def test_edit_is_what_changes_a_satellite_not_read(self):
        node = self._sheet()
        op = self._old_op(node)
        grant(node, OTHER, drive.READ, self.admin)

        self._as(OTHER)
        document = frappe.get_doc(OP_LOG, op)
        self.assertTrue(satellite_has_permission(document, "read", OTHER))
        self.assertFalse(satellite_has_permission(document, "write", OTHER))


GATE_OWNER = "sheets-gate-owner@example.com"
GATE_VICTIM = "sheets-gate-victim@example.com"
GATE_USERS = (GATE_OWNER, GATE_VICTIM)

_GATE_ADDED = (
    OP_LOG,
    "Sheet Seq",
    COLLAB_STATE,
    "Sheet Cell",
    "DocShare",
    "Notification Log",
    "Email Queue",
    "Error Log",
    "Version",
    "Comment",
    "ToDo",
    DOCTYPE,
)
_GATE_WITNESS = (
    "Drive Root",
    "Drive Node",
    "Drive Grant",
    "File",
    "File Blob",
    "User",
)


def _census(doctypes: tuple[str, ...]) -> dict[str, set[str]]:
    """Every name each table holds right now."""
    census = {}
    for doctype in doctypes:
        census[doctype] = set(frappe.get_all(doctype, pluck="name"))
    return census


def _open(docname: str) -> dict:
    """The stock row read, the way `/api/v2/document/Sheet/<name>` runs it.

    `frappe.get_doc` on its own checks nothing (`frappe/model/document.py:336`),
    so a probe built on it answers for every caller and proves nothing.
    `frappe.client.get` is `get_doc` plus `check_permission`
    (`frappe/client.py:107-113`), which is where the guard and the `DocShare`
    both get their say.
    """
    import frappe.client

    return frappe.client.get(DOCTYPE, docname)


def _listed(doctype: str, field: str = "name") -> list[str]:
    """`get_list`, which runs the permission hook and ORs the caller's shares.

    `get_all` sets `ignore_permissions`, so it never reaches either one.
    """
    return frappe.get_list(doctype, pluck=field, limit_page_length=0)


class TestTheGateProbes(IntegrationTestCase):
    """Gate step 6, as tests rather than a `bench console` script.

    Step 6 is the `DocShare` bypass. Frappe widens a denied row check with
    `false_if_not_shared` (`frappe/permissions.py:214-216`) and ORs the
    caller's shared names around a list predicate
    (`frappe/database/query.py:1737-1742`). Neither can be answered from inside
    a hook, so both guards refuse instead. The ticket called this unreachable
    by test. It is reachable: the sheet is created through Drive, the share is
    written the way Build inherited one, and the read runs through
    `frappe.client.get` and `frappe.get_list`.

    Every share here is hand-written, because ticket 29 refuses a new one
    (`refuse_governed_share`). A row Build inherited is the only kind the
    guards can ever meet, so it is the only kind the fixtures make.

    Gate step 9 was the legacy arm, on a sheet with no node. That state is
    gone: `require_node` holds §5.13 for a registered doctype, so the legacy
    endpoints have no row left to answer for.

    The two users, their roots, and every row a test writes are taken back off
    the site afterwards, and `_assert_no_residue` is what checks it.
    """

    @classmethod
    def setUpClass(cls):
        super().setUpClass()
        cls.addClassCleanup(_drop_fixture_users, GATE_USERS)

    def setUp(self):
        super().setUp()
        frappe.set_user("Administrator")
        for user in GATE_USERS:
            ensure_user(user)
        _purge_fixture_roots(GATE_USERS)
        frappe.db.commit()
        self.census = _census(_GATE_ADDED + _GATE_WITNESS)
        self.addCleanup(self._assert_no_residue)
        self.addCleanup(self._drop_gate_rows)
        self.addCleanup(_purge_fixture_roots, GATE_USERS)
        self.addCleanup(frappe.set_user, "Administrator")

    def _linked_sheet(self) -> tuple[str, str]:
        """One sheet linked the way Build links it: through Drive, then read back."""
        with activated():
            root = create_root(kind="Personal", title="Gate Root", user=GATE_OWNER)
            node = drive.create_document(root.node, "gate-linked", content_doctype=DOCTYPE)
        return node, frappe.db.get_value("Drive Node", node, "content_docname")

    def _share(self, doctype: str, name: str, user: str | None = None, **rights) -> None:
        """One `DocShare` the way a site carried it before adoption.

        `frappe.share.add` saves through `doc.save()` (`frappe/share.py:82`),
        so `refuse_governed_share` refuses it on a governed doctype.
        `ignore_validate` is what a Build-inherited row skipped, and it also
        keeps `cascade_permissions_downwards` off, so a read-only row stays
        read-only. `_drop_gate_rows` takes the row back.
        """
        frappe.set_user("Administrator")
        share = frappe.get_doc(
            {"doctype": "DocShare", "share_doctype": doctype, "share_name": name, "user": user, **rights}
        )
        share.flags.ignore_validate = True
        share.insert(ignore_permissions=True)

    def _as(self, user: str) -> None:
        frappe.set_user(user)
        self.addCleanup(frappe.set_user, "Administrator")

    def _drop_gate_rows(self) -> None:
        frappe.set_user("Administrator")
        for doctype in _GATE_ADDED:
            added = tuple(set(frappe.get_all(doctype, pluck="name")) - self.census[doctype])
            if not added:
                continue

            if doctype == "Error Log":
                delete_error_logs({"name": ("in", added)})
                continue

            frappe.db.delete(doctype, {"name": ("in", added)})
            if doctype == "Email Queue":
                frappe.db.delete("Email Queue Recipient", {"parent": ("in", added)})
        frappe.db.commit()

    def _assert_no_residue(self) -> None:
        frappe.set_user("Administrator")
        left = {}
        for doctype, before in self.census.items():
            added = sorted(set(frappe.get_all(doctype, pluck="name")) - before)
            if added:
                left[doctype] = added
        frappe.db.commit()
        self.assertEqual(left, {}, "a gate fixture left rows on the site")

    def test_a_named_share_cannot_open_a_linked_sheet(self):
        _node, docname = self._linked_sheet()
        self._share(DOCTYPE, docname, GATE_VICTIM, read=1, write=1)

        self._as(GATE_VICTIM)
        with self.assertRaises(DriveForbidden):
            _open(docname)

    def test_a_named_share_cannot_list_a_linked_sheet(self):
        _node, docname = self._linked_sheet()
        self._share(DOCTYPE, docname, GATE_VICTIM, read=1, write=1)

        self._as(GATE_VICTIM)
        with self.assertRaises(DriveForbidden):
            _listed(DOCTYPE)

    def test_a_named_share_does_not_widen_the_op_log_list(self):
        """The share is on the sheet, so the child list has nothing to OR.

        It answers rather than refusing, and what it answers must not name the
        linked sheet. The row count below is the control: it proves an empty
        answer is the guard, not an empty table.
        """
        _node, docname = self._linked_sheet()
        _old_op_row(docname)
        self._share(DOCTYPE, docname, GATE_VICTIM, read=1)
        self.assertTrue(frappe.get_all(OP_LOG, filters={"sheet": docname}, pluck="name"))

        self._as(GATE_VICTIM)
        self.assertNotIn(docname, _listed(OP_LOG, "sheet"))

    def test_an_everyone_share_cannot_open_a_linked_sheet(self):
        """`get_shared` answers an `everyone` row for every user but a Guest
        (`frappe/share.py:188-190`), so it widens exactly as a named row does."""
        _node, docname = self._linked_sheet()
        self._share(DOCTYPE, docname, None, read=1, everyone=1)

        self._as(GATE_VICTIM)
        with self.assertRaises(DriveForbidden):
            _open(docname)

    def test_an_everyone_share_cannot_list_a_linked_sheet(self):
        _node, docname = self._linked_sheet()
        self._share(DOCTYPE, docname, None, read=1, everyone=1)

        self._as(GATE_VICTIM)
        with self.assertRaises(DriveForbidden):
            _listed(DOCTYPE)

    def test_an_everyone_share_does_not_widen_the_op_log_list(self):
        _node, docname = self._linked_sheet()
        self._share(DOCTYPE, docname, None, read=1, everyone=1)

        self._as(GATE_VICTIM)
        self.assertNotIn(docname, _listed(OP_LOG, "sheet"))

    def test_a_share_on_one_op_log_row_refuses_the_whole_op_log_list(self):
        """The one link no node column can scope: the share is on the child.

        `DriveForbidden`, not `frappe.PermissionError`: the guard is
        `drive.refuse_shared_child_rows`, and `frappe.desk.notifications` and
        `frappe.desk.desktop` swallow a `PermissionError`.
        """
        _node, docname = self._linked_sheet()
        op = _old_op_row(docname)
        self._share(OP_LOG, op, GATE_VICTIM, read=1)

        self._as(GATE_VICTIM)
        with self.assertRaises(DriveForbidden):
            _listed(OP_LOG, "sheet")

    def test_a_new_share_on_a_linked_sheet_is_refused_outright(self):
        """`refuse_governed_share` is why a share on a linked sheet can only be
        one Build inherited, never one written after ticket 29. Through
        `frappe.share.add`, because that is the call Desk assignment makes."""
        import frappe.share

        _node, docname = self._linked_sheet()

        with self.assertRaises(DriveForbidden):
            frappe.share.add(DOCTYPE, docname, GATE_VICTIM, read=1, notify=False)


def _drop_fixture_users(users: tuple[str, ...] = (USER, OTHER)) -> None:
    """Take the fixture users, and the roots their inserts provisioned, back off.

    Every class here creates its users in `setUpClass`, so leaving them behind
    grows the site by one account and one Personal root per module that runs.
    """
    frappe.set_user("Administrator")
    _purge_fixture_roots(users)
    for user in users:
        frappe.delete_doc("User", user, force=1, ignore_permissions=True, ignore_missing=True)
    frappe.db.commit()


def _purge_fixture_roots(users: tuple[str, ...] = (USER, OTHER)) -> None:
    """Hand back every Drive root the named fixture users own, through Drive's purge.

    Every user this module names belongs to it alone, so the filter can never
    reach a live account or another test. A `User` insert provisions a Personal
    root of its own, so this also runs before a fixture creates one.
    """
    admin = Principals("Administrator", ("Administrator",), (), is_admin=True, is_system=True)
    roots = frappe.get_all("Drive Root", filters={"user": ["in", users]}, pluck="name")
    with activated():
        for root in roots:
            if frappe.db.get_value("Drive Root", root, "state") == "Active":
                update_root(root, admin, state="Archived")
            purge_root(root, admin)


if __name__ == "__main__":
    unittest.main()
