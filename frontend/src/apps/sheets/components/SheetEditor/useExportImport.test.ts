import { fromPartial } from '@total-typescript/shoehorn'
import ExcelJS from 'exceljs'
import { toast } from 'frappe-ui'
import JSZip from 'jszip'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { createChartEngine } from '../../engine/charts.js'
import { createCondFormatEngine } from '../../engine/cond-format.js'
import { createFormatsEngine } from '../../engine/formats.js'
import { createMergeEngine } from '../../engine/merge.js'
import { createSheetValues } from '../../engine/sheet-values'
import { createValidationEngine } from '../../engine/validation.js'
import layoutFixture from '../../engine/xlsx-layout.fixture.json'
import styleFixture from '../../engine/xlsx-style.fixture.json'
import { useExportImport } from './useExportImport.js'

vi.mock('frappe-ui', () => ({
  toast: {
    info: vi.fn(),
    error: vi.fn(),
    loading: vi.fn(() => 'busy'),
    success: vi.fn(),
    dismiss: vi.fn(),
  },
}))

type Sheet = { inputs: string[][]; displays: string[][]; numFmts: string[][] }
type XCell = { t: string; v: unknown; z?: string; f?: string }

async function written(build: () => Promise<ArrayBuffer>, sheet = 'Sheet1') {
  const { read } = await import('xlsx')
  const wb = read(await build(), { type: 'array', cellFormula: true, cellNF: true })
  return fromPartial<Record<string, XCell>>(wb.Sheets[sheet])
}

function file(buf: ArrayBuffer | Uint8Array, name = 'book.xlsx') {
  return { target: { files: [{ name, arrayBuffer: async () => buf }], value: '' } }
}

describe('exportXLSX', () => {
  it('carries the format IronCalc gave a typed value, and formula results as numbers', async () => {
    const sheet = {
      inputs: [['1.5', '0.15', '1000', '=A1*2', 'x', '2025-12-09', '=DATE(2025,12,9)']],
      displays: [['$1.50', '15%', '1,000', '$3.00', 'x', '2025-12-09', '12/9/2025']],
      numFmts: [['$#,##0.00', '#,##0%', '#,##0', '$#,##0.00', 'general', 'yyyy-mm-dd', 'm/d/yyyy']],
    }
    const readSheet = vi.fn(async (_sn: string, opts?: { numFmts?: boolean }) =>
      opts?.numFmts ? sheet : { inputs: sheet.inputs, displays: sheet.displays },
    )
    const { buildXLSX } = useExportImport({
      cells: { readSheet },
      sheetNames: () => ['Sheet1'],
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 't',
      getFormats: () => ({ get: () => ({}) }),
      getMerge: () => null,
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
    })
    const ws = await written(buildXLSX)
    expect(ws.A1).toMatchObject({ t: 'n', v: 1.5, z: '"$"#,##0.00' })
    expect(ws.B1).toMatchObject({ t: 'n', v: 0.15, z: '0%' })
    expect(ws.C1).toMatchObject({ t: 'n', v: 1000, z: '#,##0' })
    expect(ws.D1).toMatchObject({ f: 'A1*2', t: 'n', v: 3, z: '"$"#,##0.00' })
    expect(ws.E1).toMatchObject({ t: 's', v: 'x' })
    expect(ws.E1?.z).toBe('General')
    expect(ws.F1).toMatchObject({ t: 'n', v: 46000, z: 'yyyy-mm-dd' })
    expect(ws.F1?.f).toBeUndefined()
    expect(ws.G1).toMatchObject({ f: 'DATE(2025,12,9)', t: 'n', v: 46000, z: 'm/d/yyyy' })
  })
})

describe('xlsx dates in a timezone ahead of UTC', () => {
  const tz = process.env.TZ
  beforeAll(() => {
    process.env.TZ = 'Asia/Kolkata'
  })
  afterAll(() => {
    process.env.TZ = tz
  })

  function editor(sheet: Sheet, tabs = ['Sheet1']) {
    const writes: Record<string, Record<string, string>> = {}
    const fmts: Record<string, string> = {}
    const opts = {
      cells: {
        readSheet: async () => sheet,
        write: (sn: string, map: Record<string, string>) =>
          (writes[sn] = { ...writes[sn], ...map }),
        addSheet: vi.fn(),
        idle: async () => {},
      },
      sheetNames: () => tabs,
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 't',
      getFormats: () => ({
        get: (id: string) => (id === 'A1' || id === 'B1' ? { numberFormat: 'date:long' } : {}),
        set: (id: string, f: { numberFormat: string }) => (fmts[id] = f.numberFormat),
        setCol: vi.fn(),
      }),
      getMerge: () => null,
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
    }
    return { ...useExportImport(opts), writes, fmts }
  }

  it('exports a date as its whole day serial, with no time', async () => {
    const { buildXLSX } = editor({
      inputs: [['2026-01-15', '=DATE(2026,4,1)']],
      displays: [['2026-01-15', '4/1/2026']],
      numFmts: [['yyyy-mm-dd', 'm/d/yyyy']],
    })
    const ws = await written(buildXLSX)
    expect(ws.A1).toMatchObject({ t: 'n', v: 46037, z: 'd mmm yyyy' })
    expect(ws.B1).toMatchObject({ f: 'DATE(2026,4,1)', t: 'n', v: 46113, z: 'd mmm yyyy' })
  })

  it('imports a date serial as that date, not text from the day before', async () => {
    const { utils, write } = await import('xlsx')
    const wb = utils.book_new()
    const ws = {
      '!ref': 'A1:C1',
      A1: { t: 'n', v: 46037, z: 'd mmm yyyy' },
      B1: { t: 'n', v: 46037, z: 'm/d/yyyy' },
      C1: { t: 'n', v: 46037.75, z: 'yyyy-mm-dd hh:mm' },
    }
    utils.book_append_sheet(wb, ws, 'Sales')
    const buf = write(wb, { type: 'array', bookType: 'xlsx' })
    const ed = editor({ inputs: [], displays: [], numFmts: [] })
    await ed.importXLSX(file(buf))
    expect(ed.writes.Sales).toEqual({ A1: '2026-01-15', B1: '2026-01-15', C1: '46037.75' })
    expect(ed.fmts).toEqual({ A1: 'date:long', B1: 'date:mdy', C1: 'datetime:ymd_hm' })
  })

  it('round-trips a date and a formula giving a date', async () => {
    const out = editor({
      inputs: [['2026-01-15', '=A1+1']],
      displays: [['2026-01-15', '2026-01-16']],
      numFmts: [['yyyy-mm-dd', 'yyyy-mm-dd']],
    })
    const back = editor({ inputs: [], displays: [], numFmts: [] }, [])
    await back.importXLSX(file(await out.buildXLSX()))
    expect(back.writes.Sheet1).toEqual({ A1: '2026-01-15', B1: '=A1+1' })
  })
})

