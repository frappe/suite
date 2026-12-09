import { DEFAULT_TOTAL_COLS, DEFAULT_TOTAL_ROWS } from '../core/view-model'
import type { Grid } from './grid'
import { fromRuns, GRID, runsHave, type Axis, type Run } from './ids'
import { boxIn } from './lists'
import {
  fromIds,
  hasDead,
  isFormula,
  movedRange,
  pointTo,
  toIds,
  type CellText,
  type Shift,
} from './refs'
import {
  sortedRows,
  type CellRange,
  type DateOrder,
  type DateOrderStep,
  type HeldObject,
  type NameStep,
  type ObjectType,
  type ObjectValue,
  type PutStep,
  type SortStep,
} from './steps'

export type Outcome = 'write' | 'same' | 'skip'
export type Box = [row: number, col: number, lastRow: number, lastCol: number]

interface SheetObject {
  type: ObjectType
  sheet: string
  value: ObjectValue
}

interface PutResult {
  status: Outcome
  was?: ObjectValue | null
  added?: Partial<Record<Axis, Run[]>>
  sizes?: { before: ObjectValue; after: ObjectValue }
}

export interface NameResult {
  status: Outcome
  was?: CellText | null
}

export interface DefinedName {
  name: string
  refersTo: CellText
}

const ONE_PER_TAB: ReadonlySet<ObjectType> = new Set<ObjectType>([
  'defaultSize',
  'extent',
  'filter',
  'freeze',
  'gridlines',
  'lock',
  'tabColor',
])
const ONE_PER_CELL: ReadonlySet<ObjectType> = new Set<ObjectType>(['comment', 'validation'])
const EXTENT_FIELD = { row: 'rows', col: 'cols' } as const
const NEW_EXTENT: Record<Axis, number> = { row: DEFAULT_TOTAL_ROWS, col: DEFAULT_TOTAL_COLS }

function extentIn(value: ObjectValue | null | undefined, axis: Axis): number {
  const held = value?.[EXTENT_FIELD[axis]]
  return typeof held === 'number' && held > 0 ? held : NEW_EXTENT[axis]
}

export function canonical(value: unknown): string {
  return JSON.stringify(value, (_, part: unknown) =>
    part && typeof part === 'object' && !Array.isArray(part)
      ? Object.fromEntries(Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)))
      : part,
  )
}

const byName = <Value>(a: [string, Value], b: [string, Value]) => (a[0] < b[0] ? -1 : 1)

export class Objects {
  dateOrder: DateOrder | null = null
  private items = new Map<string, SheetObject>()
  private names = new Map<string, DefinedName>()
  private inCell = new Map<string, string>()

  constructor(private grid: Grid) {}

  get(id: string): SheetObject | undefined {
    return this.items.get(id)
  }

  on(sheet: string): HeldObject[] {
    return [...this.items]
      .filter(([, item]) => item.sheet === sheet)
      .sort(byName)
      .map(([id, { type, value }]) => [id, type, value])
  }

  range(sheet: string, range: CellRange): Box | null {
    const tab = this.grid.lists.tab(sheet)
    return tab ? boxIn(tab, range) : null
  }

  put(step: PutStep): PutResult {
    const { sheet, type } = step
    if (!this.grid.lists.tab(sheet)) return { status: 'skip' }
    const id = ONE_PER_TAB.has(type) ? `${sheet}/${type}` : step.id
    const held = this.items.get(id)?.value ?? null
    const was = held?.range && !this.range(sheet, held.range) ? null : held
    const value = this.withIds(sheet, step.value)
    if (!this.same(sheet, was, step.before))
      return { status: this.same(sheet, was, value) ? 'same' : 'skip' }
    if (value?.range && !this.hasRoom(id, sheet, type, value.range)) return { status: 'skip' }
    this.store(id, value && { type, sheet, value })
    return { status: 'write', was }
  }

  extent(sheet: string): Record<Axis, number> {
    const value = this.items.get(`${sheet}/extent`)?.value
    return { row: extentIn(value, 'row'), col: extentIn(value, 'col') }
  }

  resize(sheet: string, axis: Axis, by: number): number {
    const now = this.extent(sheet)
    this.setExtent(sheet, { ...now, [axis]: now[axis] + by })
    return this.extent(sheet)[axis] - now[axis]
  }

