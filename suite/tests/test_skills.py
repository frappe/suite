# Copyright (c) 2026, Frappe Technologies Pvt. Ltd. and contributors
# For license information, please see license.txt
"""Suite's agent skills load in Frappe's MCP skill catalog and in Flow.

Both read `skills/<name>/SKILL.md` from the app's source root. A skill that breaks a rule
below is left out of the catalog, or stops a migrate, so an agent never sees it."""

import io
import json
import re
import types
import unittest
import unittest.mock
from pathlib import Path
from unittest.mock import patch

import yaml

SKILLS = Path(__file__).parents[2] / "skills"
FRONTMATTER = re.compile(r"\A---[ \t]*\r?\n(.*?)\r?\n---[ \t]*(?:\r?\n|\Z)", re.S)
NAME = re.compile(r"\Asuite(?:-[a-z0-9]+)+\Z")
MAX_FILE_BYTES = 256 * 1024
MAX_FILES = 512
LINK = re.compile(r"\]\(([^)#\s]*)(?:#([^)\s]*))?\)")
HEADING = re.compile(r"^#+ +(.+?) *$", re.M)


def skill_folders() -> list[Path]:
    return sorted(path for path in SKILLS.iterdir() if path.is_dir())


def local_links():
    for markdown in SKILLS.rglob("*.md"):
        links = [link for link in LINK.findall(markdown.read_text(encoding="utf-8")) if "://" not in link[0]]
        for target, anchor in links:
            yield markdown, (markdown.parent / (target or markdown.name)).resolve(), anchor


def anchors(markdown: Path) -> set[str]:
    headings = HEADING.findall(markdown.read_text(encoding="utf-8"))
    return {re.sub(r"[^\w\- ]", "", heading.lower()).replace(" ", "-") for heading in headings}


class SkillFolders(unittest.TestCase):
    def test_suite_ships_its_skills(self):
        self.assertEqual(
            [path.name for path in skill_folders()],
            ["suite-drive", "suite-sheets", "suite-slides", "suite-writer"],
        )

    def test_every_file_is_a_plain_visible_file_within_limits(self):
        for path in SKILLS.rglob("*"):
            with self.subTest(path=path.relative_to(SKILLS)):
                self.assertFalse(path.is_symlink(), "the loader refuses a symlink")
                self.assertFalse(
                    any(part.startswith(".") for part in path.relative_to(SKILLS).parts),
                    "the loader skips a hidden file",
                )

        for path in (path for path in SKILLS.rglob("*") if path.is_file()):
            with self.subTest(path=path.relative_to(SKILLS)):
                self.assertLessEqual(path.stat().st_size, MAX_FILE_BYTES, "Flow reads 256 KB a file")
                path.read_text(encoding="utf-8")

        for folder in skill_folders():
            self.assertLessEqual(sum(1 for path in folder.rglob("*") if path.is_file()), MAX_FILES)

    def test_every_skill_has_frontmatter_the_loader_accepts(self):
        for folder in skill_folders():
            with self.subTest(skill=folder.name):
                match = FRONTMATTER.match((folder / "SKILL.md").read_text(encoding="utf-8"))
                self.assertIsNotNone(match, "SKILL.md opens with YAML frontmatter")
                metadata = yaml.safe_load(match.group(1))
                self.assertEqual(metadata["name"], folder.name, "the name matches its folder")
                self.assertLessEqual(len(metadata["name"]), 64)
                self.assertRegex(
                    metadata["name"], NAME, "a suite- name never clashes with another app's skill"
                )
                self.assertIsInstance(metadata["description"], str)
                self.assertTrue(metadata["description"].strip())
                self.assertLessEqual(len(metadata["description"]), 1024)
                self.assertEqual(json.loads(json.dumps(metadata, allow_nan=False)), metadata)

    def test_frappes_own_loader_accepts_every_skill(self):
        try:
            from frappe.mcp.skill_files import SkillFiles
        except ImportError:
            self.skipTest("this Frappe serves no skills")

        files = SkillFiles(SKILLS)
        listed = sorted(path for path in files.paths() if path.name == "SKILL.md")
        self.assertEqual(listed, [Path(folder.name, "SKILL.md") for folder in skill_folders()])
        for path in listed:
            with self.subTest(skill=path.parent.name):
                files.frontmatter(path)

    def test_every_link_in_a_skill_reaches_a_file_in_it(self):
        links = list(local_links())
        self.assertTrue(links, "the link pattern finds no links")
        for markdown, resolved, _anchor in links:
            with self.subTest(file=markdown.relative_to(SKILLS), link=resolved.name):
                skill = SKILLS / markdown.relative_to(SKILLS).parts[0]
                self.assertTrue(resolved.is_file())
                self.assertTrue(
                    resolved.is_relative_to(skill.resolve()), "an installed skill holds only its folder"
                )

    def test_every_link_to_a_heading_finds_it(self):
        links = [link for link in local_links() if link[2]]
        self.assertTrue(links, "the link pattern finds no heading links")
        for markdown, resolved, anchor in links:
            with self.subTest(file=markdown.relative_to(SKILLS), link=f"{resolved.name}#{anchor}"):
                self.assertIn(anchor, anchors(resolved))


