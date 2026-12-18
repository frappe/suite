---
name: suite-sheets
description: Create, read and write Frappe Suite Sheets spreadsheets. Use when asked to turn an Excel or CSV file into a Suite spreadsheet, make a spreadsheet from rows, read a spreadsheet's cells or values, write cells, add rows or a sheet, download one as an .xlsx file, or share one. Needs a site that runs Frappe Suite.
---

# Sheets spreadsheets in Suite

A spreadsheet holds one or more sheets, the tabs along its bottom. A write types values into cells as a user would. Every field, limit and refusal is in [agent-guide.md](agent-guide.md). Read it when a call needs more than this page gives. Its calls use `https://suite.example.com`: put the user's site there.

This skill is for Sheets API version 4. `GET $SITE/api/suite/sheets/agent-guide` answers the site's version on its first line, and in the `X-Sheets-Api-Version` header. When the site's version is higher, read that guide before you call, as calls may have changed.

## What a spreadsheet holds

A spreadsheet has sheets. A sheet has cells and objects. A cell has its typed text, its shown value and its look. Objects are frozen rows, protected ranges, filters, conditional formats, validation and charts. Merges are kept apart from objects: a read gives them with `include=merges`. Every change gets the next `rev`.

Open the page you need, when you need it:

| To | Open |
| --- | --- |
| Learn the parts, the format fields and the object types | [data-model.md](data-model.md) |
| Make a call: every field, limit and refusal | [agent-guide.md](agent-guide.md) |
| Change looks, rows and columns, merges, freeze, sheets, sort or filter | [agent-guide.md](agent-guide.md#apply-steps), then the page for the step |
| Read a part of a sheet, or how it looks | [agent-guide.md](agent-guide.md#read-part-of-a-sheet-and-how-it-looks) |
| Write without losing a person's edit | [agent-guide.md](agent-guide.md#write-from-a-read) |
| Undo a change you made | [steps-undo.md](steps-undo.md) |
| Add, change or remove colour rules and dropdowns | [steps-rules-dropdowns.md](steps-rules-dropdowns.md) |
| Add, change or remove charts | [steps-charts.md](steps-charts.md) |
| Download a spreadsheet as an .xlsx file, or keep one in Drive | [download.md](download.md) |
| Add rows to a sheet with a total, import a file, and other traps | [recipes.md](recipes.md) |

## Sign in

Use HTTP with an API key. Most Suite users are Website Users, and only HTTP serves them in full:

- MCP gives the `call_method` tool only to a System User.
- frappectl's browser sign-in refuses a Website User. With an API key frappectl can call these methods, but it prints only a refusal's message, not its class or fields, which the steps below need.
- MCP and frappectl can't upload a file to Suite.

The two ways in:

- **HTTP.** An API key of the user you work for, read from the environment. Send both headers on every call, with your own name in the second:

  ```sh
  SITE=https://<the user's Suite site>
  AUTH="Authorization: token $FRAPPE_API_KEY:$FRAPPE_API_SECRET"
  AGENT='X-Frappe-Agent: Claude'
  ```

  The agent header marks what you change as made by you for the user. Without it, the change reads as the user's own. To check the key, `GET $SITE/api/method/frappe.auth.get_logged_user` answers the user's email as `message`.

  Never ask for the key or the secret in the chat, and never use one pasted there. A chat keeps what is typed in it. When a secret was pasted, tell the user to make a new one with **Regenerate secret**. When the variables are empty, ask the user to set `FRAPPE_API_KEY` and `FRAPPE_API_SECRET` in their own terminal and start you from it. They make the key in Suite: Settings, Drive, External access, turn on **Connect file apps**, then **Generate API key**. When that switch is missing, a Suite admin turns on **Let everyone connect file apps** first.
- **MCP, as a System User.** When the server refuses you, or your MCP tools have no `call_method`, use HTTP. Below, "call `<method>` with `{...}`" names a method and its arguments: send them to `call_method` as `{"method": "<method>", "args": {...}}`. Call `frappe.auth.get_logged_user` to learn who you act as. An MCP call is always marked as an agent's. The mark takes its name from the OAuth app your client registered, else from the client name your client sends in each call's `_meta`, under `io.modelcontextprotocol/clientInfo`. With neither, the mark has no name, and people see "Agent for <the user>". A spreadsheet written as a plain Frappe document is refused, so write only through the methods below.

Every HTTP answer wraps its result in `data`. Over MCP the result is under `result`.

## Calls

Over MCP, call `suite.sheets.http.routes.<method>` with the HTTP body, plus `node` where the path has one. A cell that starts with "call" names the full method.

| Task | HTTP | MCP |
| --- | --- | --- |
| Find a folder | `GET /api/suite/drive/roots`, then list or search | call `suite.drive.http.routes.roots_discover`. The suite-drive skill lists and searches |
| Create | `POST /api/suite/sheets/spreadsheets` with `{"parent", "title", "sheets"}` | `spreadsheet_create` |
| Read as typed | `GET /api/suite/sheets/spreadsheets/<node>` | `spreadsheet_read` |
| Read as shown | `GET /api/suite/sheets/spreadsheets/<node>/values` | `spreadsheet_values` |
| See the layout, no cells | `GET /api/suite/sheets/spreadsheets/<node>/describe` | `spreadsheet_describe` |
| Write a block | `POST /api/suite/sheets/spreadsheets/<node>/cells` with `{"sheet", "start", "rows"}` | `spreadsheet_cells_write` |
| Add rows at the end | `POST /api/suite/sheets/spreadsheets/<node>/rows` with `{"sheet", "rows"}` | `spreadsheet_rows_append` |
| Add a sheet | `POST /api/suite/sheets/spreadsheets/<node>/sheets` with `{"name", "rows"}` | `spreadsheet_sheet_add` |
| Apply steps: looks, rows and columns, merges, freeze, sheets, sort, filter | `POST /api/suite/sheets/spreadsheets/<node>/steps` with `{"steps"}` | `spreadsheet_steps_apply` |
| Download as .xlsx | `GET /api/suite/sheets/spreadsheets/<node>/xlsx` answers the file | HTTP only: keep it in Drive instead |
| Keep an .xlsx copy in Drive | `POST /api/suite/sheets/spreadsheets/<node>/xlsx` with `{"parent"}` or `{}` | `spreadsheet_xlsx_save` |
| Share | `PUT /api/suite/drive/nodes/<node>/grants/<email>` with `{"role": 40}` | HTTP only |

- `sheets` is a list like `[{"name": "Costs", "rows": [["Item", "Cost"], ["Rent", 1200]]}]`. `rows` is a list of rows, each a list of values, from A1.
- A value is text, a number, `true`, `false` or `null`. Text starting with `=` is a formula. `""` clears a cell, and `null` leaves it as it is.
- Create and each write answer the spreadsheet's row and `rev`. Its `name` is the spreadsheet's node, which every later call takes.
- Both reads answer `{"sheets": [{"name", "rows"}], "rev"}`. A typed read gives formulas as typed. A read as shown gives each formula's result and each number as formatted. Both take `range`, such as `Costs!A1:D20`, and `include`, such as `formats,merges`.
- Send a read's `rev` as `base_rev` in a cell write or a row height set, and a `key` of your own in any write you may send again. See the guide's [Write from a read](agent-guide.md#write-from-a-read).
- After the last write with formulas, read as shown once. Look for error values such as `#NAME?` or `#DIV/0!` before you tell the user it's done.
- When you name a spreadsheet to the user, link its title to `$SITE/d/<node>`.
- A share's `role` is `10` read, `20` comment, `40` edit or `50` manage. The suite-drive skill moves, renames and trashes.
- These skills don't read or write comments. When asked, tell the user to comment in the browser.

## Ask first

Ask the user before you share a spreadsheet, unless they asked for that share. For a share, name who gets access and at which role.

## Turn an Excel or CSV file into a spreadsheet

**Over HTTP,** upload the file to Drive, then import it. The suite-drive skill's `upload.md` shows both. The import keeps formulas, number formats, merges and styles. [recipes.md](recipes.md) does both in one command, with `import-sheet.py` beside this file.

**Over MCP, as a System User,** a local file's bytes can't be sent. When the file is already in Drive, import it: call `suite.drive.http.routes.node_create` as `upload.md` shows. Otherwise read the file yourself and create the spreadsheet from its rows. Each sheet of the file becomes one entry in `sheets`, with formulas as `=` text. Styles, number formats and merges are lost this way, so say so to the user.

One call takes up to 10,000 cells and 1 MB, counted across every sheet. For a larger file, create with the first rows, then write each next block with `spreadsheet_cells_write`, its `start` at the first row not yet written, such as `A10001`. Add each further sheet with `spreadsheet_sheet_add`.

## Change a few cells

Write only those cells, with `null` for any between them, and send the read's `rev` as `base_rev`. A read and a write back of the whole sheet loses what a person types in between. Write from what the typed read gives, never the values: a result written back replaces its formula.

## When a call is refused

A refusal names its class and a message, in `errors[0]` over HTTP. Over MCP, it comes back as an error with only the message: find the row whose meaning matches it. Act on the guide's [Refusals](agent-guide.md#refusals) table. `WriteBusy` asks you to send the same call again, after `retry_ms` when the answer has it. `SheetsRefused` gets the same answer every time, so change the call.

For a refusal the table doesn't name, don't guess and don't send it again. Give the user the call and the message. Never work around `DriveForbidden`. Give the user its message. When access is missing, whoever manages the item can give it. When the item is in the trash, the suite-drive skill can take it out.

## Recipes and traps

Read [recipes.md](recipes.md) before you add rows to a sheet with a total, change a number a formula uses, stop a share, or import a file. It names the traps agents fall into in each.
