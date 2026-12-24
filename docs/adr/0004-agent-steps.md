---
status: accepted
date: 2026-12-17
---

# Agents edit Sheets through steps, not files

Code read at develop `d8bfee8cae`.

Status of the work, December 2026: shipped. The "Context" section below, and each "Today" in it, describe the code at the commit above, before the work. The agent guide and the steps pages in `skills/suite-sheets/` describe what shipped: agent writes and reads in [#1899](https://github.com/frappe/suite/pull/1899), the steps call in [#1943](https://github.com/frappe/suite/pull/1943) and [#1965](https://github.com/frappe/suite/pull/1965), undo in [#1953](https://github.com/frappe/suite/pull/1953), and the .xlsx download in [#1898](https://github.com/frappe/suite/pull/1898) and [#1920](https://github.com/frappe/suite/pull/1920).

Agents prefer a local .xlsx and openpyxl to Sheets, because the Sheets agent API can only type values. We give agents every edit a person can make, as a list of steps that goes into the same change log a browser tab writes. We do not let a file replace a spreadsheet's contents. We add an openpyxl-style Python helper and a layered guide, so that an agent can use what it already knows and learn the rest when it needs it.

## Context

- The agent API has 7 calls, and all of them work with values only: create, read as typed, read as shown, write a block, append rows, add a sheet, and set row heights (`suite/sheets/http/routes.py:194-255`). A read gives text only, so an agent cannot see formats, widths or merges.
- Each agent call goes `suite/sheets/http/routes.py` → `suite/sheets/content/agent.py` → `suite/sheets/sync/agent.py:57 write()`. Node builds the ops in `frontend/src/apps/sheets/sync/agentRequest.ts` (`AgentWrite.steps`), and `push_changes` in `suite/sheets/sync/saves.py` saves them. This is the same log a tab writes, so open tabs get the change live.
- The log already has an op for each edit a person can make (`frontend/src/apps/sheets/sync/steps.ts:57-169`, checked in `suite/sheets/sync/changes.py:222-236`):
  - `format` (font, fill, border, alignment, wrap, number format)
  - `size` (widths, heights, hidden)
  - `insert`, `delete` and `move` (rows and columns)
  - `sort`
  - `tab` (add, delete, rename, duplicate, move)
  - `name`
  - `put` (merge, filter, freeze, conditional format, validation, chart, tab colour and more)

  The agent path builds only `set`, `insert` (to reach a cell), a `format` for hyperlinks, and `size`.
- Import always makes a new spreadsheet (`suite/sheets/drive.py:313`). It does not read conditional formats or charts (`suite/sheets/drive.py:174`). Export runs only in the browser, with ExcelJS and SheetJS (`frontend/src/apps/sheets/components/SheetEditor/useExportImport.js`). It does not write validation, filters, comments, protection or pivots.
- Google Sheets and Excel's web API both edit a live sheet with typed operations. Google's `batchUpdate` applies a list of requests all-or-nothing, and an xlsx uploaded over an existing Google Sheet replaces all its contents. openpyxl never evaluates formulas and "will neither actually filter nor sort". Gemini in Sheets and Excel's Agent Mode do not ask before each delete. They offer undo and version history instead. Sources: Google Sheets API `spreadsheets/request` and `batchUpdate` reference, Drive `manage-uploads`, openpyxl `simple_formulae` and `filters`, Microsoft Graph `excel` and `rangeformat`, Google support 14218565, Microsoft "Agent Mode in Excel".

## Decisions

**1. Agents edit through steps. A file never replaces a spreadsheet's contents.**
A file written back over a sheet is a copy from before. It deletes what other people typed after the agent read the sheet. It also deletes everything the round trip cannot carry: conditional formats, charts, validation, filters, comments, protection and pivots. Every tab reloads, and the whole write is one undo step. A step changes only the cells it names.
Rejected: xlsx write-back with a `load` change. Rejected for now: a write-back that compares the file with the copy it was made from and saves only the differences as steps. The helper in decision 5 gives the same openpyxl feel without the risk that the comparison deletes things.

**2. One call takes a list of steps, and saves all of them or none of them.**
`POST /api/suite/sheets/spreadsheets/<node>/steps`. Each step uses A1 addresses, and Node turns the steps into ops. Google's `batchUpdate` works the same way, and agents know that pattern. The op types stay as they are, and no migration is needed.

A change in the log is not all-or-nothing by itself. When a step is skipped, for example a cell whose before text no longer matches, every later step that is not a layout step is stopped (`frontend/src/apps/sheets/sync/workbook.ts:295-303`). The server never compares text. So:
- Node checks the before text itself, and refuses the whole call if a step would be skipped.
- One new server rule covers agent changes (the `batch` mark): a change is refused if a change it did not see wrote into cells it names, using the `writes` labels as rule d does. `write()` in `suite/sheets/sync/agent.py` already retries on refusals.

Steps apply only to spreadsheets on the new sync. On a Yjs sheet the new steps get a fixed refusal, and the old calls keep working (`suite/sheets/content/agent.py:288-292`). Steps are checked under `frontend/src/apps/sheets/sync/`, not in `frontend/src/apps/sheets/collab/agent.ts`, which goes away when Yjs is removed.
Rejected: one endpoint for each operation. That gives more calls to document and rate-limit, and two calls cannot save together.

**3. Every kind of step ships now:**
- see how cells look
- change how they look
- insert, delete, move and size rows and columns
- merge and unmerge
- freeze
- rename, delete, move and duplicate tabs
- sort and filter
- conditional formats, dropdowns (validation) and charts
- undo a change the agent made, named by the `rev` its write answered. The undo is refused if someone changed those cells, their looks, or the sizes of the rows and columns it set since, as a tab's undo is for cells. The refusal names the cell, or the row or column for a size. An undo of an undo redoes the change.

A helper that can format must also be able to read formats, or it overwrites what is already there.

Notes for the build:
- Node builds each object (chart, conditional format, validation, merge) as the editor's store shape, and turns it into a `put` with the existing `ObjectKind` code. It does not build `put` values by hand.
- A chart's position is a pixel box (`frontend/src/apps/sheets/sync/editor/sourceKinds.ts:15-51`), so the step takes an anchor cell and a size, and Node converts.
- Sort needs a full evaluate (`frontend/src/apps/sheets/sync/session/compose.ts:344-345`), so it has the values read's limits. It reuses `sortedSteps`, which already refuses a sort across merged cells.
- Undo reuses the tab's undo code (`frontend/src/apps/sheets/sync/session/forms.ts`, `unsortedSteps` in `frontend/src/apps/sheets/sync/session/compose.ts`). Node opens the sheet just before the change, applies the change, and then follows every later change. That is its own task.
We may add pivots, slicers, comments and protected ranges later in the same way, as `put` steps.

**4. Agent writes follow the rules a tab follows.**
- A read answers the `rev` it was taken at. A write sends that rev back as `base_rev`.
- Node works out the A1 addresses as they were at `base_rev`, and then moves them forward to the current sheet. A tab does the same with its unsent edits, using the browser's own `composeSteps` (`frontend/src/apps/sheets/sync/session/compose.ts`, which has no DOM). Example: the agent read "Rent" in row 5, and a person then inserted a row at the top. The write lands in row 6, where "Rent" now is.
  - The write is refused only if a row, column or tab it names was deleted, or if `base_rev` is older than the oldest kept saved copy.
  - Refusing on any layout change would starve agents. A layout change is any insert, delete, sort, name edit or tab rename in any tab (`suite/sheets/sync/lists.py:101-109`), and an agent takes 30 s or more between its read and its write.
  - Today the server works out A1 when the write arrives (`frame` is the server's own head, `suite/sheets/sync/agent.py:71`), so the write lands one row off with no warning.
- Node needs the row and column lists at `base_rev`. Python can already rebuild them (`copied_tabs` in `suite/sheets/sync/copies.py` + `replayed` in `suite/sheets/sync/lists.py`, `suite/sheets/sync/upkeep.py:29-31`). The change's `frame` is the head that Node computed at, not `base_rev`. Otherwise `MISSED_MAX` (`suite/sheets/sync/saves.py:37`) refuses every write on a busy sheet.
- A cell write carries the text that was in the cell at `base_rev` as its before text. If someone changed the cell since, the call is refused (decision 2), and the answer names the cell. Today `before` is always `null` (`frontend/src/apps/sheets/sync/agentRequest.ts:266`), so an agent silently overwrites what a person typed a second earlier.
- The server enforces no protection rule: protection is checked in the browser's UI (`frontend/src/apps/sheets/components/SheetEditor/useProtection.js`). Node checks protected ranges for each kind of step, and the guide has a table of which steps a protected range refuses.

**5. The skill includes a Python helper that looks like openpyxl.**
For example: `ws["A1"].font = Font(bold=True)`, `ws.merge_cells("A1:C1")`, `ws.append([...])`, then `ws.save()`. `save()` sends everything as one steps call. Agents already know openpyxl from their training data, so this is the most direct answer to "provide the operations in a similar API". The helper lives in `skills/suite-sheets/` and only calls the public API.

**6. Agents can download a spreadsheet as .xlsx. The file never comes back over the sheet.**
The export moves to the server: Node builds it from the saved copy and the changes after it. Agents can then read, send or keep a file. Export needs shown values, so it needs a full evaluate, and it has a cell limit like the values read. Over MCP, which cannot carry a file, the call saves the .xlsx in Drive and answers its node. The export code must not use the Yjs stores (`frontend/src/apps/sheets/collab/stores.ts`), because they go away when Yjs is removed. An agent that edits a file can still import it, which makes a new spreadsheet. The browser's Download button may later use the same code.

**7. Ctrl+Z undoes only the user's own edits.**
An agent's change is reversed with its undo step (decision 3), or from version history, which already marks agent changes. If Ctrl+Z also undid agent changes, a user could not tell an agent's edits from a teammate's.
Rejected: tab undo of agent changes.

**8. The agent does not ask before a delete.**
Only sharing asks first, as today. Gemini and Excel's Agent Mode also do not ask. The agent's own app decides when to check with its user. The agent's undo step and version history are the safety nets.
Rejected: a confirmation before deleting tabs, rows or columns. Asking every time is bad for users who work with an agent all day.

**9. The guide teaches in layers.**
- **Layer 1, in `skills/suite-sheets/SKILL.md`:** what a spreadsheet holds. It has tabs. A tab has cells and objects. A cell has its typed text, its shown value and its look. Objects are merges, filters, conditional formats, validation and charts.
- **Layer 2:** one short page for each kind of step, with every field and one example. The agent opens a page only when it needs that step.
- **Layer 3:** the site describes itself. A `describe` call gives a spreadsheet's tabs, used ranges, merges, protected ranges and objects. The site serves the guide with an API version, so a skill that was installed earlier can tell when it is out of date.

**10. Smaller rules for the agent path:**
- Today's two locks do different jobs, and both are site-wide, so a 10-second values read on one sheet makes agents on other sheets get `WriteBusy`.
  - `TURN_LOCK` (`suite/sheets/content/agent.py:34,146-155`) keeps writes in order: an append reads the last row and then pushes. It becomes one lock per spreadsheet.
  - `sheets_sync_agent` (`suite/sheets/sync/agent.py:14,48`) wraps only the Node run, so it guards memory. Each Node call can use about 2 GB: a 1 GB heap (`suite/sheets/sync/node.py:14`) plus up to 1 GiB of wasm. It becomes a count per server in Redis, shared with the sync jobs' `places`, so agents and background copies together stay within the server's memory.
- Reads can ask for one range.
- A retried append or create can send a key, so that it does not save twice. For writes, the key becomes the session id with `seq` 1, so the server answers a repeat with the first answer (`suite/sheets/sync/saves.py:136-143,216-222`). That also stops one new session row being made for every write. Today these rows are never deleted.
- Refusals carry fixed codes inside the message text too, because MCP and frappectl pass on only the message (`skills/suite-sheets/SKILL.md:15,77`).
- Each new call has a rate limit, a limit on steps and cells per call, an entry in `ROUTES` (`suite/sheets/http/routes.py:284+`), and its MCP method name in the skill.
- An evaluation checks the result: real agents do scripted tasks while a script types into the same sheet like a person.

## Out of scope

- Writing a file back over an existing spreadsheet.
- Ctrl+Z of other people's changes.
- The ask bar in the editor and Suite or Frappe AI. These may reuse the steps call later, under a design of their own.
- API keys limited to read-only access or to one spreadsheet. These are Frappe-wide, not part of Sheets.
