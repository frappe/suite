import { COL_HEADER_H, ROW_HEADER_W } from '../canvas/constants.js'
import { fromDayFirst } from '../core/date-order.js'
import {
  DEFAULT_COL_W,
  DEFAULT_ROW_H,
  DEFAULT_TOTAL_ROWS,
  type ViewSnapshot,
} from '../core/view-model.js'
import { cellId, parseCellId } from '../utils/cells.js'
import { dateSerialFromShown, parseNumberFmt } from '../utils/format-number.js'
import type { ChartConfig } from './charts.js'
import type { CfRule } from './cond-format.js'
import type { Format, FormatSheet } from './formats.js'
import type { MergeSlice } from './merge.js'
import { sheetPaths, writeCharts, type Zip } from './xlsx-charts.js'
import { numFmtFromEngine, numFmtToZ, toXlsxCell } from './xlsx-io.js'
import {
  cfToXlsx,
  colWidthToXlsx,
  rowHeightToXlsx,
  styleToXlsx,
  tabColorToXlsx,
  withSheetFormat,
} from './xlsx-style.js'

type View = Partial<ViewSnapshot>
type Bytes = ArrayBuffer | Uint8Array

interface SheetRead {
  inputs: string[][]
  displays: string[][]
  numFmts?: string[][]
}

export interface XlsxCells {
  readSheet(sheet: string, opts: { numFmts: true }): Promise<SheetRead>
  formulas?: () => Promise<
    { sheet: string; cells: { row: number; col: number; input: string }[] }[]
  >
}

export interface XlsxSource {
  cells: XlsxCells
  sheetNames: () => string[]
  formats?: {
    get(id: string, sheet: string): Format
    snapshot?: () => Record<string, Partial<FormatSheet>>
  } | null
  merge?: { snapshot(): Record<string, MergeSlice | undefined> } | null
  condFormat?: { getRules(sheet: string): CfRule[] } | null
  charts?: { list(): ChartConfig[] } | null
  hiddenGridlines?: { get(sheet: string): boolean | null | undefined } | null
  tabColors?: { get(sheet: string): string | null | undefined } | null
  views: Record<string, View | undefined>
  isDayFirst: boolean
}

interface XLine {
  style: object
  hidden: boolean
  height?: number
  width?: number
  number: number
}

interface XSheet {
  getColumn(n: number): XLine
  getRow(n: number): XLine
  getCell(r: number, c: number): { value: unknown; style: object }
  mergeCells(top: number, left: number, bottom: number, right: number): void
  addConditionalFormatting(cf: NonNullable<ReturnType<typeof cfToXlsx>>): void
  columns: XLine[] | null
  rowCount: number
  eachRow(opts: { includeEmpty: boolean }, visit: (row: XLine) => void): void
}

interface SheetOptions {
  properties: {
    defaultColWidth: number
    defaultRowHeight: number
    tabColor: ReturnType<typeof tabColorToXlsx>
  }
  views: {
    state?: string
    xSplit?: number
    ySplit?: number
    topLeftCell?: string
    showGridLines: boolean
  }[]
}

export interface XBook {
  addWorksheet(name: string, options: SheetOptions): XSheet
  xlsx: { writeBuffer(): Promise<Bytes> }
}

export interface XZip extends Zip {
  generateAsync(options: { type: 'arraybuffer'; compression: 'DEFLATE' }): Promise<ArrayBuffer>
}

export interface XlsxLibs {
  newBook: () => XBook
  loadZip: (buf: Bytes) => Promise<XZip | null>
}

function dateZ(fmt: unknown, dayFirst: boolean) {
  return ['date', 'time', 'datetime'].includes(parseNumberFmt(fmt).type)
    ? numFmtToZ(fmt, { dayFirst })
    : null
}

function xStyle(fmt: Format | null | undefined, dayFirst: boolean) {
  const style: object & { numFmt?: string } = styleToXlsx(fmt)
  const z = numFmtToZ(fmt?.numberFormat, { dayFirst })
  if (z) style.numFmt = z
  return style
}

function hiddenBelow(hidden: readonly number[], totalRows: number) {
  const set = new Set(hidden)
  let last = -1
  for (const r of set) if (r > last) last = r
  if (last < totalRows - 1) return null
  let start = last
  while (set.has(start - 1)) start--
  return { start, last }
}