  putExtent({ sheet, value, before, added }: PutStep): PutResult {
    const tab = this.grid.lists.tab(sheet)
    const view = this.grid.view(sheet)
    if (!tab || !view) return { status: 'skip' }
    const was = this.items.get(`${sheet}/extent`)?.value ?? null
    const now = this.extent(sheet)
    const lineOf = (axis: Axis) => (axis === 'row' ? tab.rows : tab.cols)
    const by = (axis: Axis) => extentIn(value, axis) - extentIn(before, axis)
    const used = by('row') < 0 || by('col') < 0 ? this.grid.dataEnd(view, true) : now
    const next = (axis: Axis) => {
      if (by(axis) >= 0) return now[axis] + by(axis)
      const line = lineOf(axis)
      const gone = fromRuns(added?.[axis] ?? []).filter((id) => line.pos(id) < 0).length
      return Math.min(now[axis], Math.max(now[axis] + by(axis) + gone, used[axis]))
    }
    const made: Partial<Record<Axis, Run[]>> = {}
    for (const axis of ['row', 'col'] as const) {
      const ids = by(axis) > 0 ? lineOf(axis).between(now[axis], now[axis] + by(axis) - 1) : []
      if (ids.length) made[axis] = ids
    }
    const wrote = this.setExtent(sheet, { row: next('row'), col: next('col') })
    const sizeOf = ({ row, col }: Record<Axis, number>) => ({ rows: row, cols: col })
    const sizes = { before: sizeOf(now), after: sizeOf(this.extent(sheet)) }
    if (!wrote) return { status: 'same', sizes }
    return { status: 'write', was, sizes, ...(Object.keys(made).length && { added: made }) }
  }

  private setExtent(sheet: string, next: Record<Axis, number>): boolean {
    const now = this.extent(sheet)
    const [rows, cols] = (['row', 'col'] as const).map((axis) =>
      Math.min(Math.max(Math.round(next[axis]), 1), GRID[axis]),
    )
    if (rows === now.row && cols === now.col) return false
    this.store(`${sheet}/extent`, { type: 'extent', sheet, value: { rows, cols } })
    return true
  }

  putDateOrder({ value, before }: DateOrderStep): PutResult {
    const held = this.dateOrder
    const order = value?.order ?? null
    if (held !== (before?.order ?? null)) return { status: held === order ? 'same' : 'skip' }
    this.grid.journal?.push(() => (this.dateOrder = held))
    this.dateOrder = order
    return { status: 'write', was: held && { order: held } }
  }

  restore(sheet: string, objects: readonly HeldObject[]): void {
    for (const [id, type, value] of objects) {
      const held = this.withIds(sheet, value)
      if (held) this.store(id, { type, sheet, value: held })
    }
  }

  duplicate(from: string, to: string): void {
    for (const [id, type, value] of this.on(from)) {
      const copyId = ONE_PER_TAB.has(type) ? `${to}/${type}` : `${to}/${id}`
      const { formula } = value
      const copy = formula === undefined ? value : { ...value, formula: pointTo(formula, from, to) }
      this.store(copyId, { type, sheet: to, value: copy })
    }
  }

  dropTab(sheet: string): void {
    for (const [id] of this.on(sheet)) this.store(id, null)
  }

  sort(step: SortStep): void {
    const moves = sortedRows(step)
    for (const [id, item] of [...this.items]) {
      const value = sortedObject(item.value, item.type, item.sheet, step, moves)
      if (value !== item.value) this.store(id, { ...item, value })
    }
  }

  follow(next: (text: CellText, tab: string | null) => CellText, shift: Shift | null): void {
    for (const defined of this.names.values()) defined.refersTo = next(defined.refersTo, null)
    for (const item of this.items.values()) {
      const { formula, range } = item.value
      if (formula !== undefined) item.value = { ...item.value, formula: next(formula, item.sheet) }
      if (range && shift?.step.sheet === item.sheet) item.value = movedObject(item.value, shift)
    }
    this.nameCells()
  }

  name(step: NameStep): NameResult {
    const key = step.name.toLowerCase()
    const toKey = (step.to ?? step.name).toLowerCase()
    const held = this.names.get(key)
    const now = held ? this.text(held.refersTo, null).slice(1) : null
    if (now !== step.before)
      return { status: step.to == null && now === step.formula ? 'same' : 'skip' }
    if (toKey !== key && this.names.has(toKey)) return { status: 'skip' }
    const was = held?.refersTo ?? null
    this.names.delete(key)
    if (step.formula === null) {
      if (held) this.grid.engine.deleteName(held.name)
      return { status: 'write', was }
    }
    const refersTo = this.nameRefers(step.formula)
    const name = step.to ?? held?.name ?? step.name
    this.names.set(toKey, { name, refersTo })
    if (held && held.name !== name)
      this.grid.engine.updateName(held.name, name, this.text(refersTo, null).slice(1))
    this.nameCells()
    return { status: 'write', was }
  }