describe('importing a file', () => {
  it('writes every cell while saves are held, and saves it all after', async () => {
    const { utils, write } = await import('xlsx')
    const wb = utils.book_new()
    utils.book_append_sheet(wb, { '!ref': 'A1', A1: { t: 'n', v: 1 } }, 'One')
    utils.book_append_sheet(wb, { '!ref': 'A1', A1: { t: 'n', v: 2 } }, 'Two')
    const buf = write(wb, { type: 'array', bookType: 'xlsx' })
    const steps: string[] = []
    let isHeld = false
    const { importXLSX } = useExportImport({
      cells: {
        write: (sn: string) => steps.push(`${isHeld ? 'held' : 'loose'} write ${sn}`),
        addSheet: vi.fn(),
        idle: async () => {},
      },
      sheetNames: () => ['Sheet1'],
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 't',
      getFormats: () => null,
      getMerge: () => null,
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
      holdSaves: async (run: () => Promise<unknown>) => {
        isHeld = true
        try {
          return await run()
        } finally {
          isHeld = false
        }
      },
      flush: async () => void steps.push(`${isHeld ? 'held' : 'loose'} flush`),
    })
    await importXLSX(file(buf))
    expect(steps).toEqual(['held write One', 'held write Two', 'loose flush'])
  })
})

describe('importXLSX into a workbook with the same sheet names', () => {
  it('points imported formulas at the imported sheets', async () => {
    const { utils, write } = await import('xlsx')
    const wb = utils.book_new()
    utils.book_append_sheet(
      wb,
      {
        '!ref': 'A1:B2',
        A1: { t: 'n', v: 1, f: 'VLOOKUP(A2,Rates!A:B,2,FALSE)' },
        B1: { t: 'n', v: 2, f: "'Rates (2)'!A1+Summary!B2" },
        B2: { t: 's', v: 'x', f: '"Rates!"&Rates!A1' },
      },
      'Sales',
    )
    utils.book_append_sheet(wb, { '!ref': 'A1', A1: { t: 'n', v: 3 } }, 'Rates')
    utils.book_append_sheet(wb, { '!ref': 'A1', A1: { t: 'n', v: 4, f: 'sales!A1' } }, 'Rates (2)')
    const buf = write(wb, { type: 'array', bookType: 'xlsx' })
    const writes: Record<string, Record<string, string>> = {}
    const { importXLSX } = useExportImport({
      cells: {
        write: (sn: string, map: Record<string, string>) =>
          (writes[sn] = { ...writes[sn], ...map }),
        addSheet: vi.fn(),
        idle: async () => {},
      },
      sheetNames: () => ['Sales', 'Rates', 'Summary'],
      currentSheet: { value: 'Sales' },
      getCurrentTitle: () => 't',
      getFormats: () => null,
      getMerge: () => null,
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
    })
    await importXLSX(file(buf))
    expect(Object.keys(writes)).toEqual(['Sales (2)', 'Rates (2)', 'Rates (2) (2)'])
    expect(writes['Sales (2)']).toEqual({
      A1: "=VLOOKUP(A2,'Rates (2)'!A:B,2,FALSE)",
      B1: "='Rates (2) (2)'!A1+Summary!B2",
      B2: `="Rates!"&'Rates (2)'!A1`,
    })
    expect(writes['Rates (2) (2)']).toEqual({ A1: "='Sales (2)'!A1" })
  })
})

