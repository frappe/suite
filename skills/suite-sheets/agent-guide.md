Sheets API version 4

# Working on a spreadsheet as an agent

This guide shows how an agent, or any script, finds, creates, reads, writes and shares a Sheets spreadsheet with no tab open. A spreadsheet holds one or more sheets, the tabs along its bottom. A write types values into a sheet's cells, as a user would. A read gives back what was typed, in the form that a write takes.

The steps use `frappectl`.

## The loop

Sign in as the user the agent works for. Find the user's frappectl profile of the site with `frappectl auth list --json`. Pass the profile as `-s <profile>` on every call. When there is no profile and `frappectl auth whoami` answers `"source": "env"`, frappectl signs in from environment variables: leave out `-s <profile>`. If there is neither, ask the user to run `frappectl auth login https://suite.example.com` in their own terminal. History and versions name that user, and the agent beside them.

```sh
frappectl -s <profile> auth whoami
```

The answer names the `site` and the `user`. A GET, PATCH, PUT or DELETE call takes `-X` with that verb. `-f key=value` sends text, and `-F key:=<json>` sends a number, a list, an object, `true` or `false`.

**1. Find home.** `personal` is the user's own Drive. `organization` is the shared one, or `null`.

```sh
frappectl -s <profile> method call -X GET suite.drive.http.routes.roots_discover
```

```json
{ "personal": { "node": "84kgnp5ehu", "title": "My Drive" }, "organization": null }
```

**2. Find a folder or a spreadsheet.** List a folder, or search by title.

```sh
frappectl -s <profile> method call -X GET suite.drive.http.routes.node_children -f node=<folder node>
frappectl -s <profile> method call -X GET suite.drive.http.routes.view_list -f view=search -f term=budget
```

Both answer rows, shown here with the fields an agent needs. `name` is the node id that every other call takes. A folder has `"kind": "folder"`. A spreadsheet has `"kind": "document"` and `"mime": "frappe/sheet"`. While `next_cursor` is not null, send it as `cursor` for the next rows.

```json
{ "rows": [{ "name": "84n0kmpagb", "title": "Plans", "kind": "folder", "parent_node": "84kgnp5ehu", "mime": null }], "next_cursor": null }
```

**3. Create a spreadsheet** in a folder. The user needs upload access to it.

- `title` is up to 140 characters.
- `sheets` is a list of one or more sheets, in the order that their tabs show.
- Each sheet has a `name`. When it holds anything, it also has `rows`, typed from A1.

```sh
frappectl -s <profile> method call suite.sheets.http.routes.spreadsheet_create -f parent=<folder node> -f title=Budget \
  -F 'sheets:=[{"name": "Costs", "rows": [["Item", "Cost"], ["Rent", 1200], ["Food", 300], ["Total", "=SUM(B2:B3)"]]}, {"name": "Notes"}]'
```

**4. Read it.** The answer is every sheet, in tab order, with what was typed in each cell.

```sh
frappectl -s <profile> method call -X GET suite.sheets.http.routes.spreadsheet_read -f node=<node>
```

```json
{ "sheets": [
  { "name": "Costs", "rows": [["Item", "Cost"], ["Rent", "1200"], ["Food", "300"], ["Total", "=SUM(B2:B3)"]] },
  { "name": "Notes", "rows": [] }
] }
```

- The rows run from A1 to the sheet's last used row. Each row runs to its last used cell.
- An empty cell between two used cells reads as `""`. An empty row reads as `[]`. An empty sheet reads as `"rows": []`.
- A read gives what was typed, not what a tab shows. A formula reads as the formula, and every value reads as text, such as `"1200"`.
- A sheet's `rows` sent back as a cell write from `A1` change nothing, when they fit in one write.

To see what a tab shows, read the values. The answer has the same shape.

```sh
frappectl -s <profile> method call -X GET suite.sheets.http.routes.spreadsheet_values -f node=<node>
```