  nameCells(): void {
    const { engine } = this.grid
    const known = engine.names()
    for (const [key, { name, refersTo }] of this.names) {
      const formula = this.text(refersTo, null).slice(1)
      const held = known.get(key)
      if (!held) engine.defineName(name, formula)
      else if (held.formula !== formula) engine.updateName(held.name, held.name, formula)
    }
  }

  definedNames(): DefinedName[] {
    return [...this.names].sort(byName).map(([, defined]) => defined)
  }

  allNames(): { name: string; formula: CellText }[] {
    return [...this.names].sort(byName).map(([, { name, refersTo }]) => {
      const dead = hasDead(refersTo, null, this.grid.lists)
      return { name, formula: dead ? refersTo : this.text(refersTo, null).slice(1) }
    })
  }

  openNames(names: readonly { name: string; formula: CellText }[]): void {
    for (const { name, formula } of names)
      this.names.set(name.toLowerCase(), { name, refersTo: this.nameRefers(formula) })
    this.nameCells()
  }

  plain(sheet: string): HeldObject[] {
    return this.on(sheet).map(([id, type, value]) => {
      const { formula } = value
      if (formula === undefined || hasDead(formula, sheet, this.grid.lists))
        return [id, type, value]
      return [id, type, { ...value, formula: this.text(formula, sheet) }]
    })
  }

  private nameRefers(formula: CellText): CellText {
    return typeof formula === 'string' ? toIds(`=${formula}`, null, this.grid.lists) : formula
  }

  private text(formula: CellText, sheet: string | null): string {
    return fromIds(formula, sheet, this.grid.lists)
  }

  private withIds(sheet: string, value: ObjectValue | null): ObjectValue | null {
    if (!isFormula(value?.formula)) return value
    return { ...value, formula: toIds(value.formula, sheet, this.grid.lists) }
  }

  private same(sheet: string, a: ObjectValue | null, b: ObjectValue | null): boolean {
    if (!a || !b) return a === b
    const now = ({ range, formula, ...rest }: ObjectValue) =>
      canonical([
        rest,
        formula === undefined ? null : this.text(formula, sheet),
        range ? this.range(sheet, range) : null,
      ])
    return now(a) === now(b)
  }

  private hasRoom(id: string, sheet: string, type: ObjectType, range: CellRange): boolean {
    const box = this.range(sheet, range)
    if (ONE_PER_CELL.has(type)) {
      const other = this.inCell.get(cellKey(type, sheet, range))
      return !!box && (other === undefined || other === id)
    }
    if (type !== 'merge') return true
    return !!box && !this.merges(sheet).some((m) => m.id !== id && overlap(m.box, box))
  }

  merges(sheet: string): { id: string; box: Box }[] {
    return [...this.items].flatMap(([id, item]) => {
      if (item.sheet !== sheet || item.type !== 'merge' || !item.value.range) return []
      const box = this.range(sheet, item.value.range)
      return box ? { id, box } : []
    })
  }

  private store(id: string, item: SheetObject | null): void {
    const was = this.items.get(id)
    this.grid.journal?.push(() => this.store(id, was ?? null))
    if (was?.value.range && ONE_PER_CELL.has(was.type)) {
      const key = cellKey(was.type, was.sheet, was.value.range)
      if (this.inCell.get(key) === id) this.inCell.delete(key)
    }
    if (item?.value.range && ONE_PER_CELL.has(item.type))
      this.inCell.set(cellKey(item.type, item.sheet, item.value.range), id)
    if (item) this.items.set(id, item)
    else this.items.delete(id)
  }
}

const cellKey = (type: ObjectType, sheet: string, range: CellRange) =>
  `${type}|${sheet}|${range[0]}|${range[1]}`

const overlap = (a: Box, b: Box) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3]

export function sortedObject(
  value: ObjectValue,
  type: ObjectType,
  sheet: string,
  step: SortStep,
  moves = sortedRows(step),
): ObjectValue {
  const { range } = value
  if (sheet !== step.sheet || !range || !ONE_PER_CELL.has(type)) return value
  const [row, col, lastRow, lastCol] = range
  const to = row === lastRow && col === lastCol ? moves.get(row)?.to : undefined
  if (to === undefined || (step.cols && !runsHave(step.cols, col))) return value
  return { ...value, range: [to, col, to, lastCol] }
}

export function movedObject(value: ObjectValue, shift: Shift): ObjectValue {
  if (!value.range) return value
  const [row, col, lastRow, lastCol] = value.range
  if (shift.step.axis === 'row') {
    const [a, b] = movedRange(shift, row, lastRow)
    return { ...value, range: [a, col, b, lastCol] }
  }
  const [a, b] = movedRange(shift, col, lastCol)
  return { ...value, range: [row, a, lastRow, b] }
}
