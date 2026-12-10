import { gunzipSync } from 'node:zlib'

import {
  checked,
  checkReadSize,
  checkValues,
  INPUT_MAX,
  placer,
  Refusal,
  refuse,
  SHEETS_MAX,
  shownSheets,
  startCell,
  VALUES_MAX,
  type TypedSheet,
  type Value,
  type Write,
} from '../collab/agent'
import { inProcessClient } from '../collab/conversion'
import { dateOrderIn, fromDayFirst, toDayFirst } from '../core/date-order'
import { detectHyperlink, isAutoLinkText } from '../engine/links'
import { colLabel } from '../utils/cells'
import { MAX_COL, MAX_ROW, validSheetName } from '../utils/legacy-sheet'
import type { SavedCopy } from './copy'
import { openFast } from './fastFile'
import { fromRuns, Line, NEW_TAB, toRuns, type Axis } from './ids'
import type { Tab } from './lists'
import { cellsIn, openParts, unpacked } from './nextCopy'
import type { Change, DateOrder, FormatStep, Step } from './steps'
import { APPLY_VERSION } from './version'
import { SharedWorkbook } from './workbook'

interface Asked {
  revs: number[]
  fast?: true
}

interface WriteRequest extends Asked {
  kind: 'write'
  write: unknown
  browser: number
  isNew: boolean
}

export type AgentRequest = WriteRequest | (Asked & { kind: 'read' | 'values' })

function openedFast({ head }: SavedCopy, fast: Uint8Array | undefined) {
  if (!fast) return null
  try {
    return openFast(head, gunzipSync(fast), APPLY_VERSION)
  } catch {
    return null
  }
}

const KEEPS_CELLS = new Set<Step['op']>(['format', 'size', 'insert', 'name'])

class Touched {
  readonly cells = new Set<string>()
  readonly lines = new Set<string>()
  readonly tabs = new Set<string>()
  private readonly dropped = new Map<string, Record<Axis, number>>()

  cell(sheet: string, r: string, c: string) {
    this.cells.add(`${sheet} ${r} ${c}`)
  }

  drop(sheet: string, axis: Axis, ids: readonly string[]) {
    for (const id of ids) this.lines.add(`${sheet} ${axis} ${id}`)
    const count = this.dropped.get(sheet) ?? { row: 0, col: 0 }
    count[axis] += ids.length
    this.dropped.set(sheet, count)
  }

  droppedIn(sheet: string): Record<Axis, number> {
    return this.dropped.get(sheet) ?? { row: 0, col: 0 }
  }

  keeps(sheet: string, r: string, c: string): boolean {
    return (
      !this.cells.has(`${sheet} ${r} ${c}`) &&
      !this.lines.has(`${sheet} row ${r}`) &&
      !this.lines.has(`${sheet} col ${c}`)
    )
  }
}

function touchedBy(changes: readonly Change[]): Touched | null {
  const touched = new Touched()
  for (const { ops } of changes)
    for (const step of ops) {
      if (step.op === 'set' || step.op === 'paste') {
        if ('cells' in step) for (const [r, c] of step.cells) touched.cell(step.sheet, r, c)
        else
          for (const r of fromRuns(step.rows))
            for (const c of fromRuns(step.cols)) touched.cell(step.sheet, r, c)
        const { cut } = step
        if (cut) for (const [r, c] of cut.cells) touched.cell(cut.sheet, r, c)
      } else if (step.op === 'delete') touched.drop(step.sheet, step.axis, fromRuns(step.ids))
      else if (step.op === 'restore') {
        for (const [r, c] of step.cells) touched.cell(step.sheet, r, c)
      } else if (step.op === 'tab') {
        if (step.do === 'delete') touched.tabs.add(step.sheet)
      } else if (step.op === 'put') {
        if (step.type === 'pivot' || step.type === 'slicer') return null
      } else if (!KEEPS_CELLS.has(step.op)) return null
    }
  return touched
}

function checkSavedSize(kind: 'read' | 'values', copy: SavedCopy, changes: readonly Change[]) {
  const touched = touchedBy(changes)
  if (!touched) return
  let values = 0
  const live = copy.head.tabs.filter((tab) => tab.alive && !touched.tabs.has(tab.id))
  const tabs = live.map((tab) => {
    const rows = new Line(tab.rows)
    const dropped = touched.droppedIn(tab.id)
    const widths = new Map<number, number>()
    for (const { row, at, col, text } of cellsIn(copy, tab)) {
      if (text === '' || !col || !touched.keeps(tab.id, row, col)) continue
      const saved = rows.pos(row)
      if (saved < 0) continue
      values++
      const pos = Math.max(0, saved - dropped.row)
      widths.set(pos, Math.max(widths.get(pos) ?? 0, at + 1 - dropped.col))
    }
    return widths
  })
  if (kind === 'values' && values > VALUES_MAX) refuse('too_many_values')
  if (kind === 'read') checkReadSize(tabs)
}

