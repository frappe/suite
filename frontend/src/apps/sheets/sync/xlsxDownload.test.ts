import { gzipSync } from 'node:zlib'
import { Model } from '@ironcalc/wasm'
import ExcelJS from 'exceljs'
import { JSDOM } from 'jsdom'
import JSZip from 'jszip'
import { describe, expect, it, vi } from 'vitest'
import { ref } from 'vue'

import { useExportImport } from '../components/SheetEditor/useExportImport.js'
import { useWorkbook } from '../components/SheetEditor/useWorkbook.js'
import { inProcessPort } from '../core/in-process'
import { createNamedRanges } from '../engine/named-ranges'
import { openEditor, settle, Sheet } from './editor/test-editors'
import { packedFiles } from './nextCopy'
import type { CellRange, ObjectType, ObjectValue, Step } from './steps'
import { DATA, MAIN, set, TestWorkbook } from './test-workbook'
import { xlsxAnswer, xlsxOf } from './xlsxDownload'

vi.mock('frappe-ui', () => ({
  toast: { info: vi.fn(), error: vi.fn(), loading: vi.fn(), success: vi.fn(), dismiss: vi.fn() },
}))

const B2_TO_B4: CellRange = ['0.2', '0.2', '0.4', '0.2']

const put = (type: ObjectType, value: ObjectValue, sheet = MAIN): Step => ({
  op: 'put',
  sheet,
  type,
  id: `${sheet}/${type}`,
  value,
  before: null,
})

const everything: Step[] = [
  set({ A1: 'Item', B1: 'Price', A2: 'Tea', B2: '12.5', A3: 'Cake', B3: '30', B4: '=SUM(B2:B3)' }),
  set({ A1: 'Month', B1: 'Sales', A2: 'Jan', B2: '10', A3: 'Feb', B3: '20' }, DATA),
  { op: 'format', sheet: MAIN, ranges: [[[[0, 1, 1]], null]], set: { bold: true } },
  {
    op: 'format',
    sheet: MAIN,
    ranges: [[[[0, 2, 3]], [[0, 2, 1]]]],
    set: { numberFormat: 'currency:USD:2', backgroundColor: '#fff2cc' },
  },
  { op: 'size', sheet: MAIN, axis: 'col', ids: [[0, 1, 1]], set: { size: 180 } },
  { op: 'size', sheet: MAIN, axis: 'row', ids: [[0, 1, 1]], set: { size: 40, manual: true } },
  { op: 'size', sheet: MAIN, axis: 'col', ids: [[0, 4, 1]], set: { hidden: true } },
  put('freeze', { rows: 1, cols: 1 }),
  put('tabColor', { color: '#0e7490' }),
  put('gridlines', { hidden: true }),
  { ...put('merge', { range: ['0.6', '0.1', '0.6', '0.2'] }), id: '1.merge' },
  {
    ...put('condFormat', {
      range: B2_TO_B4,
      order: 1,
      condition: { type: 'gt', value: '20' },
      format: { backgroundColor: '#ff0000' },
    }),
    id: '1.condFormat',
  },
  {
    ...put('chart', {
      formula: '=Data!A1:B3',
      chartType: 'bar',
      hasHeader: true,
      encoding: { x: '0.1', y: ['0.2'] },
      position: { x: 300, y: 200, width: 480, height: 320 },
    }),
    id: 'c1',
  },
]

async function readBack(file: Uint8Array) {
  const book = new ExcelJS.Workbook()
  await book.xlsx.load(Buffer.from(file))
  return book
}