describe('xlsx round trip of styling, sizes, freeze, merges and conditional formats', () => {
  function editor(sheets: Record<string, Sheet>, views: Record<string, unknown> = {}) {
    const writes: Record<string, Record<string, string>> = {}
    const formats = createFormatsEngine()
    const merge = createMergeEngine()
    const condFormat = createCondFormatEngine()
    const hiddenGridlines = createSheetValues<boolean>()
    const tabColors = createSheetValues<string>()
    const state = { views }
    const opts = {
      cells: {
        readSheet: async (sn: string) => sheets[sn] ?? { inputs: [], displays: [], numFmts: [] },
        write: (sn: string, map: Record<string, string>) =>
          (writes[sn] = { ...writes[sn], ...map }),
        addSheet: vi.fn(),
        idle: async () => {},
      },
      sheetNames: () => Object.keys(sheets),
      currentSheet: { value: Object.keys(sheets)[0] ?? 'Sheet1' },
      getCurrentTitle: () => 't',
      getFormats: () => formats,
      getMerge: () => merge,
      getCondFormat: () => condFormat,
      getHiddenGridlines: () => hiddenGridlines,
      getTabColors: () => tabColors,
      getViews: () => state.views,
      setViews: (v: Record<string, unknown>) => (state.views = v),
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
    }
    return {
      ...useExportImport(opts),
      writes,
      formats,
      merge,
      condFormat,
      hiddenGridlines,
      tabColors,
      state,
    }
  }

  const sales: Sheet = {
    inputs: [
      ['Region', 'Revenue', 'Title', ''],
      ['North', '30000', '', ''],
      ['Total', '=SUM(B2:B2)', '', ''],
    ],
    displays: [
      ['Region', 'Revenue', 'Title', ''],
      ['North', '30000', '', ''],
      ['Total', '30000', '', ''],
    ],
    numFmts: [[], [], []],
  }
  const header = { bold: true, backgroundColor: '#cfe2f3' }
  const total = { bold: true, italic: true, color: '#ff0000' }
  const title = {
    fontSize: 21.33,
    underline: true,
    strikethrough: true,
    align: 'center',
    valign: 'top',
    textWrap: 'wrap',
    borderBottom: { style: 'medium', color: '#000000' },
  }

  async function roundTrip() {
    const out = editor(
      { Sales: sales },
      {
        Sales: {
          colW: { 0: 200, 2: 64 },
          rowH: { 0: 40 },
          freezeRows: 1,
          freezeCols: 1,
          hiddenRows: [5],
          hiddenCols: [6],
        },
      },
    )
    out.formats.set('A1', header, 'Sales')
    out.formats.set('B1', header, 'Sales')
    out.formats.set('A3', total, 'Sales')
    out.formats.set('B3', { ...total, numberFormat: 'currency:INR:2' }, 'Sales')
    out.formats.set('C1', title, 'Sales')
    out.formats.set('E7', { backgroundColor: '#ffff00' }, 'Sales')
    out.formats.setCol(3, { italic: true }, 'Sales')
    out.merge.merge(0, 2, 0, 3, 'Sales')
    out.condFormat.addRule(
      {
        range: { r0: 1, c0: 1, r1: 2, c1: 1 },
        condition: { type: 'gt', value: '30000' },
        format: { backgroundColor: '#b7e1cd' },
      },
      'Sales',
    )
    out.condFormat.addRule(
      { range: { r0: 1, c0: 1, r1: 2, c1: 1 }, kind: 'data-bar', bar: { color: '#638ec6' } },
      'Sales',
    )
    const buf = await out.buildXLSX()
    const back = editor({})
    await back.importXLSX(file(buf))
    return { buf, back }
  }

  it('keeps tab colours', async () => {
    const out = editor({ Plain: sales, Red: sales })
    out.tabColors.set('Red', '#ef4444')
    const back = editor({})
    await back.importXLSX(file(await out.buildXLSX()))
    expect(back.tabColors.snapshot()).toEqual({ Red: '#ef4444' })
  })

  it('keeps hidden gridlines, with or without frozen panes', async () => {
    const tabs = ['Plain', 'Frozen', 'Shown']
    const out = editor(Object.fromEntries(tabs.map((sn) => [sn, sales])), {
      Frozen: { freezeRows: 1 },
    })
    out.hiddenGridlines.set('Plain', true)
    out.hiddenGridlines.set('Frozen', true)
    const back = editor({})
    await back.importXLSX(file(await out.buildXLSX()))
    expect(back.hiddenGridlines.snapshot()).toEqual({ Plain: true, Frozen: true })
    expect(back.state.views.Frozen).toMatchObject({ freezeRows: 1 })
  })

  it('keeps bold, italic, colour, fill, font size, alignment, wrap and borders', async () => {
    const { back } = await roundTrip()
    const f = (id: string) => back.formats.get(id, 'Sales')
    const middle = (fmt: Record<string, unknown>) => ({ valign: 'middle', ...fmt })
    expect(f('A1')).toEqual(middle(header))
    expect(f('B1')).toEqual(middle(header))
    expect(f('A3')).toEqual(middle(total))
    expect(f('B3')).toEqual(middle({ ...total, numberFormat: 'currency:INR:2' }))
    expect(f('C1')).toEqual(title)
    expect(f('E7')).toEqual(middle({ backgroundColor: '#ffff00' }))
    expect(f('A2')).toEqual(middle({}))
    expect(f('D40')).toEqual(middle({ italic: true }))
    expect(back.writes.Sales).toMatchObject({ A1: 'Region', B2: '30000', B3: '=SUM(B2:B2)' })
  })

  it('exports each cell at the height the grid draws it, as Excel puts a cell with none at the bottom', async () => {
    const out = editor({ Sales: sales })
    out.formats.set('A1', { valign: 'bottom' }, 'Sales')
    out.formats.set('B1', { valign: 'top' }, 'Sales')
    out.formats.setCol(3, { italic: true }, 'Sales')
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(await out.buildXLSX())
    const ws = wb.getWorksheet('Sales')!
    const vertical = (ref: string) => ws.getCell(ref).alignment?.vertical
    expect([
      vertical('A1'),
      vertical('B1'),
      vertical('C1'),
      vertical('A2'),
      vertical('B3'),
    ]).toEqual(['bottom', 'top', 'middle', 'middle', 'middle'])
    expect(ws.getColumn(4).alignment?.vertical).toBe('middle')
  })

  it('keeps column widths, row heights, hidden rows and columns and the freeze', async () => {
    const { back } = await roundTrip()
    expect(back.state.views.Sales).toEqual({
      colW: { 0: 200, 2: 64 },
      rowH: { 0: 40 },
      freezeRows: 1,
      freezeCols: 1,
      hiddenRows: [5],
      hiddenCols: [6],
      manualRows: [0],
    })
  })

  it('keeps merges and conditional formats', async () => {
    const { back } = await roundTrip()
    expect(back.writes.Sales?.D1).toBeUndefined()
    expect(back.merge.snapshot().Sales?.masterMap).toEqual({
      C1: { r: 0, c: 2, rowSpan: 1, colSpan: 2 },
    })
    expect(back.condFormat.getRules('Sales').map(({ id: _, ...r }) => r)).toEqual([
      {
        range: { r0: 1, c0: 1, r1: 2, c1: 1 },
        condition: { type: 'gt', value: '30000' },
        format: { backgroundColor: '#b7e1cd' },
      },
      { range: { r0: 1, c0: 1, r1: 2, c1: 1 }, kind: 'data-bar', bar: { color: '#638ec6' } },
    ])
  })

  it('gives unsized columns a width that fits a currency, not 8.43', async () => {
    const { buf } = await roundTrip()
    const wb = new ExcelJS.Workbook()
    await wb.xlsx.load(buf)
    const ws = wb.getWorksheet('Sales')!
    expect(ws.properties.defaultColWidth).toBe(13.57)
    expect(ws.getColumn(1).width).toBe(27.86)
  })

  it("imports Google's export: Arial 10 everywhere reads as no font", async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Sales', { views: [{ state: 'frozen', xSplit: 0, ySplit: 1 }] })
    const arial = { name: 'Arial', color: { theme: 1 } }
    ws.getCell('A1').value = 'Region'
    ws.getCell('A1').font = { ...arial, bold: true }
    ws.getCell('A1').fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFCFE2F3' },
      bgColor: { argb: 'FFCFE2F3' },
    }
    ws.getCell('A2').value = 'North'
    ws.getCell('A2').font = arial
    ws.getCell('A3').value = 'South'
    ws.getCell('A3').font = arial
    ws.getCell('A4').value = 'Title'
    ws.getCell('A4').font = { ...arial, size: 16 }
    ws.getColumn(1).width = 21.88
    const back = editor({})
    await back.importXLSX(file(await wb.xlsx.writeBuffer()))
    expect(back.formats.get('A1', 'Sales')).toEqual({
      bold: true,
      backgroundColor: '#cfe2f3',
      valign: 'bottom',
    })
    expect(back.formats.get('A2', 'Sales')).toEqual({ valign: 'bottom' })
    expect(back.formats.get('A4', 'Sales')).toEqual({ fontSize: 21.33, valign: 'bottom' })
    expect(back.state.views.Sales).toMatchObject({ colW: { 0: 158 }, freezeRows: 1, freezeCols: 0 })
  })

  for (const [ext, bookType] of [
    ['xls', 'biff8'],
    ['ods', 'ods'],
  ] as const) {
    it(`imports a .${ext} file`, async () => {
      const { utils, write } = await import('xlsx')
      const wb = utils.book_new()
      const ws = {
        '!ref': 'A1:B2',
        A1: { t: 's', v: 'Region' },
        B1: { t: 'n', v: 0.25, z: '0.00%' },
        A2: { t: 's', v: 'North' },
        B2: { t: 'n', v: 46037, z: 'd mmm yyyy' },
      }
      utils.book_append_sheet(wb, ws, 'Sales')
      const buf = write(wb, { type: 'array', bookType })
      const back = editor({})
      await back.importXLSX(file(buf, `report.${ext}`))
      expect(back.writes.Sales).toMatchObject({ A1: 'Region', B1: '0.25', A2: 'North' })
      if (ext === 'xls') {
        expect(back.writes.Sales?.B2).toBe('2026-01-15')
        expect(back.formats.get('B1', 'Sales')).toEqual({
          numberFormat: 'percentage',
          valign: 'bottom',
        })
        expect(back.formats.get('B2', 'Sales')).toEqual({
          numberFormat: 'date:long',
          valign: 'bottom',
        })
      }
    })
  }

  it('imports the formulas of a LibreOffice .ods that point at other tabs', async () => {
    const number = (v: number) =>
      `<table:table-cell office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`
    const formula = (f: string, v: number) =>
      `<table:table-cell table:formula="${f}" office:value-type="float" office:value="${v}"><text:p>${v}</text:p></table:table-cell>`
    const row = (...cells: string[]) => `<table:table-row>${cells.join('')}</table:table-row>`
    const zip = new JSZip()
    zip.file('mimetype', 'application/vnd.oasis.opendocument.spreadsheet', { compression: 'STORE' })
    zip.file(
      'META-INF/manifest.xml',
      `<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>`,
    )
    zip.file(
      'content.xml',
      `<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.2"><office:body><office:spreadsheet>` +
        `<table:table table:name="Calculation">${row(
          formula('of:=[$Data.A1]', 10),
          formula('of:=([.A1]-[.$C$1])/[$&apos;90&apos;&apos;s Data&apos;.$A$1]', 4),
          number(2),
          formula('of:=[$&apos;P&amp;L&apos;.A1]*2', 6),
        )}${row(formula('of:=SUM([$Data.A1:.A2];1)', 31))}</table:table>` +
        `<table:table table:name="Data">${row(number(10))}${row(number(20))}</table:table>` +
        `<table:table table:name="90&apos;s Data">${row(number(2))}</table:table>` +
        `<table:table table:name="P&amp;L">${row(number(3))}</table:table>` +
        `</office:spreadsheet></office:body></office:document-content>`,
    )
    const back = editor({})
    await back.importXLSX(file(await zip.generateAsync({ type: 'uint8array' }), 'book.ods'))
    expect(back.writes.Calculation).toMatchObject({
      A1: '=Data!A1',
      B1: "=(A1-$C$1)/'90''s Data'!$A$1",
      D1: "='P&L'!A1*2",
      A2: '=SUM(Data!A1:A2,1)',
    })
    expect(back.writes["90's Data"]).toMatchObject({ A1: '2' })
    expect(back.writes['P&L']).toMatchObject({ A1: '3' })
  })

  it("keeps hand-set row heights, lets Excel's auto-fitted ones refit, and no 5 px columns", async () => {
    const wb = new ExcelJS.Workbook()
    const ws = wb.addWorksheet('Sales')
    ws.getCell('A1').value = 'Title'
    ws.getRow(1).height = 30
    ws.getCell('A2').value = 'Big text'
    ws.getRow(2).height = 21
    ws.getCell('A4').value = 'x'
    ws.getRow(4).height = 0.5
    ws.getRow(4).hidden = true
    ws.getColumn(2).width = 1
    ws.getColumn(4).width = 0
    ws.getColumn(4).hidden = true
    const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer())
    const path = 'xl/worksheets/sheet1.xml'
    const xml = await zip.file(path)!.async('string')
    zip.file(path, xml.replace(/(<row r="2"[^>]*?) customHeight="1"/, '$1'))
    const back = editor({})
    await back.importXLSX(file(await zip.generateAsync({ type: 'arraybuffer' })))
    expect(back.state.views.Sales).toMatchObject({
      colW: { 1: 30 },
      rowH: { 0: 40 },
      manualRows: [0],
      hiddenRows: [3],
      hiddenCols: [3],
    })
  })
})