export function excelSheetName(name: string, used: Set<string>) {
  const base =
    String(name || 'Sheet')
      .replace(/[[\]:*?/\\]/g, ' ')
      .slice(0, 31)
      .trim() || 'Sheet'
  let out = base,
    n = 1
  while (used.has(out.toLowerCase())) {
    const suffix = ` (${++n})`
    out = base.slice(0, 31 - suffix.length) + suffix
  }
  used.add(out.toLowerCase())
  return out
}

async function savedFormulas({ cells, isDayFirst }: XlsxSource) {
  if (!isDayFirst || !cells.formulas) return new Map<string, Map<string, string>>()
  return new Map(
    (await cells.formulas()).map(({ sheet, cells: saved }) => [
      sheet,
      new Map(saved.map((f) => [cellId(f.row - 1, f.col - 1), f.input])),
    ]),
  )
}

async function buildWorksheet(
  ws: XSheet,
  sn: string,
  source: XlsxSource,
  view: View | undefined,
  saved: Map<string, string> | undefined,
) {
  const { cells, formats, merge, condFormat, isDayFirst } = source
  const { inputs, displays, numFmts } = await cells.readSheet(sn, { numFmts: true })
  const layers = formats?.snapshot?.()?.[sn]
  for (const [c, fmt] of Object.entries(layers?.cols || {}))
    ws.getColumn(Number(c) + 1).style = xStyle(fmt, isDayFirst)
  for (const [r, fmt] of Object.entries(layers?.rows || {}))
    ws.getRow(Number(r) + 1).style = xStyle(fmt, isDayFirst)

  inputs.forEach((row, r) =>
    row.forEach((raw, c) => {
      if (raw === '') return
      const id = cellId(r, c)
      const input = saved?.get(id) ?? raw
      const shown = displays[r]?.[c]
      const computed = raw.startsWith('=') ? shown : null
      const own = formats?.get(id, sn)
      const ours = own?.numberFormat
      const engineCode = numFmts?.[r]?.[c]
      const oursZ = ours ? dateZ(ours, isDayFirst) : null
      const serial = ours && !oursZ ? NaN : dateSerialFromShown(shown, engineCode)
      const cell = !isNaN(serial)
        ? {
            ...(input.startsWith('=') && { f: input.slice(1) }),
            t: 'n',
            v: serial,
            z: oursZ || engineCode,
          }
        : toXlsxCell(
            isDayFirst && input.startsWith("'") ? fromDayFirst(input) : input,
            computed,
            ours || numFmtFromEngine(engineCode) || '',
            { dayFirst: isDayFirst },
          )
      if (!cell) return
      const x = ws.getCell(r + 1, c + 1)
      x.value = cell.f ? { formula: cell.f, result: cell.v } : cell.v
      x.style = { ...styleToXlsx(own), ...(cell.z && { numFmt: cell.z }) }
    }),
  )
  for (const id of Object.keys(layers?.cells || {})) {
    const p = parseCellId(id)
    if (!p || inputs[p.row]?.[p.col]) continue
    const style = xStyle(formats?.get(id, sn), isDayFirst)
    if (Object.keys(style).length) ws.getCell(p.row + 1, p.col + 1).style = style
  }

  for (const m of Object.values(merge?.snapshot()?.[sn]?.masterMap || {}))
    ws.mergeCells(m.r + 1, m.c + 1, m.r + m.rowSpan, m.c + m.colSpan)
  for (const rule of condFormat?.getRules(sn) || []) {
    const cf = cfToXlsx(rule)
    if (cf) ws.addConditionalFormatting(cf)
  }

  const colW = view?.colW || {}
  const rowH = view?.rowH || {}
  const below = hiddenBelow(view?.hiddenRows || [], view?.totalRows ?? DEFAULT_TOTAL_ROWS)
  const hidden = (view?.hiddenRows || []).filter((r) => below == null || r < below.start)
  for (const c of view?.hiddenCols || []) ws.getColumn(c + 1).hidden = true
  for (const r of hidden) ws.getRow(r + 1).hidden = true
  const defaultW = view?.defaultColW ?? DEFAULT_COL_W
  const defaultH = view?.defaultRowH ?? DEFAULT_ROW_H
  ws.columns?.forEach((col, c) => (col.width = colWidthToXlsx(colW[c] ?? defaultW)))
  for (const [c, px] of Object.entries(colW)) ws.getColumn(Number(c) + 1).width = colWidthToXlsx(px)
  for (const r of hidden) ws.getRow(r + 1).height = rowHeightToXlsx(defaultH)
  for (const [r, px] of Object.entries(rowH)) ws.getRow(Number(r) + 1).height = rowHeightToXlsx(px)
  if (below == null) return false
  for (let r = 1; r <= Math.max(below.start, ws.rowCount); r++)
    if (r <= below.start || r > below.last + 1) {
      const row = ws.getRow(r)
      row.height ||= rowHeightToXlsx(defaultH)
    }
  ws.eachRow({ includeEmpty: true }, (row) => {
    if (row.number > below.start && row.number <= below.last + 1) row.hidden = true
  })
  return true
}

