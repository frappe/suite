import { gunzipSync } from 'node:zlib'

import type { WorkbookClient } from '../core/client'
import { inProcessClient } from '../core/in-process'
import { MAX_VIEWPORT_CELLS } from '../core/limits'
import { createChartEngine } from '../engine/charts'
import { createCondFormatEngine } from '../engine/cond-format'
import { createFormatsEngine } from '../engine/formats'
import { createMergeEngine } from '../engine/merge'
import { createSheetValues } from '../engine/sheet-values'
import { parseSparkline } from '../engine/sparkline'
import { buildXlsx, type XlsxCells, type XlsxSource, type XZip } from '../engine/xlsx-export'
import type { SavedCopy } from './copy'
import { formatsOf } from './editor/formatLayers'
import type { TabShown } from './editor/messages'
import type { TabState } from './editor/objectKind'
import { writeObjects } from './editor/storeObjects'
import { tabShown } from './editor/tabShown'
import { openFast } from './fastFile'
import { openParts, unpacked } from './nextCopy'
import { APPLY_VERSION } from './version'
import { SharedWorkbook } from './workbook'
import { installXmlParser } from './xmlParser'

export const XLSX_LIMITS = { cells: 200_000, box: 1_000_000, ms: 60_000 }

export interface XlsxRequest {
  revs: number[]
  fast?: true
}

export type XlsxReason = 'download_too_large' | 'download_too_slow'

export type XlsxAnswer = { xlsx: string } | { refused: { reason: XlsxReason } }

class TooSlow extends Error {}

class TooLarge extends Error {}

function openedFast({ head }: SavedCopy, fast: Uint8Array | undefined) {
  if (!fast) return null
  try {
    return openFast(head, gunzipSync(fast), APPLY_VERSION)
  } catch {
    return null
  }
}

function cellsToWrite(workbook: SharedWorkbook): number {
  let count = 0
  const add = (cells: Iterable<unknown>) => {
    for (const _cell of cells) count++
  }
  for (const tab of workbook.lists.live()) {
    add(workbook.typedCells(tab.id))
    add(workbook.looks(tab.id)?.cells ?? [])
  }
  return count
}

function held() {
  let value: Record<string, unknown> = {}
  return {
    snapshot: () => structuredClone(value),
    restore: (next: Record<string, unknown>) => (value = next),
  }
}

function tabStates(workbook: SharedWorkbook): (TabState & Omit<TabShown, 'id'>)[] {
  return workbook.lists.live().flatMap((tab) => {
    const shown = tabShown(workbook, tab.id, true)
    return shown ? [{ ...shown, tab }] : []
  })
}

function sheetReads(
  client: WorkbookClient,
  dayFirst: boolean,
  isLate: () => boolean,
  box = Infinity,
): XlsxCells {
  let slots = 0
  return {
    async readSheet(sheet) {
      if (isLate()) throw new TooSlow()
      const { cells: used } = await client.usedCells({ sheet })
      let [maxRow, maxCol] = [-1, -1]
      for (let i = 0; i < used.length; i += 2) {
        maxRow = Math.max(maxRow, (used[i] ?? 0) - 1)
        maxCol = Math.max(maxCol, (used[i + 1] ?? 0) - 1)
      }
      const inputs: string[][] = []
      const displays: string[][] = []
      const numFmts: string[][] = []
      if (maxRow < 0) return { inputs, displays, numFmts }
      slots += (maxRow + 1) * (maxCol + 1)
      if (slots > box) throw new TooLarge()
      const step = Math.max(1, Math.floor(MAX_VIEWPORT_CELLS / (maxCol + 1)))
      for (let r = 0; r <= maxRow; r += step) {
        const res = await client.readViewport({
          sheet,
          r1: r + 1,
          c1: 1,
          r2: Math.min(r + step - 1, maxRow) + 1,
          c2: maxCol + 1,
          includeInputs: true,
          includeStyles: true,
          dayFirst,
        })
        inputs.push(...(res.inputs ?? []))
        displays.push(...res.values)
        numFmts.push(...(res.styles ?? []).map((row) => row.map((s) => s.style.num_fmt)))
      }
      inputs.forEach((row, i) =>
        row.forEach((input, j) => {
          const shown = displays[i]
          if (parseSparkline(input) && shown) shown[j] = ''
        }),
      )
      return { inputs, displays, numFmts }
    },
    formulas: () =>
      Promise.all(
        client.sheets.map(async (sheet) => ({
          sheet,
          cells: (await client.formulaCells({ sheet })).cells,
        })),
      ),
  }
}

async function loadZip(buf: ArrayBuffer | Uint8Array): Promise<XZip | null> {
  try {
    const { default: JSZip } = await import('jszip')
    return await JSZip.loadAsync(buf)
  } catch {
    return null
  }
}

export async function xlsxOf(
  workbook: SharedWorkbook,
  { deadline = Infinity, box = Infinity } = {},
): Promise<Uint8Array> {
  installXmlParser()
  const { lists } = workbook
  const states = tabStates(workbook)
  const formats = createFormatsEngine()
  for (const state of states) formats.load(state.tab.name, formatsOf(state.tab, state))
  const stores = {
    formats,
    merge: createMergeEngine(),
    condFormat: createCondFormatEngine(),
    charts: createChartEngine(),
    hiddenGridlines: createSheetValues<boolean>(),
    tabColors: createSheetValues<string>(),
    view: held(),
  }
  writeObjects(stores, lists, states)
  workbook.evaluate()
  const dayFirst = workbook.dateOrder === 'dmy'
  const client = await inProcessClient(workbook.engineBytes())
  try {
    const source: XlsxSource = {
      ...stores,
      cells: sheetReads(client, dayFirst, () => Date.now() > deadline, box),
      sheetNames: () => lists.live().map(({ name }) => name),
      views: stores.view.snapshot(),
      isDayFirst: dayFirst,
    }
    const { default: ExcelJS } = await import('exceljs')
    const built = await buildXlsx(source, { newBook: () => new ExcelJS.Workbook(), loadZip })
    return new Uint8Array(built)
  } finally {
    client.terminate()
  }
}

export async function xlsxAnswer(
  request: XlsxRequest,
  parts: readonly Uint8Array[],
  limits = XLSX_LIMITS,
): Promise<XlsxAnswer> {
  const deadline = Date.now() + limits.ms
  const fast = request.fast ? parts.at(-1) : undefined
  const { copy, changes, oldCopy } = openParts(
    fast ? parts.slice(0, -1) : parts,
    request.revs.length,
  )
  const workbook = new SharedWorkbook(openedFast(copy, fast) ?? copy, oldCopy)
  try {
    for (const change of changes) workbook.apply(unpacked(change))
    if (cellsToWrite(workbook) > limits.cells) return { refused: { reason: 'download_too_large' } }
    const file = await xlsxOf(workbook, { deadline, box: limits.box })
    if (Date.now() > deadline) return { refused: { reason: 'download_too_slow' } }
    return { xlsx: Buffer.from(file).toString('base64') }
  } catch (error) {
    if (error instanceof TooSlow) return { refused: { reason: 'download_too_slow' } }
    if (error instanceof TooLarge) return { refused: { reason: 'download_too_large' } }
    throw error
  } finally {
    workbook.free()
  }
}
