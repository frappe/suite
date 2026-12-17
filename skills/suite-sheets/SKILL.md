---
name: suite-sheets
description: Create, read and write Frappe Suite Sheets spreadsheets through frappectl. Use when asked to turn an Excel or CSV file into a Suite spreadsheet, make a spreadsheet from rows, read a spreadsheet's cells or values, write cells, add rows or a sheet, or share one. Needs a site that runs Frappe Suite.
---

# Sheets spreadsheets in Suite

A spreadsheet is a node in Drive. The node's `name` is the id that every call takes. A spreadsheet holds one or more sheets, the tabs along its bottom. A write types values into cells as a user would.

Read and change spreadsheets with `frappectl`. Use only the methods this file names. A write as a plain Frappe document is refused.

## 1. Connect

Ask the user for a frappectl profile of their Suite site. Pass it as `-s <p>` on every call. Check it first:

```sh
frappectl -s <p> auth whoami
```

The answer names the `site` and the `user` you act as. If there is no profile, stop. Ask the user to run `frappectl auth login <site>` in their own terminal. Never ask for a password or a key in the chat.

Call a method from the table in [Calls](#2-calls) like this:

```sh
frappectl -s <p> method call suite.sheets.http.routes.spreadsheet_cells_write -f node=<node> -f sheet=Costs -f start=C1 -F 'rows:=[["Paid"],[true],[false],[null]]'
```

- Pass `-X` with the verb in the Verb column. A POST row needs no `-X`.
- A wrong verb answers "Not permitted". That is not an access problem.
- `-f key=value` sends text. `-F key:=<json>` sends a number, a list, an object, `true` or `false`.
- frappectl prints the result as JSON.
- A refused call prints `error:` and the message only.
- frappectl sends your agent name itself. Versions and activity then name you beside the user.

## 2. Calls

Every method in this table starts with `suite.sheets.http.routes.`, except those that show a full name.

| Task | Method | Verb | Fields |
| --- | --- | --- | --- |
| Find home | `suite.drive.http.routes.roots_discover` | GET | None |
| Create | `spreadsheet_create` | POST | `parent`, `title`, `sheets` |
| Read as typed | `spreadsheet_read` | GET | `node` |
| Read as shown | `spreadsheet_values` | GET | `node` |
| Write a block | `spreadsheet_cells_write` | POST | `node`, `sheet`, `start`, `rows` |
| Add rows at the end | `spreadsheet_rows_append` | POST | `node`, `sheet`, `rows` |
| Add a sheet | `spreadsheet_sheet_add` | POST | `node`, `name`, `rows` |
| Set row heights | `spreadsheet_row_heights_set` | POST | `node`, `sheet`, `start`, `heights` |
| Find a person | `suite.api.routes.people_get` | GET | `q` |
| Share | `suite.drive.http.routes.node_put_grant` | PUT | `node`, `principal`, `role` |

- `parent` is a folder's node. Home answers the user's own Drive as `personal.node`.
- `sheets` is a list like `[{"name": "Costs", "rows": [["Item", "Cost"], ["Rent", 1200]]}]`.
- `rows` is a list of rows, each a list of values, from A1.
- A value is text, a number, `true`, `false` or `null`. Text that starts with `=` is a formula.
- `""` clears a cell, and `null` leaves it as it is.
- Create and each write answer the spreadsheet's row and `rev`. The row's `name` is the spreadsheet's node.
- Both reads answer `{"sheets": [{"name", "rows"}]}`.
- A typed read gives formulas as typed. A read as shown gives each formula's result and each number as formatted.
- A share takes a user id as `principal` and a number as `role`. The suite-drive skill gives the steps.
- The suite-drive skill also lists, searches, moves, renames and trashes.
- When you name a spreadsheet to the user, link its title to `<site>/d/<node>`. `<site>` is the `site` that `auth whoami` answers.

[agent-guide.md](agent-guide.md) holds every field, limit and refusal. Read it when a call needs more than this file gives.

This skill does not read or write comments. When asked, tell the user to comment in the browser.

## 3. Ask first

Ask the user before you share a spreadsheet, unless they asked for that share. For a share, name who gets access and at which role.

## 4. Turn an Excel or CSV file into a spreadsheet

Always import a file that the user gives. The import keeps formulas, number formats, merges and styles.

1. Upload the file to Drive. An upload takes HTTP, and the suite-drive skill's `reference/upload.md` shows the calls.
2. Import the uploaded file with `suite.drive.http.routes.node_create`:

   ```sh
   frappectl -s <p> method call suite.drive.http.routes.node_create -f parent_node=<folder node> -f title=<title> \
     -f kind=document -f content_doctype=Sheet -f from_node=<file node> -F deduplicate_title:=true
   ```

[reference/recipes.md](reference/recipes.md) does both steps in one command, with `import-sheet.py` beside this file.

When the file is already in Drive, skip step 1.

When you cannot upload, read the file yourself and create the spreadsheet from its rows. Each sheet of the file becomes one entry in `sheets`, with formulas as `=` text. Styles, number formats and merges are lost this way, so tell the user.

One call takes up to 10,000 cells and 1 MB, counted across every sheet. For a larger file:

1. Create the spreadsheet with the first rows.
2. Write each next block with `spreadsheet_cells_write`. Set its `start` to the first row not yet written, such as `A10001`.
3. Add each further sheet with `spreadsheet_sheet_add`.

## 5. Change a few cells

1. Read the sheet as typed.
2. Write only the cells that change, with `null` for any cell between them.
3. Read as shown once after the last write with formulas.
4. Look for error values such as `#NAME?` or `#DIV/0!` before you tell the user that the work is done.

## 6. Traps

- A read and a write back of the whole sheet loses what a person types in between.
- Write from what the typed read gives, never from the values. A result written back replaces its formula.
- A refusal about a cell, a sheet or a value gets the same answer every time. Change the call.
- A refusal that says the spreadsheet is busy asks for the same call again in a moment.
- A refusal that says the spreadsheet is not converted yet asks for the same call again in a minute.
- Do not guess at a refusal that the guide's [Refusals](agent-guide.md#refusals) table does not explain. Give the user the call and the message.
- Never work around a refusal about access. Give the user its message. The person who manages the item can give access.
- When the item is in the trash, the suite-drive skill can take it out.

[reference/recipes.md](reference/recipes.md) names more traps. Read it before you do one of these:

- Add rows to a sheet with a total.
- Change a number that a formula uses.
- Stop a share.
- Import a file.

## 7. Without frappectl

- **MCP.** Frappe's `call_method` tool takes `{"method": "<method>", "args": {...}}`, and answers under `result`. It serves the GET and POST rows only, so a share does not work there. The import of a file already in Drive is a POST, so it works there.
- **HTTP.** The guide's [Over HTTP](agent-guide.md#over-http) section gives the sign-in and the path of every row.

## Reference

- [reference/recipes.md](reference/recipes.md): recipes for common spreadsheet tasks, and their traps.
- [agent-guide.md](agent-guide.md): every field, limit and refusal.
