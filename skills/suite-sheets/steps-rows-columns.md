# Steps: rows, columns, merges and freeze

Steps of the [steps call](agent-guide.md#apply-steps) that change a sheet's rows and columns. Whole rows are written `Costs!2:5`, and whole columns `Costs!B:D`. Rows count from 1, and columns are letters.

## insert_rows, insert_cols

Inserts empty rows or columns where the range is. What was there moves down or right.

```json
{ "op": "insert_rows", "range": "Costs!3:4" }
{ "op": "insert_cols", "range": "Costs!B:B" }
```

- `range` is whole rows or whole columns: the new ones take those places. `Costs!3:4` inserts two rows, and they become rows 3 and 4.
- The new lines take the look of the line they push down, as a tab's insert does: its row or column format, and each cell's format and number format. Values and links stay behind. At the sheet's end they take the look of the line before them.
- Formulas that point past the insert move with their cells, as in a tab.
- One step inserts up to 10,000 rows or columns.

## delete_rows, delete_cols

```json
{ "op": "delete_rows", "range": "Costs!7:9" }
{ "op": "delete_cols", "range": "Costs!D:D" }
```

- Deletes whole rows or columns, and what is in them. What was below or right moves up or left.
- Formulas that point at the deleted cells change as they do when a tab deletes them.
- A delete that would leave a sheet with no rows or no columns is refused with `LAST_LINE`.

## move_rows, move_cols

```json
{ "op": "move_rows", "range": "Costs!8:9", "to": 2 }
{ "op": "move_cols", "range": "Costs!E:E", "to": "B" }
```

- `range` is whole rows or columns inside the sheet, such as rows of a describe's `used` range.
- `to` is where the first moved line lands, after the move: a row number for rows, a column's letter for columns. `"to": 2` above makes rows 8 and 9 rows 2 and 3.
- Formulas move with their cells, as a tab's drag does.

## height, width

```json
{ "op": "height", "range": "Costs!2:5", "size": 40 }
{ "op": "width", "range": "Costs!A:A", "size": 220 }
```

- Sizes each row, or each column, of `range`, in pixels: a height from 16 to 400, a width from 16 to 1000. `range` can also be cells, such as `Costs!A2:C5`: its rows or its columns are sized.
- A row sized here keeps its height, as the [row height call](agent-guide.md) says.

## hide, show

```json
{ "op": "hide", "range": "Costs!C:C" }
{ "op": "show", "range": "Costs!4:6" }
```

`range` is whole rows or whole columns. Hidden lines keep their cells, and formulas still read them.

## merge, unmerge

```json
{ "op": "merge", "range": "Costs!A1:D1" }
{ "op": "unmerge", "range": "Costs!A1:D10" }
```

- `merge` joins the cells of `range` into one, of two cells or more. A tab shows only the top left cell's value. The other cells keep theirs, as a tab's merge does, so clear them with a `set` step first when you do not want them back after an unmerge.
- A merge removes every merge it overlaps.
- `unmerge` removes every merge that meets `range`.
- A `set` step later in the call that would change a cell under the merge is refused.

## freeze

```json
{ "op": "freeze", "sheet": "Costs", "rows": 1, "cols": 0 }
```

- Freezes the first `rows` rows and the first `cols` columns of the sheet, each 0 to 1,000. A missing one is 0.
- `"rows": 0, "cols": 0` unfreezes the sheet.
- A freeze is the same for everyone who opens the sheet.

A protected range or a protected sheet takes every step on this page, as in a tab.
