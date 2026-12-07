import { dateOrderIn, fromDayFirst } from '../core/date-order'
import type { MergeSlice } from '../engine/merge'
import { parseCellId } from '../utils/cells'
import { planLegacySheet } from '../utils/legacy-sheet'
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
  formats?: Record<string, { cells: Record<string, Style> }> | null
  merge?: Record<string, Pick<MergeSlice, 'masterMap'>> | null
  view?: Record<string, ImportedView> | null
  time_zone?: string
}

interface ImportedTab {
  id: string
  from: string
  name: string
  cells: CellEdit[]
  rows: number
  cols: number
}

export const rowOf = (at: number) => `0.${at + 1}`
export const runsOf = (positions: Iterable<number>): Run[] =>
  toRuns(Array.from(positions, rowOf).toSorted((a, b) => Number(a.slice(2)) - Number(b.slice(2))))

export function grouped<Value>(entries: Iterable<[at: number, value: Value]>) {
  const groups = new Map<string, { value: Value; at: number[] }>()
  for (const [at, value] of entries) {
    const key = JSON.stringify(value)
    const group = groups.get(key) ?? { value, at: [] }
    groups.set(key, group)
    group.at.push(at)
  }
  return groups.values()
}

export function sizeSteps(sheet: string, view: ImportedView): Step[] {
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

export function formatSteps(sheet: string, cells: Record<string, Style>): Step[] {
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

export function objectSteps(
  sheet: string,
  view: ImportedView,
  merges: MergeSlice['masterMap'],
): Step[] {
  const steps: Step[] = []
  const put = (type: ObjectType, value: ObjectValue) =>
    steps.push({ op: 'put', sheet, type, id: `${sheet}/${steps.length}`, value, before: null })
  const { freezeRows = 0, freezeCols = 0, defaultRowH, defaultColW } = view
  if (freezeRows || freezeCols) put('freeze', { rows: freezeRows, cols: freezeCols })
  const sizes: ObjectValue = {}
  if (defaultRowH) sizes.row = defaultRowH
  if (defaultColW) sizes.col = defaultColW
  if (defaultRowH || defaultColW) put('defaultSize', sizes)
  for (const { r, c, rowSpan, colSpan } of Object.values(merges))
    put('merge', {
      range: [rowOf(r), rowOf(c), rowOf(r + rowSpan - 1), rowOf(c + colSpan - 1)],
    })
  return steps
}

export function importWorkbook(saved: ImportedWorkbook): SharedWorkbook {
  const order = dateOrderIn(saved.time_zone ?? '')
  const plan = planLegacySheet(saved.sheet, order === 'dmy' ? fromDayFirst : undefined)
  if (!plan) throw new Error('The import has no sheets')
  const tabs = Object.keys(saved.sheet.sheets).map((from, i): ImportedTab => ({
    id: `0.${i + 1}`,
    from,
    name: plan.renamed[from] ?? from,
    cells: [],
    rows: NEW_TAB.row,
    cols: NEW_TAB.col,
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

  const copy: SavedCopy = {
    head: {
      schema: 1,
      engine: '0.9.0',
      rev: 0,
      locale: 'en',
      names: [],
      styles: [null],
      cells: 0,
      tabs: tabs.map(({ id, name, rows, cols }) => ({
        id,
        name,
        alive: 1,
        rows: [[0, 1, rows, 1]],
        cols: [[0, 1, cols, 1]],
      })),
    },
    chunks: {},
  }
  if (order === 'dmy') copy.head.dateOrder = order
  const workbook = new SharedWorkbook(copy, () => copy)
  for (const { id, from, cells } of tabs) {
    const view = saved.view?.[from] ?? {}
    const steps: Step[] = [
      { op: 'set', sheet: id, cells },
      ...formatSteps(id, saved.formats?.[from]?.cells ?? {}),
      ...sizeSteps(id, view),
      ...objectSteps(id, view, saved.merge?.[from]?.masterMap ?? {}),
    ]
    workbook.apply({ ops: steps })
  }
  return workbook
}
