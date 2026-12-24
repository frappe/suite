import { dateOrderIn, valueFromDayFirst } from '../core/date-order'
import { MAX_ROWS } from '../core/limits'
import { DEFAULT_TOTAL_ROWS } from '../core/view-model'
import type { MergeSlice } from '../engine/merge'
import { colLabel, parseCellId } from '../utils/cells'
import { planLegacySheet, type LegacyFormulaCell } from '../utils/legacy-sheet'
import type { SavedCopy } from './copy'
import { NEW_TAB, toRuns, type Run } from './ids'
import { packedFast, packedFiles, textIn, unpacked } from './nextCopy'
import type { CellEdit, ObjectType, ObjectValue, Size, Step, Style } from './steps'
import { SharedWorkbook } from './workbook'

export interface ImportedView {
  rowH?: Record<string, number>
  colW?: Record<string, number>
  manualRows?: number[]
  hiddenRows?: number[]
  hiddenCols?: number[]
  freezeRows?: number
  freezeCols?: number
  defaultRowH?: number
  defaultColW?: number
}

export interface ImportedWorkbook {
  sheet: { sheets: Record<string, { rows: Record<string, unknown[]> }> }
  formats?: Record<
    string,
    { cells: Record<string, Style>; rows?: Record<string, Style>; cols?: Record<string, Style> }
  > | null
  merge?: Record<string, Pick<MergeSlice, 'masterMap'>> | null
  view?: Record<string, ImportedView> | null
  hiddenGridlines?: Record<string, boolean> | null
  tabColors?: Record<string, string> | null
  openAt?: Record<string, string> | null
  activeAt?: Record<string, string> | null
  arrayValues?: Record<string, string[]> | null
  arrayFallbacks?: Record<string, Record<string, string>> | null
  time_zone?: string
  imported_from?: string
}

export interface Imported {
  workbook: SharedWorkbook
  notes: () => ImportNotes | null
}

export interface ImportNotes {
  source: string
  renamed: [from: string, to: string][]
  unknown: string[]
  unknownCount: number
  skipped: number
  arrays?: string[]
  arrayCount?: number
  topLeft?: Record<string, string>
  activeCell?: Record<string, string>
}

const LISTED = 5

export interface TabContent {
  name: string
  cells: CellEdit[]
  rows: number
  cols: number
  usedRows?: number
  formats?: Record<string, Style>
  rowFormats?: [at: number, style: Style][]
  colFormats?: [at: number, style: Style][]
  view?: ImportedView
  merges?: MergeSlice['masterMap']
  hiddenGridlines?: boolean
  tabColor?: string
}

export const rowOf = (at: number) => `0.${at + 1}`
const runsOf = (positions: Iterable<number>): Run[] =>
  toRuns(Array.from(positions, rowOf).toSorted((a, b) => Number(a.slice(2)) - Number(b.slice(2))))

function grouped<Value>(entries: Iterable<[at: number, value: Value]>) {
  const groups = new Map<string, { value: Value; at: number[] }>()
  for (const [at, value] of entries) {
    const key = JSON.stringify(value)
    const group = groups.get(key) ?? { value, at: [] }
    groups.set(key, group)
    group.at.push(at)
  }
  return groups.values()
}

function sizeSteps(sheet: string, view: ImportedView): Step[] {
  const rows = new Map<number, Size>()
  const cols = new Map<number, Size>()
  const add = (lines: Map<number, Size>, at: number, size: Size) =>
    lines.set(at, { ...lines.get(at), ...size })
  for (const [at, size] of Object.entries(view.rowH ?? {})) add(rows, Number(at), { size })
  for (const [at, size] of Object.entries(view.colW ?? {})) add(cols, Number(at), { size })
  for (const at of view.manualRows ?? []) add(rows, at, { manual: true })
  for (const at of view.hiddenRows ?? []) add(rows, at, { hidden: true })
  for (const at of view.hiddenCols ?? []) add(cols, at, { hidden: true })
  return (['row', 'col'] as const).flatMap((axis) =>
    Array.from(grouped(axis === 'row' ? rows : cols), ({ value, at }): Step => ({
      op: 'size',
      sheet,
      axis,
      ids: runsOf(at),
      set: value,
    })),
  )
}

function lineSteps(sheet: string, axis: 'row' | 'col', lines: [number, Style][]): Step[] {
  return Array.from(grouped(lines), ({ value, at }): Step => ({
    op: 'format',
    sheet,
    ranges: [axis === 'row' ? [runsOf(at), null] : [null, runsOf(at)]],
    set: value,
  }))
}

function formatSteps(sheet: string, cells: Record<string, Style>): Step[] {
  const columns = new Map<number, [row: number, style: Style][]>()
  for (const [cell, style] of Object.entries(cells)) {
    const at = parseCellId(cell)
    if (!at) continue
    const column = columns.get(at.col) ?? []
    columns.set(at.col, column)
    column.push([at.row, style])
  }
  return Array.from(columns).flatMap(([col, rows]) =>
    Array.from(grouped(rows), ({ value, at }): Step => ({
      op: 'format',
      sheet,
      ranges: [[runsOf(at), runsOf([col])]],
      set: value,
    })),
  )
}

