# Sheets recipes and traps

These are recipes for the spreadsheet tasks that users ask for most, and the traps on the way. They build on [SKILL.md](../SKILL.md) for the calls, and on [agent-guide.md](../agent-guide.md) for every field and limit.

## Import a file

For "upload this Excel file and convert it", make the three calls of the guide's [Import an .xlsx or .csv file](../agent-guide.md#import-an-xlsx-or-csv-file) section: upload the file, move it into a folder, then make the spreadsheet from it.

- With no folder named, use the user's home, `personal.node` from `roots_discover`.
- With no title named, use the file's name without its extension.
- With `deduplicate_title`, a taken title gets a free one, such as `budget (2)`.
- Give the user a link to the new spreadsheet, as `<site>/d/<node>`.

After an import:

- A background job types the cells in first. Until then, a read answers "This spreadsheet is not converted yet". Read again in a minute.
- A workbook of over 200 sheets keeps its first 200 and drops the rest, with no refusal. Tell the user when the file has more.
- The file stays in Drive beside the spreadsheet. Trash it only when the user asks.

Always import a file that the user gives. Typing its rows into a create keeps the values and formulas but loses merged cells, number formats and styles.

`frappectl file upload` alone makes no spreadsheet. The file reaches Drive only through `upload_from_file`.

## Add rows above a total

Adding rows puts them below the sheet's last used row. When the last row is a total, the new rows land under it. The total's formula does not grow to take them.

1. Read the sheet as typed with `include=formats`, to find the total row, its formula and its look.
2. Send one steps call with the read's `rev` as `base_rev`. Each step works on the sheet as the steps before it left it:
   1. Insert the new rows where the total row is. The total row moves down and keeps its look.
   2. The new rows take the total row's look. Clear the fields that the rows above them do not have, such as `bold`.
   3. Put the new rows' values in.
   4. Write the total's formula again, so that it takes the new rows.

   ```sh
   frappectl -s <profile> method call suite.sheets.http.routes.spreadsheet_steps_apply -f node=<node> -F base_rev:=41 \
     -F 'steps:=[
       {"op": "insert_rows", "range": "Budget!6:7"},
       {"op": "format", "range": "Budget!6:7", "clear": ["bold"]},
       {"op": "set", "range": "Budget!A6", "rows": [["Gym", 50], ["Phone", 30]]},
       {"op": "set", "range": "Budget!B8", "rows": [["=SUM(B2:B7)"]]}
     ]'
   ```

3. Check the new total with a read as shown.

Do not write the new rows over the total row and the total below them. That loses the total row's look, and moves the total away from a person's notes beside it.

## Change a number that a formula uses

1. Find the cell with a typed read. A formula reads as its formula there, such as `=SUM(B2:B5)`. A typed number reads as its digits.
2. Write the number's own cell, never the formula's cell.
3. Check the result with a read as shown.

## Pick the read

- Read as typed before every write, and to find a cell or a formula.
- Read as shown to answer a question about the numbers, and to check a write.
- Never write back a value from a read as shown. It replaces the formula with a fixed number.

## Stop sharing

```sh
frappectl -s <profile> method call -X DELETE suite.drive.http.routes.node_delete_grant -f node=<node> -f principal=<user id>
```

- The call removes the user's share, and answers how many it removed as `count`.
- Access that the user gets from a parent folder stays.
- A share with `role` `0` is different. It shuts the user out, even from what a parent folder gives. Use it only when the user asks for that.
- `suite.drive.http.routes.node_grants`, a GET with `node`, lists who has which role. Check a share with it.

## Traps

- A create that is refused as busy can still leave a blank spreadsheet with that title. Search for it before you create again.
- Adding rows sent twice adds them twice. After a lost answer, read before you send again.
- A merged cell shows only its top-left cell. Send `null` for the cells that it covers.
- Type dates year first, such as `"2026-01-15"`. A date such as `"3/4/2026"` reads by the spreadsheet's date order.
- Start text with `'` to keep it as text, such as `"'007"`.
- To add, rename, move, copy or delete a sheet tab, [apply steps](../steps-tabs.md).
