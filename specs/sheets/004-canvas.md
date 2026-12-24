# Sheets: the grid

Status: accepted

Scope: how the grid is built and how it responds to mouse and keyboard. The target for every interaction is Google Sheets' behaviour. Values come from the calculation core in [001](001-calculation-core.md).

Code: `frontend/src/apps/sheets/canvas/` and `frontend/src/apps/sheets/core/view-model.ts`.

## Structure

The grid is one `<canvas>`. Only visible cells are drawn. A real `<textarea>` is placed over a cell while it is being edited.

`canvas/index.ts` (`createGrid`) creates the modules below, connects them, and returns the API the editor uses (`canvas/types.ts`).

| Module | Job |
| --- | --- |
| `viewport.ts` | Visible area, scroll position, canvas pixel size |
| `render-loop.ts` | Collapses repaint requests into one paint per frame |
| `renderer.ts`, `painters/` | Draw cells, grid lines, headers, selection |
| `geometry.ts` | Cell ↔ pixel |
| `selection.ts` | Which cells are selected and how the selection moves |
| `grid-actions.ts` | Moves shared by the input modules: move, scroll into view, repaint, tell the host |
| `input/mouse.ts`, `input/keyboard.ts` | Pointer and keys on the grid |
| `input/touch-scroll.ts` | Swipes on a touch screen |
| `input/wheel-step.ts` | Mouse wheel: a notch of a wheel moves whole rows, a smooth trackpad stream scrolls freely |
| `input/text-sink.ts` | A hidden one-pixel text area that takes the keys and input-method text typed on a selected cell |
| `input/editor.ts` | The in-cell editor: open, commit, cancel |
| `input/range-picker.ts` | Cell references while a formula is typed |
| `input/autocomplete.ts` | Function suggestions while a formula is typed |
| `input/fill-handle.ts`, `input/drag.ts` | Fill handle; column and row resize and move |
| `overlay.ts`, `scrollbars.ts`, `marching-ants.ts`, `autofit.ts` | Editor placement, scrollbars, copy border, fit to contents |
| `core/view-model.ts` | View state of a sheet: widths, heights, scroll, freeze, hidden rows, zoom, selection |

Rules:
- The grid reads cells only through the `CellProvider` and asks the editor for everything else through `GridHost` (`types.ts`).
- Every module is strict TypeScript (`tsconfig.sheets.json` checks `canvas/`).

## Behaviour

### Selecting and typing

| Action | Result |
| --- | --- |
| Click a cell | Selects it. The grid has keyboard focus |
| Type after one click | Replaces the cell's content |
| Backspace or Delete | Clears the selected cells |
| Arrow keys | Move the selection. In a frozen column, the view scrolls with it |
| Shift + arrow or Shift + click | Extends the selection |
| Swipe on a touch screen | Scrolls the sheet. A tap selects the cell |

### Editing a cell

| Action | Result |
| --- | --- |
| Double-click, F2, or Enter on a filled cell | Opens the editor with the cell's **input**: a formula shows its `=…` text, not its result |
| Click away or Enter | Commits |
| Escape | Cancels; the cell keeps its old content |

The editor has two modes:

| Mode | Entered by | Arrow keys |
| --- | --- | --- |
| Enter | Typing into a cell | Pick a cell reference where one can go, otherwise commit and move |
| Edit | Double-click, F2, Enter | Move the caret in the text |

F2 while editing switches between the two modes, and a click inside the editor's text switches to Edit mode.

Opening or closing the editor does not move the cell's text. The editor uses the font, size, weight, alignment, line pitch and first-line position the canvas drew the cell with, and puts the text on the same device pixels at any zoom and screen scale (`overlay.ts`, checked by `editor-matches-canvas.test.ts`). Editing a number in place keeps it right-aligned. Typing over a cell or editing a formula starts from the left, unless the cell sets an alignment.

### Formula references

While a formula is typed, a click or arrow key inserts a reference **only where one can go**: right after `=`, `(`, `,`, `;`, an operator (`+ - * / ^ & < >`) or `{`. Anywhere else, a click commits the formula and selects the clicked cell.

| Action | Result |
| --- | --- |
| Click a cell | Inserts its reference (`A1`), or replaces the reference just inserted |
| Click another cell | Replaces that reference (`A3`, not `A1:A3`) |
| Shift + click, or drag | Inserts a range (`A1:A3`) |
| Click a cell on another sheet | Inserts `Sheet2!A1` (`'My Sheet'!A1` when the name needs quotes) |

### Clipboard

| Focus | Ctrl+C / Ctrl+X / Ctrl+V |
| --- | --- |
| Grid | Copy, cut or paste cells |
| In-cell editor or formula bar | Copy, cut or paste text in that field |

### Menus

| Action | Result |
| --- | --- |
| Escape with the cell, column or sheet tab menu open | Closes the menu; nothing else happens |
| Sort A → Z or Z → A from the cell menu, several rows selected | Sorts the selected rows by the active cell's column |
| Sort A → Z or Z → A from the cell menu with one cell or row selected | Sorts the data block around it by that column. A first row of labels over a column of numbers stays on top as the header, and a last row of totals (only sum-style formulas over their own column, and labels) stays at the bottom |
| Sort A → Z or Z → A from a column header | The same, for the first data block down that column, wherever it starts |
| Sort range… from either menu, or the Data menu | Opens a dialog with the same range: column, order, "Data has a header row" and, when there is a totals row, "Leave the last row of totals out", both ticked by the same guess. For several selected rows it starts from the guess too |

A sort is one undo step and is refused over a protected range, as the filter's sort is.

### Display

- Browser zoom or moving to a monitor with a different pixel ratio redraws the grid at the correct scale.

## Constraints

- The grid must accept keyboard focus (`tabindex` on the canvas). A test focuses it the way a browser does, not only by dispatching events.
- Input behaviour that differs from Google Sheets is a bug unless this spec says otherwise.
