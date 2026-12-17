# Sheets recipes and traps

These are recipes for the spreadsheet tasks that users ask for most, and the traps on the way. They build on [SKILL.md](../SKILL.md) for the calls, and on [agent-guide.md](../agent-guide.md) for every field and limit.

## Import a file in one command

For "upload this Excel file and convert it", run the script in this skill's folder. An upload takes HTTP, so the script signs in with an API key.

1. Set `SITE` and `AGENT` as the guide's [Over HTTP](../agent-guide.md#over-http) section shows. The script reads `FRAPPE_API_KEY` and `FRAPPE_API_SECRET` from the environment.
2. Run the script:

   ```sh
   export SITE AGENT
   python3 <this skill's folder>/import-sheet.py <file.xlsx|file.csv> [folder node] [title]
   ```

3. Give the user the `link` that the script prints.

- The script uploads the file to Drive and makes a spreadsheet from it. It prints `{"node", "title", "link", "file_node"}`.
- With no folder, it uses the user's home.
- With no title, it uses the file's name without its extension.
- A taken title gets a free one, such as `budget (2)`.
- The script makes the four calls of the guide's [Import an .xlsx or .csv file](../agent-guide.md#import-an-xlsx-or-csv-file) section. Make those calls by hand when Python is missing.

After an import:

- The spreadsheet converts first. Until then, a read answers "This spreadsheet is not converted yet". Read again in a minute.
- A workbook of over 200 sheets keeps its first 200 and drops the rest, with no refusal. Tell the user when the file has more.
- The file stays in Drive beside the spreadsheet, as `file_node`. Trash it only when the user asks.

Always import a file that the user gives. Typing its rows into a create keeps the values and formulas but loses merged cells, number formats and styles.

`frappectl file upload` attaches a file to a Frappe document. It does not reach Drive, and it makes no spreadsheet.

## Add rows above a total

Adding rows puts them below the sheet's last used row. When the last row is a total, the new rows land under it. The total's formula does not grow to take them.

1. Read the sheet as typed to find the total row.
2. In one cell write, put the new rows where the total was, and the total below them:

   ```sh
   frappectl -s <p> method call suite.sheets.http.routes.spreadsheet_cells_write -f node=<node> -f sheet=Budget -f start=A6 \
     -F 'rows:=[["Gym", 50], ["Phone", 30], ["Total", "=SUM(B2:B7)"]]'
   ```

3. Check the new total with a read as shown.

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
frappectl -s <p> method call -X DELETE suite.drive.http.routes.node_delete_grant -f node=<node> -f principal=<user id>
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
- No call renames, moves or deletes a sheet tab. Tell the user to do it in the spreadsheet.
