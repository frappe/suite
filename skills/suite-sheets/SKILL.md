---
name: suite-sheets
description: Create, read and write Frappe Suite Sheets spreadsheets through frappectl. Use whenever asked to turn an Excel or CSV file into a Suite spreadsheet, make a spreadsheet from rows, read a spreadsheet's cells or values, write cells, add rows or a sheet, change looks, rows, sheets and charts with openpyxl-style Python, download one as an .xlsx file, or share one. Needs a site that runs Frappe Suite.
---

# Sheets spreadsheets in Suite

A spreadsheet is a node in Drive. The node's `name` is the id that every call takes. A spreadsheet holds one or more sheets, the tabs along its bottom. A write types values into cells as a user would.

Read and change spreadsheets with `frappectl`. Use only the methods this file names. A write as a plain Frappe document is refused.

## Change a spreadsheet with Python first

When you can run Python 3.10 or newer, change a spreadsheet with [sheets.py](sheets.py), the helper in this folder. It takes openpyxl's names, such as `ws["A1"].font = Font(bold=True)`, `ws.append`, `ws.insert_rows`, `ws.merge_cells`, `ws.add_chart` and `ws.title`. `save()` sends every change as one steps call with the `rev` it read, so a person's edit made meanwhile is kept and your change lands on the cells you read.

```python
import sys

sys.path.insert(0, "<this skill's folder>")
from sheets import Font, load_workbook

wb = load_workbook("<site>/d/<node>")
ws = wb["Sales"]
ws["A1"].font = Font(bold=True)
ws.append(["West", 120])
print(wb.save())
```

- It signs in from `FRAPPE_SITE`, `FRAPPE_API_KEY` and `FRAPPE_API_SECRET`, as frappectl does when `auth whoami` answers `"source": "env"`. With a profile, pass `load_workbook(<link>, profile="<profile>")`.
- [sheets-helper.md](sheets-helper.md) lists what it covers and where it differs from openpyxl. Something it does not cover raises `NotCovered`, which names the step page to use.
- When you cannot open the file, save it with `frappectl -s <profile> skill show suite/suite-sheets --file sheets.py > sheets.py`.
- Without Python, use the calls in this file.

This skill is for Sheets API version 4. `frappectl -s <profile> skill show suite/suite-sheets --file agent-guide.md` prints the site's own guide. Its first line names the site's version. When the site's version is higher, read that guide before you call, as calls may have changed.

## What a spreadsheet holds

A spreadsheet has sheets. A sheet has cells and objects. A cell has its typed text, its shown value and its look. Objects are frozen rows, protected ranges, filters, conditional formats, validation and charts. Merges are kept apart from objects: a read gives them with `include=merges`. Every change gets the next `rev`.

Open the page you need, when you need it:

