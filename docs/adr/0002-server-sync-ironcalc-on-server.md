---
status: proposed
---

# Server sync: server-ordered ops, with IronCalc on the server

Builds on [ADR 0001](0001-sheets-ironcalc-calculation-core.md), which chose IronCalc as the calculation core.
Full design, limits and measurements: [`0002-design-server-sync.md`](0002-design-server-sync.md)

## In plain words

Sheets does real-time collaboration with Yjs today. Each browser keeps its own copy of the sheet and merges other people's edits into it. That has three problems, all measured:

- **Wrong answers when people edit at once.** One person typed `=A5*2` while another inserted a row above row 5. After the sync the formula still said `=A5*2`, which was now the new empty row, so it showed 0 and not 100. Both tabs and the server agreed on the wrong answer, and nobody was told ([A4](0002-design-server-sync.md#a4-a-formula-typed-during-a-row-insert-today)).
- **Big sheets hit a size cap.** A Yjs document can hold 4 MiB. A plain sheet of 100k cells is already at 91% of that, and the server refuses to sort it ([A2](0002-design-server-sync.md#a2-what-one-edit-writes-today)).
- **Big sheets open slowly.** The Yjs document alone takes 8.5 s to open at 1M cells and 18 s at 2M ([A1](0002-design-server-sync.md#a1-memory-size-and-speed)).

Memory is not a reason. An earlier version of this ADR estimated it far too high: the Yjs document takes 621 MB at 2M cells, measured.

**Decision:** Sheets moves to **server sync**. The server puts every edit in one order, and every browser applies the edits in that order with the same IronCalc build. We get there in four stages.

## Terms

- **IronCalc:** the open-source spreadsheet engine Sheets uses (Rust compiled to WebAssembly).
- **Yjs:** a library in which every browser merges edits itself, with no central order (a CRDT).
- **Op:** one user action sent over the network, such as "set cell X to `=A5*2`" or "insert a row above row Y".
- **Layout change:** an insert, delete, move or sort.
- **Rev:** the number the server gives each op, in order.
- **Rebase:** adjusting an op to changes its author had not seen yet.
- **Snapshot:** the whole sheet saved at one rev.

## How it works

```
Browser                                      Server (Frappe)
───────                                      ───────────────
Grid + IronCalc in a Web Worker              Push endpoint (Python): checks ids and labels,
Confirmed sheet + own pending ops               never reads a formula, gives each op its rev
        │  ops up (HTTP) ───────────────────►            │
        │  ◄─────────────── ops in rev order             ▼
        │                    (socket.io)     Database: op log
        │                                                │
Opens from the newest snapshot,                          ▼
  then applies the ops after it ◄──────────  Short jobs (Node, same IronCalc build):
                                                snapshots, values for agents and exports
```

Cells are named by row id and column id, not by position, so most edits made at the same time need no adjusting.

## Decisions

### 1. Sheets leaves Yjs, in stages

Yjs merges text. It has no single order, so it cannot move the references in a formula when somebody else inserts a row.

IronCalc's own collaboration work ([#1477](https://github.com/ironcalc/IronCalc/pull/1477), [#1478](https://github.com/ironcalc/IronCalc/pull/1478), [#1479](https://github.com/ironcalc/IronCalc/pull/1479), not merged) also avoids general libraries such as Yjs. Its authors say they get slow and large at spreadsheet scale ([#1428](https://github.com/ironcalc/IronCalc/pull/1428), the first version of that work). They are building a CRDT made for spreadsheets, so this supports leaving Yjs, not server order as such.

Rejected: keeping Yjs and patching around it.

Each stage should be useful on its own.

### 2. The server refuses an op only when it would land wrong, and the browser fixes it

The server takes ops in the order they arrive. It sends one back only when a change its author had not seen could make it land in the wrong place. The browser rebases it and sends it again. In the model test no op got stuck: the worst one was sent back 21 times, with 20 people editing and far more layout changes than in real use ([A6](0002-design-server-sync.md#a6-the-design-with-the-review-fixes)).

Rejected:
- **Accepting only ops built on the newest rev.** Layout changes were refused up to 37 times with 20 people editing ([A5](0002-design-server-sync.md#a5-the-first-model-of-the-refusal-rules)).
- **Rebasing on the server.** The same logic would exist in TypeScript and in Python.

We want all the adjusting in one place, the browser.

### 3. When two people edit the same cell at once, the late edit is skipped

Every cell edit carries the value its author saw. If the cell has changed since, the edit is skipped and its author gets a notice. Today a late edit can silently overwrite the newer one: it did in 102 of 200 tries ([A3](0002-design-server-sync.md#a3-two-people-edit-the-same-cell-today)).

The cost is that some edits have to be typed again. In the model, with 20 people on one tiny sheet, that was about 3.5% of typed values.

Rejected: the last edit to arrive wins.

A skipped edit with a notice is better than a newer edit lost in silence.

### 4. A sort carries its row order

The author's browser works out the new row order and sends it. Everybody else applies that order. If each browser sorted for itself, a column of `=RAND()` would end up in a different order for each person.

A sort uses the values its author saw, so it can land out of order when one of them changes at the same moment. No data is lost, and sorting again fixes it.

Rejected: refusing a sort after any other change. That more than doubles the refused sorts with 20 people editing ([A6](0002-design-server-sync.md#a6-the-design-with-the-review-fixes)).

We accept that a sort sometimes has to be repeated.

### 5. The saved sheet is in our own format, and IronCalc's file is only a cache

IronCalc's own bytes open fast, but a new IronCalc version cannot read the bytes of an older one ([A7](0002-design-server-sync.md#a7-ironcalc-on-the-server)). So the sheet itself is saved as a plain snapshot, and the IronCalc bytes are rebuilt from it when needed.

Rejected: saving only the IronCalc bytes.

This also keeps a later change of engine possible.

### 6. The server calculates in short jobs, with the browser's IronCalc build

The server runs the same wasm file in Node. It gave the same result as Chromium in all 583,127 test cells. The Python build is faster but differs in 8,410 of them ([A7](0002-design-server-sync.md#a7-ironcalc-on-the-server)). ADR 0001 planned the native Node build. We expect that build to differ like the Python one, because both are native code, so this ADR uses wasm.

Rejected:
- **A running engine for each open sheet.** Shared Frappe Cloud benches cannot host one.
- **Calculating only on the server.** Every keystroke would wait for a round trip.

A short background job gives the same result as a running service.

### 7. Formulas stay as the text people type

IronCalc and xlsx both use that text. Each stored formula carries a format version.

Rejected for now: storing references as row and column keys, as IronCalc's #1477–#1479 do.

We may move to those keys later, as a migration.

### 8. The engine stays IronCalc

It has dynamic arrays, xlsx support and a licence that fits, and the upstream team is active. Its weak point is that every edit recalculates every formula ([A1](0002-design-server-sync.md#a1-memory-size-and-speed)).

Rejected ([A9](0002-design-server-sync.md#a9-engine-comparison)):
- **HyperFormula:** much faster edits, but no real dynamic arrays and no xlsx, and its vendor asks commercial users to pay.
- **Formualizer:** the fastest, but one maintainer and no production users found.
- **Univer:** xlsx and server calculation are in the paid tier.
- **SpreadJS, Aspose:** closed source, so they cannot ship in an AGPL product.

We may revisit this if another engine matures with incremental recalculation, spills, xlsx and a compatible licence.

### 9. The first release keeps today's scale

- **Size and editors:** 100k cells and 20 editors. The two together are not measured yet. Sheets on server sync are capped at 500k cells.
- **Offline:** up to about a day. Edits wait on the device and are sent on reconnect. An edit to a deleted row is dropped with a notice.
- **Undo:** per person and per tab. Ctrl+Z never undoes a colleague's change.

We will raise the limits towards 2M cells and 100 editors when IronCalc recalculates less per edit and a load test passes.

## Stages

**Stage 0: fix today's Yjs sheets.** Most of this is merged:
- a message when a change is too large for the sheet ([#1438](https://github.com/frappe/suite/pull/1438));
- a faster second open, from a saved IronCalc copy ([#1439](https://github.com/frappe/suite/pull/1439));
- a compressed download ([#1458](https://github.com/frappe/suite/pull/1458));
- a smaller readable HTML copy, uploaded less often ([#1455](https://github.com/frappe/suite/pull/1455)).

*Checkpoint:* a refused change always tells its author, a second open skips the engine rebuild, and the HTML copy is uploaded only when it is newer than the server's.

**Stage 1: values on the server.** A job calculates a sheet from a snapshot, for agents, exports and search. It has its own job slots.

*Checkpoint:* the server's values equal the browser's at the same rev, and match the values Excel saved in real Excel files.

**Stage 2: server sync beside Yjs.** The `sync_mode` flag selects it per sheet, for new and big sheets first. Before the first such sheet:
- the code that picks the right tables has shipped one release earlier, so that a rollback is safe;
- the model test passes with a server that has no engine;
- the database lock test passes on MariaDB with 100 clients;
- everything under "Hard to reverse" is decided.

*Checkpoint:* the two-tab test from "In plain words" gives the right answer, browsers and server end with the same sheet after random edits, and 20 people can edit a 100k-cell sheet on a Frappe Cloud bench.

**Stage 3: move the other sheets.** Yjs leaves Sheets last. Writer stays on Yjs.

*Checkpoint:* moving a sheet over, and back, works on copies of real sheets, with nothing lost.

## Hard to reverse

Decide these before stage 2:

1. **Row ids.** Today's 8 random characters can collide on a big sheet. The server must be able to tell that a new id is new.
2. **The op format.** Every op needs a format version, the rev it was based on (two for a paste), the engine version, the author, the old values, the action it belongs to, and for a sort the row order.
3. **The plain snapshot format,** and how it is split into chunks.
4. **The Drive version format.** Old Yjs versions still need a reader.
5. **Revs continue through the move,** because agents store them.

## Known limits and what is not tested

The main ones. The full lists are in the design doc ([limits](0002-design-server-sync.md#known-limits), [not tested](0002-design-server-sync.md#not-tested)).

- **Every edit recalculates every formula:** 96 ms at 100k cells, 0.87 s at 2M. Each browser also does this for other people's edits, so the real limit is size times editors.
- **Row inserts are slow on big sheets:** 1.5 s at 100k cells and 8.6 s at 2M.
- **Undoing a row delete can fail** with "could not undo", if the row holds formulas and the layout has changed since.
- **Not tested: the server's rule for undoing an insert.** The server must decide from its labels whether the new rows are still empty. In the model the server ran IronCalc, so it could look.
- **Not tested:** many people on one big sheet, and database locks under load.

## What would change this

- IronCalc does badly against real Excel files.
- IronCalc drops the plain row-and-column addressing this design uses.
- Load tests show that HTTP and socket.io cannot keep up. That would change the transport, not the model.

## Feedback

If you see a simpler way, or a case this gets wrong, please comment. Concrete failure cases help most.