```json
{ "sheets": [
  { "name": "Costs", "rows": [["Item", "Cost"], ["Rent", "1200"], ["Food", "300"], ["Total", "1500"]] },
  { "name": "Notes", "rows": [] }
] }
```

- A formula reads as its result. A number reads as its format shows it, such as `"$1,200.00"` or `"15.0%"`.
- A date with no set style reads in the spreadsheet's date order: `"15/1/2026"` day first, or `"1/15/2026"` month first. A date typed as `"2026-01-15"` keeps that style.
- An error reads as a tab shows it, such as `"#DIV/0!"`, `"#CIRC!"`, `"#NAME?"` or `"#ERROR!"`.
- A formula that fills more cells, such as `=SEQUENCE(3)`, shows each filled cell at its place. With a typed cell in its way, it reads `"#SPILL!"`.
- `NOW` and `TODAY` count in UTC. `NOW`, `TODAY`, `RAND` and `RANDBETWEEN` are worked out again on each read, so their result can change.
- The values are each cell's result, not a picture of the tab. Cells in hidden rows, in hidden columns and in rows that a filter hides are included.
- A sparkline reads blank. A cell under a merge reads its own value, though a tab shows only the merge's top-left cell.
- Working out the values can take up to 10 seconds and about 1 GB of memory. A spreadsheet whose formulas need more is refused.
- After that refusal, each values read is refused at once until the spreadsheet changes, for up to an hour. Read the spreadsheet as typed.

To write, start from what the typed read gives, never from the values. A result written back replaces its formula.

**5. Write a block of cells.** The user needs edit access to the spreadsheet.

- `sheet` names the sheet, in any letter case.
- `start` is the cell that the block's top left lands on, such as `B2`.
- Each row of `rows` lands in the next row down. The cells around the block stay as they are.

```sh
frappectl -s <profile> method call suite.sheets.http.routes.spreadsheet_cells_write -f node=<node> -f sheet=Costs -f start=C1 \
  -F 'rows:=[["Paid"], [true], [false], [null]]'
```

**6. Add rows** below the sheet's last used row, from column A. On an empty sheet they land from A1.

```sh
frappectl -s <profile> method call suite.sheets.http.routes.spreadsheet_rows_append -f node=<node> -f sheet=Notes \
  -F 'rows:=[["Rent goes up in March"], ["Food is a guess"]]'
```

**7. Add a sheet** after the others. `rows` is optional, typed from A1.

```sh
frappectl -s <profile> method call suite.sheets.http.routes.spreadsheet_sheet_add -f node=<node> -f name=Summary \
  -F 'rows:=[["Total cost", "=Costs!B4"]]'
```

**8. Set row heights.** A row is 28 pixels tall until it is sized. `start` is the first row's number, from 1. Each height in `heights` sizes the next row down. This call sizes rows 2, 3 and 5 and leaves row 4:

```sh
frappectl -s <profile> method call suite.sheets.http.routes.spreadsheet_row_heights_set -f node=<node> -f sheet=Costs \
  -F start:=2 -F 'heights:=[60, 60, null, 120]'
```