def load_sheets_helper():
    """Load the suite-sheets skill's sheets.py from its file, as an agent's machine runs it.

    It is compiled here, not imported, so that no __pycache__ lands in the skill's folder."""
    path = SKILLS / "suite-sheets" / "sheets.py"
    module = types.ModuleType("suite_sheets_helper")
    module.__file__ = str(path)
    exec(compile(path.read_text(encoding="utf-8"), str(path), "exec"), module.__dict__)
    return module


class FakeSite:
    """Answers the helper's calls from one spreadsheet's read, and keeps every call it gets."""

    def __init__(self, read: dict, rev: int = 41):
        self.read = {**read, "rev": rev}
        self.calls: list[tuple[str, str, dict]] = []
        self.refusals: list[tuple[str, str]] = []

    def __call__(self, method: str, verb: str, fields: dict) -> dict:
        self.calls.append((method.rpartition(".")[2], verb, json.loads(json.dumps(fields))))
        if self.refusals:
            raise sheets.SheetsError(*self.refusals.pop(0))
        if method.endswith("steps_apply"):
            self.read["rev"] += 1
            return {"name": fields["node"], "rev": self.read["rev"]}
        return json.loads(json.dumps(self.read))

    def steps_calls(self) -> list[dict]:
        return [fields for method, _verb, fields in self.calls if method == "spreadsheet_steps_apply"]


sheets = load_sheets_helper()

SALES = {
    "sheets": [
        {
            "name": "Sales",
            "rows": [["Region", "Amount"], ["North", "10"], ["South", "20"], ["Total", "=SUM(B2:B3)"]],
            "formats": {"A4": {"bold": True}},
            "merges": [],
            "sizes": {"rows": {}, "cols": {"A": {"size": 145}}},
            "objects": [{"id": "0.1/freeze", "type": "freeze", "value": {"rows": 1, "cols": 0}}],
        },
        {"name": "Q1 notes", "rows": [], "formats": {}, "merges": [], "sizes": {}, "objects": []},
    ]
}


