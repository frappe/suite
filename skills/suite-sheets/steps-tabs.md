# Steps: sheets

Steps of the [steps call](agent-guide.md#apply-steps) that add, rename, move, copy and delete a spreadsheet's sheets, the tabs along its bottom. `sheet` names a sheet, whatever its case. A name follows the rules in [Sheets](agent-guide.md#sheets).

## add_tab

```json
{ "op": "add_tab", "name": "Summary", "at": 1 }
```

Adds an empty sheet. `at` is its place among the tabs, from 1. Without `at` it goes after the others. Later steps in the same call can write to it by its name.

## rename_tab

```json
{ "op": "rename_tab", "sheet": "Sheet1", "name": "Costs" }
```

Formulas in other sheets that name the sheet follow the new name, as in a tab. Later steps in the call use the new name.

## move_tab

```json
{ "op": "move_tab", "sheet": "Summary", "to": 3 }
```

`to` is the sheet's place among the tabs after the move, from 1.

## duplicate_tab

```json
{ "op": "duplicate_tab", "sheet": "Costs", "name": "Costs 2027" }
```

Copies the sheet, with its cells, looks, sizes and objects, under the new name. The copy goes just after the sheet it copies.

## delete_tab

```json
{ "op": "delete_tab", "sheet": "Notes" }
```

Deletes the sheet and what is in it. Formulas in other sheets that point at it show an error, as in a tab. The last sheet of a spreadsheet cannot be deleted: that is refused with `LAST_SHEET`.

A name that breaks a rule, or that another sheet has, is refused with the message a sheet add gets. A spreadsheet holds up to 200 sheets. A protected sheet can be renamed, moved, copied and deleted, as in a tab.
