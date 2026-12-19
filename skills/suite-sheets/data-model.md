# What a spreadsheet holds

How a Sheets spreadsheet is built, so that you know what a read gives and what a write changes. The calls are in [agent-guide.md](agent-guide.md).

## The parts

- A **spreadsheet** has one or more **sheets**, the tabs along its bottom, in order. A sheet has a name that is unique in the spreadsheet, whatever its case.
- A sheet has a grid of **cells**, up to row 1,048,576 and column XFD, and **objects**.
- A cell has three things:
  - its **typed text**: what a person typed, such as `1200`, `Rent` or `=SUM(B2:B3)`. The typed read gives it.
  - its **shown value**: what a tab shows, such as `$1,200.00` or `1500`. The values read gives it.
  - its **look**: its format fields, below. A read with `include=formats` gives it.
- **Rows and columns** have a size in pixels, and can be hidden. A read with `include=sizes` gives the ones that differ from the default.
- **Objects** sit on a sheet over a range of cells, or over the whole sheet. A read with `include=objects` gives them, except merges, which `include=merges` gives, and [describe](agent-guide.md#read-part-of-a-sheet-and-how-it-looks) lists them.

## The revision

Every change to a spreadsheet, by a person or an agent, gets the next number, its `rev`. A read answers the `rev` it read. A write answers the `rev` it made. Send a read's `rev` as `base_rev` when you write from that read, as [Write from a read](agent-guide.md#write-from-a-read) says.

## Format fields

A cell's look is a set of fields. A field that is missing has the default. These are the fields you see most often:

| Field | Value |
| --- | --- |
| `bold`, `italic`, `underline`, `strikethrough` | `true` |
| `fontSize` | pixels, such as `13` |
| `fontFamily` | a font name |
| `color` | text color, such as `#1f2937` |
| `backgroundColor` | fill color |
| `align` | `left`, `center` or `right` |
| `valign` | `top`, `middle` or `bottom` |
| `textWrap` | `wrap`, `clip` or `overflow` |
| `numberFormat` | a number format, such as `0.00%`, `$#,##0.00` or `yyyy-mm-dd` |
| `hyperlink` | the cell's link |
| `borderTop`, `borderBottom`, `borderLeft`, `borderRight` | `{"style": "thin", "color": "#000000"}` |

A read can give other fields too. Leave them as they are.

## Objects

Each object is `{"id", "type", "range", "value"}`. `range` is missing when the object is for the whole sheet.

| `type` | What it is |
| --- | --- |
| `merge` | Merged cells. Only the top left cell shows its value. |
| `freeze` | Frozen rows and columns at the top and left: `{"rows", "cols"}`. |
| `protectedRange` | Cells that refuse edits. |
| `lock` | The whole sheet is protected: `{"locked": true}`. |
| `filter` | A filter on a range. |
| `condFormat` | A conditional format: a look that a rule gives to cells. |
| `validation` | A rule for what a cell takes, such as a dropdown list. |
| `chart` | A chart drawn from a range. |
| `comment` | A comment on a cell. |
| `pivot`, `slicer` | A pivot table, and its slicer. |
| `tabColor`, `gridlines`, `defaultSize`, `extent` | Settings of the sheet: its tab color, hidden gridlines, default row and column size, and size. |

## What you can change today

The calls write typed text, add rows and sheets, and set row heights. The [steps call](agent-guide.md#apply-steps) changes looks, rows and columns, merges, frozen rows and columns, sheets, sorts, filters, colour rules, dropdowns and charts. Other objects, such as protected ranges, pivot tables and slicers, are read-only for an agent. A person changes them in a tab.