class SheetsHelper(unittest.TestCase):
    """skills/suite-sheets/sheets.py turns openpyxl's names into one steps call from the rev it read."""

    def open(self, read: dict = SALES):
        site = FakeSite(read)
        return sheets.load_workbook("https://suite.example.com/d/84n0kmpagb", client=site), site

    def steps(self, change) -> list[dict]:
        wb, _site = self.open()
        change(wb, wb["Sales"])
        return wb.pending()

    def test_nothing_is_read_until_needed_and_one_save_is_one_steps_call_from_that_read(self):
        wb, site = self.open()
        self.assertEqual(site.calls, [])

        ws = wb["Sales"]
        ws["B2"] = 15
        ws["A1"].font = sheets.Font(bold=True)
        ws.append(["West", 30])
        rev = wb.save()

        self.assertEqual(
            [(method, verb) for method, verb, _fields in site.calls],
            [("spreadsheet_read", "GET"), ("spreadsheet_steps_apply", "POST")],
        )
        self.assertEqual(site.calls[0][2]["include"], "formats,merges,objects,sizes")
        [sent] = site.steps_calls()
        self.assertEqual((sent["node"], sent["base_rev"], rev), ("84n0kmpagb", 41, 42))
        self.assertTrue(sent["key"].startswith("sheets.py "))
        self.assertEqual(
            sent["steps"],
            [
                {"op": "set", "range": "Sales!B2", "rows": [[15]]},
                {"op": "set", "range": "Sales!A5", "rows": [["West", 30]]},
                {"op": "format", "range": "Sales!A1", "set": {"bold": True}},
            ],
        )
        self.assertIsNone(wb.save())
        self.assertEqual(len(site.steps_calls()), 1)

    def test_every_save_sends_the_rev_of_the_read_before_it_and_a_write_with_no_read_reads_first(self):
        wb, site = self.open()
        wb.add_step({"op": "freeze", "sheet": "Sales", "rows": 2})
        wb.save()
        wb["Sales"]["C1"] = "Paid"
        wb.save()

        self.assertEqual([call["base_rev"] for call in site.steps_calls()], [41, 42])
        self.assertEqual(
            [method for method, _verb, _fields in site.calls],
            ["spreadsheet_read", "spreadsheet_steps_apply", "spreadsheet_read", "spreadsheet_steps_apply"],
        )

    def test_each_openpyxl_name_becomes_its_step(self):
        S = sheets
        rule = S.CellIsRule(operator="greaterThan", formula=["100"], fill=S.PatternFill(bgColor="FFC7CE"))
        cases = {
            "value": (lambda wb, ws: setattr(ws["C2"], "value", "=B2*2"), [S_set("C2", [["=B2*2"]])]),
            "font": (
                lambda wb, ws: setattr(
                    ws["A1"], "font", S.Font(name="Inter", size=12, italic=True, color="FF0000")
                ),
                [fmt("A1", {"fontFamily": "Inter", "fontSize": 16, "italic": True, "color": "#ff0000"})],
            ),
            "fill": (
                lambda wb, ws: setattr(ws["A1"], "fill", S.PatternFill("solid", fgColor="F3F4F6")),
                [fmt("A1", {"backgroundColor": "#f3f4f6"})],
            ),
            "border": (
                lambda wb, ws: setattr(
                    ws["A1"], "border", S.Border(bottom=S.Side(style="thin", color="000000"))
                ),
                [fmt("A1", {"borderBottom": {"style": "thin", "color": "#000000"}})],
            ),
            "alignment": (
                lambda wb, ws: setattr(
                    ws["A1"], "alignment", S.Alignment(horizontal="center", wrap_text=True)
                ),
                [fmt("A1", {"align": "center", "textWrap": "wrap"})],
            ),
            "number_format": (
                lambda wb, ws: setattr(ws["B2"], "number_format", "$#,##0.00"),
                [fmt("B2", {"numberFormat": "$#,##0.00"})],
            ),
            "clear bold": (
                lambda wb, ws: setattr(ws["A4"], "font", S.Font(bold=False)),
                [fmt("A4", clear=["bold"])],
            ),
            "append": (lambda wb, ws: ws.append({"B": 5}), [S_set("B5", [[5]])]),
            "insert_rows": (
                lambda wb, ws: ws.insert_rows(4, 2),
                [{"op": "insert_rows", "range": "Sales!4:5"}],
            ),
            "delete_rows": (lambda wb, ws: ws.delete_rows(2), [{"op": "delete_rows", "range": "Sales!2:2"}]),
            "insert_cols": (lambda wb, ws: ws.insert_cols(2), [{"op": "insert_cols", "range": "Sales!B:B"}]),
            "delete_cols": (
                lambda wb, ws: ws.delete_cols(1, 2),
                [{"op": "delete_cols", "range": "Sales!A:B"}],
            ),
            "merge_cells": (
                lambda wb, ws: ws.merge_cells("A1:B1"),
                [{"op": "merge", "range": "Sales!A1:B1"}],
            ),
            "unmerge_cells": (
                lambda wb, ws: ws.unmerge_cells(start_row=1, start_column=1, end_row=1, end_column=2),
                [{"op": "unmerge", "range": "Sales!A1:B1"}],
            ),
            "width": (
                lambda wb, ws: setattr(ws.column_dimensions["B"], "width", 20),
                [{"op": "width", "range": "Sales!B:B", "size": 145}],
            ),
            "height": (
                lambda wb, ws: setattr(ws.row_dimensions[2], "height", 30),
                [{"op": "height", "range": "Sales!2:2", "size": 40}],
            ),
            "hidden": (
                lambda wb, ws: setattr(ws.column_dimensions["C"], "hidden", True),
                [{"op": "hide", "range": "Sales!C:C"}],
            ),
            "freeze_panes": (
                lambda wb, ws: setattr(ws, "freeze_panes", "B2"),
                [{"op": "freeze", "sheet": "Sales", "rows": 1, "cols": 1}],
            ),
            "unfreeze": (
                lambda wb, ws: setattr(ws, "freeze_panes", None),
                [{"op": "freeze", "sheet": "Sales", "rows": 0, "cols": 0}],
            ),
            "auto_filter": (
                lambda wb, ws: (
                    setattr(ws.auto_filter, "ref", "A1:B4"),
                    ws.auto_filter.add_filter_column(0, ["North", "South"]),
                ),
                [
                    {
                        "op": "filter",
                        "range": "Sales!A1:B4",
                        "columns": {"A": {"operator": "inSet", "values": ["North", "South"]}},
                    }
                ],
            ),
            "clear filter": (
                lambda wb, ws: setattr(ws.auto_filter, "ref", None),
                [{"op": "clear_filter", "sheet": "Sales"}],
            ),
            "conditional_formatting": (
                lambda wb, ws: ws.conditional_formatting.add("B2:B3", rule),
                [
                    {
                        "op": "add_rule",
                        "range": "Sales!B2:B3",
                        "condition": {"type": "gt", "value": 100},
                        "format": {"backgroundColor": "#ffc7ce"},
                    }
                ],
            ),
            "formula rule": (
                lambda wb, ws: ws.conditional_formatting.add(
                    "A2:B3", S.FormulaRule(formula=["$B2>15"], font=S.Font(color="9C0006"))
                ),
                [
                    {
                        "op": "add_rule",
                        "range": "Sales!A2:B3",
                        "condition": {"type": "formula", "value": "=$B2>15"},
                        "format": {"color": "#9c0006"},
                    }
                ],
            ),
            "colour scale": (
                lambda wb, ws: ws.conditional_formatting.add(
                    "B2:B3",
                    S.ColorScaleRule(
                        start_type="min", start_color="FFFFFF", end_type="max", end_color="2E7D32"
                    ),
                ),
                [
                    {
                        "op": "add_rule",
                        "range": "Sales!B2:B3",
                        "kind": "color-scale",
                        "scale": {"minColor": "#ffffff", "maxColor": "#2e7d32"},
                    }
                ],
            ),
            "data bar and icons": (
                lambda wb, ws: (
                    ws.conditional_formatting.add("B2:B3", S.DataBarRule(color="1E88E5")),
                    ws.conditional_formatting.add("B2:B3", S.IconSetRule("3Arrows", "percent", [0, 33, 67])),
                ),
                [
                    {
                        "op": "add_rule",
                        "range": "Sales!B2:B3",
                        "kind": "data-bar",
                        "bar": {"color": "#1e88e5"},
                    },
                    {
                        "op": "add_rule",
                        "range": "Sales!B2:B3",
                        "kind": "icon-set",
                        "icons": {"set": "arrows3"},
                    },
                ],
            ),
            "add_data_validation": (
                lambda wb, ws: add_validation(
                    ws, S.DataValidation(type="list", formula1='"Open,Done"', error="Pick one"), "C2:C3"
                ),
                [
                    {
                        "op": "set_validation",
                        "range": "Sales!C2:C3",
                        "type": "list",
                        "options": ["Open", "Done"],
                        "message": "Pick one",
                    }
                ],
            ),
            "number validation": (
                lambda wb, ws: add_validation(
                    ws, S.DataValidation(type="whole", operator="greaterThan", formula1="0"), "B2:B3"
                ),
                [
                    {
                        "op": "set_validation",
                        "range": "Sales!B2:B3",
                        "type": "number",
                        "operator": "gt",
                        "min": 0,
                    }
                ],
            ),
            "add_chart": (
                lambda wb, ws: ws.add_chart(bar_chart(ws), "E2"),
                [
                    {
                        "op": "add_chart",
                        "type": "bar",
                        "source": "Sales!A1:B3",
                        "anchor": "Sales!E2",
                        "header": True,
                        "x": "A",
                        "y": ["B"],
                        "title": "By region",
                        "width": 378,
                        "options": {"stacked": True},
                    }
                ],
            ),
            "create_sheet": (
                lambda wb, ws: wb.create_sheet("Summary", 0),
                [{"op": "add_tab", "name": "Summary", "at": 1}],
            ),
            "remove": (lambda wb, ws: wb.remove(wb["q1 NOTES"]), [{"op": "delete_tab", "sheet": "Q1 notes"}]),
            "move_sheet": (
                lambda wb, ws: wb.move_sheet("Sales", 1),
                [{"op": "move_tab", "sheet": "Sales", "to": 2}],
            ),
            "title": (
                lambda wb, ws: setattr(ws, "title", "Sales 2027"),
                [{"op": "rename_tab", "sheet": "Sales", "name": "Sales 2027"}],
            ),
            "copy_worksheet": (
                lambda wb, ws: wb.copy_worksheet(ws),
                [{"op": "duplicate_tab", "sheet": "Sales", "name": "Sales Copy"}],
            ),
            "sort": (
                lambda wb, ws: ws.sort("A1:B3", [("B", "desc"), "A"], header=True),
                [
                    {
                        "op": "sort",
                        "range": "Sales!A1:B3",
                        "header": True,
                        "by": [{"col": "B", "order": "desc"}, {"col": "A"}],
                    }
                ],
            ),
            "a sheet with a space": (
                lambda wb, ws: setattr(wb["Q1 notes"]["A1"], "value", "x"),
                [{"op": "set", "range": "'Q1 notes'!A1", "rows": [["x"]]}],
            ),
        }
        for name, (change, steps) in cases.items():
            with self.subTest(name):
                self.assertEqual(self.steps(change), steps)

    def test_an_undo_goes_alone_and_without_base_rev(self):
        wb, site = self.open()
        self.assertEqual(wb.undo(57), 42)
        self.assertEqual(
            site.steps_calls(), [{"node": "84n0kmpagb", "steps": [{"op": "undo", "rev": 57}], "key": ANY}]
        )

        wb["Sales"]["A1"] = "x"
        with self.assertRaisesRegex(sheets.SheetsError, "^UNDO: an undo goes alone"):
            wb.undo(42)

    def test_cells_set_one_by_one_go_as_few_blocks_and_looks_as_few_ranges(self):
        steps = self.steps(
            lambda wb, ws: (
                [setattr(ws.cell(row, col), "value", row * col) for row in range(6, 9) for col in range(1, 4)]
                + [setattr(cell, "font", sheets.Font(bold=True)) for cell in ws[1]]
                + [setattr(ws["Z100"], "value", None)]
            )
        )

        self.assertEqual(
            steps,
            [
                S_set("A6", [[6, 12, 18], [7, 14, 21], [8, 16, 24]]),
                S_set("Z100", [[""]]),
                fmt("A1:C1", {"bold": True}),
            ],
        )

    def test_reads_give_openpyxl_values_and_looks_and_follow_the_changes_not_yet_saved(self):
        wb, _site = self.open()
        ws = wb["Sales"]

        self.assertEqual(
            list(ws.values), [("Region", "Amount"), ("North", 10), ("South", 20), ("Total", "=SUM(B2:B3)")]
        )
        self.assertEqual((ws.max_row, ws.max_column, ws.freeze_panes), (4, 2, "A2"))
        self.assertTrue(ws["A4"].font.bold)
        self.assertEqual(ws.column_dimensions["A"].width, 20)

        ws.insert_rows(2)
        ws["A2"] = "West"
        ws.delete_cols(2)

        self.assertEqual(
            [row[0].value for row in ws.iter_rows()], ["Region", "West", "North", "South", "Total"]
        )
        self.assertTrue(ws["A5"].font.bold)
        self.assertEqual(ws.max_column, 1)
        ws.sort("A2:A4", "A")
        with self.assertRaisesRegex(sheets.SheetsError, "^Stale: 'Sales' changed"):
            _ = ws["A2"].value

    def test_a_style_read_cant_be_changed_in_place_and_a_copy_changes_only_what_differs(self):
        steps = self.steps(lambda wb, ws: setattr(ws["A4"], "font", ws["A4"].font.copy(italic=True)))
        self.assertEqual(steps, [fmt("A4", {"italic": True})])

        wb, _site = self.open()
        with self.assertRaisesRegex(AttributeError, "Style objects are immutable"):
            wb["Sales"]["A1"].font.bold = True

    def test_what_the_helper_does_not_cover_is_refused_naming_the_step_page(self):
        wb, site = self.open()
        ws = wb["Sales"]
        for name, attempt, page in (
            ("ws.move_range", lambda: ws.move_range("A1:B2", rows=2), "steps-rows-columns.md"),
            ("cell.comment", lambda: ws["A1"].comment, "suite-drive"),
            ("ws.protection", lambda: setattr(ws, "protection", True), "data-model.md"),
            ("Font(vertAlign", lambda: sheets.Font(vertAlign="superscript"), "steps-format.md"),
            ("'double' border", lambda: sheets.Side(style="double"), "steps-format.md"),
            (
                "list from",
                lambda: sheets.DataValidation(type="list", formula1="$A$1:$A$5"),
                "steps-rules-dropdowns.md",
            ),
            (
                "CellIsRule(operator='notBetween')",
                lambda: ws.conditional_formatting.add(
                    "B2",
                    sheets.CellIsRule("notBetween", ["1", "2"], fill=sheets.PatternFill(bgColor="FF0000")),
                ),
                "steps-rules-dropdowns.md",
            ),
        ):
            with self.subTest(name), self.assertRaises(sheets.NotCovered) as refused:
                attempt()
            self.assertIn(name, str(refused.exception))
            self.assertIn(page, str(refused.exception))
        self.assertEqual(wb.pending(), [])
        self.assertEqual(site.steps_calls(), [])

    def test_a_file_name_a_values_workbook_and_a_call_too_large_are_refused_before_any_call(self):
        wb, site = self.open()
        with self.assertRaisesRegex(TypeError, "takes no file name"):
            wb.save("out.xlsx")
        with self.assertRaisesRegex(sheets.SheetsError, "^NotASpreadsheet: "):
            sheets.load_workbook("budget.xlsx", client=site)

        shown = sheets.load_workbook("84n0kmpagb", data_only=True, client=site)
        with self.assertRaisesRegex(sheets.SheetsError, "^ReadOnly: "):
            shown["Sales"]["A1"] = "x"
        self.assertEqual(site.calls[-1][0], "spreadsheet_values")

        for row in range(1, 102):
            wb["Sales"].insert_rows(row)
        with self.assertRaisesRegex(sheets.SheetsError, "^STEPS: 101 steps"):
            wb.save()
        self.assertEqual(site.steps_calls(), [])

    def test_a_busy_save_is_sent_again_with_the_same_key(self):
        wb, site = self.open()
        wb["Sales"]["A1"] = "x"
        site.refusals = [("WriteBusy", "The spreadsheet is busy")]
        with patch.object(sheets.time, "sleep"):
            self.assertEqual(wb.save(), 42)

        first, again = [fields for method, _verb, fields in site.calls if method == "spreadsheet_steps_apply"]
        self.assertEqual(first, again)

    def test_the_api_key_goes_only_to_frappe_site(self):
        env = {"FRAPPE_API_KEY": "k", "FRAPPE_API_SECRET": "s", "FRAPPE_SITE": "https://suite.example.com/"}
        with (
            patch.dict(sheets.os.environ, {**env, "CLAUDECODE": "1"}),
            patch.object(sheets.urllib.request, "urlopen") as urlopen,
        ):
            urlopen.return_value.__enter__.return_value = io.BytesIO(b'{"message": {"sheets": [], "rev": 3}}')
            wb = sheets.load_workbook("https://suite.example.com/d/84n0kmpagb")
            self.assertEqual(wb.rev, 3)
            with self.assertRaisesRegex(
                sheets.SheetsError, "^OtherSite: the link is on https://evil.example"
            ):
                sheets.load_workbook("https://evil.example/d/84n0kmpagb")

        request = urlopen.call_args.args[0]
        self.assertEqual(urlopen.call_count, 1)
        self.assertEqual(
            request.full_url,
            "https://suite.example.com/api/method/suite.sheets.http.routes.spreadsheet_read"
            "?node=84n0kmpagb&include=formats%2Cmerges%2Cobjects%2Csizes",
        )
        self.assertEqual(request.get_header("Authorization"), "token k:s")
        self.assertEqual(request.get_header("X-frappe-agent"), "sheets.py (Claude Code)")

    def test_a_save_sent_again_after_a_lost_answer_keeps_its_key_and_new_steps_get_a_new_one(self):
        wb, site = self.open()
        wb["Sales"]["A1"] = "x"
        site.refusals = [
            ("Connection", "no answer"),
            ("Connection", "no answer"),
            ("Connection", "no answer"),
            ("Connection", "no answer"),
            ("Connection", "no answer"),
        ]
        with patch.object(sheets.time, "sleep"), self.assertRaisesRegex(sheets.SheetsError, "^Connection"):
            wb.save()
        wb.save()
        wb["Sales"]["A2"] = "y"
        wb.save()

        keys = [call["key"] for call in site.steps_calls()]
        self.assertEqual(len(keys), 7)
        self.assertEqual(len(set(keys[:6])), 1)
        self.assertNotEqual(keys[5], keys[6])

    def test_a_look_cleared_past_the_typed_cells_is_sent_though_the_read_shows_none(self):
        steps = self.steps(
            lambda wb, ws: [
                setattr(ws["C2"], "fill", sheets.PatternFill(fill_type=None)),
                setattr(ws["A2"], "fill", sheets.PatternFill(fill_type=None)),
                setattr(
                    ws["A1"],
                    "alignment",
                    sheets.Alignment.read({"textWrap": "clip"}).copy(horizontal="center"),
                ),
            ]
        )
        self.assertEqual(steps, [fmt("C2", clear=["backgroundColor"]), fmt("A1", {"align": "center"})])

    def test_a_filter_follows_rows_inserted_before_it_and_append_refuses_a_sheet_it_cant_see(self):
        filtered = json.loads(json.dumps(SALES))
        filtered["sheets"][0]["objects"].append({"id": "f", "type": "filter", "range": "A1:B4"})
        wb, _site = self.open(filtered)
        ws = wb["Sales"]
        ws.insert_rows(1)
        ws.auto_filter.add_filter_column(0, ["North"])
        self.assertEqual(ws.auto_filter.ref, "A2:B5")
        self.assertEqual(wb.pending()[-1]["range"], "Sales!A2:B5")

        wb.add_step({"op": "insert_rows", "range": "Sales!2:3"})
        with self.assertRaisesRegex(sheets.SheetsError, "^Stale: "):
            ws.append(["West", 1])

    def test_openpyxl_arguments_it_cant_keep_are_refused_not_dropped(self):
        wb, _site = self.open()
        chart = bar_chart(wb["Sales"])
        chart.x_axis.title = "Region"
        for attempt in (
            lambda: sheets.ColorScaleRule(
                start_type="num", start_value=0, start_color="FFFFFF", end_type="max", end_color="000000"
            ),
            lambda: sheets.DataBarRule(start_type="num", start_value=5, color="1E88E5"),
            lambda: sheets.IconSetRule("3Arrows", "num", [0, 10, 20]),
            lambda: wb["Sales"].add_chart(chart, "E2"),
        ):
            with self.assertRaises(sheets.NotCovered):
                attempt()
        self.assertEqual(wb.pending(), [])


ANY = unittest.mock.ANY


def S_set(cell: str, rows: list) -> dict:
    return {"op": "set", "range": f"Sales!{cell}", "rows": rows}


def fmt(area: str, given: dict | None = None, clear: list | None = None) -> dict:
    step = {"op": "format", "range": f"Sales!{area}"}
    if given:
        step["set"] = given
    if clear:
        step["clear"] = clear
    return step


def add_validation(ws, validation, area: str) -> None:
    ws.add_data_validation(validation)
    validation.add(area)


def bar_chart(ws):
    chart = sheets.BarChart()
    chart.title = "By region"
    chart.grouping = "stacked"
    chart.width = 10
    chart.add_data(sheets.Reference(ws, min_col=2, min_row=1, max_row=3), titles_from_data=True)
    chart.set_categories(sheets.Reference(ws, min_col=1, min_row=2, max_row=3))
    return chart