| To | Open |
| --- | --- |
| Change cells, looks, rows, sheets, rules, dropdowns or charts from Python | [sheets-helper.md](sheets-helper.md) |
| Learn the parts, the format fields and the object types | [data-model.md](data-model.md) |
| Make a call: every field, limit and refusal | [agent-guide.md](agent-guide.md) |
| Change looks, rows and columns, merges, freeze, sheets, sort or filter | [agent-guide.md](agent-guide.md#apply-steps), then the page for the step |
| Read a part of a sheet, or how it looks | [agent-guide.md](agent-guide.md#read-part-of-a-sheet-and-how-it-looks) |
| Write without losing a person's edit | [agent-guide.md](agent-guide.md#write-from-a-read) |
| Undo a change you made | [steps-undo.md](steps-undo.md) |
| Add, change or remove colour rules and dropdowns | [steps-rules-dropdowns.md](steps-rules-dropdowns.md) |
| Add, change or remove charts | [steps-charts.md](steps-charts.md) |
| Download a spreadsheet as an .xlsx file, or keep one in Drive | [download.md](download.md) |
| Add rows to a sheet with a total, import a file, and other traps | [reference/recipes.md](reference/recipes.md) |

When you cannot open a page, run `frappectl -s <profile> skill show suite/suite-sheets --file <page>`, such as `--file reference/recipes.md`.

## Connect

When you have Frappe's MCP tools and no `frappectl`, skip this section. Use [Without frappectl](#without-frappectl).

List the frappectl profiles with `frappectl auth list --json`. When the user named a site, take its profile. When only one profile exists, take that one. When there are several, ask the user which one. Pass the profile as `-s <profile>` on every call. Check it first:

```sh
frappectl -s <profile> auth whoami
```

The answer names the `site` and the `user` you act as.

When there is no profile, run `frappectl auth whoami` without `-s`. When its answer has `"source": "env"`, frappectl signs in from environment variables. Leave out `-s <profile>` on every call, and work on the `site` it names.

If there is no profile and no `env` sign-in, stop. Ask the user to run `frappectl auth login <site>` in their own terminal. Never ask for a password or a key in the chat, because the sign-in happens there.

Call a method from the table in [Calls](#calls) like this:

```sh
frappectl -s <profile> method call suite.sheets.http.routes.spreadsheet_cells_write -f node=<node> -f sheet=Costs -f start=C1 -F 'rows:=[["Paid"],[true],[false],[null]]'
```

- Keep the `-X` that a row shows before its method. A row with no `-X` is a POST, and needs none.
- A wrong verb answers "Not permitted". That is not an access problem.
- `-f key=value` sends text. `-F key:=<json>` sends a number, a list, an object, `true` or `false`.
- frappectl prints the result as JSON.
- A refused call prints `error:` and the message only.
- frappectl sends your agent name itself. Versions and activity then name you beside the user.

## Calls

Every method in this table starts with `suite.sheets.http.routes.`, except those that show a full name.

| Task | Call | Fields |
| --- | --- | --- |
| Find home | `-X GET suite.drive.http.routes.roots_discover` | None |
| Create | `spreadsheet_create` | `parent`, `title`, `sheets` |
| Read as typed | `-X GET spreadsheet_read` | `node` |
| Read as shown | `-X GET spreadsheet_values` | `node` |
| See the layout, no cells | `-X GET spreadsheet_describe` | `node` |
| Write a block | `spreadsheet_cells_write` | `node`, `sheet`, `start`, `rows` |
| Add rows at the end | `spreadsheet_rows_append` | `node`, `sheet`, `rows` |
| Add a sheet | `spreadsheet_sheet_add` | `node`, `name`, `rows` |
| Apply steps: looks, rows and columns, merges, freeze, sheets, sort, filter | `spreadsheet_steps_apply` | `node`, `steps` |
| Set row heights | `spreadsheet_row_heights_set` | `node`, `sheet`, `start`, `heights` |
| Keep an .xlsx copy in Drive | `spreadsheet_xlsx_save` | `node`, `parent` |
| Find a person | `-X GET suite.api.routes.people_get` | `q` |
| Share | `-X PUT suite.drive.http.routes.node_put_grant` | `node`, `principal`, `role` |

- `parent` is a folder's node. Home answers the user's own Drive as `personal.node`.
- `sheets` is a list like `[{"name": "Costs", "rows": [["Item", "Cost"], ["Rent", 1200]]}]`.
- `rows` is a list of rows, each a list of values, from A1.
- A value is text, a number, `true`, `false` or `null`. Text that starts with `=` is a formula.
- `""` clears a cell, and `null` leaves it as it is.
- Create and each write answer the spreadsheet's row and `rev`. The row's `name` is the spreadsheet's node.
- Both reads answer `{"sheets": [{"name", "rows"}], "rev"}`.
- Both reads take `range`, such as `Costs!A1:D20`, and `include`, such as `formats,merges`.
- Send a read's `rev` as `base_rev` in a cell write, a steps call or a row height set. It is a number: `-F base_rev:=<rev>`. The step pages show steps without it, but a steps call from a read takes it too. An `undo` step is the one that goes without it.
- After a steps call, read the range back with `include=formats` or `include=objects` to check that the change is where you meant it.
- Send a `key` of your own in any write that you may send again. See the guide's [Write from a read](agent-guide.md#write-from-a-read).
- An .xlsx copy goes in the spreadsheet's folder in Drive unless you send `parent`. `frappectl file download` puts the file on the user's computer, and [download.md](download.md) shows the call. "My current folder" is the folder you work in on their computer, so download there.
- A typed read gives formulas as typed. A read as shown gives each formula's result and each number as formatted.
- A share takes a user id as `principal` and a number as `role`. The suite-drive skill gives the steps.
- The suite-drive skill also lists, searches, moves, copies, renames and trashes.

[agent-guide.md](agent-guide.md) holds every field, limit and refusal. Read it when a call needs more than this file gives. When you cannot open the file, run `frappectl -s <profile> skill show suite/suite-sheets --file agent-guide.md`.

Comments go through the suite-drive skill's Comments section. For one cell, use the anchor `sheets:cell:<cell>!<sheet>`, such as `sheets:cell:B2!Costs`. For the whole spreadsheet, use `document`.

## Ask first

Ask the user before you share a spreadsheet, unless they asked for that share. For a share, name who gets access and at which role.

Before you change a spreadsheet, check that it is the one the user named: its owner and its folder. When it is not, or more than one spreadsheet matches, ask.

## Turn an Excel or CSV file into a spreadsheet

Always import a file that the user gives. The import keeps formulas, number formats, merges and styles.

1. Upload the file as a private file, and take `name` from the answer:

   ```sh
   frappectl -s <profile> file upload budget.xlsx --private
   ```

2. Move it into a Drive folder. The answer's `name` is the file's node:

   ```sh
   frappectl -s <profile> method call suite.drive.http.routes.upload_from_file -f parent_node=<folder node> -f file=<name from step 1>
   ```

3. Import the file's node with `suite.drive.http.routes.node_create`:

   ```sh
   frappectl -s <profile> method call suite.drive.http.routes.node_create -f parent_node=<folder node> -f title=<title> \
     -f kind=document -f content_doctype=Sheet -f from_node=<file node> -F deduplicate_title:=true
   ```

The file stays in the folder beside the spreadsheet. Trash it only when the user asks.

When the file is already in Drive, skip steps 1 and 2. The guide's [Import an .xlsx or .csv file](agent-guide.md#import-an-xlsx-or-csv-file) section has the details and refusals.

When you cannot upload, read the file yourself and create the spreadsheet from its rows. Each sheet of the file becomes one entry in `sheets`, with formulas as `=` text. Styles, number formats and merges are lost this way, so tell the user.

One call takes up to 10,000 cells and 1 MB, counted across every sheet. For a larger file:

1. Create the spreadsheet with the first rows.
2. Write each next block with `spreadsheet_cells_write`. Set its `start` to the first row not yet written, such as `A10001`.
3. Add each further sheet with `spreadsheet_sheet_add`.

## Change a few cells

1. Read the sheet as typed.
2. Write only the cells that change, with `null` for any cell between them. Send the read's `rev` as `base_rev`.
3. Read as shown once after the last write with formulas.
4. Look for error values such as `#NAME?` or `#DIV/0!` before you tell the user that the work is done.

## Traps

- A read and a write back of the whole sheet loses what a person types in between.
- A steps call without `base_rev` works on the rows as they are when it arrives. When a person inserted a row after your read, your format, chart, dropdown or sort lands one row off.
- Write from what the typed read gives, never from the values. A result written back replaces its formula.
- A refusal about a cell, a sheet or a value gets the same answer every time. Change the call.
- A refusal that says the spreadsheet is busy asks for the same call again in a moment.
- A refusal that says the spreadsheet is not converted yet asks for the same call again in a minute.
- A values read or a download refused for its time, its memory or a failure gets the same answer until the spreadsheet changes.
- Do not guess at a refusal that the guide's [Refusals](agent-guide.md#refusals) table does not explain, because a guessed fix can change what the user did not ask for. Give the user the call and the message.
- Never work around a refusal about access. Give the user its message. The person who manages the item can give access.
- When the item is in the trash, the suite-drive skill can take it out.

[reference/recipes.md](reference/recipes.md) names more traps. Read it before you do one of these:

- Add rows to a sheet with a total.
- Change a number that a formula uses.
- Stop a share.
- Import a file.

## Without frappectl

Frappe's MCP `call_method` tool takes `{"method": "<method>", "args": {...}}`, and answers under `result`. `<method>` is the method's full name, without `-X` and its verb. `<site>` is the address of the site the MCP server names. It serves the GET and POST rows only, so a share does not work there. It cannot upload a file. The import of a file already in Drive is a POST, so it works there.

## Report

Tell the user what you did. Link each spreadsheet's title to `<site>/d/<node>`. `<site>` is the `site` that `auth whoami` answers.
