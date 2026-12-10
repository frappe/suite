import { DEFAULT_TOTAL_COLS, DEFAULT_TOTAL_ROWS } from '../core/view-model'
import type { Grid } from './grid'
import { fromRuns, GRID, runsHave, sortedRuns, type Axis, type Line, type Run } from './ids'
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
  type Json,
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
  taken?: Partial<Record<Axis, Run[]>>
  sizes?: { before: ObjectValue; after: ObjectValue }
}

interface Ledger {
  added: Set<string>
  deleted: Set<string>
  undone: Set<string>
  kept: number
}

type Ledgers = Record<Axis, Ledger>

interface Restored {
  axis: Axis
  ids: readonly Run[]
  inside?: number
  kept?: number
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

const AXES = ['row', 'col'] as const
const LEDGER_SETS = ['added', 'deleted', 'undone'] as const

function extentIn(value: ObjectValue | null | undefined, axis: Axis): number {
  const held = value?.[EXTENT_FIELD[axis]]
  return typeof held === 'number' && held > 0 ? held : NEW_EXTENT[axis]
}

const fieldOf = (value: unknown, name: string): unknown =>
  value && typeof value === 'object' && !Array.isArray(value)
    ? Object.entries(value).find(([key]) => key === name)?.[1]
    : undefined

const isRun = (run: unknown): run is Run =>
  Array.isArray(run) && run.length === 3 && run.every((part) => typeof part === 'number')

function ledgerIn(value: ObjectValue | null | undefined, axis: Axis): Ledger {
  const counted = fieldOf(value?.counted, axis)
  const ids = (name: string) => {
    const runs = fieldOf(counted, name)
    return new Set(Array.isArray(runs) && runs.every(isRun) ? fromRuns(runs) : [])
  }
  const kept = fieldOf(counted, 'kept')
  return {
    added: ids('added'),
    deleted: ids('deleted'),
    undone: ids('undone'),
    kept: typeof kept === 'number' && kept > 0 ? kept : 0,
  }
}

function countedOf(ledgers: Ledgers): Json | null {
  const parts = AXES.flatMap((axis) => {
    const ledger = ledgers[axis]
    const part: Record<string, Json> = {}
    for (const name of LEDGER_SETS) if (ledger[name].size) part[name] = sortedRuns(ledger[name])
    if (ledger.kept) part.kept = ledger.kept
    return Object.keys(part).length ? [[axis, part] as const] : []
  })
  return parts.length ? Object.fromEntries(parts) : null
}

const sizeIn = (axis: Axis, size: number) => Math.min(Math.max(Math.round(size), 1), GRID[axis])

function grownBy(
  inside: number | undefined,
  kept: number,
  dead: readonly { slot: number; count: number }[],
  end: number,
): number {
  const realEnd = inside === undefined ? end : Math.max(0, end - kept)
  let [surelyInside, maybeInside] = [0, 0]
  for (const { slot, count } of dead) {
    if (slot < realEnd) surelyInside += count
    if (slot <= realEnd) maybeInside += count
  }
  if (inside === undefined) return maybeInside
  return realEnd - end + Math.min(Math.max(inside, surelyInside), maybeInside)
}

function idsFrom(line: Line, from: number, count: number, skip: ReadonlySet<string>): string[] {
  const out: string[] = []
  let at = from
  while (out.length < count) {
    const ids = fromRuns(line.between(at, at + count - out.length - 1))
    if (!ids.length) break
    at += ids.length
    for (const id of ids) if (!skip.has(id)) out.push(id)
  }
  return out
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

  putExtent({ sheet, value, before, added, taken }: PutStep): PutResult {
    const tab = this.grid.lists.tab(sheet)
    const view = this.grid.view(sheet)
    if (!tab || !view) return { status: 'skip' }
    const was = this.items.get(`${sheet}/extent`)?.value ?? null
    const now = this.extent(sheet)
    const ledgers = this.ledgers(sheet)
    const next = { ...now }
    const by = (axis: Axis) => extentIn(value, axis) - extentIn(before, axis)
    let used: Record<Axis, number> | null = null
    const usedEnd = (axis: Axis) => (used ??= this.grid.dataEnd(view, true))[axis]
    const credited: Partial<Record<Axis, Run[]>> = {}
    const takenBack: Partial<Record<Axis, Run[]>> = {}
    for (const axis of AXES) {
      const line = axis === 'row' ? tab.rows : tab.cols
      const ledger = ledgers[axis]
      const undoes = added?.[axis]
      if (undoes) {
        const ids = fromRuns(undoes)
        const back = ids.filter((id) => ledger.added.has(id))
        for (const id of ids) {
          ledger.added.delete(id)
          if (ledger.deleted.delete(id)) ledger.undone.add(id)
        }
        const target = Math.max(now[axis] - back.length, usedEnd(axis), 0)
        ledger.kept += sizeIn(axis, target) - target
        next[axis] = Math.min(now[axis], target)
        if (back.length) takenBack[axis] = sortedRuns(back)
      } else if (by(axis) < 0) {
        next[axis] = Math.min(now[axis], Math.max(now[axis] + by(axis), usedEnd(axis)))
      } else if (by(axis) > 0 || taken?.[axis]) {
        const end = now[axis] + by(axis)
        const isFree = (id: string) => {
          const at = line.pos(id)
          return at >= 0 && at < end && !ledger.added.has(id)
        }
        const made = fromRuns(taken?.[axis] ?? []).filter(isFree)
        const absorbed = Math.min(ledger.kept, now[axis])
        ledger.kept = 0
        if (by(axis) + absorbed > made.length) {
          const count = by(axis) - made.length + absorbed
          const skip = new Set([...ledger.added, ...made])
          made.push(...idsFrom(line, now[axis] - absorbed, count, skip))
        }
        for (const id of made) ledger.added.add(id)
        next[axis] = end
        if (made.length) credited[axis] = sortedRuns(made)
      }
    }
    const wrote = this.setExtent(sheet, next, ledgers)
    const sizeOf = ({ row, col }: Record<Axis, number>) => ({ rows: row, cols: col })
    const sizes = { before: sizeOf(now), after: sizeOf(this.extent(sheet)) }
    if (!wrote) return { status: 'same', sizes }
    return {
      status: 'write',
      was,
      sizes,
      ...(Object.keys(credited).length && { added: credited }),
      ...(Object.keys(takenBack).length && { taken: takenBack }),
    }
  }

  linesDeleted(sheet: string, axis: Axis, inside: readonly string[]): number {
    const now = this.extent(sheet)
    const ledgers = this.ledgers(sheet)
    const ledger = ledgers[axis]
    const target = now[axis] - inside.length
    const kept = sizeIn(axis, target) - target
    ledger.kept += kept
    for (const id of inside) if (ledger.added.delete(id)) ledger.deleted.add(id)
    this.setExtent(sheet, { ...now, [axis]: target }, ledgers)
    return kept
  }

  linesRestored(
    sheet: string,
    { axis, ids, inside, kept = 0 }: Restored,
    dead: readonly { slot: number; count: number }[],
  ): void {
    const tab = this.grid.lists.tab(sheet)
    if (!tab) return
    const now = this.extent(sheet)
    const ledgers = this.ledgers(sheet)
    const ledger = ledgers[axis]
    const back = fromRuns(ids)
    const lost = back.filter((id) => ledger.undone.delete(id)).length
    const stillKept = Math.min(kept, ledger.kept)
    ledger.kept -= stillKept
    const counted = inside === undefined ? undefined : Math.max(0, inside - lost)
    const size = { ...now, [axis]: now[axis] + grownBy(counted, stillKept, dead, now[axis]) }
    const line = axis === 'row' ? tab.rows : tab.cols
    for (const id of back) {
      if (!ledger.deleted.delete(id)) continue
      const at = line.pos(id)
      if (at >= 0 && at < size[axis]) ledger.added.add(id)
    }
    this.setExtent(sheet, size, ledgers)
  }

  private ledgers(sheet: string): Ledgers {
    const value = this.items.get(`${sheet}/extent`)?.value
    return { row: ledgerIn(value, 'row'), col: ledgerIn(value, 'col') }
  }

  private setExtent(sheet: string, next: Record<Axis, number>, ledgers?: Ledgers): boolean {
    const held = this.items.get(`${sheet}/extent`)?.value
    const now = this.extent(sheet)
    const [rows, cols] = AXES.map((axis) => sizeIn(axis, next[axis]))
    const counted = ledgers ? countedOf(ledgers) : held?.counted
    const isSame = canonical(held?.counted ?? null) === canonical(counted ?? null)
    if (rows === now.row && cols === now.col && isSame) return false
    const value: ObjectValue = { rows, cols, ...(counted != null && { counted }) }
    this.store(`${sheet}/extent`, { type: 'extent', sheet, value })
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
