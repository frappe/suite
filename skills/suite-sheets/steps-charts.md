# Steps: charts

Steps of the [steps call](agent-guide.md#apply-steps) that add, change and remove charts.

## add_chart

```json
{ "op": "add_chart", "type": "bar", "source": "Sales!A1:C13", "anchor": "Sales!E2", "title": "Sales by month" }
```

- Adds a chart over the cells of `source`. A tab shows it as Insert → Chart does.
- `type` is `bar`, `line`, `area`, `pie` or `scatter`.
- `source` is cells, such as `Sales!A1:C13`, not whole columns. It can be on another sheet than the chart.
- `anchor` is the cell the chart's top left corner sits on. The chart is on that cell's sheet.
- `width` and `height` are in pixels, from 80 to 4000. Without them the chart is 480 by 320.
- `header` is `true` (the default) when the source's first row names the columns.
- `x` is the letter of the column for the x axis, or the labels of a pie. Without it, it is the source's first column.
- `y` is a list of the letters of the series columns. Without it, it is every other column of the source.
- `title` is optional.
- `options` is optional: `stacked`, `smooth`, `showLegend`, `dataLabels` and `gridLines` are `true` or `false`; `aggregate` is `none`, `sum`, `avg`, `count`, `min` or `max`; `colorScheme` is a list of `#rrggbb` colours.

`x` and each `y` must be columns inside `source`, or the step is refused with that field.

The chart keeps its place in pixels. If a person makes the columns or rows before it wider or taller later, it does not move with the cell.

## update_chart

```json
{ "op": "update_chart", "id": "chart_k3v9q0d2mx", "type": "line", "anchor": "Sales!E20", "y": ["C"] }
```

- Changes the chart with that `id`. A read with `include=objects` gives each chart's `id`, with `type: "chart"`.
- Give only what changes. Each field is as in `add_chart`. `options` changes only the options it names.
- `anchor` must stay on the chart's sheet. To put a chart on another sheet, remove it and add a new one.
- A new `source` without `x` and `y` takes its first column for `x` and the others for `y`. A new `x` alone keeps the series.

## remove_chart

```json
{ "op": "remove_chart", "id": "chart_k3v9q0d2mx" }
```

Removes the chart. Its source cells stay.

## Read them back

A read with `include=objects` gives each chart with the fields `update_chart` takes, so you can send a value back as it is:

```json
{ "id": "chart_k3v9q0d2mx", "type": "chart", "value": { "type": "bar", "title": "Sales by month", "header": true, "source": "Sales!A1:C13", "x": "A", "y": ["B", "C"], "anchor": "Sales!E2", "width": 480, "height": 320 } }
```

`anchor` is the cell under the chart's top left corner.
