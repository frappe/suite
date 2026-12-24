---
status: accepted
---

# Server sync: changes in one order, with IronCalc on the server

Builds on [ADR 0001](0001-sheets-ironcalc-calculation-core.md), which chose IronCalc as the calculation core.
Full design, limits and measurements: [`0005-design-server-sync.md`](0005-design-server-sync.md). That file was `0002-design-server-sync.md` and was renumbered so that each ADR number is used once.

## Where things stand

Written December 2026. The decision was carried out:

- **Sheets runs on server sync.** The server saves the changes in one order. Every browser opens a sheet from a saved copy and the changes after it, with IronCalc in a Web Worker. The code is in `suite/sheets/sync/` and `frontend/src/apps/sheets/sync/`.
- **The browser has no Yjs editor.** Since [#2017](https://github.com/frappe/suite/pull/2017) the editor does not open an old sheet and does not read a Yjs document. A sheet that has not moved shows a notice. The user can download it as .xlsx and import it again.
- **Old Yjs data and the code that reads it are kept on purpose,** as a fallback. `frontend/src/apps/sheets/collab/` holds the readers. They read an old Yjs sheet so that a job can move it to server sync. The old tables stay in the database. They are kept so that Sheets can fall back to them. A later change may remove them, after a backup. A version saved before the move is not shown in the browser: its preview asks the user to make a copy, and the server converts that version for the copy.
- **Writer and Slides stay on Yjs.** Nothing here touches the shared content layer.

The steps in [The work, in order](#the-work-in-order) have a note on each.

## In plain words

Before this ADR, Sheets did real-time collaboration with Yjs. Each browser kept its own copy of the sheet and merged other people's edits into it. That had three problems, all measured. The measurements describe that system, not the one Sheets runs now:

- **Wrong answers when people edit at once.** One person typed `=A5*2` while another inserted a row above row 5. After the sync the formula still said `=A5*2`, which was now the new empty row, so it showed 0 and not 100. Both tabs and the server agreed on the wrong answer, and nobody was told ([A4](0005-design-server-sync.md#a4-a-formula-typed-during-a-row-insert-today)).
- **Big sheets hit a size cap.** A Yjs document can hold 4 MiB. A plain sheet of 100k cells is already at 91% of that, and the server refuses to sort it ([A2](0005-design-server-sync.md#a2-what-one-edit-writes-today)).
- **Big sheets open slowly.** The Yjs document alone takes 8.5 s to open at 1M cells and 18 s at 2M ([A1](0005-design-server-sync.md#a1-memory-size-and-speed)).

Memory is not a reason. An earlier version of this ADR estimated it far too high: the Yjs document takes 621 MB at 2M cells, measured.

**Decision:** Sheets moves to **server sync**, and it has. A sheet is a saved copy plus the numbered changes after it. The server puts every change in one order, and every browser applies them in that order with the same IronCalc build.

## Terms

- **IronCalc:** the open-source spreadsheet engine Sheets uses (Rust compiled to WebAssembly).
- **Yjs:** a library in which every browser merges edits itself, with no central order (a CRDT).
- **Change:** one user action, such as "set cell X to `=A5*2`" or "insert a row above row Y". It lands whole or not at all.
- **Layout change:** an insert, delete, move, restore or sort, a rename or delete of a tab or name, or going back to an older version (`load`).
- **Rev:** the number the server gives each change, in order.
- **Rebase:** adjusting a change to those its author had not seen yet.
- **Saved copy:** the whole sheet saved at one rev.

## How it works

```
Browser                                      Server (Frappe)
───────                                      ───────────────
Grid + IronCalc in a Web Worker              Save endpoint (Python): checks ids and labels,
One workbook, own unsent changes on top         never calculates, gives each change its rev
        │  changes up (HTTP) ───────────────►            │
        │  ◄─────────── changes in rev order             ▼
        │                    (socket.io)     Database: changes and saved copies
        │                                                │
Opens from the newest saved copy,                        ▼
  then applies the changes after it ◄──────  Short jobs (Node, same IronCalc build):
                                                saved copies, values for agents and exports
```

Cells are named by row id and column id, not by position, so most edits made at the same time need no adjusting.

## Decisions

### 1. Sheets leaves Yjs, in steps

Yjs merges text. It has no single order, so it cannot move the references in a formula when somebody else inserts a row.

IronCalc's own collaboration work ([#1477](https://github.com/ironcalc/IronCalc/pull/1477), [#1478](https://github.com/ironcalc/IronCalc/pull/1478), [#1479](https://github.com/ironcalc/IronCalc/pull/1479), not merged) also avoids general libraries such as Yjs. Its authors say they get slow and large at spreadsheet scale ([#1428](https://github.com/ironcalc/IronCalc/pull/1428), the first version of that work). They are building a CRDT made for spreadsheets, so this supports leaving Yjs, not server order as such.

Rejected: keeping Yjs and patching around it.

The old system stayed until the new one passed every test, and a sheet moves only after its contents are compared on both.

### 2. The server refuses a change only when it would land wrong, and the browser fixes it

The server takes changes in the order they arrive. It sends one back only when something its author had not seen could make it land in the wrong place. The browser rebases it and sends it again. In the model test nothing got stuck: the worst change was sent back 21 times, with 20 people editing and far more layout changes than in real use ([A6](0005-design-server-sync.md#a6-the-design-with-the-review-fixes)).

Rejected:
- **Accepting only changes built on the newest rev.** Layout changes were refused up to 37 times with 20 people editing ([A5](0005-design-server-sync.md#a5-the-first-model-of-the-refusal-rules)).
- **Rebasing on the server.** The same logic would exist in TypeScript and in Python.

We want all the adjusting in one place, the browser.

### 3. When two people edit the same cell at once, the late edit is skipped

Every cell edit carries the text its author saw. If the cell has changed since, the edit is skipped and its author gets a notice. In the old system a late edit could silently overwrite the newer one: it did in 102 of 200 tries ([A3](0005-design-server-sync.md#a3-two-people-edit-the-same-cell-today)).

The cost is that some edits have to be typed again. In the model, with 20 people on one tiny sheet, that was about 3.5% of typed values.

Formats and sizes always apply, and the last one stays.

Rejected: the last edit to arrive wins.

A skipped edit with a notice is better than a newer edit lost in silence.

### 4. A sort carries its row order

The author's browser works out the new row order and sends it. Everybody else applies that order. If each browser sorted for itself, a column of `=RAND()` would end up in a different order for each person.

A sort uses the values its author saw, so it can land out of order when one of them changes at the same moment. No data is lost, and sorting again fixes it.

After a sort is refused twice, plain cell edits no longer refuse it. Without that, one sort was refused 139 times with 100 people editing ([A11](0005-design-server-sync.md#a11-the-database-lock)).

Rejected: refusing a sort after any other change. That more than doubles the refused sorts with 20 people editing ([A6](0005-design-server-sync.md#a6-the-design-with-the-review-fixes)).

We accept that a sort sometimes has to be repeated.

### 5. The saved sheet is in our own format, and IronCalc's file is only a cache

IronCalc's own bytes open fast, but a new IronCalc version cannot read the bytes of an older one ([A7](0005-design-server-sync.md#a7-ironcalc-on-the-server)). So the sheet is saved as plain text in a format we own, and the IronCalc bytes are rebuilt from it when needed.

The saved copy is kept in the database. Once old changes are trimmed it is the only full copy, so it must be in every database backup.

Rejected:
- **Saving only the IronCalc bytes.**
- **Saved copies in file storage.** They would not be in the database backup.

This also keeps a later change of engine possible.

### 6. The server calculates in short jobs, with the browser's IronCalc build

The server runs the same wasm file in Node. It gave the same result as Chromium in all 583,127 test cells. The Python build is faster but differs in 8,410 of them ([A7](0005-design-server-sync.md#a7-ironcalc-on-the-server)). ADR 0001 planned the native Node build. We expect that build to differ like the Python one, because both are native code, so this ADR uses wasm.

Rejected:
- **A running engine for each open sheet.** Shared Frappe Cloud benches cannot host one.
- **Calculating only on the server.** Every keystroke would wait for a round trip.

A short background job gives the same result as a running service.

### 7. Formulas stay as the text people type

IronCalc and xlsx both use that text.

Rejected for now: storing references as row and column keys, as IronCalc's #1477–#1479 do.

We may move to those keys later, as a migration.

### 8. The engine stays IronCalc

It has dynamic arrays, xlsx support and a licence that fits, and the upstream team is active. Its weak point is that every edit recalculates every formula ([A1](0005-design-server-sync.md#a1-memory-size-and-speed)).

Rejected ([A9](0005-design-server-sync.md#a9-engine-comparison)):
- **HyperFormula:** much faster edits, but no real dynamic arrays and no xlsx, and its vendor asks commercial users to pay.
- **Formualizer:** the fastest, but one maintainer and no production users found.
- **Univer:** xlsx and server calculation are in the paid tier.
- **SpreadJS, Aspose:** closed source, so they cannot ship in an AGPL product.

We may revisit this if another engine matures with incremental recalculation, spills, xlsx and a compatible licence.

### 9. Rows, columns and tabs get permanent ids from a counter

The server gives each browser that opens a sheet its own number. Browser 7 names its new rows `7.1`, `7.2`, `7.3`. The server checks a new id with one comparison, and two browsers can never make the same one.

Rejected: the old random ids of 8 characters. At 1M rows they have about a 20% chance of a clash.

The ids also keep the list of rows short, because one entry covers a whole run of them.

### 10. The code and the tables belong to Sheets

Only Sheets uses server sync. Its code is in `suite/sheets/sync/` and `frontend/src/apps/sheets/sync/`, and its tables have their own names, so the jobs that look after Yjs documents never see them.

Rejected: building it into the content layer that Writer and Slides share.

Writer and Slides stay on Yjs.

### 11. The first release holds 1M filled cells

- **Size:** up to 1M filled cells. Bigger sheets open view-only.
- **Offline:** typing works, and the edits are sent on reconnect. Adding, deleting and sorting rows or columns needs a connection. After 30 days, unsent edits are offered as a separate copy.
- **Undo:** per person and per tab. Ctrl+Z never undoes a colleague's change.

The limit is confirmed or lowered after a test with several people editing a sheet of that size.

## The work, in order

Each step has its status in December 2026.

1. The exact design. **Done:** [0005-design-server-sync.md](0005-design-server-sync.md).
2. The new tables, the site setting, and the answer an old tab gets for a sheet that has moved. Nothing uses them yet. **Done.**
3. The model test with everything a sheet holds, then the server's checks and saving. **Done:** `suite/sheets/sync/changes.py` and `saves.py`.
4. Background jobs: saved copies, the cache, values. **Done:** `suite/sheets/sync/copy_jobs.py`, `node.py` and `reads.py`.
5. The browser: apply and send changes, undo, cut, paste, sort, offline. **Done:** `frontend/src/apps/sheets/sync/`.
6. A hand test, and the test with several people on a big sheet. These are tests, so the code does not show them.
7. Move existing sheets in small groups, smallest first. A sheet with any difference stays where it is. **Runs as a job:** after an update, a site queues the convert of its other sheets. A sheet that cannot move stays unmoved.
8. Remove Yjs from Sheets. **In two parts.** The browser part is done (#2017). The server part ([#2058](https://github.com/frappe/suite/pull/2058)) stopped every writer of the old storage: a new sheet, an import and a copy start on server sync only, and the setting `sheets_new_sync` is gone. The old data, the convert job and the readers stay on purpose, as the section "Where things stand" says. Deleting the old data is parked.

## Hard to reverse

Decided before step 3, and described in the design:

1. [Ids](0005-design-server-sync.md#ids).
2. [The format of a change](0005-design-server-sync.md#a-change).
3. [The format of a saved copy](0005-design-server-sync.md#the-saved-copy).
4. The format of a Drive version. Old Yjs versions still need a reader.
5. Revs continue through the move, because agents store them.

## Known limits and what is not tested

These were the open points when the ADR was accepted. The tests in `frontend/src/apps/sheets/sync/` and `suite/sheets/sync/tests/` show what is covered now. The main ones. The full lists are in the design doc ([limits](0005-design-server-sync.md#known-limits), [not tested](0005-design-server-sync.md#not-tested)).

- **Every edit recalculates every formula:** 96 ms at 100k cells, 0.44 s at 1M. Each browser also does this for other people's edits, so the real limit is size times editors.
- **Row inserts are slow on big sheets:** 1.5 s at 100k cells and 4.3 s at 1M.
- **Not tested: undoing a delete after the layout changed.** The design keeps formula references as ids for this. Step 3 has to show that it works.
- **Not tested:** formats, charts, merged cells and renamed tabs in the model, and several people on one big sheet.

## What would change this

- IronCalc does badly against real Excel files.
- IronCalc drops the plain row-and-column addressing this design uses.
- Load tests show that HTTP and socket.io cannot keep up. That would change the transport, not the model.
