---
status: accepted
---

# Design for ADR 0002: server sync

Decision and context: [`0002-server-sync-ironcalc-on-server.md`](0002-server-sync-ironcalc-on-server.md). The calculation engine was chosen in [ADR 0001](0001-sheets-ironcalc-calculation-core.md).

This file was `0002-design-server-sync.md`. It has the number 0005 so that each ADR number is used once. It is the design of ADR 0002, not a second decision.

Results marked A1 to A12 come from the [appendix](#appendix-measurements). Limits, targets and settings are choices, not results. Paths are relative to the suite repo.

**State of the design.** Sheets runs on this design. The browser has no Yjs editor any more: it opens a sheet only from a saved copy and the changes after it. The measurements in the appendix were taken on the Yjs system. In the appendix, "today" means that system as it was when the measurement was made. In the sections "Which system a sheet uses", "Web addresses" and "Moving a sheet", "today's system" means the old Yjs system. Those sections describe how a sheet moves from it to this one. The way back that "Moving a sheet" describes no longer exists in the browser: since #2017 it cannot open a Yjs sheet.

## Where the code lives

| Part | Folder |
|---|---|
| Server: save, check, open, jobs | `suite/sheets/sync/` |
| Web addresses | `suite/sheets/http/` |
| Browser | `frontend/src/apps/sheets/sync/` |
| Node code for the jobs | `frontend/src/apps/sheets/sync/`, inside Sheets' existing converter bundle |

It uses the content layer's live rooms, hash chain and access checks as they are.

## Ids

- An id is `<browser number>.<counter>`, for example `7.12`. It names a row, a column or a tab. A row or column id is never used again within its tab, and a cell is named by tab, row and column together.
- The server gives a browser its number when it opens a session: the next whole number for that sheet. Number 0 is the server's own, for new and moved sheets.
- After a reload, unsent changes are sent again under their old session and number, so a save whose answer was lost is recognised. There is one queue, oldest session first, and new edits wait for it.
- A copied sheet keeps the next browser number of the original, so its ids cannot repeat.
- The server checks a new id in one step: the number is the sender's, and the counter is higher than the last one it used.
- A list of rows or columns is stored as runs, `[browser, first, count, alive]`. A new tab has one row run `[0, 1, 500000, 1]` and one column run `[0, 1, 8192, 1]`, longer if an imported file needs it. Typing past the end first adds rows there.
- The server refuses an insert that takes a tab over 1,048,576 live rows or 16,384 live columns.
- A formula that fills to the edge of the grid (`=A:A*2`) makes IronCalc refuse every insert in that tab. The code that applies a change takes such formulas out, clears what they filled, inserts, and puts them back.
- Deleted ids stay in the list, marked dead, until the change that deleted them is trimmed.
- A sort moves contents between rows and never reorders the rows, so runs stay short.

## A change

One user action is one change. It gets one rev and lands whole or not at all.

| Field | Meaning |
|---|---|
| `v` | Format version. The server accepts the current one and the one before. |
| `frame` | The rev its positions, formula text and old values were taken at |
| `ops` | One or more steps, applied in order. Text in a step is written for the sheet as it is after the steps before it. |
| `undo` | Set when the change undoes or redoes another one |
| `batch` | Set for an agent's write |

If a step with before text was not fully written, the later steps that are not layout changes are skipped too.

The push around it carries the sheet's lineage, the session, the sequence number, the apply version and the user. The server adds the rev and the time.

| `op` | Does | Carries |
|---|---|---|
| `set` | Cell text, clear, fill, replace-all | per cell: row, column, text, number format, before text |
| `paste` | Paste and cut | as `set`, plus `clip` (the rev at copy time) and, for a cut, the source cells with their text |
| `format` | Cell, row and column formats | ranges, the changed properties, and their old values for undo |
| `size` | Widths, heights, hidden | runs, values, old values |
| `insert`, `delete`, `move` | Rows or columns | new ids and the id they go before, or the end; or runs. `delete` can carry `if_empty`. |
| `restore` | Undo of a delete, redo of an insert | runs or a tab, with their contents. Formulas the delete broke are put back by a `set` step after it. |
| `sort` | Sort a rectangle | row run, column run, new order of its rows |
| `tab` | Add, delete, rename, duplicate, move a tab | tab id, name, position. A delete can carry `if_empty`. A duplicate carries the new ids of everything in it. |
| `name` | Defined names | name, formula, before |
| `put` | One chart, pivot, conditional format, validation, comment, slicer, merge, protected range, filter or view setting | type, id, new value, before value |
| `load` | Replace everything from a saved copy, to restore a version | the copy's rev |
| `version` | Switch the apply version | version |

- A sort moves text, formats, links, comments and validation that belongs to single cells. Ranges stay where they are. A sort that would split a merged cell is refused in the browser.
- A big rectangle is sent as a row run times a column run, with its values row by row.
- Merges, protected ranges and filters are one object each. Tab colour, gridlines, freeze, and default row and column size are one `put` each. Ranges in `put` use row and column ids for their corners.
- A change may be 4 MiB compressed and 64 MiB unpacked. A bigger paste is refused. Importing a file does not go this way.

### Before text

- The before text is what the author saw when they typed. It is never worked out again from `frame`: a rebase moves `frame` past the newer edit, so the check would pass when it should not. If it is a formula, the rebase shifts its references.
- IronCalc gives some text back changed: numbers over 15 digits, and some dates. Every browser and job keeps a short list of those cells with the text that was typed. One function, `cellText`, reads that list first and IronCalc second. Saved copies, before text and undo all use only that function.
- Before a number format changes, cells whose text would read back differently afterwards go on the list. Otherwise a date formatted later turns into text.
- `cellText` is empty for cells filled by a spilling formula or a pivot, so a browser that has not recalculated yet gives the same answer.

### Apply version

One number covers IronCalc and our own code that changes a sheet (sorting, shifting formulas, `cellText`). Any change to either raises it, and a tab on another version reloads. Otherwise an old and a new tab could apply the same change differently.

After a deploy, the first open starts a job. It replays the changes since the last saved copy with the new code, writes a saved copy at the newest rev, and adds a `version` change. Saves wait for it, and every tab loads that copy.

## What the server checks

It never calculates. It works with ids, and with labels it takes from the steps itself. It checks in this order and stops at the first refusal:

1. Access, lineage, session and sequence (a repeated push gets its first answer), apply version, `v` and size. A `frame` below the last trimmed rev is refused for good, and the edits are offered as a copy. A repeated push whose change was trimmed is answered "already saved".
2. New ids are new. A tab name is not taken, ignoring case. The last tab is not deleted.
3. **Rule a:** the change carries formula text or a range, and a layout change landed after `frame`. For pasted text, after `clip`.
4. **Rule b:** a sort after `frame` covered a cell it names.
5. **Rule c:** a step names a row, column or tab that is dead at that step. A `restore` is the opposite: its ids must be dead, its name free, and the tab must have room. This is checked whatever `frame` says.
6. **Rule d:** it is a sort, and something wrote into its range after `frame`, or its rows are no longer exactly the rows between its first and last. After 2 refusals, plain cell writes do not count.
7. **Undo of an insert or a new tab (`if_empty`):** something after `frame` named it. Before sending, the author's browser checks that it is empty after the undo's own steps ([A10](#a10-a-server-without-an-engine)).

- A layout change counts anywhere in the workbook. An insert at the end counts too: two people can append at once.
- Text that starts with `=`, `+` or `-` and is not a plain number counts as a formula. The server reads no further.
- A label can cover more than the change touched. That can cause an extra refusal, never a missed one.
- The common case is one comparison: `frame` is at or after `last_layout_rev`, so rules a and b cannot apply.
- After a refusal, the later changes in that push are refused too. A sort, or the undo of an insert, goes first in its push, after the author's own earlier edits have landed.
- A push waits up to 1 s for the sheet's row, with at most 4 waiting ([A11](#a11-the-database-lock)).

### After a refusal

The browser gets the changes it missed, adjusts its own and sends them again in the same order.

- **Formula text (rule a):** shift the references through the changes it missed. This is a text shift in TypeScript, tested against IronCalc.
- **A sorted cell (rule b):** follow the content to its new row.
- **A dead id (rule c):** drop the edit and tell the author.
- **A sort (rule d):** work out the order again.

## What every browser does with a change

- **Cell text:** write it if the cell still holds the before text. Otherwise skip it and tell the author. A cut clears its source only if its whole paste was written.
- **Formats and sizes:** always apply. The last one stays, per property.
- **`put`:** like cell text. The first one stays.
- **Layout changes and sorts:** always apply. Otherwise the server's list of rows could differ from the sheet.
- **A change that makes IronCalc fail** is marked void by a job, as a change with its own rev, and everyone skips it. The server rebuilds its lists without it and raises the sheet's epoch, which makes every tab reopen. A job that ran out of memory or time never voids a change.

**Unsent changes.** There is one workbook. Cell, format and object changes show at once. Layout changes and sorts show when the server confirms them, and typing on that tab waits until then. When someone else's change arrives, the browser takes its unsent ones back, applies the new one, puts its own back and recalculates once. A browser that is behind recalculates at most once a second. Unsent changes are kept in IndexedDB in the same format.

**Undo** is a change too, per person and per tab.

| Undo of | What happens |
|---|---|
| a cell edit | The old text comes back if the cell still holds what the edit wrote. Otherwise: "could not undo". |
| an insert or a new tab | It is deleted if it is still empty. Otherwise: "could not undo". |
| a delete | The rows, columns or tab come back with their ids and contents. The browser kept their formulas with each reference as ids, and turns them into today's positions. **Not tested yet.** If the deleted part was huge, the answer is to restore it from version history. |

## Tables

`suite/sheets/sync/tables.py` creates them. The names do not match the content layer's, so its jobs never see these rows.

| Table | Holds |
|---|---|
| `__sheets_sync_doc` | One row per sheet: node, lineage, newest rev and chain, `last_layout_rev`, last trimmed rev, epoch, apply version, newest saved copy, next browser number, state |
| `__sheets_sync_change` | Rev, session, sequence, user, time, chain, labels, the change (gzipped), the agent it was made through |
| `__sheets_sync_session` | Browser number, user, last sequence, last id counter |
| `__sheets_sync_lines` | Per tab: its name, whether it is alive, the row runs and the column runs |
| `__sheets_sync_copy` | Saved copies: rev, chunk number, checksum, the gzipped chunk |
| `__sheets_sync_import` | A new sheet's first cells while they wait to be typed in: node, the gzipped workbook, the import notes, when it was made. The row goes when the sheet has started. An import, and a program's first cells, wait here and not in the old `sheets_data` |
| DocType `Sheet Fast Copy` | Links to the fast cache files. Frappe deletes a stored file after 24 hours if no DocType links to it. |

### Which system a sheet uses

- A sheet is on server sync if it has a live row in `__sheets_sync_doc`. The server decides, never the browser (`suite/sheets/sync/systems.py`).
- A sheet that moved from the old system has its row in the old table in the mode `moved`. Both are written in one transaction. A new sheet has no old row at all.
- Every new sheet, import and copy starts on the new sync. The site setting `sheets_new_sync` (`off`, `test` or `new`) is gone since the server stopped writing the old body: no site can start a sheet on today's sync. On update, a site queues the convert of its other sheets once, and the hourly retry moves the ones left. An import or a program's first cells wait in their own table, not in `sheets_data`. The old bodies, logs and code stay, so reverting this change and #2017 brings the old sheets back as they were.
- A sheet with no live row and no waiting import is an old sheet. The server answers `old` for it, or `unmoved` once the convert has given up. A sheet whose first cells wait in the import table answers `preparing`, or `failed` for a while after the job failed.
- Copying an old sheet is refused. The old bodies, logs and code are kept on purpose, as a fallback: reverting #2017 and #2058 brings the old sheets back as they were.

### Drive

Creating, importing, copying, versions, purging, the readable copy and access changes go through `suite/sheets/drive.py`. Each gets a server sync version there. A version or a copy made during a request holds the newest saved copy plus the changes after it, because the server cannot calculate in a request.

## Web addresses

Under `/api/suite/sheets/`:

| Address | Does |
|---|---|
| `GET {node}/sync` | Open: rev, rooms, where to download the copy, the changes after it. Or `old`, `unmoved`, `preparing` or `failed`, as in "Which system a sheet uses". |
| `GET {node}/sync/changes?after=` | Catch up |
| `POST {node}/sync/changes` | Save |
| `POST {node}/sync/session` | Get a browser number |
| `GET {node}/sync/copy/{rev}/{file}` | Download a copy's file, with the same access check |

Live updates use the content layer's rooms and socket code, with their own event name.

## The saved copy

Gzipped JSON, row by row, in chunks of about 50,000 filled cells, or fewer so that no chunk is over 4 MB gzipped. MariaDB's default packet is 16 MB.

```
head:  {"schema": 1, "engine": "0.9.0", "rev": 812, "locale": "en", "names": [...], "styles": [...],
        "tabs": [{"id": "0.1", "name": "Sheet1", "rows": [[0,1,500000,1]], "cols": [[0,1,8192,1]],
                  "rowStyles": [...], "colStyles": [...], "hidden": {...},
                  "widths": {...}, "heights": {...}, "objects": [...], "chunks": [["c1", 2500], ...]}]}
chunk: {"v": 1, "rows": [["0.1", [cell texts], [style numbers]], ...]}
```

- `objects` holds everything `put` writes. Cells hold the typed text, and cells filled by a spilling formula are left out.
- It is kept in the database. The pointer in the doc row moves only after every chunk is written, and only to a newer copy.
- The fast cache is a file that can be lost without harm: IronCalc's bytes plus the `cellText` list, built from the saved copy at the same rev and checked against it. It is thrown away when the apply version changes.
- A version in Drive is the same format in one file, with its own first line so it cannot be mistaken for a Yjs version.

## Background jobs

| Job | Runs |
|---|---|
| Make a saved copy | After 500 changes, 2 minutes after the last edit, or after a layout change on a sheet over 200,000 cells |
| Values for agents and exports | When asked. Newest copy plus the changes after it, recalculated, answered with its rev |
| Text for search and previews | With the saved copy, 2 minutes after the last edit |
| Trim | Daily. Deletes changes older than 30 days that are in a checked copy. Two copies are always kept, plus any copy that a kept `load` names |
| Move a sheet | See below |

All run in Node with the browser's IronCalc build, on the `long` queue, in a fixed number of places counted in Redis. With no free place, a job is queued again with a delay. A late copy never stops a save.

An agent's write becomes a change through the same Node code and the same save as a browser's.

## Moving a sheet

1. Only if nobody pushed for 10 minutes, the old row is in mode `active`, and no restore is running. A restore whose time ran out does not count.
2. A job reads the old document at rev R and writes a saved copy. Rows and columns get new ids. Revs continue from R.
3. It builds a workbook from each side and compares the text, shown value and format of every cell, and every object. Any difference: the sheet stays on today's system.
4. In one transaction, with the old row locked: the old rev must still be R, the old row becomes `moved` and the new row becomes live. Live rooms move too, so open tabs ask the server again.
5. An open tab is told in words it already knows. A pull gets the `rebuild` frame, which makes it reopen. A save gets 409 `moved`, which keeps its unsent edits as a recovery copy.

**Back (no longer possible since #2017, because the browser cannot open a Yjs sheet):** with no new changes, delete the new row and make the old one active. With new changes, today's converter builds a Yjs document from the new contents. That works up to the old 4 MiB limit, about 100,000 filled cells.

## Known limits

- **Every edit recalculates every formula:** 96 ms at 100k cells, 0.44 s at 1M, 0.87 s at 2M (A1). Every open tab does this for other people's edits too, so the limit is size times editors.
- **Row inserts are slow on big sheets:** 1.5 s at 100k cells and 4.3 s at 1M in the browser (A1).
- **A sort can land out of order** when its key reads cells outside the sorted range and one of them changes at the same moment (A6). Sorting again fixes it.
- **No way back for a sheet that outgrew the old limit** after it moved.
- **`NOW` and `RAND`** show different values in different browsers until IronCalc can take a shared clock and seed.

## Not tested

- **Parts of the sheet the model leaves out:** formats, objects, renames, references between tabs, and the undo of sorts and of column and tab changes.
- **The ids, and one change for each action.** They replace tested parts of the model with simpler ones.
- **Undo of a delete after the layout changed,** with references kept as ids.
- **Inserting rows in a tab with a formula that fills to the edge of the grid.**
- **The way back to the old system.**
- **1M cells with several people,** on real hosting.
- **Jobs on Frappe Cloud,** and several jobs at once.

## Appendix: measurements

A1 to A9 were written before the design was final. There, an "op" is one user action (now a change), `frame_rev` is now `frame`, and a "snapshot" is now a saved copy.

**Machine, for all of them:** a laptop with an Intel Core i5-13420H (12 threads) and 16 GB of memory, running Ubuntu 24.04 in WSL2 with 8 GB. Times vary with load, so read them as ranges. IronCalc is 0.9.0 and Yjs 13.6.31 unless stated.

### A1. Memory, size and speed

**Method:** headless Chromium 149, December 2026, 3 runs per case, median shown. One sheet of 20 columns: 60% numbers, 20% text, 20% formulas, some styles. "Yjs" is the Sheets Yjs document alone. "IronCalc" is loaded from its own bytes. "Tab" is both, with IronCalc rebuilt cell by cell, as a first open does. The grid and the rest of the app are left out. The sheets were loaded directly, without the server's size cap.

| | 100k cells | 500k | 1M | 2M |
|---|---|---|---|---|
| Yjs: memory (JS heap) | 33 MB | 158 MB | 311 MB | **621 MB** |
| IronCalc: memory (wasm) | 8 MB | 40 MB | 83 MB | 169 MB |
| Tab: process memory, above an empty page | 176 MB | 578 MB | 1.10 GB | 2.17 GB |
| Yjs: open | 2.2 s | 2.7 s | 8.5 s | 17.9 s |
| IronCalc: open, with a recalculation | 0.3 s | 0.3 s | 0.7 s | 1.4 s |
| Tab: open | 4.6 s | 6.8 s | 18.1 s | 39.1 s |
| IronCalc: edit one cell | 96 ms | 170 ms | 439 ms | 873 ms |
| IronCalc: insert one row | 1.5 s | 1.3 s | 4.3 s | 8.6 s |
| Yjs: saved size | 5.3 MB | 27.1 MB | 54.6 MB | 110 MB |
| IronCalc: saved size | 1.0 MB | 5.5 MB | 11.6 MB | 23.5 MB |

### A2. What one edit writes today

**Method:** a local bench on SQLite, two tabs, every request and every database row counted. The 100k sheet was 10,000 rows of 10 columns, text and numbers only.

- A cell edit is a small change: one row of 222 B on a 1k-cell sheet and 357 B on a 100k-cell sheet.
- The whole sheet is written again about once a minute while someone edits, mainly as the readable HTML copy. In 10 minutes at 30 edits a minute, the 100k sheet wrote 50.2 MB, of which 0.1% was the edits.
- The 100k sheet's Yjs state was 3.81 MB, 91% of the 4 MiB cap. A sort of the whole sheet was refused (`423 doc_full`).

### A3. Two people edit the same cell today

**Method:** 200 tries with Yjs. Two documents start from the same cell value. One sets 120, the other sets 135. The server takes the 135 first and the 120 last.

**Result:** the late 120 replaced the 135 in 102 of 200 tries. Yjs picks the winner by a random client number, so it is about half each time. Nobody is told.

### A4. A formula typed during a row insert, today

**Method:** two browser tabs on a local bench, on the current Yjs sync. A1:A8 holds 10 to 80. Tab B goes offline. Tab A inserts a row above row 5. Tab B types `=A5*2`, meaning the cell with 50. Tab B reconnects.

**Result:** both tabs and the server show `=A5*2` with the value 0. The right answer is `=A6*2` with the value 100.

### A5. The first model of the refusal rules

**Method:** a model in Node with one server and 2, 3 or 20 clients, each with its own IronCalc, on a sheet of 10 rows. Random edits, slow and lost messages, and time offline. A separate check knows what each author meant. 5,000 runs per number of clients.

- **Refusing only stale formulas:** failed in 34% of runs with 2 clients and 53% with 3. Every failure involved a sort. This led to rule b.
- **With rule b for full-width sorts:** 0 failures in 15,000 runs. The reviews then found cases this model left out, which led to A6.
- **Accepting layout changes only when built on the newest rev** (an earlier draft): refused up to 37 times with 20 clients.

### A6. The design with the review fixes

**Method:** two design reviews, one on correctness and one on production, looked for ways to break the design. A new model adds their cases: undo, redo, cut and paste, pending ops, several ops in one push, column changes, and sorts with `RAND` and several languages. 5,000 runs each with 2, 3 and 20 clients.

**Result:** 2 of 15,000 runs failed, both with a sort out of order and no data lost. No run lost an edit silently, ended with different sheets, or got stuck. With one op at a time, the check agreed with IronCalc in all 20,000 runs.

Each fix is needed. Runs that fail when one is turned off:

| Turned off | 2 clients | 3 clients | 20 clients |
|---|---|---|---|
| The sort carries its order | 522 / 1000 | 615 / 1000 | 221 / 300 |
| Rule d: refuse a sort if its range changed | 56 / 1000 | 123 / 1000 | 200 / 300 |
| Rules checked from `frame_rev` | 354 / 1000 | 466 / 1000 | 207 / 300 |
| Rule a | 360 / 1000 | 556 / 1000 | 296 / 300 |
| Rule b for sorts of any width | 23 / 1000 | 33 / 1000 | 70 / 300 |
| Rule c | 141 / 1000 | 258 / 1000 | 292 / 300 |
| Confirmed sheet plus pending ops | 274 / 1000 | 392 / 1000 | 271 / 300 |
| The first refusal refuses the rest | 123 / 1000 | 207 / 1000 | 206 / 300 |
| The before value on every cell edit | 10 / 1000 | 24 / 1000 | 92 / 300 |
| The before value stays what the author saw | 22 / 1000 | 54 / 1000 | 169 / 300 |
| A paste has two revs | 212 / 1000 | 229 / 1000 | 36 / 300 |
| A cut clears only after a full paste | 1 / 1000 | 2 / 1000 | 0 / 300 |

The costs, with 20 clients. About a quarter of the ops change the layout, far more than in real use:

- **Refusals:** a typed value was sent back 0.37 times on average, a formula 0.80 and a sort 0.93. The worst case was a sort, 21 times.
- **Skipped edits:** about 3.5% of typed values. The sheet is tiny, so people collide often.
- **Sorts out of order:** 161 of 47,538, and 13 of 21,166 with 2 clients. Refusing a sort after any other change removes these, but raises refusals from 0.93 to 2.13 per sort.
- **"Could not undo" for a row delete:** 63% of such undos, and 32% with 2 clients.

### A7. IronCalc on the server

**Method:** each run is a new process that loads a snapshot, applies the ops, recalculates and saves. Same cell mix as A1, 3 runs, median shown. Node 24 with the wasm file Sheets ships, and the Python package 0.9.1.

| | 100k cells | 500k | 1M | 2M |
|---|---|---|---|---|
| Node: 1,000 cell edits | 0.42 s | 1.0 s | 0.65 s | 1.4 s |
| Node: one row insert | 0.94 s | 6.5 s | 7.4 s | 11.7 s |
| Node: peak memory, 1,000 edits | 366 MB | 404 MB | 514 MB | 664 MB |
| Python: 1,000 cell edits | 0.08 s | 0.16 s | 0.29 s | 0.53 s |
| Python: one row insert | 0.31 s | 1.2 s | 3.1 s | 4.7 s |

**Same values?** 247 xlsx files, 583,127 cells, compared bit by bit:

- Chromium and Node, same wasm file: 0 cells differ.
- Chromium (0.9.0) and Python (0.9.1): 8,410 cells differ, almost all in the last digits. The shown text differs in 169.

The Python package 0.9.1 could not read IronCalc bytes written by 0.9.0.

### A8. Opening from a saved IronCalc copy

**Method:** the open path of [#1439](https://github.com/frappe/suite/pull/1439), one run per size. The second open loads IronCalc's saved bytes and applies 20 cells that others changed meanwhile.

| | 1M cells | 2M cells |
|---|---|---|
| Full rebuild | 21.8 s, 413 MB wasm | 46.2 s, 829 MB wasm |
| Second open | 7.4 s, 128 MB wasm | 15.3 s, 266 MB wasm |

### A9. Engine comparison

**Method:** November 2026, one sheet of 2M cells with 100k formulas, one process at a time, 3 runs, median shown. Licences, features and production use come from published sources. Univer, SpreadJS and Aspose were not benchmarked.

| Engine | Edit | Insert a row |
|---|---|---|
| IronCalc 0.9.0, wasm | 267 ms | 3.6 s |
| IronCalc main, native, with [#1622](https://github.com/ironcalc/IronCalc/pull/1622) | 123 ms | 0.28 s |
| HyperFormula 3.5.0 | 15 ms | 77 ms |
| Formualizer 0.13, wasm, undo log off | 1.4 ms | not in its wasm build |

#1622 makes row inserts much cheaper. It is merged upstream and not in a release yet. Its wasm speed is not measured.

### A10. A server without an engine

**Method:** the model of A6, with a server that stores only ids and labels and never runs IronCalc. 5,000 runs each with 2, 3 and 20 clients.

**Result:** 1 of 15,000 runs failed, with a sort out of order as in A6. No undo of an insert deleted anyone's text, and the server's list of live rows matched the sheet after every change.

- Undos of an insert that were safe but refused for good: 0 of 2,805 with 2 clients, 31 of 5,712 with 20.
- Letting each browser decide whether the rows are still empty broke 20 of 300 runs with 2 clients and 16 of 60 with 20.

### A11. The database lock

**Method:** MariaDB 10.11 on the machine above, with the durability settings Frappe Cloud uses and Frappe's own database layer. Each person makes an edit every 1 to 3 seconds, 3 minutes per run. "Cloud-like" adds 0.5 ms per statement and one busy Python thread per web process. HTTP and permission checks are left out.

Pushes answered "busy", with 100 people:

| How a push takes the lock | This machine | Cloud-like |
|---|---|---|
| Answers "busy" at once | 25% | 55% |
| Waits up to 1 s | 0% | 0.04% |
| Waits up to 1 s, at most 4 waiting, fewer statements under the lock | 0.01% | 1.7% |

One sort was refused 139 times. When plain cell edits stop counting after 2 refusals, every sort landed after at most 4. In the model, with a sort sent first in its push, that rule failed in 0 of 20,000 runs.

### A12. The saved copy

**Method:** the sheet of A1, Node 24, 3 runs, median shown.

| | 100k cells | 2M cells |
|---|---|---|
| Saved copy, gzipped | 0.39 MB | 7.9 MB |
| Write it | 0.03 s | 0.8 s |
| Read it | 0.02 s | 0.4 s |
| Rebuild the IronCalc workbook from it | 0.7 s | 8.9 s |
| Open IronCalc's own bytes and recalculate | 0.08 s | 0.9 s |

After the rebuild, 0 of 2,000,000 cells differed in stored value, text, shown text or style.

The wasm and the Python build of one IronCalc version can read each other's bytes. Versions 0.9.0 and 0.9.1 cannot.
