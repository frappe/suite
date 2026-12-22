# sheets.py: openpyxl names for the steps call

[sheets.py](sheets.py) edits a spreadsheet with the names openpyxl uses. It turns each change into a step of the [steps call](agent-guide.md#apply-steps), and `save()` sends them all as one call. It needs Python 3.10 or newer and nothing outside the standard library.

```python
import sys

sys.path.insert(0, "<the suite-sheets skill folder>")
from sheets import Font, PatternFill, load_workbook

wb = load_workbook("https://suite.example.com/d/<node>")
ws = wb["Sales"]
for cell in ws[1]:
    cell.font = Font(bold=True)
    cell.fill = PatternFill("solid", fgColor="F3F4F6")
ws.freeze_panes = "A2"
rev = wb.save()
print(rev)
```

## How it reads and saves

- `load_workbook` takes the spreadsheet's link, `<site>/d/<node>`, or its node. It reads nothing yet.
- The first time the code needs the spreadsheet, the helper reads all of it as typed, with its looks, merges, sizes and objects, in one call. It keeps the `rev` of that read.
- Changes wait in the order you make them. Reads after a change show it: a value you set, a row you inserted, a look you gave.
- `save()` sends every change as one steps call, with the read's `rev` as `base_rev`. All of it lands, or none. It answers the `rev` the call made. After a save, the next read reads the spreadsheet again.
- With `base_rev`, a person's edit made after the read is kept. Rows a person inserts move your changes with them. A cell a person typed in after the read, that your save writes, refuses the whole save with `CHANGED`.
- Row numbers you found before a `save()` don't follow a person's insert made after it. After each save, find the rows again before more changes.
- `wb.pending()` shows the steps that `save()` would send.
- `load_workbook(link, data_only=True)` reads what a tab shows, a formula as its result. That workbook refuses changes.

## What it covers

| openpyxl | Step |
| --- | --- |
| `ws["A1"].value = 5`, `ws["A1"] = 5`, `ws.cell(row, column, value)` | `set`. Cells set one by one go as few blocks |
| `.font`, `.fill`, `.border`, `.alignment`, `.number_format` | `format` |
| `ws.append([...])` | `set`, on the row below the last row with a value |
| `ws.insert_rows`, `delete_rows`, `insert_cols`, `delete_cols` | `insert_rows`, `delete_rows`, `insert_cols`, `delete_cols` |
| `ws.merge_cells`, `ws.unmerge_cells` | `merge`, `unmerge` |
| `ws.column_dimensions["B"].width`, `ws.row_dimensions[2].height`, `.hidden` | `width`, `height`, `hide`, `show` |
| `ws.freeze_panes = "B2"` or `None` | `freeze` |
| `ws.auto_filter.ref`, `ws.auto_filter.add_filter_column(0, ["East"])` | `filter`, `clear_filter` |
| `ws.conditional_formatting.add(range, rule)` with `CellIsRule`, `FormulaRule`, `ColorScaleRule`, `DataBarRule`, `IconSetRule` | `add_rule` |
| `ws.add_data_validation(dv)`, `dv.add("C2:C9")` | `set_validation` |
| `ws.add_chart(chart, "E2")` with `BarChart`, `LineChart`, `AreaChart`, `PieChart`, `ScatterChart` and `Reference` | `add_chart` |
| `wb.create_sheet`, `wb.remove`, `del wb[name]`, `wb.move_sheet`, `wb.copy_worksheet`, `ws.title = "New"` | `add_tab`, `delete_tab`, `move_tab`, `duplicate_tab`, `rename_tab` |
| `ws.sort("A1:D40", [("C", "desc")], header=True)`. Not in openpyxl | `sort` |
| `wb.undo(rev)`. Not in openpyxl | `undo`, alone in its call |

Reads: `ws["A1"].value`, `ws["A1:C3"]`, `ws[2]`, `ws["B"]`, `ws.iter_rows`, `ws.iter_cols`, `ws.values`, `ws.max_row`, `ws.max_column`, `ws.merged_cells.ranges`, `ws.freeze_panes`, `ws.auto_filter.ref`, `wb.sheetnames`, and the looks above.

## Where it differs from openpyxl

- A value is typed as a person types it, as [Values](agent-guide.md#values) says. `"007"` becomes 7, and `"'007"` keeps the text. `None` clears a cell. A date is typed year first.
- A typed read gives a number as a number, `TRUE` as `True`, and a formula as its text, such as `"=SUM(B2:B5)"`. A date reads as its typed text.
- A `Font`, `PatternFill`, `Border` or `Alignment` changes only the fields you give. `Font(bold=True)` keeps the cell's italic and size. `Font(bold=False)` takes bold off, and `PatternFill(fill_type=None)` takes the fill away.
- Sizes are converted: a font `size` and a row `height` are points, and a column `width` is characters, as in openpyxl. A width of 20 is 145 pixels.
- A colour rule gives a text colour and a fill only. A list dropdown takes its options as text, `formula1='"Open,Doing,Done"'`, not from a range. A chart needs `set_categories`, and every series on the same rows.
- After a `sort` or `wb.add_step`, that sheet's cells can't be read until `save()`.
- Formulas in the helper's reads stay as typed after an insert or delete, until `save()` reads again. The spreadsheet moves them as a tab does.
- One save holds up to 100 steps and 10,000 cells. For more, save part, then find the rows again.
- A whole read gives looks only inside the typed cells' area. Outside it, a cell's look reads as the default, though a person may have given it one.
- There is no `Workbook()` for a new spreadsheet. Create it with `spreadsheet_create` as [SKILL.md](SKILL.md) says, then load it.

## What it does not cover

Something the helper does not cover raises `NotCovered`, with the step page to use. Send that step yourself in the same save:

```python
wb.add_step({"op": "move_rows", "range": "Sales!8:9", "to": 2})
wb.save()
```

Rule and chart changes by `id`, `move_rows`, `move_cols` and `clear_validation` go this way. Comments, images, tables, protection, tab colours and pivot tables have no step: [data-model.md](data-model.md#what-you-can-change-today) says what an agent can change.

## Refusals

A refused call raises `SheetsError`. Its `kind` is the class in the guide's [Refusals](agent-guide.md#refusals) table, and its `message` is the call's message. Nothing was written.

- `CHANGED` or `GONE`: load the workbook again, read, and decide whether your change still applies.
- `WriteBusy`, or no answer: the helper sends the same call again, up to 4 times, with the same `key`, so it lands once. When it still fails, `save()` sent again with no new change uses that key too.
- `undo` refusals are in [steps-undo.md](steps-undo.md).

## Sign in

The helper signs in from `FRAPPE_SITE`, `FRAPPE_API_KEY` and `FRAPPE_API_SECRET`, as frappectl does when `auth whoami` answers `"source": "env"`. It sends the key only to `FRAPPE_SITE`, and refuses a link on another site. Without the key, it runs frappectl: pass the profile as `load_workbook(link, profile="<profile>")`. Never ask the user for a key in the chat.