describe('an .xlsx made on the server', () => {
  it('holds values, formulas, formats, merges, sizes, freeze, tab colour, gridlines and charts', async () => {
    const file = await xlsxOf(new TestWorkbook().do(...everything))
    const book = await readBack(file)
    const main = book.getWorksheet('Main')!
    expect(book.worksheets.map(({ name }) => name)).toEqual(['Main', 'Data'])
    expect(main.getCell('A2').value).toBe('Tea')
    expect(main.getCell('B2').value).toBe(12.5)
    expect(main.getCell('B4').value).toEqual({ formula: 'SUM(B2:B3)', result: 42.5 })
    expect(main.getCell('A1').font?.bold).toBe(true)
    expect(main.getCell('B2').numFmt).toContain('$')
    expect(main.getCell('B3').fill).toMatchObject({ fgColor: { argb: 'FFFFF2CC' } })
    expect(main.getCell('A6').isMerged && main.getCell('B6').master.address).toBe('A6')
    expect(main.getColumn(1).width).toBeGreaterThan(main.getColumn(2).width ?? 0)
    expect(main.getRow(1).height).toBe(30)
    expect(main.getColumn(4).hidden).toBe(true)
    expect(main.views[0]).toMatchObject({ state: 'frozen', xSplit: 1, ySplit: 1 })
    expect(main.views[0]?.showGridLines).toBe(false)
    expect(main.properties.tabColor).toEqual({ argb: 'FF0E7490' })
    expect(JSON.stringify(main.conditionalFormattings)).toContain('B2:B4')

    const zip = await JSZip.loadAsync(file)
    const chart = await zip.file('xl/charts/chart1.xml')?.async('string')
    expect(chart).toContain("'Data'!$B$2:$B$3")
  })

  it('leaves the global DOMParser as it found it', async () => {
    await xlsxOf(new TestWorkbook().do(...everything))
    expect('DOMParser' in globalThis).toBe(false)
  })

  it('shows a formula as its result after a later change', async () => {
    const workbook = new TestWorkbook().do(set({ A1: '2', A2: '=A1*10' }), set({ A1: '5' }))
    const main = (await readBack(await xlsxOf(workbook))).getWorksheet('Main')!
    expect(main.getCell('A2').value).toEqual({ formula: 'A1*10', result: 50 })
  })
})

async function partsOf(file: ArrayBuffer | Uint8Array) {
  const zip = await JSZip.loadAsync(file)
  const parts: Record<string, string> = {}
  for (const name of Object.keys(zip.files).sort())
    if (name !== 'docProps/core.xml') parts[name] = (await zip.file(name)?.async('string')) ?? ''
  return parts
}

async function browserDownload(steps: Step[]) {
  const sheet = new Sheet()
  const { server } = sheet
  const { lineage, epoch, apply, head } = server
  const session = server.session('agent')
  const change = { v: 1 as const, frame: head, batch: 1, ops: steps }
  server.push({ lineage, epoch, apply, session, changes: [{ seq: 1, tries: 0, change }] })
  const { stores, client } = await openEditor(sheet, 'person', 'mdy')
  await settle()
  const book = useWorkbook({
    currentSheet: ref('Main'),
    namedRanges: () => createNamedRanges(),
    getGrid: () => null,
    sheetNames: () => client.sheets,
    syncNames: () => {},
    onVersion: () => {},
    onUsedExtent: () => {},
    onCrash: () => {},
    numberFormatOf: (id: string, sn: string) => stores.formats.get(id, sn).numberFormat,
  })
  await book.startEngine(await client.snapshot(), inProcessPort())
  const { buildXLSX } = useExportImport({
    cells: {
      readSheet: book.readWholeSheet,
      readUsedSheet: book.readUsedSheet,
      formulas: () => book.readFormulas(),
    },
    sheetNames: () => client.sheets,
    getFormats: () => stores.formats,
    getMerge: () => stores.merge,
    getCondFormat: () => stores.condFormat,
    getCharts: () => stores.charts,
    getHiddenGridlines: () => stores.hiddenGridlines,
    getTabColors: () => stores.tabColors,
    getViews: () => stores.view.snapshot(),
    isDayFirst: () => false,
  })
  Object.assign(globalThis, { DOMParser: new JSDOM().window.DOMParser })
  try {
    return await buildXLSX()
  } finally {
    Reflect.deleteProperty(globalThis, 'DOMParser')
    book.stopEngine()
  }
}