export async function agentRequest(request: AgentRequest, parts: readonly Uint8Array[]) {
  const fast = request.fast ? parts.at(-1) : undefined
  const {
    copy,
    changes: packed,
    oldCopy,
  } = openParts(fast ? parts.slice(0, -1) : parts, request.revs.length)
  const changes: Change[] = packed.map(unpacked)
  try {
    if (request.kind !== 'write') checkSavedSize(request.kind, copy, changes)
    const workbook = new SharedWorkbook(openedFast(copy, fast) ?? copy, oldCopy)
    for (const change of changes) workbook.apply(change)
    if (request.kind === 'write')
      return { ops: new AgentWrite(workbook, request).steps(checked(request.write)) }
    if (request.kind === 'values' && workbook.hasTypedOver(VALUES_MAX)) refuse('too_many_values')
    const typed = typedSheets(workbook)
    return { sheets: request.kind === 'read' ? typed : await valuesOf(workbook, typed) }
  } catch (error) {
    if (error instanceof Refusal) return { refused: error.refused }
    throw error
  }
}

function typedSheets(workbook: SharedWorkbook): TypedSheet[] {
  checkReadSize(workbook.lists.live().map((tab) => workbook.typedWidths(tab.id)))
  const place = placer()
  const asTyped = workbook.dateOrder === 'dmy' ? toDayFirst : (text: string) => text
  return workbook.lists.live().map((tab) => {
    const rows: string[][] = []
    for (const { row, col, text } of workbook.typedCells(tab.id))
      place(rows, row, col, asTyped(text))
    return { name: tab.name, rows }
  })
}

async function valuesOf(workbook: SharedWorkbook, typed: TypedSheet[]) {
  checkValues(typed)
  const tabs = new Map(workbook.lists.live().map((tab) => [tab.name, tab]))
  const formatAt = (sheet: string, row: number, col: number) => {
    const tab = tabs.get(sheet)
    const style = tab && workbook.style(tab.id, tab.rows.at(row) ?? '', tab.cols.at(col) ?? '')
    return typeof style?.numberFormat === 'string' ? style.numberFormat : undefined
  }
  workbook.evaluate()
  const client = await inProcessClient(workbook.engineBytes())
  try {
    return await shownSheets(client, typed, formatAt, workbook.dateOrder === 'dmy')
  } finally {
    client.terminate()
  }
}

class AgentWrite {
  private readonly ops: Step[] = []
  private lastId = 0

  private readonly browser: number
  private empty: Tab | undefined
  private dateOrder: DateOrder

  constructor(
    private workbook: SharedWorkbook,
    { browser, isNew }: WriteRequest,
  ) {
    this.browser = browser
    this.dateOrder = workbook.dateOrder
    this.empty = isNew ? workbook.lists.live()[0] : undefined
  }

  steps(write: Write): Step[] {
    if (write.kind === 'sheets') {
      if (write.timeZone) this.setDateOrder(dateOrderIn(write.timeZone))
      this.addSheets(write.sheets)
    } else {
      const tab = this.workbook.lists.named(write.sheet) ?? refuse('no_sheet', write.sheet)
      if (write.kind === 'heights') this.setHeights(tab, write.start - 1, write.heights)
      else if (write.kind === 'cells') this.type(tab, startCell(write.start, tab.name), write.rows)
      else this.type(tab, { row: this.workbook.rowsUsed(tab.id), col: 0 }, write.rows)
    }
    return this.ops
  }

  private setDateOrder(order: DateOrder) {
    if (order === this.workbook.dateOrder) return
    const id = 'dateOrder'
    this.ops.push({ op: 'put', sheet: null, type: id, id, value: { order }, before: null })
    this.dateOrder = order
  }

  private textOf(value: Value): string {
    if (typeof value === 'boolean') return value ? 'TRUE' : 'FALSE'
    const text = value === null ? '' : String(value)
    return this.dateOrder === 'dmy' ? fromDayFirst(text) : text
  }

  private addSheets(sheets: { name: string; rows: Value[][] }[]) {
    const others = this.workbook.lists.live().filter((tab) => tab !== this.empty)
    const taken = new Set(others.map((tab) => tab.name.toLowerCase()))
    if (taken.size + sheets.length > SHEETS_MAX) refuse('too_many_sheets')
    for (const { name, rows } of sheets) {
      if (!validSheetName(name)) refuse('name', name)
      if (taken.has(name.toLowerCase())) refuse('taken', name)
      taken.add(name.toLowerCase())
      const sheet = this.addTab(name)
      const cells = rows.flatMap((values, r) =>
        values.flatMap((value, c) => {
          const text = this.textOf(value)
          if (r >= NEW_TAB.row || c >= NEW_TAB.col) refuse('past_grid', name)
          if (text.length > INPUT_MAX) refuse('too_long', name, colLabel(c) + (r + 1))
          return text ? [{ r: `0.${r + 1}`, c: `0.${c + 1}`, text }] : []
        }),
      )
      this.set(sheet, cells)
    }
  }

  private addTab(name: string): string {
    if (this.empty) {
      const { id: sheet, name: was } = this.empty
      this.empty = undefined
      if (name !== was) this.ops.push({ op: 'tab', do: 'rename', sheet, name, was })
      return sheet
    }
    const sheet = this.newIds(1)
    this.ops.push({ op: 'tab', do: 'add', sheet, name, before: null })
    return sheet
  }

