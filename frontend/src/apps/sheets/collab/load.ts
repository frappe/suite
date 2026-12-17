import type * as Y from 'yjs'

import type { WorkbookClient } from '../core/client'
import type { BatchCommand, NonBatchCommand } from '../core/commands'
import { computePivot, parseRangeRect, pivotExtent, rangeReader } from '../engine/pivot'
import type { GlueStores } from '../sync/editor/glueStores'
import { cellId } from '../utils/cells'
import { addSheet, axis, cellKey, initDoc, parseCellKey, roots } from './schema'
import { docSheets, pivotOutput, readEntries, restoreStores, writeStores } from './stores'

export interface CellInput {
  row: number
  col: number
  input: string
}

let seq = 0
export function glueCommand<Type extends NonBatchCommand['type']>(
  type: Type,
  payload: Extract<NonBatchCommand, { type: NoInfer<Type> }>['payload'],
): NonBatchCommand {
  // SAFETY: Extract ties payload to this Type discriminator; the workbook client also validates the correlated command before it crosses the worker boundary.
  return { id: `glue-${seq++}`, actor: 'glue', ts: Date.now(), type, payload } as NonBatchCommand
}

export function glueBatch(commands: NonBatchCommand[]): BatchCommand {
  return {
    id: `glue-${seq++}`,
    actor: 'glue',
    ts: Date.now(),
    type: 'batch',
    payload: { commands },
  }
}

const READ_CHUNK = 10_000

export async function readSheetInputs(client: WorkbookClient, sheet: string): Promise<CellInput[]> {
  const { cells: flat } = await client.usedCells({ sheet })
  const out: CellInput[] = []
  for (let i = 0; i < flat.length; i += READ_CHUNK * 2) {
    const cells = []
    for (let j = i; j < Math.min(flat.length, i + READ_CHUNK * 2); j += 2)
      cells.push({ row: flat[j]!, col: flat[j + 1]! })
    const res = await client.readCells({ sheet, cells, what: ['input'] })
    for (const c of res.cells) if (c.input) out.push({ row: c.row, col: c.col, input: c.input })
  }
  return out
}

export async function readSheetFormulas(
  client: WorkbookClient,
  sheet: string,
): Promise<CellInput[]> {
  return (await client.formulaCells({ sheet })).cells
}

export function putInput(doc: Y.Doc, sheetId: string, cell: CellInput): void {
  const key = cellKey(
    sheetId,
    axis(doc, sheetId, 'rows').ensure(cell.row - 1),
    axis(doc, sheetId, 'cols').ensure(cell.col - 1),
  )
  const inputs = roots(doc).inputs
  if (inputs.get(key) !== cell.input) inputs.set(key, cell.input)
}

export interface WriteOptions {
  origin?: unknown
}

async function setPivotExtents(
  client: WorkbookClient,
  stores: GlueStores,
  cells: Map<string, CellInput[]>,
): Promise<void> {
  const pivot = stores.pivot
  for (const p of pivot?.list() ?? []) {
    const rect = parseRangeRect(p.sourceRange)
    const source = p.sourceSheet
    if (p._extent || !p.outputSheet || !source || !rect) continue
    let lastRow = -1
    let lastCol = -1
    for (const c of cells.get(source) ?? []) {
      lastRow = Math.max(lastRow, c.row - 1)
      lastCol = Math.max(lastCol, c.col - 1)
    }
    const read = { ...rect, r1: Math.min(rect.r1, lastRow), c1: Math.min(rect.c1, lastCol) }
    if (read.r1 < read.r0 || read.c1 < read.c0) continue
    const values: string[][] = []
    const step = Math.max(1, Math.floor(READ_CHUNK / (read.c1 - read.c0 + 1)))
    for (let r = read.r0; r <= read.r1; r += step) {
      const part = await client.readViewport({
        sheet: source,
        r1: r + 1,
        c1: read.c0 + 1,
        r2: Math.min(r + step - 1, read.r1) + 1,
        c2: read.c1 + 1,
      })
      values.push(...part.values)
    }
    const sourceRange = `${cellId(read.r0, read.c0)}:${cellId(read.r1, read.c1)}`
    const table = computePivot({ ...p, sourceRange }, rangeReader(read, values))
    const extent = pivotExtent(table, p.anchorRow ?? 0, p.anchorCol ?? 0)
    if (extent) pivot?.setExtent(p.id, extent)
  }
}

export async function writeWorkbookToDoc(
  doc: Y.Doc,
  client: WorkbookClient,
  stores: GlueStores,
  { origin }: WriteOptions = {},
): Promise<void> {
  if (docSheets(doc).length) throw new Error('writeWorkbookToDoc needs an empty doc')
  const names = [...client.sheets]
  const cells = await Promise.all(names.map((sheet) => readSheetInputs(client, sheet)))
  await setPivotExtents(client, stores, new Map(names.map((name, i) => [name, cells[i]!])))
  const derived = pivotOutput(stores)
  doc.transact(() => {
    initDoc(doc)
    names.forEach((name, i) => {
      const sheetId = addSheet(doc, name)
      for (const cell of cells[i]!)
        if (!derived?.(name, cell.row - 1, cell.col - 1)) putInput(doc, sheetId, cell)
    })
    writeStores(doc, stores, docSheets(doc))
  }, origin)
}

const LOAD_TMP = '~glue~load'

export async function buildWorkbookFromDoc(
  doc: Y.Doc,
  client: WorkbookClient,
  stores: GlueStores,
): Promise<void> {
  const sheets = docSheets(doc)
  const [first] = client.sheets
  if (!sheets.length || first === undefined) throw new Error('nothing to build')
  const commands: NonBatchCommand[] = [
    glueCommand('renameSheet', { sheet: first, name: LOAD_TMP }),
    ...sheets.map((s) => glueCommand('addSheet', { name: s.name })),
    glueCommand('deleteSheet', { sheet: LOAD_TMP }),
  ]
  const nameOf = new Map(sheets.map((s) => [s.id, s.name]))
  for (const [key, input] of roots(doc).inputs.entries()) {
    const k = parseCellKey(key)
    const sheet = k ? nameOf.get(k.sheetId) : undefined
    if (!k || sheet === undefined || !input) continue
    const row = axis(doc, k.sheetId, 'rows').posOf(k.rowId)
    const col = axis(doc, k.sheetId, 'cols').posOf(k.colId)
    if (row >= 0 && col >= 0)
      commands.push(glueCommand('setInput', { sheet, row: row + 1, col: col + 1, input }))
  }
  client.dispatch(glueBatch(commands))
  restoreStores(stores, readEntries(doc, sheets))
  await client.idle()
}
