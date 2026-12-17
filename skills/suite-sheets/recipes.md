# Sheets recipes and traps

Recipes for the spreadsheet tasks users ask for most, and the traps an agent falls into on the way. They build on [SKILL.md](SKILL.md) for sign-in and calls, and on [agent-guide.md](agent-guide.md) for every field and limit.

## Import a file in one command

For "upload this Excel file and convert it", run the script beside this file. It reads the key from `FRAPPE_API_KEY` and `FRAPPE_API_SECRET`, as SKILL.md does, and takes the `SITE` and `AGENT` that SKILL.md sets, so export those first:

```sh
export SITE AGENT
python3 <this skill's folder>/import-sheet.py <file.xlsx|file.csv> [folder node] [title]
```

It uploads the file to Drive, makes a spreadsheet from it, and prints `{"node", "title", "link", "file_node"}`. With no folder it uses the user's home. With no title it uses the file's name without its extension. A taken title gets a free one, such as `budget (2)`. Give the user the `link`. The script makes the 4 calls of the guide's [Import an .xlsx or .csv file](agent-guide.md#import-an-xlsx-or-csv-file) section: make those calls by hand when Python is not there.

After an import:

- The spreadsheet converts first. Until then, a read answers `WriteBusy` with "This spreadsheet is not converted yet". Wait 5 seconds and read again.
- A workbook of over 200 sheets keeps its first 200 and drops the rest, with no refusal. Tell the user when the file has more.
- The file stays in Drive beside the spreadsheet, as `file_node`. Trash it only when the user asks.

Always import a file the user gives. Typing its rows into a create keeps the values and formulas but loses merged cells, number formats and styles. `frappectl file upload` attaches a file to a Frappe document: it does not reach Drive and makes no spreadsheet.

## Add rows above a total

Adding rows puts them below the sheet's last used row. When the last row is a total, the new rows land under it, and the total's formula does not grow to take them. Read the sheet as typed to find the total row. Then, in one cell write, put the new rows where the total was and the total below them:

```json
{ "sheet": "Budget", "start": "A6", "rows": [["Gym", 50], ["Phone", 30], ["Total", "=SUM(B2:B7)"]] }
```

Check the new total with a values read.

## Change a number that a formula uses

Find the cell with a typed read. A formula reads as its formula there, such as `=SUM(B2:B5)`, and a typed number as its digits. Write the number's own cell, never the formula's cell. Check the result with a values read.

## Pick the read

- Read as typed before every write, and to find a cell or a formula.
- Read the values to answer a question about the numbers, and to check a write. A value read back from it and written again replaces its formula with a fixed number.

## Stop sharing

`DELETE $SITE/api/suite/drive/nodes/<node>/grants/<user id>` removes the user's share, and answers how many it removed as `count`. Access the user gets from a parent folder stays. `{"role": 0}` is different: it shuts the user out, even from what a parent folder gives. Use it only when the user asks for that. `GET $SITE/api/suite/drive/nodes/<node>/grants` lists who has which role, so check a share with it.

## Traps

- A create that answers `WriteBusy` can still leave a blank spreadsheet with that title. Search for it before you create again.
- Adding rows sent twice adds them twice. After a lost answer, read before you send again.
- A merged cell shows only its top-left cell. Send `null` for the cells it covers.
- Type dates year first, such as `"2026-01-15"`. A date such as `"3/4/2026"` reads by the spreadsheet's date order.
- Start text with `'` to keep it as text, such as `"'007"`.
- No call renames, moves or deletes a sheet tab. Tell the user to do it in the spreadsheet.
