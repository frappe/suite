# Steps: sort and filter

Steps of the [steps call](agent-guide.md#apply-steps) that sort a range and set or clear a sheet's filter.

## sort

```json
{ "op": "sort", "range": "Costs!A1:D40", "header": true, "by": [{ "col": "C", "order": "desc" }, { "col": "A" }] }
```

- Sorts the rows of `range` by the shown values of the columns in `by`, as a tab's sort does. Only the cells of `range` move. Cells left and right of it stay.
- `range` is cells, such as `Costs!A1:D40`, or whole columns, such as `Costs!A:D`.
- `header: true` keeps the range's first row in place.
- `by` is 1 to 10 keys. Each has `col`, a column's letter inside `range`, and `order`, `asc` or `desc`. Without `order` it is `asc`. The second key orders rows the first finds equal, and so on.
- Formulas that point at the sorted cells follow the values, as in a tab.

A sort works out the spreadsheet's values, so it has a [values read's](agent-guide.md#limits) limits:

- A spreadsheet of over 50,000 cells with a value is refused with `TOO_LARGE`.
- Formulas that take over 10 seconds or about 1 GB of memory to work out are refused with `TOO_HEAVY`. A call with a sort is then refused at once, until the spreadsheet changes, for up to an hour.
- A range that crosses merged cells is refused with `MERGED`, as in a tab. Unmerge them first.
- A range whose rows meet a protected range, or a sort on a protected sheet, is refused with the cells, as in a tab.

The sort orders the rows by their values as they are just before it, after the call's earlier steps. With `base_rev`, it sorts the range as it is when the call lands: rows a person inserted inside it after your read are sorted with it.

## filter

```json
{ "op": "filter", "range": "Costs!A1:D40", "columns": { "C": { "operator": "gt", "value": 100 } } }
```

- Puts a filter on `range`. A tab shows a filter button on each column of its first row, and hides the rows the filter leaves out. A sheet has one filter, so a new one takes the place of the old.
- `range` is cells, with the header row first.
- `columns` is optional. It gives a condition to some columns by their letter, each inside `range`. Without it, the filter shows every row.

| `operator` | Shows a row when the column's cell |
| --- | --- |
| `contains` | holds the text `value`, in any case |
| `equals` | shows exactly `value` |
| `gt`, `lt` | is more, or less, than the number `value` |
| `empty`, `notempty` | is empty, or is not |
| `inSet` | is one of `values`, a list of texts |

A filter hides rows from a tab only. Reads still give every row.

## clear_filter

```json
{ "op": "clear_filter", "sheet": "Costs" }
```

Removes the sheet's filter. Every row shows again.
