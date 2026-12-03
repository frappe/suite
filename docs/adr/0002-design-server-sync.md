---
status: draft
---

# Design for ADR 0002: server sync

Decision and context: [`0002-server-sync-ironcalc-on-server.md`](0002-server-sync-ironcalc-on-server.md). The calculation engine was chosen in [ADR 0001](0001-sheets-ironcalc-calculation-core.md).

Results marked A1 to A9 come from the [appendix](#appendix-measurements). Limits, targets and settings are choices, not results. Paths are relative to the suite repo.

## Ops

One user action is one op, or a few ops that share an `action_id`. Cells, rows, columns and sheets are named by id. Sorts and other rectangles name their columns by id too.

| Field | What it holds |
|---|---|
| `op_v` | The version of the op format. The server accepts the current and the previous one. |
| `frame_rev` | The rev at which the op's positions and formula text were taken. For a fresh edit this is the newest rev the author had. For undo, redo and agent writes it is older. A paste carries two revs (see [Cut, copy and paste](#cut-copy-and-paste)). |
| `engine` | The IronCalc version of the sender (in the push header). |
| `author`, `batch` | The user, and for agents the agent and its batch. |
| `action_id` | Groups the ops of one user action. |
| Before value | For each cell written: what the author saw there. Also used for undo. |
| Number format | For each cell written: the format that results. IronCalc sets it from what is typed (`$5`, `12%`), and the cell text alone does not hold it. |
| Row order | For a sort: the row ids of its range, in their new order. |

Formulas are stored as the text people type, with a version on the formula payload.

## What the server checks

The server gives each op the next rev and stores it as one row, under a lock on the sheet's control row. It never runs the engine and never reads a formula. It looks at labels stored with each op: its kind and the ids it touches.

It refuses an op when one of these happened after the op's `frame_rev`:

| Rule | The op | What happened |
|---|---|---|
| a | carries formula text, a formula as before value, or a range (conditional format, validation, chart, filter, protected range) | an insert, delete, move or sort, or a rename or delete of a sheet or a defined name, anywhere in the workbook |
| b | names a cell or row | a sort of any width covered that cell or row |
| c | writes to a row, column or sheet | that id is dead when the op is applied |
| d | is a sort | something wrote into its range, or inserted or deleted a row inside it |

- For rule d the server counts every cell an op names as written. It cannot know which writes were skipped.
- After the first refused op in a push, the server also refuses the later ops from that browser. One action lands whole or not at all.
- The control row keeps `last_structural_rev`, the rev of the last change of any kind listed under rules a and b, renames included. If it is not newer than `frame_rev`, those two rules need only that one comparison.
- The server also refuses ops over its size limits (cells per op, rows per insert, formula length and depth), ids that are not new, ops from another engine version, and senders over their rate limit.
- An op that breaks the engine is marked void, and every browser skips it. It is never taken out of the order.

## What the browser does with a refused op

- **Formula text (rule a):** shift the references through the changes it missed. This is a plain text shift in TypeScript, so it stays fast on big sheets. IronCalc is its test oracle.
- **A sorted cell or row (rule b):** follow the content to its new row.
- **A dead id (rule c):** drop the op and tell the author.
- **A sort (rule d):** work out the order again.

Then it sends the ops again, in their original order.

## Cell edits

1. Every cell write carries the before value: what the author saw when they typed.
2. When the op is applied, each browser compares that value with the cell. All browsers hold the same sheet, so they all decide the same.
3. If the cell is different, the write is skipped and the author gets a notice.

Example: D8 shows 100. One person types 120 on a slow connection. A colleague types 135, which lands first. The 120 is then skipped.

The before value is never worked out again from `frame_rev`. A rebase moves `frame_rev` past the newer edit, so the check would pass when it should not. If the before value is a formula, the rebase shifts its text.

## Cut, copy and paste

- A paste has two revs: the copy time for its text, and the paste time for its target.
- A cut clears its source only if the whole paste was written. Otherwise the content would be gone.
- Undoing a cut puts the content back first, then removes the copy.

## Sort

- The author's browser recalculates, works out the row order with the workbook's language rules, and sends it. No other browser or job works it out.
- The sort moves everything attached to the cells in its range: comments, notes, validation and links.
- A sort whose range has shrunk below 2 rows lands and does nothing. Otherwise the server would refuse it forever.

## Undo

Undo and redo are ops too, with the `frame_rev` of what they reverse. They work per person and per tab.

The undo of a row delete brings dead ids back. So rule c and the check for new ids do not apply to it.

| Undo of | What happens |
|---|---|
| a cell edit | The old value comes back if the cell still holds what the edit wrote. Otherwise: "could not undo: edited by someone else". |
| a row insert | The rows are deleted if they are still empty. The server decides this from its labels, because it must know which rows exist. **Not tested:** see below. |
| a row delete | The rows come back with their ids and contents. If they hold formulas and the layout has changed since: "could not undo". |

## The browser's copy of the sheet

- The tab keeps the confirmed sheet and a list of its own pending ops. After each op from the server, it updates the confirmed sheet and applies its pending ops on top.
- While the user's own layout change is on its way, typing on that sheet waits ("inserting…"). Otherwise the text could land in the wrong row.
- Pending ops are kept in IndexedDB, with `op_v`, so they survive a reload, a deploy or time offline.
- A tab that falls behind applies other people's ops with recalculation paused, and recalculates at most once a second.
- Carets and selections stay on the existing presence channel. They are not stored or ordered, and do not need the Sheets Yjs document.

## Agents

An agent's write carries the rev at which the agent read the sheet, so the same rules apply. An agent has no browser to rebase with. If its write is refused, it reads the sheet again. A batch lands whole or not at all.

## Engine version

- Each sheet's log is tied to one IronCalc version. The server refuses ops from a tab on another version. That tab reloads and rebases its pending ops.
- An upgrade is an entry in the log. A snapshot with the old engine comes first.

## Storage

- **The truth** is a plain snapshot plus the ops after it. It holds row ids, cell text, a number format per cell, styles, sizes and a format version.
- **The cache** is IronCalc's bytes, for fast opening. It is built only from the plain snapshot, at the same rev, and checked with a hash of inputs, styles and shown values.
- Snapshot chunks and the cache are files in File Blob storage, named by sheet, rev and IronCalc version. A pointer moves to the new set in one short transaction, after every chunk is written.
- The browser downloads the cache from a file route, compressed.
- Ops below the newest installed snapshot can be trimmed.
- A version restore is a server job. The Yjs-to-snapshot converter stays as long as old Yjs versions exist.

## Jobs on the server

- A job loads a snapshot, applies the ops after it, recalculates, saves and exits. No engine keeps running for an open sheet.
- Jobs run on the `long` queue, with a fixed number of slots per bench, counted in Redis and sized from measured memory (A7). They do not use the lock that other Node work shares. With no free slot, the job is queued again with a delay.
- Row inserts make a job long, so on big sheets a snapshot follows each layout change and not a timer. A job that is stopped keeps the snapshots it already installed.
- A late snapshot makes opening slower. It never blocks editing.

## Busy sheets

- The push answer tells tabs how long to wait before the next push (`pace_ms`). Busy sheets get a longer wait.
- The number of people who can edit one sheet at once is capped. Later tabs open read-only.

## Shared code with Writer

Writer stays on Yjs.

- **Reused:** the table shapes of the content layer, the push endpoint, retries, the socket.io wake-up, catch-up, access checks, the IndexedDB store, presence, and the server-side converter.
- **New:** the op format and its checks, the browser's rebase, undo, the snapshot format and job, and the version format.
- The op code lives in its own modules (`suite/content/ops/`, `frontend/packages/collab-client/src/ops/`) that import the shared helpers. The existing push and room code gets no branches for it.
- Op sheets have their own tables and their own jobs. Today's Yjs jobs would treat ops as damaged Yjs data and quarantine them.
- The server reads a sheet's mode from its row, under the lock, never from what the browser says. A push of the other kind gets `mode_changed`.
- Writer's full test suite runs on every PR that touches the op path.

## Moving a sheet over

A sheet moves only when nobody has pushed for a while and no tab has it open. Row ids, column ids and revs carry over.

## Known limits

- **Every edit recalculates every formula:** 96 ms at 100k cells, 0.44 s at 1M, 0.87 s at 2M (A1). Every open tab does this for other people's edits too, so the limit is size times editors.
- **Row inserts are slow on big sheets:** 1.5 s at 100k cells, 4.3 s at 1M, 8.6 s at 2M in the browser (A1). Sheets on server sync are capped at 500k cells until this gets cheaper.
- **A sort can land out of order** when its key reads cells outside the sorted range and one of them changes at the same moment (A6). Sorting again fixes it.
- **Undoing a row delete** can answer "could not undo" (see [Undo](#undo)).
- **`NOW` and `RAND`** show different values in different browsers until IronCalc can take a shared clock and seed.

## Not tested

- **The server's rule for undoing an insert,** and its rule of counting every named cell as written. In the model the server ran IronCalc, so it knew which rows were empty and which writes were skipped.
- **Parts of the sheet the model leaves out:** ranges outside cells, renames, references between sheets, formats, and the undo of sorts and of column and sheet changes.
- **Formulas that a row delete turned into `#REF!`.** In the model they stay that way after the delete is undone.
- **The wait while a layout change is pending.** The model relies on it, and no run turned it off.
- **Agents, and several IronCalc versions at once.**
- **Big sheets with many editors,** for example 100k cells with 20 people.
- **Database locks under load.** The bench used SQLite, which has no row locks.
- **The plain snapshot's size,** and the time to write it.
- **Jobs on Frappe Cloud,** and several jobs at once.
- **Whether wasm can read IronCalc bytes written by the Python build.**

## Open questions

- Does IronCalc keep its plain row-and-column addressing (`Ordinal` in [#1477](https://github.com/ironcalc/IronCalc/pull/1477)) long term?
- Frappe Cloud: can jobs on the `long` queue use a Redis slot counter, what are their memory limits, and do sheets over 500k cells need a dedicated bench?
- What writes the readable HTML copy of a sheet on server sync, and when?
- Function names in other languages, and decimal commas.

## Appendix: measurements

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