async function withSheetFormats(
  buf: Bytes,
  sheets: Map<string, { zeroHeight: boolean; customHeight: boolean }>,
  { loadZip }: XlsxLibs,
) {
  if (!sheets.size) return null
  const zip = await loadZip(buf)
  if (!zip) return null
  for (const [name, path] of await sheetPaths(zip)) {
    const format = sheets.get(name)
    const xml = format && (await zip.file(path)?.async('string'))
    if (format && xml) zip.file(path, withSheetFormat(xml, format))
  }
  return zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' })
}

async function withCharts(
  buf: Bytes,
  fileNames: Map<string, string>,
  { charts, views }: XlsxSource,
  { loadZip }: XlsxLibs,
) {
  const all = charts?.list() || []
  if (!all.length) return null
  const zip = await loadZip(buf)
  if (!zip) return null
  const sheets = [...fileNames].map(([sn, name]) => ({
    name,
    ...(views[sn] && { layout: views[sn] }),
    charts: all.flatMap((c) =>
      c.position?.sheet === sn
        ? [
            {
              spec: c,
              x: c.position.x - ROW_HEADER_W,
              y: c.position.y - COL_HEADER_H,
              width: c.position.width,
              height: c.position.height,
            },
          ]
        : [],
    ),
  }))
  const n = await writeCharts(zip, sheets, (sn) => fileNames.get(sn))
  return n ? zip.generateAsync({ type: 'arraybuffer', compression: 'DEFLATE' }) : null
}

export async function buildXlsx(source: XlsxSource, libs: XlsxLibs): Promise<Bytes> {
  const { views } = source
  const wb = libs.newBook()
  const used = new Set<string>()
  const fileNames = new Map<string, string>()
  const sheetFormats = new Map<string, { zeroHeight: boolean; customHeight: boolean }>()
  const formulas = await savedFormulas(source)
  for (const sn of source.sheetNames()) {
    const view = views[sn]
    const rows = view?.freezeRows || 0
    const cols = view?.freezeCols || 0
    const isGridHidden = !!source.hiddenGridlines?.get(sn)
    const frozen =
      rows || cols
        ? { state: 'frozen', xSplit: cols, ySplit: rows, topLeftCell: cellId(rows, cols) }
        : {}
    const fileName = excelSheetName(sn, used)
    fileNames.set(sn, fileName)
    const ws = wb.addWorksheet(fileName, {
      properties: {
        defaultColWidth: colWidthToXlsx(view?.defaultColW ?? DEFAULT_COL_W),
        defaultRowHeight: rowHeightToXlsx(view?.defaultRowH ?? DEFAULT_ROW_H),
        tabColor: tabColorToXlsx(source.tabColors?.get(sn) ?? undefined),
      },
      views: rows || cols || isGridHidden ? [{ ...frozen, showGridLines: !isGridHidden }] : [],
    })
    const zeroHeight = await buildWorksheet(ws, sn, source, view, formulas.get(sn))
    const customHeight = !!view?.defaultRowH && rowHeightToXlsx(view.defaultRowH) === 15
    if (zeroHeight || customHeight) sheetFormats.set(fileName, { zeroHeight, customHeight })
  }
  const written = await wb.xlsx.writeBuffer()
  const buf = (await withSheetFormats(written, sheetFormats, libs)) ?? written
  return (await withCharts(buf, fileNames, source, libs)) ?? buf
}
