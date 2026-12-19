import type { WorkbookClient } from '../core/client'
import { MAX_VIEWPORT_CELLS } from '../core/limits'
import { createChartEngine } from '../engine/charts'
import { createCondFormatEngine } from '../engine/cond-format'
import { createFormatsEngine } from '../engine/formats'
import { createMergeEngine } from '../engine/merge'
import { createSheetValues } from '../engine/sheet-values'
import { parseSparkline } from '../engine/sparkline'
import { buildXlsx, type XlsxCells, type XlsxSource, type XZip } from '../engine/xlsx-export'
import { askedSheet, withEngine, type Asked } from './asked'
import { formatsOf } from './editor/formatLayers'
import { heldStore } from './editor/glueStores'
import type { TabShown } from './editor/messages'
import type { TabState } from './editor/objectKind'
import { writeObjects } from './editor/storeObjects'
import { tabShown } from './editor/tabShown'
import type { SharedWorkbook } from './workbook'
import { withXmlParser } from './xmlParser'

export interface XlsxLimits {
  cells: number
  box: number
  ms: number
}

export interface XlsxRequest extends Asked {
  limits: XlsxLimits
}

export type XlsxReason = 'download_too_large' | 'download_too_slow'

export type XlsxAnswer = { xlsx: string } | { refused: { reason: XlsxReason } }

class TooSlow extends Error {}

class TooLarge extends Error {}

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
    view: heldStore<Record<string, unknown>>({}),
  }
  writeObjects(stores, lists, states)
  const dayFirst = workbook.dateOrder === 'dmy'
  return withEngine(workbook, async (client) => {
    const source: XlsxSource = {
      ...stores,
      cells: sheetReads(client, dayFirst, () => Date.now() > deadline, box),
      sheetNames: () => lists.live().map(({ name }) => name),
      views: stores.view.snapshot(),
      isDayFirst: dayFirst,
    }
    const { default: ExcelJS } = await import('exceljs')
    const built = await withXmlParser(() =>
      buildXlsx(source, { newBook: () => new ExcelJS.Workbook(), loadZip }),
    )
    return new Uint8Array(built)
  })
}

export async function xlsxAnswer(
  request: XlsxRequest,
  parts: readonly Uint8Array[],
): Promise<XlsxAnswer> {
  const { limits } = request
  const deadline = Date.now() + limits.ms
  const { changes, open } = askedSheet(request, parts)
  const workbook = open()
  try {
    for (const change of changes) workbook.apply(change)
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