  private newIds(count: number): string {
    this.lastId += count
    return `${this.browser}.${this.lastId - count + 1}`
  }

  private set(sheet: string, cells: { r: string; c: string; text: string }[]) {
    if (!cells.length) return
    this.ops.push({
      op: 'set',
      sheet,
      cells: cells.map(({ r, c, text }) => [r, c, text, null, null]),
    })
    this.link(sheet, cells)
  }

  private link(sheet: string, cells: { r: string; c: string; text: string }[]) {
    const linked = new Map<string, FormatStep['ranges']>()
    const unlinked: FormatStep['ranges'] = []
    for (const { r, c, text } of cells) {
      const url = detectHyperlink(text)
      const had = this.workbook.style(sheet, r, c).hyperlink
      const range: FormatStep['ranges'][number] = [toRuns([r]), toRuns([c])]
      if (url && url !== had) {
        const ranges = linked.get(url) ?? []
        ranges.push(range)
        linked.set(url, ranges)
      }
      const wasAutoLink =
        typeof had === 'string' && isAutoLinkText(this.workbook.cellText(sheet, r, c), had)
      if (!url && wasAutoLink) unlinked.push(range)
    }
    for (const [url, ranges] of linked)
      this.ops.push({ op: 'format', sheet, ranges, set: { hyperlink: url } })
    if (unlinked.length)
      this.ops.push({ op: 'format', sheet, ranges: unlinked, set: {}, unset: ['hyperlink'] })
  }

  private reach(tab: Tab, axis: Axis, length: number) {
    const line = axis === 'row' ? tab.rows : tab.cols
    const missing = length - line.length
    if (missing <= 0) return (pos: number) => line.at(pos) ?? ''
    const first = this.lastId + 1
    this.newIds(missing)
    const ids: [number, number, number] = [this.browser, first, missing]
    this.ops.push({ op: 'insert', sheet: tab.id, axis, ids, before: null })
    return (pos: number) => line.at(pos) ?? `${this.browser}.${first + pos - line.length}`
  }

  private type(tab: Tab, at: { row: number; col: number }, rows: Value[][]) {
    const refusedAt = this.covered(tab)
    const widest = rows.reduce((n, row) => Math.max(n, row.length), 0)
    if (at.row + rows.length > MAX_ROW || at.col + widest > MAX_COL) refuse('past_grid', tab.name)
    const writes = rows.flatMap((values, r) =>
      values.flatMap((value, c) => {
        if (value === null) return []
        const row = at.row + r
        const col = at.col + c
        const text = this.textOf(value)
        const now = this.workbook.cellText(tab.id, tab.rows.at(row) ?? '', tab.cols.at(col) ?? '')
        if (text === (now ?? '')) return []
        const cell = colLabel(col) + (row + 1)
        if (text.length > INPUT_MAX) refuse('too_long', tab.name, cell)
        const reason = refusedAt(row, col)
        if (reason) refuse(reason, tab.name, cell)
        return [{ row, col, text }]
      }),
    )
    if (!writes.length) return
    const rowId = this.reach(tab, 'row', Math.max(...writes.map(({ row }) => row)) + 1)
    const colId = this.reach(tab, 'col', Math.max(...writes.map(({ col }) => col)) + 1)
    this.set(
      tab.id,
      writes.map(({ row, col, text }) => ({ r: rowId(row), c: colId(col), text })),
    )
  }

  private covered(tab: Tab) {
    const objects = this.workbook.objects(tab.id)
    const boxes = objects.flatMap(([, type, { range }]) => {
      const box = range && this.workbook.range(tab.id, range)
      return box && (type === 'merge' || type === 'protectedRange') ? [{ type, box }] : []
    })
    const isLocked = objects.some(([, type, value]) => type === 'lock' && value.locked === true)
    return (row: number, col: number) => {
      if (isLocked) return 'protected'
      for (const { type, box } of boxes) {
        const [top, left, bottom, right] = box
        if (row < top || row > bottom || col < left || col > right) continue
        if (type === 'protectedRange') return 'protected'
        if (row !== top || col !== left) return 'merged'
      }
      return undefined
    }
  }

  private setHeights(tab: Tab, start: number, heights: (number | null)[]) {
    const wanted = heights.flatMap((height, i) =>
      height === null ? [] : [{ row: start + i, height }],
    )
    if (!wanted.length) return
    const rowId = this.reach(tab, 'row', wanted.at(-1)!.row + 1)
    for (const { row, height } of wanted) {
      const id = rowId(row)
      const { size, manual } = this.workbook.rowSize(tab.id, id)
      if (size === height && manual) continue
      const [browser, first] = id.split('.').map(Number)
      const ids: [number, number, number][] = [[browser!, first!, 1]]
      this.ops.push({
        op: 'size',
        sheet: tab.id,
        axis: 'row',
        ids,
        set: { size: height, manual: true },
      })
    }
  }
}
