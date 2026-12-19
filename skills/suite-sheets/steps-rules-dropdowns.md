# Steps: colour rules and dropdowns

Steps of the [steps call](agent-guide.md#apply-steps) that add, change and remove colour rules (conditional formatting) and dropdowns (data validation).

## add_rule

```json
{ "op": "add_rule", "range": "Costs!C2:C40", "condition": { "type": "gt", "value": 100 }, "format": { "backgroundColor": "#fde2e2" } }
```

- Adds a colour rule on `range`, after the rules the sheet has. A tab shows it as Format → Conditional formatting does.
- `range` is cells, such as `Costs!C2:C40`, or whole columns, such as `Costs!C:C`. Whole columns go to the sheet's last row.
- A rule colours the cells that meet its `condition` with its `format`.

| `condition.type` | A cell meets it when it |
| --- | --- |
| `gt`, `lt`, `gte`, `lte`, `eq`, `neq` | is a number more than, less than, at least, at most, equal to or not equal to `value` |
| `between` | is a number from `value` to `value2` |
| `contains`, `notcontains` | holds, or does not hold, the text `value`, in any case |
| `empty`, `notempty` | is empty, or isn't. These take no `value` |
| `formula` | makes the formula in `value`, such as `"=B2>10"`, true |

- `format` has `color` (text), `backgroundColor` (fill) or both, as `#rrggbb`.

A rule can colour by scale, bar or icon instead. These take `kind` and no `condition` or `format`:

```json
{ "op": "add_rule", "range": "Costs!D2:D40", "kind": "color-scale", "scale": { "minColor": "#ffffff", "maxColor": "#2e7d32" } }
{ "op": "add_rule", "range": "Costs!E2:E40", "kind": "data-bar", "bar": { "color": "#1e88e5" } }
{ "op": "add_rule", "range": "Costs!F2:F40", "kind": "icon-set", "icons": { "set": "arrows3" } }
```

- A `color-scale` with `midColor` too has three colours.
- `icons.set` is `arrows3`, `circles3` or `traffic3`.

## update_rule

```json
{ "op": "update_rule", "id": "8142057113", "range": "Costs!C2:C60", "format": { "color": "#b71c1c" } }
```

- Changes the rule with that `id`. A read with `include=objects` gives each rule's `id`, with `type: "condFormat"`.
- Give only what changes. `range` moves the rule, on the same sheet. `condition` or `format` replaces that part. A new `kind` replaces the whole look.
- The rule keeps its place among the sheet's rules.

## remove_rule

```json
{ "op": "remove_rule", "id": "8142057113" }
```

Removes the rule. The cells keep their own formats.

## set_validation

```json
{ "op": "set_validation", "range": "Tasks!C2:C200", "type": "list", "options": ["Open", "Doing", "Done"], "colors": { "Done": "#c8e6c9" } }
```

- Puts a dropdown or another check on each cell of `range`, as Data → Data validation does in a tab. A cell that has one gets the new one.
- `range` is cells or whole columns. One step sets up to 10,000 cells.

| `type` | Fields |
| --- | --- |
| `list` | `options`, 1 to 500 texts. `colors` is optional: an option's chip colour, as `#rrggbb` |
| `number` | `operator` and `min`, and `max` for `between` and `not_between` |
| `text_length` | as `number`, for the count of characters |
| `checkbox` | none. Empty cells of the range get `FALSE`, as in a tab |

- `operator` is `between`, `not_between`, `gt`, `gte`, `lt`, `lte`, `eq` or `neq`.
- `message` is optional: the text a person sees when a value does not pass.
- `severity` is `reject` (the default) or `warn`, as in a tab's data validation dialog.

## clear_validation

```json
{ "op": "clear_validation", "range": "Tasks!C2:C200" }
```

Removes the dropdowns and checks of the cells in `range`. The values stay.

## Read them back

A read with `include=objects` gives each rule and each cell's check, with the fields the steps take:

```json
{ "id": "8142057113", "type": "condFormat", "range": "C2:C40", "value": { "condition": { "type": "gt", "value": "100" }, "format": { "backgroundColor": "#fde2e2" } } }
{ "id": "k3v9q0d2mx", "type": "validation", "range": "C2", "value": { "type": "list", "options": ["Open", "Doing", "Done"] } }
```

A dropdown on 200 cells reads as 200 objects, one for each cell.