describe('xlsx layout: hidden rows and columns, freeze and default sizes', () => {
  function editor(
    views: Record<string, unknown> = {},
    openAt?: (at: Record<string, string>, active: Record<string, string>) => void,
  ) {
    const state = { views }
    const out = useExportImport({
      cells: {
        readSheet: async () => ({ inputs: [], displays: [], numFmts: [] }),
        write: vi.fn(),
        addSheet: vi.fn(),
        idle: async () => {},
      },
      sheetNames: () => [],
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 't',
      getFormats: () => createFormatsEngine(),
      getMerge: () => createMergeEngine(),
      getCondFormat: () => createCondFormatEngine(),
      getViews: () => state.views,
      setViews: (v: Record<string, unknown>) => (state.views = v),
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
      openAt,
    })
    return { ...out, state }
  }

  async function imported(
    body: string,
    openAt?: (at: Record<string, string>, active: Record<string, string>) => void,
  ) {
    const wb = new ExcelJS.Workbook()
    wb.addWorksheet('Sheet').getCell('A1').value = 'x'
    const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer())
    zip.file(
      'xl/worksheets/sheet1.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${body}</worksheet>`,
    )
    const back = editor({}, openAt)
    await back.importXLSX(file(await zip.generateAsync({ type: 'arraybuffer' })))
    return back.state.views.Sheet
  }

  const cell =
    '<sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row></sheetData>'

  it('imports the layout fixture as the Drive import reads it', async () => {
    expect(await imported(layoutFixture.worksheet)).toMatchObject(layoutFixture.view)
  })

  it('opens a sheet where the file was saved scrolled to, and keeps that out of its view', async () => {
    const opened = vi.fn()
    const at = '<sheetViews><sheetView workbookViewId="0" topLeftCell="A50"/></sheetViews>'
    expect(await imported(at + cell, opened)).not.toHaveProperty('topLeft')
    expect(opened).toHaveBeenCalledWith({ Sheet: 'A50' }, {})
    const selected = vi.fn()
    await imported(
      at.replace('"A50"/>', '"A50"><selection activeCell="B52"/></sheetView>') + cell,
      selected,
    )
    expect(selected).toHaveBeenCalledWith({ Sheet: 'A50' }, { Sheet: 'B52' })

    const frozen = vi.fn()
    const pane = '<pane ySplit="1" topLeftCell="A50" state="frozen"/>'
    await imported(at.replace('"A50"/>', `"A50">${pane}</sheetView>`) + cell, frozen)
    const plain = vi.fn()
    await imported(cell, plain)
    expect([frozen, plain].map((f) => f.mock.calls.length)).toEqual([0, 0])
  })

  it('takes the default row height only when Excel marks it changed', async () => {
    expect(await imported(`<sheetFormatPr defaultRowHeight="30"/>${cell}`)).not.toHaveProperty(
      'defaultRowH',
    )
    expect(
      await imported(`<sheetFormatPr defaultRowHeight="30" customHeight="1"/>${cell}`),
    ).toMatchObject({ defaultRowH: 40 })
  })

  it('takes a default column width whenever the file sets one', async () => {
    expect(await imported(`<sheetFormatPr defaultRowHeight="15"/>${cell}`)).not.toHaveProperty(
      'defaultColW',
    )
    expect(
      await imported(`<sheetFormatPr defaultRowHeight="15" defaultColWidth="2"/>${cell}`),
    ).toMatchObject({ defaultColW: 30 })
  })

  it("exports the sheet's default sizes as the file's defaults", async () => {
    const views = { Sheet1: { defaultRowH: 40, defaultColW: 145 } }
    const wb = new ExcelJS.Workbook()
    const exporter = useExportImport({
      cells: {
        readSheet: async () => ({ inputs: [['x']], displays: [['x']], numFmts: [[]] }),
        write: vi.fn(),
        addSheet: vi.fn(),
        idle: async () => {},
      },
      sheetNames: () => ['Sheet1'],
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 't',
      getViews: () => views,
    })
    await wb.xlsx.load(await exporter.buildXLSX())
    expect(wb.getWorksheet('Sheet1')?.properties).toMatchObject({
      defaultRowHeight: 30,
      defaultColWidth: 20,
    })
  })

  const rowsBut = (end: number, shown: number[]) =>
    Array.from({ length: end }, (_, r) => r).filter((r) => !shown.includes(r))

  async function exported(view: Record<string, unknown>, inputs: string[][] = [['x']]) {
    const exporter = useExportImport({
      cells: {
        readSheet: async () => ({ inputs, displays: inputs, numFmts: [] }),
        write: vi.fn(),
        addSheet: vi.fn(),
        idle: async () => {},
      },
      sheetNames: () => ['Sheet1'],
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 't',
      getViews: () => ({ Sheet1: view }),
    })
    const buf = await exporter.buildXLSX()
    const zip = await JSZip.loadAsync(buf)
    const xml = await zip.file('xl/worksheets/sheet1.xml')!.async('string')
    const rows = [...xml.matchAll(/<row\b[^>]*>/g)].map(([tag]) => tag)
    const back = editor()
    await back.importXLSX(file(buf))
    return {
      format: xml.match(/<sheetFormatPr\b[^>]*>/)?.[0] ?? '',
      listed: rows.map((tag) => Number(tag.match(/\br="(\d+)"/)?.[1])),
      hidden: rows.flatMap((tag) =>
        / hidden="1"/.test(tag) ? [Number(tag.match(/\br="(\d+)"/)?.[1])] : [],
      ),
      back: back.state.views.Sheet1,
    }
  }

  it('hides every row the file does not list when Excel hides rows by default', async () => {
    const view = await imported(
      '<sheetFormatPr defaultRowHeight="15" zeroHeight="1"/><sheetData>' +
        '<row r="1"><c r="A1" t="inlineStr"><is><t>x</t></is></c></row>' +
        '<row r="3" ht="30" customHeight="1"/><row r="4" hidden="1"/><row r="6"/></sheetData>',
    )
    expect(view).toMatchObject({ hiddenRows: rowsBut(1000, [0, 2, 5]), rowH: { 2: 40 } })
  })

  it('hides rows by default through the last row the file lists', async () => {
    const view = await imported(
      `<sheetFormatPr defaultRowHeight="15" zeroHeight="1"/>${cell.replace('</sheetData>', '<row r="1500"/></sheetData>')}`,
    )
    expect(view).toMatchObject({ hiddenRows: rowsBut(1500, [0, 1499]) })
  })

  it('exports rows hidden through the last row as hidden by default, and imports them back', async () => {
    const hiddenRows = rowsBut(1000, [0, 2, 3, 4])
    const out = await exported({ hiddenRows, rowH: { 2: 40 }, manualRows: [2] })
    expect(out.format).toContain('zeroHeight="1"')
    expect(out.listed).toEqual([1, 2, 3, 4, 5])
    expect(out.hidden).toEqual([2])
    expect(out.back).toMatchObject({ hiddenRows, rowH: { 2: 40 } })
  })

  it('keeps the rows after the last grid row as they were when hiding rows through it', async () => {
    const inputs = Array.from({ length: 1200 }, (_, r) => (r === 0 || r === 1199 ? ['x'] : []))
    const hiddenRows = Array.from({ length: 991 }, (_, r) => r + 9)
    const out = await exported({ hiddenRows }, inputs)
    expect(out.back.hiddenRows).toEqual(hiddenRows)
  })

  it('exports hidden rows that stop before the last row one by one, as before', async () => {
    const out = await exported({ hiddenRows: [1, 2] })
    expect(out.format).not.toContain('zeroHeight')
    expect(out.hidden).toEqual([2, 3])
    expect(out.back).toMatchObject({ hiddenRows: [1, 2] })
  })

  it('keeps every default row height through an export and an import, 15 pt too', async () => {
    for (const defaultRowH of [20, 40]) {
      const out = await exported({ defaultRowH })
      expect(out.format).toContain('customHeight="1"')
      expect(out.back).toMatchObject({ defaultRowH })
    }
    expect((await exported({})).back).not.toHaveProperty('defaultRowH')
  })
})