describe("the browser's Download", () => {
  it('makes the same file from the same sheet', async () => {
    const server = await xlsxOf(new TestWorkbook().do(...everything))
    expect(await partsOf(await browserDownload(everything))).toEqual(await partsOf(server))
  })

  it('reads only the used cells of a sheet whose cells are far apart', async () => {
    const styleReads = vi.spyOn(Model.prototype, 'getCellStyle')
    try {
      const book = await readBack(await browserDownload([set(FAR_APART)]))
      const main = book.getWorksheet('Main')!
      expect([main.getCell('A1').value, main.getCell('Z1000').value]).toEqual(['a', 'z'])
      expect(styleReads.mock.calls.length).toBeLessThanOrEqual(10)
    } finally {
      styleReads.mockRestore()
    }
  })
})

const FAR_APART = { A1: 'a', Z1000: 'z' }

describe('the download call in the converter', () => {
  const limits = { cells: 1000, box: 1000, ms: 60_000 }
  const copy = new TestWorkbook().save(1)
  const step = set({ A1: 'a', A2: 'b', A3: '=A1&A2' })
  const parts = [
    ...packedFiles(copy).map((file) => Buffer.from(file, 'base64')),
    gzipSync(JSON.stringify({ v: 1, frame: 1, ops: [step] })),
  ]

  it('builds the file from the saved copy and the changes after it', async () => {
    const answer = await xlsxAnswer({ revs: [2], limits }, parts)
    if (!('xlsx' in answer)) throw new Error('refused')
    const main = (await readBack(Buffer.from(answer.xlsx, 'base64'))).getWorksheet('Main')!
    expect(main.getCell('A3').value).toEqual({ formula: 'A1&A2', result: 'ab' })
  })

  it('refuses a sheet over the cell limit, with no file', async () => {
    const answer = await xlsxAnswer({ revs: [2], limits: { ...limits, cells: 2 } }, parts)
    expect(answer).toEqual({ refused: { reason: 'download_too_large' } })
  })

  it('refuses a few cells spread far apart, with no file', async () => {
    const far = [
      ...packedFiles(copy).map((file) => Buffer.from(file, 'base64')),
      gzipSync(JSON.stringify({ v: 1, frame: 1, ops: [set({ A1: 'a', Z900: 'z' })] })),
    ]
    const answer = await xlsxAnswer({ revs: [2], limits: { ...limits, box: 10_000 } }, far)
    expect(answer).toEqual({ refused: { reason: 'download_too_large' } })
  })

  it('builds a sheet whose few cells are far apart, reading only those cells', async () => {
    const far = [
      ...packedFiles(copy).map((file) => Buffer.from(file, 'base64')),
      gzipSync(JSON.stringify({ v: 1, frame: 1, ops: [set(FAR_APART)] })),
    ]
    const styleReads = vi.spyOn(Model.prototype, 'getCellStyle')
    try {
      const answer = await xlsxAnswer({ revs: [2], limits: { ...limits, box: 100_000 } }, far)
      if (!('xlsx' in answer)) throw new Error(`refused: ${answer.refused.reason}`)
      const main = (await readBack(Buffer.from(answer.xlsx, 'base64'))).getWorksheet('Main')!
      expect([main.getCell('A1').value, main.getCell('Z1000').value]).toEqual(['a', 'z'])
      expect(styleReads.mock.calls.length).toBeLessThanOrEqual(10)
    } finally {
      styleReads.mockRestore()
    }
  })

  it('refuses when it runs past its time, with no file', async () => {
    const answer = await xlsxAnswer({ revs: [2], limits: { ...limits, ms: -1 } }, parts)
    expect(answer).toEqual({ refused: { reason: 'download_too_slow' } })
  })
})
