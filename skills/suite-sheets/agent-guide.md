Sheets API version 4

# Working on a spreadsheet as an agent

How an agent, or any script, finds, creates, reads, writes and shares a Sheets spreadsheet with no tab open. A spreadsheet holds one or more sheets, the tabs along its bottom. A write types values into a sheet's cells, as a user typing would, and a read gives back what was typed, in the form a write takes.

## The loop

Sign in as the user the agent works for, here with an API key. History and versions name that user, and the agent too once every call sends the header in [The agent mark](#the-agent-mark). The calls below use:

```sh
SITE=https://suite.example.com
AUTH="Authorization: token $FRAPPE_API_KEY:$FRAPPE_API_SECRET"
AGENT='X-Frappe-Agent: Claude'
```

Keep the key and the secret in the environment. Never ask for them in a chat, and never use one pasted there.

**1. Find home.** `personal` is the user's own Drive, and `organization` the shared one when the user has it.

```sh
curl -H "$AUTH" -H "$AGENT" $SITE/api/suite/drive/roots
```

```json
{ "data": { "personal": { "node": "84kgnp5ehu", "title": "My Drive" }, "organization": null } }
```

**2. Find a folder or a spreadsheet.** List a folder, or search by title.

```sh
curl -H "$AUTH" -H "$AGENT" $SITE/api/suite/drive/nodes/<folder node>/children
curl -H "$AUTH" -H "$AGENT" "$SITE/api/suite/drive/views/search?term=budget"
```

Both answer rows, shown here with the fields an agent needs. `name` is the node id every other call takes. A folder has `"kind": "folder"`, and a spreadsheet `"kind": "document"` with `"mime": "frappe/sheet"`. When `next_cursor` is not null, send it as `cursor` for the next rows.

```json
{ "data": { "rows": [{ "name": "84n0kmpagb", "title": "Plans", "kind": "folder", "parent_node": "84kgnp5ehu", "mime": null }], "next_cursor": null } }
```

**3. Create a spreadsheet** in a folder. The user needs upload access to it. `title` is up to 140 characters. `sheets` is a list of one or more sheets, in the order their tabs show. Each has a `name` and, when it holds anything, `rows` typed from A1.

```sh
curl -X POST $SITE/api/suite/sheets/spreadsheets -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{
  "parent": "<folder node>",
  "title": "Budget",
  "sheets": [
    { "name": "Costs", "rows": [["Item", "Cost"], ["Rent", 1200], ["Food", 300], ["Total", "=SUM(B2:B3)"]] },
    { "name": "Notes" }
  ]
}'
```

**4. Read it.** The answer is every sheet, in tab order, with what was typed in each cell, from A1 to the sheet's last used row. Each row runs to its last used cell, an empty cell between reads as `""`, and an empty row as `[]`. An empty sheet reads as `"rows": []`.

```sh
curl -H "$AUTH" -H "$AGENT" $SITE/api/suite/sheets/spreadsheets/<node>
```

```json
{ "data": { "sheets": [
  { "name": "Costs", "rows": [["Item", "Cost"], ["Rent", "1200"], ["Food", "300"], ["Total", "=SUM(B2:B3)"]] },
  { "name": "Notes", "rows": [] }
] } }
```

A read gives what was typed, not what a tab shows: a formula reads as the formula, and every value reads as text, such as `"1200"`. Each sheet's `rows` sent back as a cell write from `A1` writes nothing, when they fit in one write: up to 10,000 cells and 1 MB.

To see what a tab shows, read the values. The answer has the same shape, but a formula reads as its result, and a number as its format shows it, such as `"$1,200.00"` or `"15.0%"`. A date with no set style reads in the spreadsheet's date order: `"15/1/2026"` day first, or `"1/15/2026"` month first. A date typed as `"2026-01-15"` keeps that style. `NOW` and `TODAY` count in UTC. An error reads as a tab shows it, such as `"#DIV/0!"`, `"#CIRC!"`, `"#NAME?"` or `"#ERROR!"`. A formula that fills more cells, such as `=SEQUENCE(3)`, shows each filled cell at its place, and one with a typed cell in its way reads `"#SPILL!"`. `NOW`, `TODAY`, `RAND` and `RANDBETWEEN` are worked out again on each read, so their result can change. The values are each cell's result, not a picture of the tab: cells in hidden rows and columns and in rows a filter hides are in it, a sparkline reads blank, and a cell under a merge reads its own value, though a tab shows only the merge's top-left cell. Working out the values may take up to 10 seconds and about 1 GB of memory. A spreadsheet whose formulas need more is refused with `SheetsRefused`, and each values read is refused at once until the spreadsheet changes, for up to an hour: read it as typed.

```sh
curl -H "$AUTH" -H "$AGENT" $SITE/api/suite/sheets/spreadsheets/<node>/values
```

```json
{ "data": { "sheets": [
  { "name": "Costs", "rows": [["Item", "Cost"], ["Rent", "1200"], ["Food", "300"], ["Total", "1500"]] },
  { "name": "Notes", "rows": [] }
] } }
```

To write, start from what the typed read gives, never the values: a result written back replaces its formula.

**5. Write a block of cells.** The user needs edit access to the spreadsheet. `sheet` names the sheet, whatever its case. `start` is the cell the block's top left lands on, such as `B2`. Each row of `rows` lands in the next row down. The cells around the block stay as they are.

```sh
curl -X POST $SITE/api/suite/sheets/spreadsheets/<node>/cells -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{
  "sheet": "Costs",
  "start": "C1",
  "rows": [["Paid"], [true], [false], [null]]
}'
```

**6. Add rows** below the sheet's last used row, from column A. On an empty sheet they land from A1.

```sh
curl -X POST $SITE/api/suite/sheets/spreadsheets/<node>/rows -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{
  "sheet": "Notes",
  "rows": [["Rent goes up in March"], ["Food is a guess"]]
}'
```

**7. Add a sheet** after the others. `rows` is optional, typed from A1.

```sh
curl -X POST $SITE/api/suite/sheets/spreadsheets/<node>/sheets -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{
  "name": "Summary",
  "rows": [["Total cost", "=Costs!B4"]]
}'
```

**8. Set row heights.** A row is 28 pixels tall until it is sized. `start` is the first row's number, from 1, and each height in `heights` sizes the next row down. This one sizes rows 2, 3 and 5 and leaves row 4:

```sh
curl -X POST $SITE/api/suite/sheets/spreadsheets/<node>/row-heights -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{
  "sheet": "Costs",
  "start": 2,
  "heights": [60, 60, null, 120]
}'
```

A height is pixels from 16 to 400, and `null` leaves a row as it is. One call sizes up to 10,000 rows, `null` ones counted. Pick each height yourself, from the text in the row. A line of text is 1.25 times its font size, rounded, and a row needs 6 more pixels than its lines. At the default 13-pixel size a line is 16 pixels, so N lines need 16 × N + 6: 38 for 2 lines and 54 for 3, and never less than 28. A row is never more than 400, so more lines than fit in 400 still take 400.

A row sized here keeps its height, as one a user drags does. A tab doesn't fit it to its text again until a user picks "Auto-fit height" for it. A hidden row stays hidden, and a protected sheet takes heights, as a tab's drag does. There is no call to read row heights or to size columns.

Create and each write answer the spreadsheet as its row in step 2, shown here with the fields an agent needs, and `rev`, the revision the write made:

```json
{ "data": { "name": "l0e2q0u66a", "title": "Budget", "kind": "document", "parent_node": "84n0kmpagb", "mime": "frappe/sheet",
  "content_docname": "q7k3m9d2vt", "rev": 2 } }
```

**9. Open it in a browser** at `$SITE/d/<node>`.

**10. Share it with a user.** The user needs manage access, which the one who made the spreadsheet has. `role` is a number: `10` read, `20` comment, `40` edit, `50` manage, and `0` shuts the user out. On a folder, `30` lets the user add to it.

```sh
curl -X PUT $SITE/api/suite/drive/nodes/<node>/grants/<user's email> -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' \
  -d '{"role": 40}'
```

**11. Rename it, trash it, or list its versions.** These are Drive's calls, as for any item. Rename and trash need edit access. `{"state": "Active"}` takes it out of the trash.

```sh
curl -X PATCH $SITE/api/suite/drive/nodes/<node> -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{"title": "Budget 2027"}'
curl -X PATCH $SITE/api/suite/drive/nodes/<node> -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{"state": "Trashed"}'
curl -H "$AUTH" -H "$AGENT" $SITE/api/suite/drive/nodes/<node>/versions
```

## Import an .xlsx or .csv file

To make a spreadsheet from a file, upload the file to Drive, then make the spreadsheet from it. The import keeps what typed rows lose: formulas, merged cells, number formats, cell styles, row heights, column widths, hidden gridlines and tab colors. It does not read conditional formats or charts. A CSV becomes one sheet. Only `.xlsx` and `.csv` import. Save an `.xls` or `.ods` file as `.xlsx` first.

**1. Open an upload** in a folder. The user needs upload access to it. `filename` is the file's title in Drive, and `size` is its length in bytes.

```sh
curl -X POST $SITE/api/suite/drive/uploads -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{
  "parent_node": "<folder node>",
  "filename": "budget.xlsx",
  "size": 5579
}'
```

```json
{ "data": { "mode": "chunked", "upload_id": "ab9e8e41b8440f2e54a7" } }
```

A `filename` that is taken in the folder answers `DriveConflict` with `free_title`. Open the upload again with that title.

**2. Send the file.** Put the file's bytes in the body, in parts of up to 16 MiB. `offset` is where the part starts in the file, from 0. The answer's `received` is the `offset` of the next part. A file of 16 MiB or less goes in one part.

```sh
curl -X PUT "$SITE/api/suite/drive/uploads/<upload_id>/chunk?offset=0" -H "$AUTH" -H "$AGENT" \
  -H 'Content-Type: application/octet-stream' --data-binary @budget.xlsx
```

```json
{ "data": { "upload_id": "ab9e8e41b8440f2e54a7", "received": 5579 } }
```

When step 1 answers `"mode": "direct"`, the site keeps files in object storage, and step 1 also answers `url` and `fields`. Send the file there instead: one form POST to `url`, with each of `fields` and then the file as `file`, and no `Authorization` header. Then go to step 3.

**3. Finish the upload.** Send the same folder and title as in step 1. The answer is the file's row, as in step 2 of [The loop](#the-loop). Its `name` is the file's node.

```sh
curl -X POST $SITE/api/suite/drive/uploads/<upload_id>/finish -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{
  "parent_node": "<folder node>",
  "title": "budget.xlsx"
}'
```

```json
{ "data": { "name": "9qc8sfld63", "title": "budget.xlsx", "kind": "file", "parent_node": "84kgnp5ehu",
  "mime": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" } }
```

**4. Make the spreadsheet** from the file. `from_node` is the file's node from step 3. `title` is the spreadsheet's title. With `"deduplicate_title": true`, a taken title becomes a free one, such as `Budget (2)`. Without it, a taken title answers `DriveConflict` with `free_title`.

```sh
curl -X POST $SITE/api/suite/drive/nodes -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{
  "parent_node": "<folder node>",
  "kind": "document",
  "content_doctype": "Sheet",
  "title": "Budget",
  "from_node": "<file node>",
  "deduplicate_title": true
}'
```

The answer is the spreadsheet's row. Its `name` is the node every call in [The loop](#the-loop) takes. The file stays in the folder beside the spreadsheet. Trash it as in step 11 when the user does not want it.

The spreadsheet converts after the import. Until then, a read answers `WriteBusy` with "This spreadsheet is not converted yet". Read again after a few seconds.

What the import refuses:

- A file that is not an `.xlsx` workbook or CSV text answers `DriveError` with "That file is not a spreadsheet Sheets can read". The file stays in Drive.
- A file over 40 MB answers `DriveError`. So does a workbook past an import limit, such as 2,000,000 cells or too many merged cells. The message names the limit.
- A workbook of over 200 sheets imports its first 200 sheets and drops the rest, with no refusal.
- A workbook whose styles take too much room keeps its number formats and drops its other styles. Its formulas and merged cells stay.
- Step 1 refuses a file over the site's file limit, 1 GB unless the site sets its own, with `DriveFileTooLarge`. It refuses a file the Drive has no room for with `DriveOverQuota`.
- An upload left too long answers `DriveNotFound` with "Drive upload session was not found or has expired". Start again from step 1.
- One user makes up to 300 of each of these four calls a minute.

## Values

Each value in `rows` is typed into its cell as a user would type it:

- Text that starts with `=` is a formula, such as `"=SUM(B2:B3)"` or `"=Costs!B4"`.
- Text that looks like a number, a date or a percent becomes one, as in a tab: `"007"` types the number 7, and `"15%"` the number 0.15 shown as 15%. Type a date year first (`"2026-01-15"`): `"3/4/2026"` is 3 April in a spreadsheet set to day first, and 4 March in one set to month first. Other text is typed as it is.
- A leading `'` keeps any text as text, a formula's text too: `"'007"` types the text `007`, and `"'=1+1"` the text `=1+1`. A read gives back `"'007"`, and a values read `"007"`.
- A number is typed as its digits: `1200` and `"1200"` type the same.
- `true` and `false` are typed as `TRUE` and `FALSE`.
- `""` clears the cell.
- `null` leaves the cell as it is. Use it to skip a cell inside a block.

A cell holds up to 32,767 characters.

To change a few cells, write just those cells, with `null` for any between them. Don't read the whole sheet and write it back: a value a tab types between the read and the write would be lost.

## Sheets

- A sheet's name is 1 to 31 characters, with none of `[ ] : * ? / \`.
- Two sheets in a spreadsheet can't share a name, whatever its case.
- A spreadsheet holds up to 200 sheets.
- A sheet runs to row 1,048,576 and column XFD, the 16,384th.
- There is no call to rename, move or delete a sheet. A user does that in a tab.

## What a write does

- It lands as one change by the signed-in user, the same way a tab's typing does. Open tabs get it live.
- The automatic version follows it.
- A write keeps all of its cells or refuses all of them.
- A create that answers `WriteBusy` may still leave a blank spreadsheet with that title in the folder. Look for it before creating again.
- A write that changes nothing, such as one sent again after a lost answer, writes nothing and answers the `rev` the spreadsheet is at.
- Adding rows sent again, as after a lost answer, adds the rows again, unless both calls send the same `key`. Without a key, read the spreadsheet first to see whether the first one landed.
- Adding a sheet sent again, as after a lost answer, is refused because the name is taken, which can mean the first one landed. Read the spreadsheet first to see.
- A merged cell shows only its top left cell's value. Send `null` for the cells it covers. A value that would change one of them is refused.
- A value that would change a cell a tab can't edit, because the sheet is protected, is refused. The message names the cell.
- A write that names a sheet the spreadsheet doesn't have is refused. Add the sheet first, as in step 7.
- One call writes up to 10,000 cells. It counts every cell sent, `null` ones too, and an empty row as one. In a create, it counts every sheet's cells together. Build a larger sheet with several writes.
- A call's body is at most 1 MB.

## Read part of a sheet, and how it looks

Both reads take two optional query fields. Without them, a read answers as above.

- `range` reads one sheet, or a part of one: `Costs`, `Costs!B2:D10`, `Costs!C5`, `Costs!A:C` (whole columns) or `Costs!2:5` (whole rows). Put a sheet name with spaces in quotes: `'Q1 costs'!A1:B9`. The answer has that one sheet, with `start`, the cell its first row and column begin at. `rows` count from `start`, not from A1.
- `include` adds how the cells look, as a comma-separated list: `formats`, `sizes`, `merges`, `objects`. Each one is a field of the sheet:
  - `formats`: each cell with a look, by its address, such as `{"B2": {"bold": true, "numberFormat": "0.00%"}}`. [data-model.md](data-model.md) names the fields. One call answers formats for up to 100,000 cells: send a smaller `range` for more.
  - `sizes`: rows and columns with their own size, or hidden: `{"rows": {"2": {"size": 40, "manual": true}}, "cols": {"B": {"hidden": true}}}`.
  - `merges`: the merged ranges that meet the range, such as `["A1:C1"]`.
  - `objects`: everything on the sheet that meets the range other than merges, such as conditional formats, validation, filters, charts and the sheet's settings: `{"id", "type", "range", "value"}`. `range` is missing for a setting of the whole sheet, such as `freeze`.

```sh
curl -H "$AUTH" -H "$AGENT" "$SITE/api/suite/sheets/spreadsheets/<node>?range=Costs!A1:B5&include=formats,merges"
```

```json
{ "data": { "rev": 41, "sheets": [
  { "name": "Costs", "start": "A1", "rows": [["Item", "Cost"], ["Rent", "1200"]],
    "formats": { "A1": { "bold": true } }, "merges": [] }
] } }
```

A values read takes the same fields. It still works out the whole spreadsheet, so its limits stay those of a whole values read.

To see how a spreadsheet is laid out without its cells, describe it:

```sh
curl -H "$AUTH" -H "$AGENT" $SITE/api/suite/sheets/spreadsheets/<node>/describe
```

```json
{ "data": { "rev": 41, "sheets": [
  { "name": "Costs", "used": "A1:D20", "frozen": { "rows": 1, "cols": 0 }, "merges": ["A1:D1"],
    "protected": ["D2:D20"], "locked": false, "objects": [{ "id": "7.3", "type": "condFormat", "range": "D2:D20" }] }
] } }
```

`used` is the smallest range that holds every typed cell, or `null` for an empty sheet. `protected` ranges and a `locked` sheet refuse writes, as in a tab. `range` with an unknown form is refused with `SheetsRefused` and `RANGE`, and an unknown `include` with `INCLUDE`.

## Write from a read

A read answers `rev`, the revision it read. Send it back as `base_rev` in a cell write or a row height set. The write then lands where the cells were when you read them, not where they are now:

```sh
curl -X POST $SITE/api/suite/sheets/spreadsheets/<node>/cells -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{
  "sheet": "Costs", "start": "C2", "rows": [["paid"]], "base_rev": 41
}'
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

- Send `-H 'X-Frappe-Agent: Claude'`, with the agent's own name, on every call signed in with an API key or an OAuth token. What the call changes is then stored as the user's, made through that agent. An automatic version names the agent when the agent wrote the most of it.
- Without the header, a call is the user's own. A call from a signed-in browser tab always is.
- Drive's answers carry the mark as `agent` on a version, an activity row and a comment: `{ "via": "API", "name": "Claude" }`, or `null` for the user's own.
- A call through Frappe's MCP server is always an agent's, with `"via": "MCP"`. The header does not name it there: the name comes from the OAuth app the client registered, else from the client name the client sends in each call's `_meta`, under `io.modelcontextprotocol/clientInfo`. With neither, the mark has no name: `{ "via": "MCP", "name": null }`. Over MCP, write with the `call_method` tool and a Suite method, such as `suite.sheets.http.routes.spreadsheet_cells_write`. A write as a plain document is refused.
- Frappe gives the `call_method` tool only to a System User. A Suite user writes over HTTP with an API key.

## Download as an .xlsx file

`GET $SITE/api/suite/sheets/spreadsheets/<node>/xlsx` answers the spreadsheet as the .xlsx file a tab's Download makes: its bytes, not JSON. `POST` to the same address, with `{}` or `{"parent": "<folder node>"}`, keeps the file in Drive, by default in the spreadsheet's folder, and answers its Drive node. Over MCP, which can't carry a file, call `suite.sheets.http.routes.spreadsheet_xlsx_save`. Only a spreadsheet on the new sync can be downloaded. The file holds up to 200,000 cells with a value or a look, within 1,000,000 places counted from A1 to each sheet's last used cell, and is built in up to 60 seconds. [download.md](download.md) has the rest.

## Limits

One user makes up to 30 creates, 30 cell writes, 30 row adds, 30 sheet adds and 30 row height sets a minute, each counted on its own, 60 reads, describes counted with them, 10 values reads, 10 .xlsx downloads and 10 .xlsx saves. A call past that answers `RateLimitExceededError` until the minute ends.

A read gives up to 1,000,000 cells, the empty ones before each sheet's last used cell included. A larger spreadsheet is refused with `SheetsRefused`.

A values read takes a spreadsheet of up to 50,000 cells with a value, and works out its formulas in up to 10 seconds and about 1 GB of memory. It also gives up to 1,000,000 cells, the empty ones before each sheet's last cell with a value included. A larger or heavier one is refused with `SheetsRefused`: read it as typed.

## Refusals

A refusal answers its class and a message. Read `errors[0].type` and `errors[0].message`, and leave any other key:

```json
{ "errors": [{ "type": "SheetsRefused", "message": "B2 on Costs is under a merged cell: send null for it" }] }
```

A wrong API key answers `AuthenticationError` with no `message`.

| Class | Status | Meaning |
| --- | --- | --- |
| `AuthenticationError` | 401 | The API key or secret is wrong |
| `PermissionError` | 403 | A call has no `Authorization` header |
| `DriveError` | 400 | A field is wrong: a `parent`, `title` or `sheet` that is missing or not text, an empty title or one over 140 characters, or a `role` that is not one of the numbers. The message names it. Nothing was written |
| `DriveNotFound` | 404 | The folder or spreadsheet does not exist for this user, the item is not a spreadsheet, or the spreadsheet was deleted during the write |
| `DriveForbidden` | 403 | The user may not add to the folder or edit the spreadsheet, or a write finds the spreadsheet in the trash |
| `DriveLocked` | 401 | The item is behind a link password |
| `DriveLinkExpired` | 410 | The link the item is shared by has expired |
| `DriveConflict` | 409 | On create: the title is taken in the folder, and `free_title` names one that is free, or `parent` is not a folder |
| `SheetsRefused` | 422 | `sheets` or `rows` is not a list as above, a value is not text, a number, `true`, `false` or `null`, a sheet's name breaks a rule under [Sheets](#sheets) or is taken, the spreadsheet would hold over 200 sheets, `sheet` names no sheet the spreadsheet has, `start` is not a cell, a row height's `start` is not a row from 1 to 1,048,576, `heights` is not a list of 1 to 10,000, a height is not a number from 16 to 400 or `null`, a cell's text is over 32,767 characters, a call holds over 10,000 cells or a body over 1 MB, the rows run past the sheet's last row or column, a value would change a merged or protected cell, a read is over 1,000,000 cells, or a values read is over 50,000 cells with a value or its formulas take over 10 seconds or about 1 GB of memory to work out, or the converter failed on them (`FAILED`), or an .xlsx download is too large (`TOO_LARGE`), takes too long to build (`TOO_SLOW`), fails to build (`FAILED`), or is of a spreadsheet not on the new sync, as [Download as an .xlsx file](#download-as-an-xlsx-file) says. The message names which. It names the sheet when its name is taken or missing, the rows run past it or a row height's field is wrong, and the cell and its sheet when a cell's text is too long or the cell is merged or protected. Nothing was written. The same call gets the same answer, so change it. A values read or a download refused for its time, its memory or a failure gets the same answer until the spreadsheet changes |
| `WriteRefused` | 409 | A write from `base_rev` conflicts with the spreadsheet now: the message starts with `GONE`, `CHANGED`, `OLD_REV` or `BAD_REV`, as [Write from a read](#write-from-a-read) says. Read again. Or the spreadsheet refuses the write, with the reason a tab's edit gets, such as `unconverted`, `doc_full` or `paused`. The same call gets the same answer until that changes. A write to a spreadsheet not converted yet asks for its conversion, so write again in a minute |
| `WriteBusy` | 429 | The spreadsheet is busy, a version is being restored into it or was just restored, the spreadsheet changed during a read, another call adding rows or a sheet or setting row heights was landing on the spreadsheet, another create with a `key` was still running, every calculation place of the server was taken, a read found it not converted yet, or the converter gave no answer: it was busy, ran out of time on a write or a typed read, or was being updated. The cells are not at fault. Send the same call again, after `retry_ms` milliseconds when the answer has it |
| `RateLimitExceededError` | 429 | The user is past a limit above: wait for the minute to end |
| `RuntimeError` | 500 | The site can't run the converter: Node or the converter's built bundle is missing. Nothing was written. The call is not at fault and gets the same answer until the site is fixed, so tell whoever runs the site |

## A spreadsheet that never converts

A spreadsheet from before live editing is converted before it can be read or written. A read, a write or a tab that opens it asks for the conversion, and it most often lands within a minute. Until then a read answers `WriteBusy` with "This spreadsheet is not converted yet", and a write answers `WriteRefused` with `unconverted`.

When both still answer that after a few tries a minute apart, stop asking. Either the spreadsheet can't be converted, and it stays read-only, or the site converts nothing right now. More calls change neither.

## Apply steps

The steps call changes how a spreadsheet looks and is laid out: formats, rows and columns, merges, freeze, sheets, sort and filter. It takes a list of steps and saves them as one change, every step or none. Each step works on the spreadsheet as the steps before it in the call left it.

```sh
curl -X POST $SITE/api/suite/sheets/spreadsheets/<node>/steps -H "$AUTH" -H "$AGENT" -H 'Content-Type: application/json' -d '{
  "steps": [
    { "op": "insert_rows", "range": "Costs!2:2" },
    { "op": "set", "range": "Costs!A2", "rows": [["Water", 80]] },
    { "op": "format", "range": "Costs!A1:B1", "set": { "bold": true, "backgroundColor": "#f3f4f6" } },
    { "op": "freeze", "sheet": "Costs", "rows": 1 }
  ],
  "base_rev": 41
}'
```

It answers as a cell write does, with the `rev` it made. Over MCP, call `suite.sheets.http.routes.spreadsheet_steps_apply` with `{"node", "steps"}`, and `base_rev` and `key` when you send them.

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
| `TOO_LARGE`, `TOO_HEAVY` | A sort's values can't be worked out, as [steps-sort-filter.md](steps-sort-filter.md) says |
| `GONE`, `CHANGED`, `OLD_REV`, `BAD_REV` | As in [Write from a read](#write-from-a-read) |
| `UNDO`, `UNDO_REV`, `CANT_UNDO`, `NOTHING` | An `undo` step can't take its change back, as [steps-undo.md](steps-undo.md) says. From an `undo` step, `GONE` and `CHANGED` mean after the change it undoes |

Other refusals, such as a taken sheet name, a missing sheet or a merged cell, carry the message the other calls give.