describe('xlsx charts, and importing into a new file', () => {
  const sales: Sheet = {
    inputs: [
      ['Region', 'Units'],
      ['North', '10'],
      ['South', '20'],
    ],
    displays: [
      ['Region', 'Units'],
      ['North', '10'],
      ['South', '20'],
    ],
    numFmts: [],
  }

  function editor(sheets: Record<string, Sheet>, views: Record<string, unknown> = {}) {
    const writes: Record<string, Record<string, string>> = {}
    const charts = createChartEngine()
    const formats = createFormatsEngine()
    const validation = createValidationEngine()
    const tabs = Object.keys(sheets)
    const state = { views }
    const opts = {
      cells: {
        readSheet: async (sn: string) => sheets[sn] ?? { inputs: [], displays: [], numFmts: [] },
        write: (sn: string, map: Record<string, string>) =>
          (writes[sn] = { ...writes[sn], ...map }),
        addSheet: vi.fn((name: string) => tabs.push(name)),
        extent: async (sn: string) => (sheets[sn]?.inputs.length ? { maxRow: 0, maxCol: 0 } : null),
        idle: async () => {},
      },
      sheetNames: () => tabs,
      currentSheet: { value: tabs[0] ?? 'Sheet1' },
      getCurrentTitle: () => 't',
      getFormats: () => formats,
      getMerge: () => null,
      getCharts: () => charts,
      getSheetStores: () => [validation],
      getViews: () => state.views,
      setViews: (v: Record<string, unknown>) => (state.views = v),
      renameSheet: vi.fn((from: string, to: string) => {
        tabs[tabs.indexOf(from)] = to
        return true
      }),
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
    }
    return { ...useExportImport(opts), opts, tabs, writes, charts, state }
  }

  const chart = {
    sourceSheet: 'Sales',
    sourceRange: 'A1:B3',
    chartType: 'line',
    title: 'Units',
    hasHeader: true,
    encoding: { x: 0, y: [1] },
    options: { stacked: false, smooth: true, showLegend: true, dataLabels: false, gridLines: true },
    position: { sheet: 'Sales', x: 300, y: 72, width: 480, height: 320 },
  }

  it('exports charts and imports them onto the imported sheets', async () => {
    const out = editor({ Sales: sales }, { Sales: { colW: { 0: 150 } } })
    out.charts.add(chart)
    const buf = await out.buildXLSX()
    const back = editor({ Sales: sales })
    await back.importXLSX(file(buf))
    expect(back.tabs).toEqual(['Sales', 'Sales (2)'])
    expect(back.charts.list()).toEqual([
      {
        ...chart,
        id: expect.any(String),
        sourceSheet: 'Sales (2)',
        position: { ...chart.position, sheet: 'Sales (2)' },
      },
    ])
  })

  it('says how many charts it could not bring in', async () => {
    const out = editor({ Sales: sales })
    out.charts.add(chart)
    const zip = await JSZip.loadAsync(await out.buildXLSX())
    const xml = await zip.file('xl/charts/chart1.xml')!.async('string')
    zip.file('xl/charts/chart1.xml', xml.replace(/lineChart>/g, 'radarChart>'))
    const back = editor({ Sales: sales })
    await back.importXLSX(file(await zip.generateAsync({ type: 'arraybuffer' })))
    expect(back.charts.list()).toEqual([])
    expect(toast.info).toHaveBeenCalledWith('1 chart not imported', {
      description:
        "Only bar, line, area, pie and scatter charts come in. Data must be in columns on the file's own sheets.",
    })
  })

  it("replaces a new file's empty Sheet1 instead of keeping it first", async () => {
    const out = editor({ Sales: sales, Rates: sales })
    const buf = await out.buildXLSX()
    const back = editor({ Sheet1: { inputs: [], displays: [], numFmts: [] } })
    await back.importXLSX(file(buf))
    expect(back.opts.renameSheet).toHaveBeenCalledWith('Sheet1', 'Sales')
    expect(back.tabs).toEqual(['Sales', 'Rates'])
    expect(Object.keys(back.writes)).toEqual(['Sales', 'Rates'])
  })

  it('keeps a Sheet1 that has anything on it', async () => {
    const buf = await editor({ Sales: sales }).buildXLSX()
    const typed = editor({ Sheet1: sales })
    await typed.importXLSX(file(buf))
    expect(typed.tabs).toEqual(['Sheet1', 'Sales'])
    const filled = editor({ Sheet1: { inputs: [], displays: [], numFmts: [] } })
    filled.opts.getFormats().set('B2', { bg: '#ff0000' }, 'Sheet1')
    await filled.importXLSX(file(buf))
    expect(filled.tabs).toEqual(['Sheet1', 'Sales'])
    expect(filled.opts.renameSheet).not.toHaveBeenCalled()
    const listed = editor({ Sheet1: { inputs: [], displays: [], numFmts: [] } })
    listed.opts.getSheetStores()[0]!.set('B2', { type: 'list', values: ['a', 'b'] }, 'Sheet1')
    await listed.importXLSX(file(buf))
    expect(listed.tabs).toEqual(['Sheet1', 'Sales'])
  })

  it('keeps the blank sheet as it is spelled when the file differs only in case', async () => {
    const buf = await editor({ sheet1: sales }).buildXLSX()
    const back = editor({ Sheet1: { inputs: [], displays: [], numFmts: [] } })
    await back.importXLSX(file(buf))
    expect(back.tabs).toEqual(['Sheet1'])
    expect(Object.keys(back.writes)).toEqual(['Sheet1'])
  })

  it('reads a chart whose refs spell the sheet in another case', async () => {
    const out = editor({ Sales: sales })
    out.charts.add(chart)
    const zip = await JSZip.loadAsync(await out.buildXLSX())
    const xml = await zip.file('xl/charts/chart1.xml')!.async('string')
    zip.file('xl/charts/chart1.xml', xml.replace(/'Sales'!/g, 'SALES!'))
    const back = editor({ Rates: sales })
    await back.importXLSX(file(await zip.generateAsync({ type: 'arraybuffer' })))
    expect(back.charts.list()[0]).toMatchObject({ sourceSheet: 'Sales' })
  })
})

