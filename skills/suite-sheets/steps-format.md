# Steps: values and looks

The `set` and `format` steps of the [steps call](agent-guide.md#apply-steps). A step's `range` names a sheet and its cells, as a read's `range` does: `Costs!B2:D10`, `Costs!C5`, `Costs!A:C` (whole columns), `Costs!2:5` (whole rows) or `Costs` (the whole sheet).

## set

Types a block of values, as the [cell write](agent-guide.md) does.

```json
{ "op": "set", "range": "Costs!A5", "rows": [["Water", 80], ["Phone", "=B2*0.1"]] }
```

- `range` is the cell the block's top left lands on. A larger range starts the block at its top left cell.
- `rows` is a list of rows, each a list of values, as in [Values](agent-guide.md#values). `null` leaves a cell as it is, and `""` clears it.
- The `set` steps of one call write up to 10,000 cells together, `null` ones and an empty row counted.
- A value that would change a merged or protected cell is refused, as in a cell write.

## format

Sets or clears how cells look. A tab's format menu does the same.

```json
{ "op": "format", "range": "Costs!A1:D1", "set": { "bold": true, "backgroundColor": "#f3f4f6", "borderBottom": { "style": "thin" } } }
{ "op": "format", "range": "Costs!B:B", "set": { "numberFormat": "$#,##0.00", "align": "right" } }
{ "op": "format", "range": "Costs", "clear": ["bold", "backgroundColor"] }
```

- `set` gives fields and their values. Each field not named stays as it is.
- `clear` lists fields to take back to the default. A field with `false` or `null` in `set` is cleared too.
- A step has `set`, `clear` or both.
- On whole rows, whole columns or the whole sheet, the format also applies to cells nobody typed in yet, as in a tab.
- A range past the sheet's last row or column grows the sheet to it.

| Field | Value |
| --- | --- |
| `bold`, `italic`, `underline`, `strikethrough` | `true`. `false` clears it |
| `fontSize` | pixels, 6 to 400 (the toolbar shows points: 13 px is 10 pt, 14 px is 10.5 pt) |
| `fontFamily` | a font name, 1 to 200 characters |
| `color` | text color, `#rrggbb` |
| `backgroundColor` | fill color, `#rrggbb` |
| `align` | `left`, `center` or `right` |
| `valign` | `top`, `middle` or `bottom` |
| `textWrap` | `wrap`, `clip` or `overflow` |
| `numberFormat` | a number format, such as `0.00%`, `$#,##0.00` or `yyyy-mm-dd`. Clearing it also clears the format a cell got from what was typed in it, such as `15%` |
| `borderTop`, `borderBottom`, `borderLeft`, `borderRight` | `{"style", "color"}`. `style` is one of `thin`, `medium`, `thick`, `dashed` or `dotted`. `color` is optional, `#rrggbb` |

A field this table does not name, or a value it does not allow, is refused with `STEP` and the field, such as `set.fontSize`. A protected range takes formats, as in a tab.