function objectSteps(sheet: string, tab: TabContent): Step[] {
  const steps: Step[] = []
  const view = tab.view ?? {}
  const put = (type: ObjectType, value: ObjectValue) =>
    steps.push({ op: 'put', sheet, type, id: `${sheet}/${steps.length}`, value, before: null })
  if (tab.hiddenGridlines) put('gridlines', { hidden: true })
  if (tab.tabColor) put('tabColor', { color: tab.tabColor })
  const { freezeRows = 0, freezeCols = 0, defaultRowH, defaultColW } = view
  if (freezeRows || freezeCols) put('freeze', { rows: freezeRows, cols: freezeCols })
  const sizes: ObjectValue = {}
  if (defaultRowH) sizes.row = defaultRowH
  if (defaultColW) sizes.col = defaultColW
  if (defaultRowH || defaultColW) put('defaultSize', sizes)
  for (const { r, c, rowSpan, colSpan } of Object.values(tab.merges ?? {}))
    put('merge', {
      range: [rowOf(r), rowOf(c), rowOf(r + rowSpan - 1), rowOf(c + colSpan - 1)],
    })
  return steps
}

interface ImportSource {
  file: string | undefined
  tabs: { from: string; name: string }[]
  openAt: Record<string, string> | null | undefined
  activeAt: Record<string, string> | null | undefined
  renamed: [from: string, to: string][]
  skipped: number
  formulas: LegacyFormulaCell[]
  arrays: string[]
}

interface ArrayFallback {
  tab: string
  cell: string
  at: [r: string, c: string]
  value: string
}

interface PlannedImport {
  tabs: TabContent[]
  dayFirst: boolean
  cells: number
  source: ImportSource
  fallbacks: ArrayFallback[]
}

export function importWorkbook(file: Uint8Array, reserve: (cells: number) => void): Imported {
  const plan = planned(unpacked(file))
  const { workbook, source: typedSource } = typed(plan, reserve)
  const kept = keepUnspilled(workbook, plan.fallbacks)
  const source = { ...typedSource, arrays: [...typedSource.arrays, ...kept] }
  return { workbook, notes: () => notesOf(source, workbook) }
}

function keepUnspilled(workbook: SharedWorkbook, fallbacks: ArrayFallback[]): string[] {
  if (!fallbacks.length) return []
  try {
    workbook.evaluate()
  } catch {
    return []
  }
  const spilled = fallbacks.filter(({ tab, at }) => workbook.spills(tab, ...at))
  for (const { tab, at, value } of spilled) workbook.typeNew(tab, [[...at, value, null, null]])
  return spilled.map(({ cell }) => cell)
}

export function importedCopy(file: Uint8Array, reserve: (cells: number) => void) {
  const { workbook, notes } = importWorkbook(file, reserve)
  const copy = workbook.save(0)
  const answer = { files: packedFiles(copy), html: textIn(workbook, copy), notes: notes() }
  return { ...answer, fast: packedFast(workbook, copy.head) }
}

function typed({ tabs, dayFirst, cells, source }: PlannedImport, reserve: (cells: number) => void) {
  reserve(cells)
  return { workbook: workbookOf(tabs, dayFirst), source }
}

function planned(saved: ImportedWorkbook): PlannedImport {
  const order = dateOrderIn(saved.time_zone ?? '')
  const plan = planLegacySheet(saved.sheet, order === 'dmy' ? valueFromDayFirst : undefined)
  if (!plan) throw new Error('The import has no sheets')
  const froms = Object.keys(saved.sheet.sheets)
  const names = froms.map((from) => plan.renamed[from] ?? from)
  const tabs = froms.map((from, i): TabContent => ({
    name: names[i]!,
    cells: [],
    rows: NEW_TAB.row,
    cols: NEW_TAB.col,
    formats: saved.formats?.[from]?.cells ?? {},
    rowFormats: linesOf(saved.formats?.[from]?.rows),
    colFormats: linesOf(saved.formats?.[from]?.cols),
    view: saved.view?.[from] ?? {},
    merges: saved.merge?.[from]?.masterMap ?? {},
    hiddenGridlines: saved.hiddenGridlines?.[from] === true,
    tabColor: saved.tabColors?.[from],
  }))
  const byName = new Map(tabs.map((tab) => [tab.name, tab]))
  for (const { payload } of plan.commands)
    for (const command of payload.commands) {
      if (command.type !== 'setInput') continue
      const { sheet, row, col, input } = command.payload
      const tab = byName.get(sheet)
      if (!tab) continue
      tab.cells.push([rowOf(row - 1), rowOf(col - 1), input, null, null])
      tab.rows = Math.max(tab.rows, row)
      tab.usedRows = Math.max(tab.usedRows ?? 0, row)
      tab.cols = Math.max(tab.cols, col)
    }

  const source: ImportSource = {
    file: saved.imported_from,
    tabs: froms.map((from, i) => ({ from, name: names[i]! })),
    openAt: saved.openAt,
    activeAt: saved.activeAt,
    renamed: Object.entries(plan.renamed),
    skipped: plan.skipped,
    formulas: plan.formulas,
    arrays: froms.flatMap((from, i) =>
      (saved.arrayValues?.[from] ?? []).map((cell) => `${names[i]}!${cell}`),
    ),
  }
  const readDate = order === 'dmy' ? valueFromDayFirst : (text: string) => text
  const fallbacks = froms.flatMap((from, i) =>
    Object.entries(saved.arrayFallbacks?.[from] ?? {}).flatMap(([cell, value]): ArrayFallback[] => {
      const p = parseCellId(cell)
      if (!p) return []
      const at: [string, string] = [rowOf(p.row), rowOf(p.col)]
      return [{ tab: rowOf(i), cell: `${names[i]}!${cell}`, at, value: readDate(value) }]
    }),
  )
  return { tabs, dayFirst: order === 'dmy', cells: plan.cells, source, fallbacks }
}

