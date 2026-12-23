import type { WorkbookClient } from '../core/client'
import { createChartEngine } from '../engine/charts'
import { createCondFormatEngine } from '../engine/cond-format'
import { createFormatsEngine } from '../engine/formats'
import { createMergeEngine } from '../engine/merge'
import { createSheetValues } from '../engine/sheet-values'
import { readUsedCells } from '../engine/used-cells-read'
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
      const read = await readUsedCells(client, sheet, {
        dayFirst,
        beforeChunk: () => {
          if (isLate()) throw new TooSlow()
        },
      })
      const cols = read.inputs.reduce((most, row) => Math.max(most, row.length), 0)
      slots += read.inputs.length * cols
      if (slots > box) throw new TooLarge()
      return read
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
