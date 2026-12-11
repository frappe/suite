---
name: suite-sheets
description: Create, read and write Frappe Suite Sheets spreadsheets. Use when asked to turn an Excel or CSV file into a Suite spreadsheet, make a spreadsheet from rows, read a spreadsheet's cells or values, write cells, add rows or a sheet, or share one.
---

# Sheets spreadsheets in Suite

A spreadsheet holds one or more sheets, the tabs along its bottom. A write types values into cells as a user would. Every field, limit and refusal is in [agent-guide.md](agent-guide.md). Its calls use `https://suite.example.com`: put the user's site there.

## Sign in

Use HTTP with an API key. Most Suite users are Website Users, and only HTTP serves them in full:

- MCP gives the `call_method` tool only to a System User.
- frappectl's browser sign-in refuses a Website User. With an API key frappectl works, but it shows only a refusal's message, and the steps below act on its class.
- Neither can upload a file to Suite.

- **HTTP.** An API key of the user you work for. Send both headers on every call, with your own name in the second:

  ```sh
  SITE=https://<the user's Suite site>
  AUTH='Authorization: token <api_key>:<api_secret>'
  AGENT='X-Frappe-Agent: Claude'
  ```

  The agent header marks what you change as made by you for the user. Without it, the change reads as the user's own. To check the key, `GET $SITE/api/method/frappe.auth.get_logged_user` answers the user's email as `message`.
- **MCP, as a System User.** Frappe's MCP server lets in a System User, or a role the site adds for MCP, and gives the `call_method` tool only to a System User. A Suite user is not one. When the server refuses you, or your MCP tools have no `call_method`, use HTTP. Call `frappe.auth.get_logged_user` to learn who you act as. Below, "call `<method>` with `{...}`" names a method and its arguments: send them to `call_method` as `{"method": "<method>", "args": {...}}`. An MCP call is always marked as an agent's. The mark takes its name from the OAuth app your client registered, else from the client name your client sends in each call's `_meta`, under `io.modelcontextprotocol/clientInfo`. With neither, the mark reads "MCP". A spreadsheet written as a plain Frappe document is refused, so write only through the methods below.

Every HTTP answer wraps its result in `data`. Over MCP the result is under `result`.

## Calls

Over MCP, call `suite.sheets.http.routes.<method>` with the HTTP body, plus `node` where the path has one.

| Task | HTTP | MCP method |
| --- | --- | --- |
| Find a folder | `GET /api/suite/drive/roots`, then list or search | call `suite.drive.http.routes.roots_discover`. The suite-drive skill lists and searches |
| Create | `POST /api/suite/sheets/spreadsheets` with `{"parent", "title", "sheets"}` | `spreadsheet_create` |
| Read as typed | `GET /api/suite/sheets/spreadsheets/<node>` | `spreadsheet_read` |
| Read as shown | `GET /api/suite/sheets/spreadsheets/<node>/values` | `spreadsheet_values` |
| Write a block | `POST /api/suite/sheets/spreadsheets/<node>/cells` with `{"sheet", "start", "rows"}` | `spreadsheet_cells_write` |
| Add rows at the end | `POST /api/suite/sheets/spreadsheets/<node>/rows` with `{"sheet", "rows"}` | `spreadsheet_rows_append` |
| Add a sheet | `POST /api/suite/sheets/spreadsheets/<node>/sheets` with `{"name", "rows"}` | `spreadsheet_sheet_add` |
| Share | `PUT /api/suite/drive/nodes/<node>/grants/<email>` with `{"role": 40}` | HTTP only |

- `sheets` is a list like `[{"name": "Costs", "rows": [["Item", "Cost"], ["Rent", 1200]]}]`. `rows` is a list of rows, each a list of values, from A1.
- A value is text, a number, `true`, `false` or `null`. Text starting with `=` is a formula. `""` clears a cell, and `null` leaves it as it is.
- Create and each write answer the spreadsheet's row and `rev`. Its `name` is the spreadsheet's node, which every later call takes.
- Both reads answer `{"sheets": [{"name", "rows"}]}`. A typed read gives formulas as typed. A read as shown gives each formula's result and each number as formatted.
- Open the spreadsheet in a browser at `$SITE/d/<node>`.
- A share's `role` is `10` read, `20` comment, `40` edit or `50` manage. The suite-drive skill moves, renames and trashes.
- These skills don't read or write comments. When asked, tell the user to comment in the browser.

## Turn an Excel or CSV file into a spreadsheet

**Over HTTP,** upload the file to Drive, then import it. The suite-drive skill's `upload.md` shows both. The import keeps formulas, number formats, merges and styles.

**Over MCP, as a System User,** a local file's bytes can't be sent. When the file is already in Drive, import it: call `suite.drive.http.routes.node_create` as `upload.md` shows. Otherwise read the file yourself and create the spreadsheet from its rows. Each sheet of the file becomes one entry in `sheets`, with formulas as `=` text. Styles, number formats and merges are lost this way, so say so to the user.

One call takes up to 10,000 cells and 1 MB, counted across every sheet. For a larger file, create with the first rows, then write each next block with `spreadsheet_cells_write`, its `start` at the first row not yet written, such as `A10001`. Add each further sheet with `spreadsheet_sheet_add`.

## Change a few cells

Write only those cells, with `null` for any between them. A read and a write back of the whole sheet loses what a person types in between. Write from what the typed read gives, never the values: a result written back replaces its formula.

## When a call is refused

A refusal names its class and a message, in `errors[0]` over HTTP. Over MCP, it comes back as an error with only the message. Act on the guide's [Refusals](agent-guide.md#refusals) table. `WriteBusy` asks you to send the same call again, after `retry_ms` when the answer has it. `SheetsRefused` gets the same answer every time, so change the call.