- A height is a number of pixels from 16 to 400. `null` leaves a row as it is.
- One call sizes up to 10,000 rows, `null` ones counted.
- Pick each height yourself, from the text in the row. A line of text is 1.25 times its font size, rounded. A row needs 6 more pixels than its lines.
- At the default 13-pixel size a line is 16 pixels, so N lines need 16 × N + 6. That is 38 for 2 lines and 54 for 3, and never less than 28.
- A row is never taller than 400, so more lines than fit in 400 still take 400.
- A row sized here keeps its height, as a row that a user drags does. A tab fits it to its text again only when a user picks "Auto-fit height".
- A hidden row stays hidden. A protected sheet takes heights, as a tab's drag does.
- To read row heights, use `include=sizes`, as [Read part of a sheet, and how it looks](#read-part-of-a-sheet-and-how-it-looks) says. To size columns, [apply a `width` step](steps-rows-columns.md#height-width).

Create and each write answer the spreadsheet as its row in step 2, and `rev`, the revision that the write made. The row is shown here with the fields an agent needs:

```json
{ "name": "l0e2q0u66a", "title": "Budget", "kind": "document", "parent_node": "84n0kmpagb", "mime": "frappe/sheet",
  "content_docname": "q7k3m9d2vt", "rev": 2 }
```

**9. Open it in a browser** at `<site>/d/<node>`. `<site>` is the `site` that `auth whoami` answers.

**10. Share it with a user.** The user needs manage access, which the person who made the spreadsheet has.

1. Find the person. The answer's `rows` hold every person and group whose name or email contains that text.

   ```sh
   frappectl -s <profile> method call -X GET suite.api.routes.people_get -f q=<their email>
   ```

2. Take `name` from the row whose `kind` is `user` and whose `email` is the same email. That is the user id, and it is not always the email.
3. Share with that id.

   ```sh
   frappectl -s <profile> method call -X PUT suite.drive.http.routes.node_put_grant -f node=<node> -f principal=<user id> -F role:=40
   ```

When no row matches, ask the user.

`role` is a number: `10` read, `20` comment, `40` edit, `50` manage. `0` shuts the user out. On a folder, `30` lets the user add to it.

**11. Rename it, trash it, or list its versions.** These are Drive's calls, as for any item. Rename and trash need edit access. `state=Active` takes the spreadsheet out of the trash.

```sh
frappectl -s <profile> method call -X PATCH suite.drive.http.routes.node_patch -f node=<node> -f "title=Budget 2027"
frappectl -s <profile> method call -X PATCH suite.drive.http.routes.node_patch -f node=<node> -f state=Trashed
frappectl -s <profile> method call -X GET suite.drive.http.routes.node_versions -f node=<node>
```

## Import an .xlsx or .csv file

To make a spreadsheet from a file, upload the file to Drive, then make the spreadsheet from it.

- The import keeps what typed rows lose: formulas, merged cells, number formats, cell styles, row heights, column widths, hidden gridlines and tab colors.
- The import does not read conditional formats or charts.
- A CSV becomes one sheet.
- Only `.xlsx` and `.csv` import. Save an `.xls` or `.ods` file as `.xlsx` first.

**1. Upload the file** to the site as a private file. Take `name` from the answer.

```sh
frappectl -s <profile> file upload budget.xlsx --private
```

**2. Move it into a folder** in Drive. The user needs the right to add items to the folder. The answer is the file's row, as in step 2 of [The loop](#the-loop). Its `name` is the file's node. A taken title gets a number after it, such as `budget (2).xlsx`.

```sh
frappectl -s <profile> method call suite.drive.http.routes.upload_from_file -f parent_node=<folder node> -f file=<name from step 1>
```

Step 2 takes only a private file that you uploaded and that is not attached to anything. After step 2 the uploaded file is gone from the site's file list. When step 2 is refused, the uploaded file stays. Run step 2 again with the same `name`, or delete it with `frappectl -s <profile> doc delete File <name>`.

**3. Make the spreadsheet** from the file. `from_node` is the file's node from step 2. `title` is the spreadsheet's title. With `deduplicate_title` set to `true`, a taken title becomes a free one, such as `Budget (2)`. Without it, a taken title is refused.

```sh
frappectl -s <profile> method call suite.drive.http.routes.node_create -f parent_node=<folder node> -f kind=document \
  -f content_doctype=Sheet -f title=Budget -f from_node=<file node> -F deduplicate_title:=true
```

The answer is the spreadsheet's row. Its `name` is the node that every call in [The loop](#the-loop) takes. The file stays in the folder beside the spreadsheet. Trash it as in step 11 when the user does not want it.

A background job types the imported cells in after the import. Until then, a read answers "This spreadsheet is not converted yet". Read again in a minute.

What the import refuses:

- A file that is not an `.xlsx` workbook or CSV text answers "That file is not a spreadsheet Sheets can read". The file stays in Drive.
- A file over 40 MiB is refused. So is a workbook past an import limit, such as 2,000,000 cells or too many merged cells. The message names the limit.
- A workbook of over 200 sheets imports its first 200 sheets and drops the rest, with no refusal.
- A workbook whose styles take too much room keeps its number formats and drops its other styles. Its formulas and merged cells stay.
- Step 1 refuses a file over the site's upload limit.
- Step 2 refuses a file that the Drive has no room for with "This upload exceeds the Drive root quota".
- One user makes up to 300 of each of steps 2 and 3 a minute.

## Values

Each value in `rows` is typed into its cell as a user would type it:

- Text that starts with `=` is a formula, such as `"=SUM(B2:B3)"` or `"=Costs!B4"`.
- Text that looks like a number, a date or a percent becomes one, as in a tab. `"007"` types the number 7, and `"15%"` types the number 0.15 shown as 15%.
- Type a date year first, as `"2026-01-15"`. `"3/4/2026"` is 3 April in a spreadsheet set to day first, and 4 March in one set to month first.
- Other text is typed as it is.
- A leading `'` keeps any text as text, a formula's text too. `"'007"` types the text `007`, and `"'=1+1"` types the text `=1+1`.
- A typed read gives back `"'007"`, and a values read gives `"007"`.
- A number is typed as its digits. `1200` and `"1200"` type the same.
- `true` and `false` are typed as `TRUE` and `FALSE`.
- `""` clears the cell.
- `null` leaves the cell as it is. Use it to skip a cell inside a block.

A cell holds up to 32,767 characters.

To change a few cells, write only those cells, with `null` for any between them. Do not read the whole sheet and write it back. A value that a tab types between the read and the write would be lost.

## Sheets

- A sheet's name is 1 to 31 characters, with none of `[ ] : * ? / \`.
- Two sheets in a spreadsheet cannot share a name, in any letter case.
- A spreadsheet holds up to 200 sheets.
- A sheet runs to row 1,048,576 and column XFD, the 16,384th.
- To add, rename, move, copy or delete a sheet, [apply steps](steps-tabs.md).

## What a write does

- It lands as one change by the signed-in user, the same way a tab's typing does. Open tabs get it live.
- The automatic version follows it.
- A write keeps all of its cells or refuses all of them.
- A create that is refused as busy can still leave a blank spreadsheet with that title in the folder. Look for it before you create again.
- A write that changes nothing writes nothing, and answers the `rev` that the spreadsheet is at. A write sent again after a lost answer is one example.
- Adding rows sent again adds the rows again, unless both calls send the same `key`. Without a key, read the spreadsheet first after a lost answer to see whether the first call landed.
- Adding a sheet sent again is refused because the name is taken. That can mean the first call landed, so read the spreadsheet first.
- A merged cell shows only its top-left cell's value. Send `null` for the cells that it covers. A value that would change one of them is refused.
- A value that would change a cell in a protected sheet is refused. The message names the cell.
- A write that names a sheet the spreadsheet does not have is refused. Add the sheet first, as in step 7.
- One call writes up to 10,000 cells. It counts every cell sent, `null` ones too, and an empty row as one.
- A create counts every sheet's cells together. Build a larger sheet with several writes.
- A call's body is at most 1 MB.

## Read part of a sheet, and how it looks

Both reads take two optional query fields. Without them, a read answers as above.

- `range` reads one sheet, or a part of one: `Costs`, `Costs!B2:D10`, `Costs!C5`, `Costs!A:C` (whole columns) or `Costs!2:5` (whole rows). Put a sheet name with spaces in quotes: `'Q1 costs'!A1:B9`. The answer has that one sheet, with `start`, the cell its first row and column begin at. `rows` count from `start`, not from A1.
- `include` adds how the cells look, as a comma-separated list: `formats`, `sizes`, `merges`, `objects`. Each one is a field of the sheet:
  - `formats`: each cell with a look, by its address, such as `{"B2": {"bold": true, "numberFormat": "0.00%"}}`. [data-model.md](data-model.md) names the fields. A read of a whole sheet covers the cells with values and also the looks beyond them: a cell, row or column with a look outside the values extends the area, so a filled empty column is answered down to the last row and a bold empty row across the last column. A `range` answers its own cells only. One call answers formats for up to 100,000 cells: send a smaller `range` for more.
  - `sizes`: rows and columns with their own size, or hidden: `{"rows": {"2": {"size": 40, "manual": true}}, "cols": {"B": {"hidden": true}}}`.
  - `merges`: the merged ranges that meet the range, such as `["A1:C1"]`.
  - `objects`: everything on the sheet that meets the range other than merges, such as conditional formats, validation, filters, charts and the sheet's settings: `{"id", "type", "range", "value"}`. `range` is missing for a setting of the whole sheet, such as `freeze`.

```sh
frappectl -s <profile> method call -X GET suite.sheets.http.routes.spreadsheet_read -f node=<node> \
  -f 'range=Costs!A1:B5' -f include=formats,merges
```

```json
{ "rev": 41, "sheets": [
  { "name": "Costs", "start": "A1", "rows": [["Item", "Cost"], ["Rent", "1200"]],
    "formats": { "A1": { "bold": true } }, "merges": [] }
] }
```

A values read takes the same fields. It still works out the whole spreadsheet, so its limits stay those of a whole values read.

To see how a spreadsheet is laid out without its cells, describe it:

```sh
frappectl -s <profile> method call -X GET suite.sheets.http.routes.spreadsheet_describe -f node=<node>
```

```json
{ "rev": 41, "sheets": [
  { "name": "Costs", "used": "A1:D20", "frozen": { "rows": 1, "cols": 0 }, "merges": ["A1:D1"],
    "protected": ["D2:D20"], "locked": false, "objects": [{ "id": "7.3", "type": "condFormat", "range": "D2:D20" }] }
] }
```

`used` is the smallest range that holds every typed cell, or `null` for an empty sheet. `protected` ranges and a `locked` sheet refuse writes, as in a tab. `range` with an unknown form is refused with `SheetsRefused` and `RANGE`, and an unknown `include` with `INCLUDE`.

## Write from a read

A read answers `rev`, the revision it read. Send it back as `base_rev` in a cell write or a row height set. The write then lands where the cells were when you read them, not where they are now:

```sh
frappectl -s <profile> method call suite.sheets.http.routes.spreadsheet_cells_write -f node=<node> -f sheet=Costs -f start=C2 \
  -F 'rows:=[["paid"]]' -F base_rev:=41
```

- When someone inserted or deleted rows or columns above or left of the cells, or renamed the sheet, the write moves with its cells. Example: you read "Rent" in row 5, and a person then inserted a row at the top. The write lands in row 6, where "Rent" now is.
- It is refused with `WriteRefused` and a code at the start of the message when:
  - `GONE`: a row, column or sheet it writes was deleted after `base_rev`. The message names the cell, or the sheet.
  - `CHANGED`: someone changed a cell it writes after `base_rev`. The message names the cell. Read again, and decide whether your value still applies.
  - `OLD_REV`: `base_rev` is older than the spreadsheet keeps. `BAD_REV`: `base_rev` is newer than the spreadsheet.
- A cell that now holds the text you send is not a change. A cell you send with the text you read is checked too: when someone changed it after `base_rev`, the write is refused with `CHANGED`.
- A cell protected, or merged under another cell, after `base_rev` refuses the write with `SheetsRefused`, as a write without `base_rev` is.
- The write saves all of its cells or none of them.
- Without `base_rev`, a write works out its cells on the spreadsheet as it is when it arrives, and writes over what a person typed after your read. Send `base_rev` whenever you write from a read.

## Send a write again

Every write and a create take an optional `key`, text of 1 to 200 characters that you make up for that one write, such as `"add March rows"`. A call sent again with the same key, by the same user, answers what the first one answered and writes nothing more. Make a new key for each new write. A create's key is kept for 24 hours. A create sent again while the first one still runs waits for it, and answers `WriteBusy` when it waits for over 10 seconds.

`base_rev`, `key`, `range` and `include` work only on spreadsheets on the new sync. On others they are refused with `SheetsRefused` and the code `NEW_SYNC_ONLY`. Send the call again without them.

## The agent mark

- frappectl marks every call with the agent's name. What the call changes is then stored as the user's, made through that agent.
- An automatic version names the agent when the agent wrote the most of it.
- Drive's answers carry the mark as `agent` on a version, an activity row and a comment. Through frappectl it reads `{ "via": "API", "name": "frappectl (<agent>)" }`. It is `null` for the user's own change.
- A call from a signed-in browser tab is always the user's own.
- A call through Frappe's MCP server is always an agent's, with `"via": "MCP"`. The name comes from the OAuth app that the client registered. Without one, it comes from the client name in each call's `_meta`, under `io.modelcontextprotocol/clientInfo`. With neither, the mark has no name, as in `{ "via": "MCP", "name": null }`.
- Over MCP, write with the `call_method` tool and a Suite method, such as `suite.sheets.http.routes.spreadsheet_cells_write`. A write as a plain document is refused.
- Frappe's `call_method` tool serves a GET or a POST call. A PATCH, PUT or DELETE call, such as a share, does not work there.

## Download as an .xlsx file

`suite.sheets.http.routes.spreadsheet_xlsx_save`, with `node` and an optional `parent` folder, keeps the spreadsheet as an .xlsx file in Drive, by default in the spreadsheet's folder, and answers its Drive node. The file is the one a tab's Download makes. For the bytes themselves, `frappectl -s <profile> file download /api/suite/sheets/spreadsheets/<node>/xlsx -o <file>` writes the file. Only a spreadsheet on the new sync can be downloaded. The file holds up to 200,000 cells with a value or a look, within 1,000,000 places counted from A1 to each sheet's last used cell, and is built in up to 60 seconds. [download.md](download.md) has the rest.

## Limits

One user makes these calls a minute, each kind counted on its own:

- 30 creates, 30 cell writes, 30 row adds, 30 sheet adds and 30 row height sets.
- 60 typed reads, with describes counted among them, and 10 values reads.
- 10 .xlsx downloads and 10 .xlsx saves.

A call past a limit is refused until the minute ends.

A typed read gives up to 1,000,000 cells. The count includes the empty cells before each sheet's last used cell. A larger spreadsheet is refused.

A values read takes a spreadsheet of up to 50,000 cells with a value. It works out the formulas in up to 10 seconds and about 1 GB of memory. It also gives up to 1,000,000 cells, counted the same way. A larger or heavier spreadsheet is refused, so read it as typed.

## Refusals

Through frappectl, a refused call prints `error:` and the message only. Find the row whose meaning matches the message.

| Class | Meaning |
| --- | --- |
| `DriveError` | A field is missing or wrong, and the message names it. Nothing was written |
| `DriveNotFound` | The folder or spreadsheet does not exist for this user, or the item is not a spreadsheet |
| `DriveForbidden` | The user may not add to the folder or edit the spreadsheet, or a write finds the spreadsheet in the trash |
| `DriveLocked` | The item is behind a link password |
| `DriveLinkExpired` | The link that shares the item has expired |
| `DriveConflict` | On create, the title is taken in the folder, or `parent` is not a folder |
| `SheetsRefused` | The call breaks a rule of this guide, and the message names which. Nothing was written |
| `WriteRefused` | The spreadsheet refuses the write. The same call gets the same answer until the spreadsheet changes |
| `WriteBusy` | The spreadsheet is busy. The cells are not at fault. Send the same call again |
| `RateLimitExceededError` | The user is past a limit in [Limits](#limits). Wait for the minute to end |
| `RuntimeError` | The site cannot run the converter. Nothing was written |

More on some rows:

- **`DriveError`.** Examples are a `parent`, `title` or `sheet` that is missing or not text, an empty title, and a title over 140 characters. A `role` that is not one of the numbers is another.
- **`DriveNotFound`.** A spreadsheet deleted during the write also answers this.
- **`SheetsRefused`.** The same call gets the same answer, so change it. It answers when:
  - `sheets` or `rows` is not a list as this guide shows, or a value is not text, a number, `true`, `false` or `null`.
  - A sheet's name breaks a rule under [Sheets](#sheets) or is taken, or the spreadsheet would hold over 200 sheets.
  - `sheet` names no sheet that the spreadsheet has, or `start` is not a cell.
  - A row height's `start` is not a row from 1 to 1,048,576, or `heights` is not a list of 1 to 10,000.
  - A height is not a number from 16 to 400 or `null`.
  - A cell's text is over 32,767 characters.
  - A call holds over 10,000 cells or a body over 1 MB, or the rows run past the sheet's last row or column.
  - A value would change a merged or protected cell.
  - A read is over a limit in [Limits](#limits).
  - A values read fails in the converter (`FAILED`).
  - An .xlsx download is too large (`TOO_LARGE`), takes too long to build (`TOO_SLOW`), fails to build (`FAILED`), or is of a spreadsheet not on the new sync. [Download as an .xlsx file](#download-as-an-xlsx-file) says more.
  - A values read or a download refused for its time, its memory or a failure gets the same answer until the spreadsheet changes.
- **`SheetsRefused` messages.** The message names the sheet when its name is taken or missing, or when the rows run past it. It also names the sheet when a row height's field is wrong. It names the cell and its sheet when a cell's text is too long or the cell is merged or protected.
- **`WriteRefused`.** A write from `base_rev` can conflict with the spreadsheet as it is now. The message then starts with `GONE`, `CHANGED`, `OLD_REV` or `BAD_REV`, as [Write from a read](#write-from-a-read) says. Read again. Otherwise the message carries the reason that a tab's edit gets, such as `unconverted`, `doc_full` or `paused`. A write to a spreadsheet that is not converted yet asks for its conversion, so write again in a minute.
- **`WriteBusy`.** It answers in each of these cases.
  - A version is being restored into the spreadsheet or was just restored.
  - The spreadsheet changed during a read.
  - Another call that adds rows, adds a sheet or sets row heights was landing on the spreadsheet.
  - Another create with a `key` was still running.
  - Every calculation place of the server was taken.
  - A read found the spreadsheet not converted yet.
  - The converter gave no answer, because it was busy, ran out of time or was being updated.
- **`RuntimeError`.** Node or the converter's built bundle is missing on the site. The call is not at fault and gets the same answer until the site is fixed, so tell the person who runs the site.

## A spreadsheet that never converts

A spreadsheet from before live editing is converted before it can be read or written. New spreadsheets and imports start on the new sync, so only an old spreadsheet can stay unconverted. A read, a write or a tab that opens it asks for the conversion. The conversion most often lands within a minute. Until then a read answers "This spreadsheet is not converted yet", and a write is refused with `unconverted`.

When both still answer that after a few tries a minute apart, stop asking. Either the spreadsheet cannot be converted and stays read-only, or the site converts nothing right now. More calls change neither.

## Apply steps

The steps call changes how a spreadsheet looks and is laid out: formats, rows and columns, merges, freeze, sheets, sort and filter. It takes a list of steps and saves them as one change, every step or none. Each step works on the spreadsheet as the steps before it in the call left it.

```sh
frappectl -s <profile> method call suite.sheets.http.routes.spreadsheet_steps_apply -f node=<node> -F base_rev:=41 \
  -F 'steps:=[
    {"op": "insert_rows", "range": "Costs!2:2"},
    {"op": "set", "range": "Costs!A2", "rows": [["Water", 80]]},
    {"op": "format", "range": "Costs!A1:B1", "set": {"bold": true, "backgroundColor": "#f3f4f6"}},
    {"op": "freeze", "sheet": "Costs", "rows": 1}
  ]'
```

It answers as a cell write does, with the `rev` it made.

Each step has `op` and the fields its page gives:

| `op` | Page |
| --- | --- |
| `set`, `format` | [steps-format.md](steps-format.md) |
| `insert_rows`, `insert_cols`, `delete_rows`, `delete_cols`, `move_rows`, `move_cols`, `height`, `width`, `hide`, `show`, `merge`, `unmerge`, `freeze` | [steps-rows-columns.md](steps-rows-columns.md) |
| `add_tab`, `rename_tab`, `move_tab`, `duplicate_tab`, `delete_tab` | [steps-tabs.md](steps-tabs.md) |
| `sort`, `filter`, `clear_filter` | [steps-sort-filter.md](steps-sort-filter.md) |
| `add_rule`, `update_rule`, `remove_rule`, `set_validation`, `clear_validation` | [steps-rules-dropdowns.md](steps-rules-dropdowns.md) |
| `add_chart`, `update_chart`, `remove_chart` | [steps-charts.md](steps-charts.md) |
| `undo` | [steps-undo.md](steps-undo.md) |

- A `range` names a sheet and its cells, as a read's `range` does, such as `Costs!B2:D10`, `Costs!A:C` or `Costs!2:5`.
- With `base_rev`, each step lands where its cells were at that rev, as [Write from a read](#write-from-a-read) says, and is refused with `GONE` or `CHANGED` in the same cases. A format, merge or sort follows the rows and columns that a person inserted or deleted after your read.
- `key` works as in [Send a write again](#send-a-write-again).
- Only a spreadsheet on the new sync takes steps. Others are refused with `SheetsRefused` and `NEW_SYNC_ONLY`: use the cell, row and sheet calls there.
- One call holds 1 to 100 steps. Its `set` steps write up to 10,000 cells together. The body is at most 1 MB.
- One user makes up to 30 steps calls a minute, counted apart from the other writes. A call with a sort counts as a steps call, not as a values read.

A protected range or a protected sheet refuses the steps a tab refuses, and takes the rest:

| Step | On a protected range or sheet |
| --- | --- |
| `set` | Refused when a value would change a protected cell. The message names the cell |
| `sort` | Refused when the sorted rows meet a protected range, or the sheet is protected. The message names the cells |
| Every other step | Done, as in a tab |

A refused step answers `SheetsRefused` or `WriteRefused`, with ` (step N)` at the end of the message: N counts the steps from 1. Nothing was written. The codes at the start of the message:

| Code | Meaning |
| --- | --- |
| `STEPS` | `steps` is not a list of 1 to 100 steps |
| `STEP` | A step's field is missing or wrong, or its `op` is unknown. The message names the field, such as `set.fontSize` or `range` |
| `LAST_SHEET` | A `delete_tab` would leave no sheet |
| `LAST_LINE` | A delete would leave a sheet with no rows or no columns |
| `MERGED` | A sort crosses merged cells |
| `TOO_LARGE`, `TOO_HEAVY` | A sort's values cannot be worked out, as [steps-sort-filter.md](steps-sort-filter.md) says |
| `GONE`, `CHANGED`, `OLD_REV`, `BAD_REV` | As in [Write from a read](#write-from-a-read) |
| `UNDO`, `UNDO_REV`, `CANT_UNDO`, `NOTHING` | An `undo` step can't take its change back, as [steps-undo.md](steps-undo.md) says. From an `undo` step, `GONE` and `CHANGED` mean after the change it undoes |

Other refusals, such as a taken sheet name, a missing sheet or a merged cell, carry the message the other calls give.
