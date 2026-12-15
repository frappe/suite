import { dateOrderIn, valueFromDayFirst } from '../core/date-order'
import type { MergeSlice } from '../engine/merge'
import { colLabel, parseCellId } from '../utils/cells'
import { planLegacySheet, type LegacyPlan } from '../utils/legacy-sheet'
import type { SavedCopy } from './copy'
import { NEW_TAB, toRuns, type Run } from './ids'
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
  topLeft?: Record<string, string>
  activeCell?: Record<string, string>
}

const LISTED = 5

export interface TabContent {
  name: string
  cells: CellEdit[]
  rows: number
  cols: number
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

export interface PlannedImport {
  tabs: TabContent[]
  dayFirst: boolean
  cells: number
  about: ImportedWorkbook
  found: LegacyPlan
  names: string[]
}

export const importWorkbook = (
  saved: ImportedWorkbook,
  reserve: (cells: number) => void = () => {},
): Imported => typedImport(plannedImport(saved), reserve)

export function typedImport(planned: PlannedImport, reserve: (cells: number) => void): Imported {
  const { about, found, names } = planned
  reserve(planned.cells)
  const workbook = workbookOf(planned.tabs, planned.dayFirst)
  planned.tabs = []
  return { workbook, notes: () => notesOf(about, workbook, found, names) }
}

export function plannedImport(saved: ImportedWorkbook): PlannedImport {
  const order = dateOrderIn(saved.time_zone ?? '')
  const plan = planLegacySheet(saved.sheet, order === 'dmy' ? valueFromDayFirst : undefined)
  if (!plan) throw new Error('The import has no sheets')
  const names = tabNames(saved, plan)
  const tabs = Object.keys(saved.sheet.sheets).map((from, i): TabContent => ({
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
      tab.cols = Math.max(tab.cols, col)
    }

  const froms = Object.keys(saved.sheet.sheets)
  return {
    tabs,
    dayFirst: order === 'dmy',
    cells: plan.cells,
    about: {
      sheet: { sheets: Object.fromEntries(froms.map((from) => [from, { rows: {} }])) },
      openAt: saved.openAt,
      activeAt: saved.activeAt,
      imported_from: saved.imported_from,
    },
    found: { ...plan, commands: [] },
    names,
  }
}

const linesOf = (lines: Record<string, Style> | undefined): [number, Style][] =>
  Object.entries(lines ?? {}).map(([at, style]) => [Number(at), style])

function notesOf(
  saved: ImportedWorkbook,
  workbook: SharedWorkbook,
  plan: LegacyPlan,
  names: string[],
): ImportNotes | null {
  const source = saved.imported_from
  if (!source) return null
  const unknown = plan.formulas.length ? unknownFormulas(workbook, plan, names) : []
  const renamed = Object.entries(plan.renamed)
  const topLeft = cellsOf(saved.openAt, saved, names)
  const activeCell = cellsOf(saved.activeAt, saved, names, saved.openAt)
  if (!unknown.length && !renamed.length && !plan.skipped && !topLeft) return null
  return {
    source,
    renamed,
    unknown: unknown
      .slice(0, LISTED)
      .map(({ sheet, row, col }) => `${sheet}!${colLabel(col - 1)}${row}`),
    unknownCount: unknown.length,
    skipped: plan.skipped,
    ...(topLeft && { topLeft }),
    ...(topLeft && activeCell && { activeCell }),
  }
}

function cellsOf(
  cells: Record<string, string> | null | undefined,
  saved: ImportedWorkbook,
  names: string[],
  only?: Record<string, string> | null,
): Record<string, string> | null {
  const at = Object.keys(saved.sheet.sheets).flatMap((from, i): [string, string][] => {
    const cell = cells?.[from]
    return typeof cell === 'string' && (!only || typeof only[from] === 'string')
      ? [[names[i]!, cell]]
      : []
  })
  return at.length ? Object.fromEntries(at) : null
}

function unknownFormulas(workbook: SharedWorkbook, plan: LegacyPlan, names: string[]) {
  const ids = new Map(names.map((name, i) => [name, rowOf(i)]))
  try {
    workbook.evaluate()
  } catch {
    return []
  }
  return plan.formulas.filter(({ sheet, row, col }) => {
    const id = ids.get(sheet)
    return id !== undefined && workbook.shown(id, rowOf(row - 1), rowOf(col - 1)) === '#NAME?'
  })
}

function tabNames(saved: ImportedWorkbook, plan: LegacyPlan): string[] {
  return Object.keys(saved.sheet.sheets).map((from) => plan.renamed[from] ?? from)
}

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
      tabs: tabs.map(({ name, rows, cols }, i) => ({
        id: ids[i]!,
        name,
        alive: 1,
        rows: [[0, 1, rows, 1]],
        cols: [[0, 1, cols, 1]],
      })),
    },
    chunks: {},
  }
  if (dayFirst) copy.head.dateOrder = 'dmy'
  const workbook = new SharedWorkbook(copy, () => copy)
  tabs.forEach((tab, i) => {
    const id = ids[i]!
    const view = tab.view ?? {}
    if (!workbook.typeNew(id, tab.cells)) return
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