describe('importXLSX of a file with formulas and no cached values', () => {
  it('keeps the formulas', async () => {
    const { utils, write } = await import('xlsx')
    const wb = utils.book_new()
    utils.book_append_sheet(
      wb,
      {
        '!ref': 'A1:B3',
        A1: { t: 'n', v: 1 },
        A2: { t: 'n', v: 2 },
        A3: { t: 'z', f: 'SUM(A1:A2)' },
        B3: { t: 'z', f: 'A3/A1' },
      },
      'Budget',
    )
    const buf = write(wb, { type: 'array', bookType: 'xlsx' })
    const writes: Record<string, Record<string, string>> = {}
    const { importXLSX } = useExportImport({
      cells: {
        write: (sn: string, map: Record<string, string>) =>
          (writes[sn] = { ...writes[sn], ...map }),
        addSheet: vi.fn(),
        idle: async () => {},
      },
      sheetNames: () => ['Sheet1'],
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 't',
      getFormats: () => null,
      getMerge: () => null,
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
    })
    await importXLSX(file(buf))
    expect(writes.Budget).toEqual({ A1: '1', A2: '2', A3: '=SUM(A1:A2)', B3: '=A3/A1' })
  })
})

describe('Sheets: importing a file', () => {
  it('records the import as one undo step, once every sheet is added', async () => {
    const workbook = new Map<string, Record<string, string>>([['Sheet1', {}]])
    const sheetsAtStep: string[][] = []
    const io = useExportImport({
      cells: {
        write: (sheet: string, map: Record<string, string>) =>
          Object.assign(workbook.get(sheet)!, map),
        addSheet: (name: string) => workbook.set(name, {}),
        idle: async () => {},
      },
      sheetNames: () => [...workbook.keys()],
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 'Budget',
      getFormats: () => null,
      getMerge: () => null,
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      recordUndoStep: () => sheetsAtStep.push([...workbook.keys()]),
      isDirty: { value: false },
    })
    const { utils, write } = await import('xlsx')
    const book = utils.book_new()
    utils.book_append_sheet(book, utils.aoa_to_sheet([['Item', 'Cost']]), 'Q4 Budget')
    utils.book_append_sheet(book, utils.aoa_to_sheet([['Team']]), 'Headcount')
    await io.importXLSX(file(write(book, { type: 'array', bookType: 'xlsx' })))

    expect(sheetsAtStep).toEqual([['Sheet1', 'Q4 Budget', 'Headcount']])
  })
})