const linesOf = (lines: Record<string, Style> | undefined): [number, Style][] =>
  Object.entries(lines ?? {}).map(([at, style]) => [Number(at), style])

function notesOf(source: ImportSource, workbook: SharedWorkbook): ImportNotes | null {
  const { file, renamed, skipped, arrays } = source
  if (!file) return null
  const unknown = source.formulas.length ? unknownFormulas(workbook, source) : []
  const topLeft = cellsOf(source, source.openAt)
  const activeCell = cellsOf(source, source.activeAt, source.openAt)
  if (!unknown.length && !renamed.length && !skipped && !arrays.length && !topLeft) return null
  return {
    source: file,
    renamed,
    unknown: unknown
      .slice(0, LISTED)
      .map(({ sheet, row, col }) => `${sheet}!${colLabel(col - 1)}${row}`),
    unknownCount: unknown.length,
    skipped,
    ...(arrays.length > 0 && { arrays: arrays.slice(0, LISTED), arrayCount: arrays.length }),
    ...(topLeft && { topLeft }),
    ...(topLeft && activeCell && { activeCell }),
  }
}

function cellsOf(
  source: ImportSource,
  cells: Record<string, string> | null | undefined,
  only?: Record<string, string> | null,
): Record<string, string> | null {
  const at = source.tabs.flatMap(({ from, name }): [string, string][] => {
    const cell = cells?.[from]
    return typeof cell === 'string' && (!only || typeof only[from] === 'string')
      ? [[name, cell]]
      : []
  })
  return at.length ? Object.fromEntries(at) : null
}

function unknownFormulas(workbook: SharedWorkbook, source: ImportSource) {
  const ids = new Map(source.tabs.map(({ name }, i) => [name, rowOf(i)]))
  try {
    workbook.evaluate()
  } catch {
    return []
  }
  return source.formulas.filter(({ sheet, row, col }) => {
    const id = ids.get(sheet)
    return id !== undefined && workbook.shown(id, rowOf(row - 1), rowOf(col - 1)) === '#NAME?'
  })
}

const spareBelow = (used: number) => Math.min(MAX_ROWS, used + DEFAULT_TOTAL_ROWS)

export function workbookOf(tabs: readonly TabContent[], dayFirst: boolean): SharedWorkbook {
  const ids = tabs.map((_, i) => `0.${i + 1}`)
  const copy: SavedCopy = {
    head: {
      schema: 1,
      engine: '0.9.0',
      rev: 0,
      locale: 'en',
      names: [],
      styles: [null],
      cells: 0,
      tabs: tabs.map(({ name, rows, cols, usedRows = 0 }, i) => ({
        id: ids[i]!,
        name,
        alive: 1,
        rows: [[0, 1, Math.max(rows, spareBelow(usedRows)), 1]],
        cols: [[0, 1, cols, 1]],
        ...(usedRows > DEFAULT_TOTAL_ROWS && {
          objects: [[`${ids[i]}/extent`, 'extent', { rows: spareBelow(usedRows) }]],
        }),
      })),
    },
    chunks: {},
  }
  if (dayFirst) copy.head.dateOrder = 'dmy'
  const workbook = new SharedWorkbook(copy, () => copy)
  tabs.forEach((tab, i) => {
    const id = ids[i]!
    const view = tab.view ?? {}
    workbook.typeNew(id, tab.cells)
    const steps: Step[] = [
      ...lineSteps(id, 'col', tab.colFormats ?? []),
      ...lineSteps(id, 'row', tab.rowFormats ?? []),
      ...formatSteps(id, tab.formats ?? {}),
      ...sizeSteps(id, view),
      ...objectSteps(id, tab),
    ]
    workbook.apply({ ops: steps })
  })
  return workbook
}
