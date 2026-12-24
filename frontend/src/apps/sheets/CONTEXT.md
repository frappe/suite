# Sheets glossary

Terms used across the Sheets codebase. How they fit together is in
[ADR 0002](../../../../docs/adr/0002-server-sync-ironcalc-on-server.md) and its
design, [ADR 0005](../../../../docs/adr/0005-design-server-sync.md).

Where the other Sheets docs are:

- Decisions: `docs/adr/` (0001 engine, 0002 and 0005 server sync, 0004 agents).
- Specs of behaviour: `specs/sheets/` (001 calculation core and 004 the grid are
  current; 002 and 003 are superseded).
- For AI agents that use Sheets: `skills/suite-sheets/`, which tests read.
- History: `docs/sheets-rewrite-spec.md` and `docs/sheets-ironcalc/`.

## Terms

- **Workbook**: The whole document. It holds multiple sheets, plus styles,
  defined names, and view state. Drive calls it a spreadsheet, and its sheets
  are the tabs along the bottom.
- **Change**: One user action, such as "set cell X to `=A5*2`" or "insert a row
  above row Y". It lands whole or not at all. It is the unit that the browser
  sends and the server stores.
- **Rev**: The number the server gives each change, in order.
- **Change log**: The server's list of changes in rev order. A change older than
  30 days that a checked saved copy already holds is trimmed.
- **Saved copy**: The whole sheet saved at one rev, as plain text in a format
  Sheets owns. It is the full copy once old changes are trimmed. A sheet opens
  from its newest saved copy and the changes after it.
- **Fast copy**: IronCalc's own bytes for a saved copy. It is a cache that can be
  lost without harm, and it is thrown away when the apply version changes.
- **Layout change**: An insert, delete, move, restore or sort, a rename or
  delete of a tab or name, or going back to an older version.
- **Rebase**: Adjusting a change that the server sent back to the changes its
  author had not seen. The browser does it, then sends the change again.
- **Apply version**: One number for IronCalc and for our own code that changes a
  sheet. A tab on another version reloads.
- **Id**: The permanent name of a row, a column or a tab, `<browser number>.<counter>`.
  A cell is named by its tab, row and column ids together.
- **Session**: One browser's connection to a sheet. The server gives it a
  browser number, which the ids it makes start with.
- **Engine**: The calculation core that evaluates formulas. IronCalc, running in
  a Web Worker in the browser and in short Node jobs on the server.
- **Command**: One engine-independent JSON record that changes the worker's
  workbook (`core/commands.ts`). A command is how the worker is changed. It is
  not what is saved or sent to the server: that is a change.
- **Adapter**: The layer that translates commands into engine calls and
  exposes read access, through `createWorkbook()`.
- **Viewport**: The visible cell rectangle the renderer reads each frame.
- **Feature layer**: An in-house module, such as pivots, charts, filter and
  sort, validation, or comments. It reads through the adapter and emits
  commands.
- **View model**: Selection, column widths, row heights, freeze, and zoom. It
  is serializable and owned outside the renderer.
- **Moved sheet**: A sheet that is on server sync. It has a live row in
  `__sheets_sync_doc`. **Unmoved sheet**: an old sheet that has no such row. The
  browser shows a notice for it, and the user can download it as .xlsx.

## Old terms

These name the systems that server sync replaced. They appear in old specs, in
the readers of old data, and in version history.

- **Yjs sheet**: A sheet kept as a Yjs document in the content layer's tables.
  The browser no longer opens one. The readers that move it to server sync are
  in `collab/`.
- **Command log**: The sequenced list of commands that the September 2026
  design planned. It was never built. Server sync keeps a change log instead.
- **Snapshot**: A serialized engine state at a sequence number. A saved copy
  replaces it.
- **Sequencer**: The planned server that numbered commands. The server's
  save endpoint does it now, and it never calculates.