describe('print', () => {
  it('says so when the browser blocks the print window', async () => {
    const open = vi.spyOn(window, 'open').mockReturnValue(null)
    const readSheet = vi.fn()
    const { print } = useExportImport({
      cells: { readSheet, usedCells: vi.fn() },
      sheetNames: () => ['Sheet1'],
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 't',
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
    })
    await print('sheet')
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/allow pop-ups/i))
    expect(readSheet).not.toHaveBeenCalled()
    open.mockRestore()
  })
})

describe('xlsx styles: what File > Import keeps', () => {
  it('imports the style fixture as the Drive import reads it', async () => {
    const formats = createFormatsEngine()
    const hiddenGridlines = createSheetValues<boolean>()
    const tabColors = createSheetValues<string>()
    const back = useExportImport({
      cells: {
        readSheet: async () => ({ inputs: [], displays: [], numFmts: [] }),
        write: vi.fn(),
        addSheet: vi.fn(),
        idle: async () => {},
      },
      sheetNames: () => [],
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 't',
      getFormats: () => formats,
      getMerge: () => createMergeEngine(),
      getCondFormat: () => createCondFormatEngine(),
      getHiddenGridlines: () => hiddenGridlines,
      getTabColors: () => tabColors,
      getViews: () => ({}),
      setViews: vi.fn(),
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
    })
    const wb = new ExcelJS.Workbook()
    wb.addWorksheet('Sheet').getCell('A1').value = 1
    const zip = await JSZip.loadAsync(await wb.xlsx.writeBuffer())
    zip.file('xl/styles.xml', styleFixture.styles)
    zip.file('xl/theme/theme1.xml', styleFixture.theme)
    zip.file(
      'xl/worksheets/sheet1.xml',
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${styleFixture.worksheet}</worksheet>`,
    )
    await back.importXLSX(file(await zip.generateAsync({ type: 'arraybuffer' })))
    expect({
      formats: formats.snapshot().Sheet,
      hiddenGridlines: hiddenGridlines.snapshot(),
      tabColors: tabColors.snapshot(),
    }).toEqual(styleFixture.imported)
  })
})

describe('Sheets: import, export and print say how they went', () => {
  beforeEach(() => vi.clearAllMocks())

  function io(cells: Record<string, unknown> = {}, flush?: () => Promise<void>) {
    const workbook = new Map<string, Record<string, string>>([['Sheet1', {}]])
    const api = useExportImport({
      cells: {
        readSheet: async () => ({ inputs: [['1']], displays: [['1']], numFmts: [['']] }),
        write: (sheet: string, map: Record<string, string>) =>
          Object.assign(workbook.get(sheet) ?? {}, map),
        addSheet: (name: string) => workbook.set(name, {}),
        clear: async () => {},
        idle: async () => {},
        ...cells,
      },
      sheetNames: () => [...workbook.keys()],
      currentSheet: { value: 'Sheet1' },
      getCurrentTitle: () => 'Budget',
      getFormats: () => null,
      getMerge: () => null,
      repopulateGrid: vi.fn(),
      syncNames: vi.fn(),
      switchSheet: vi.fn(),
      syncFlags: vi.fn(),
      isDirty: { value: false },
      flush,
    })
    return { ...api, workbook }
  }

  async function twoSheets() {
    const { utils, write } = await import('xlsx')
    const book = utils.book_new()
    utils.book_append_sheet(book, utils.aoa_to_sheet([['Item', 'Cost']]), 'Q4 Budget')
    utils.book_append_sheet(book, utils.aoa_to_sheet([['Team']]), 'Headcount')
    return write(book, { type: 'array', bookType: 'xlsx' })
  }

  function csv(text: string) {
    return { target: { files: [new File([text], 'people.csv')], value: 'people.csv' } }
  }

  function leaving() {
    const event = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(event)
    return event.defaultPrevented
  }

  it('shows the import working as soon as a file is picked, then how many sheets came in', async () => {
    const { importXLSX } = io()
    const done = importXLSX(file(await twoSheets()))
    expect(toast.loading).toHaveBeenCalledWith('Importing book.xlsx…')
    await done
    expect(toast.success).toHaveBeenCalledWith('Imported 2 sheets', { id: 'busy' })
  })

  it('says why an import failed, in place of the progress toast', async () => {
    const { importXLSX } = io()
    await expect(importXLSX(file(new Uint8Array([1, 2, 3]), 'broken.xlsx'))).resolves.toBe(
      undefined,
    )
    expect(toast.error).toHaveBeenCalledWith("Couldn't import broken.xlsx", {
      id: 'busy',
      description: expect.any(String),
    })
    expect(toast.success).not.toHaveBeenCalled()
  })

  it('asks before the page is left until the server has the import', async () => {
    let saved = () => {}
    const flush = vi.fn(() => new Promise<void>((r) => (saved = r)))
    const { importXLSX } = io({}, flush)
    const done = importXLSX(file(await twoSheets()))
    expect(leaving()).toBe(true)
    await vi.waitFor(() => expect(flush).toHaveBeenCalled())
    expect(leaving()).toBe(true)
    expect(toast.success).not.toHaveBeenCalled()
    saved()
    await done
    expect(leaving()).toBe(false)
    expect(toast.success).toHaveBeenCalledWith('Imported 2 sheets', { id: 'busy' })
  })

  it('shows a CSV import working, then how many rows came in', async () => {
    const { importCSV, workbook } = io()
    await importCSV(csv('name,age\nAda,36\nAlan,41'))
    expect(toast.loading).toHaveBeenCalledWith('Importing people.csv…')
    expect(toast.success).toHaveBeenCalledWith('Imported 3 rows', { id: 'busy' })
    expect(workbook.get('people')).toMatchObject({ A1: 'name', B3: '41' })
  })

  it('says why a CSV import failed', async () => {
    const { importCSV } = io({
      write: () => {
        throw new Error('IronCalc is not running')
      },
    })
    await expect(importCSV(csv('a,b'))).resolves.toBe(undefined)
    expect(toast.error).toHaveBeenCalledWith("Couldn't import people.csv", {
      id: 'busy',
      description: 'IronCalc is not running',
    })
  })

  it('says why a download failed', async () => {
    const { exportXLSX, exportCSV } = io({
      readSheet: async () => {
        throw new Error('IronCalc is not running')
      },
    })
    await expect(exportXLSX()).resolves.toBe(undefined)
    await expect(exportCSV()).resolves.toBe(undefined)
    expect(toast.loading).toHaveBeenCalledWith('Preparing Budget.xlsx…')
    expect(toast.error).toHaveBeenCalledWith("Couldn't download Budget.xlsx", {
      id: 'busy',
      description: 'IronCalc is not running',
    })
    expect(toast.error).toHaveBeenCalledWith("Couldn't download Budget.csv", {
      id: 'busy',
      description: 'IronCalc is not running',
    })
  })

  it('closes the print window and says why when the sheet could not be read', async () => {
    const win = { close: vi.fn(), document: { write: vi.fn(), close: vi.fn() } }
    const open = vi.spyOn(window, 'open').mockReturnValue(fromPartial<Window>(win))
    const { print } = io({
      usedCells: async () => {
        throw new Error('IronCalc is not running')
      },
    })
    await expect(print('sheet')).resolves.toBe(undefined)
    expect(win.close).toHaveBeenCalled()
    expect(toast.error).toHaveBeenCalledWith("Couldn't print", {
      id: 'busy',
      description: 'IronCalc is not running',
    })
    open.mockRestore()
  })
})
