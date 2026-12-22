import { fromRuns, runsHave, toRuns, type Axis, type Line, type Run } from '../ids'
import { Lists, type TabLines } from '../lists'
import { movedObject, sortedObject, type Box } from '../objects'
import { carry, isFormula, moveRefs, renameRefs, shiftOf, toIds, type CellText } from '../refs'
import {
  isLayout,
  sortedRows,
  type CellRange,
  type Change,
  type DateOrderStep,
  type FormatStep,
  type LineStep,
  type ObjectValue,
  type PutStep,
  type RestoreTabStep,
  type SizeStep,
  type Step,
  type TabStep,
} from '../steps'
import type { StepResult } from '../workbook'
import type { SortKey } from './types'

export interface SavedChange {
  rev: number
  session: number
  seq: number
  change: Change & { voids?: number }
}

export interface FormCell {
  r: string
  c: string
  text: CellText
  before: CellText
  numFmt: string | null
  numFmtNow?: string
  from?: { r: string; c: string }
  isAgain?: boolean
}

export interface WriteForm {
  op: 'set' | 'paste'
  sheet: string
  cells: FormCell[]
  cut?: { sheet: string; cells: FormCell[] }
}

export interface SortForm {
  op: 'sort'
  sheet: string
  rows: Run[]
  cols: Run[]
  by: SortKey[]
}

interface SortedCell {
  r: string
  c: string
  home: string
  text: CellText
  before: CellText
  isTouched?: boolean
}

export interface UnsortForm {
  op: 'unsort'
  sheet: string
  cols: Run[] | null
  places: string[]
  homes: number[]
  cells: SortedCell[]
  isCrossed?: boolean
}

export interface NameForm {
  op: 'name'
  name: string
  to?: string
  formula: CellText | null
  before: CellText | null
}

export type FormStep =
  | WriteForm
  | SortForm
  | UnsortForm
  | NameForm
  | FormatStep
  | SizeStep
  | LineStep
  | RestoreTabStep
  | (TabStep & { made?: number; mayRename?: boolean })
  | PutStep
  | DateOrderStep
  | { op: 'load'; rev: number }

export type OldTabs = (rev: number) => readonly TabLines[]

export function piecesOf(form: readonly FormStep[], most: number): FormStep[][] {
  const pieces: FormStep[][] = []
  let piece: FormStep[] = []
  let size = 0
  const add = (step: FormStep, chars: number) => {
    if (piece.length && size + chars > most) {
      pieces.push(piece)
      piece = []
      size = 0
    }
    piece.push(step)
    size += chars
  }
  for (const step of form) {
    const chars = JSON.stringify(step).length
    if (chars <= most || !isWrite(step) || step.cut) add(step, chars)
    else for (const [part, partChars] of writeParts(step, most)) add(part, partChars)
  }
  if (piece.length) pieces.push(piece)
  return pieces
}

function writeParts(step: WriteForm, most: number): [WriteForm, number][] {
  const parts: [WriteForm, number][] = []
  const empty = JSON.stringify({ ...step, cells: [] }).length
  let cells: FormCell[] = []
  let size = empty
  for (const cell of step.cells) {
    const chars = JSON.stringify(cell).length + 1
    if (cells.length && size + chars > most) {
      parts.push([{ ...step, cells }, size])
      cells = []
      size = empty
    }
    cells.push(cell)
    size += chars
  }
  if (cells.length) parts.push([{ ...step, cells }, size])
  return parts
}

export const writesAgain = (form: readonly FormStep[]): boolean =>
  form.some((step) => isWrite(step) && step.cells.some(({ isAgain }) => isAgain))

export const isWrite = (step: FormStep): step is WriteForm =>
  step.op === 'set' || step.op === 'paste'

export function sheetsOf(step: FormStep): (string | null)[] {
  const sheet = 'sheet' in step ? step.sheet : null
  return isWrite(step) && step.cut ? [sheet, step.cut.sheet] : [sheet]
}

const WAITING = new Set<string>([
  'insert',
  'delete',
  'move',
  'restore',
  'sort',
  'unsort',
  'tab',
  'name',
  'load',
])

export const waitsForServer = ({ op }: { op: string }): boolean => WAITING.has(op)

export const changesLists = (step: Step): boolean => isLayout(step) || step.op === 'tab'

export function listsAfter(lists: Lists, step: Step, oldTabs: OldTabs): Lists {
  if (!changesLists(step)) return lists
  if (step.op === 'load') return new Lists(oldTabs(step.rev))
  const next = lists.clone()
  next.apply(step)
  return next
}

export const noOldTabs: OldTabs = () => []

export interface Walked {
  step: Step
  before: Lists
  after: Lists
}

export function walkOf(lists: Lists, steps: readonly Step[], oldTabs: OldTabs): Walked[] {
  let at = steps.some(changesLists) ? lists.clone() : lists
  return steps.map((step) => {
    const before = at
    at = listsAfter(before, step, oldTabs)
    return { step, before, after: at }
  })
}

export function namedTabs(step: Step): string[] {
  const named = [
    'sheet' in step ? step.sheet : null,
    'from' in step ? step.from : null,
    'cut' in step ? step.cut?.sheet : null,
  ]
  return named.flatMap((sheet) => (sheet ? [sheet] : []))
}

export function touchedBy(forms: readonly FormStep[][], step: Step, result: StepResult): Wrote {
  const wrote = (result.cells ?? []).filter(({ status }) => status === 'write')
  if (wrote.length && 'sheet' in step && step.sheet !== null)
    for (const form of forms) touch(form, step.sheet, wrote)
  return wrote
}

export const isFollowed = (step: Step, { status }: StepResult): boolean =>
  movesForms(step) && status !== 'skip' && status !== 'stopped'

export function lineOf(lists: Lists, step: { sheet: string; axis: Axis }): Line | undefined {
  return lists.line(step.sheet, step.axis)
}

export function liveRuns(line: Line, runs: readonly Run[]): Run[] {
  return toRuns(fromRuns(runs).filter((id) => line.pos(id) >= 0))
}

export function boxIn(lists: Lists, sheet: string, range: CellRange): Box | null {
  const tab = lists.tab(sheet)
  if (!tab) return null
  const rows = [tab.rows.pos(range[0]), tab.rows.pos(range[2])]
  const cols = [tab.cols.pos(range[1]), tab.cols.pos(range[3])]
  if (Math.min(...rows, ...cols) < 0) return null
  return [Math.min(...rows), Math.min(...cols), Math.max(...rows), Math.max(...cols)]
}

export const isInside = ([top, left, bottom, right]: Box, row: number, col: number) =>
  row >= top && row <= bottom && col >= left && col <= right

export const isHiddenBy = (box: Box, row: number, col: number) =>
  isInside(box, row, col) && (row !== box[0] || col !== box[1])

export function touch(form: FormStep[], sheet: string, wrote: readonly { r: string; c: string }[]) {
  for (const step of form) {
    if (step.op !== 'unsort' || step.sheet !== sheet) continue
    const places = new Set(wrote.map(({ r, c }) => `${r}|${c}`))
    for (const cell of step.cells) if (places.has(`${cell.r}|${cell.c}`)) cell.isTouched = true
  }
}

export function touchLooks(form: FormStep[], step: Step, wrote: Wrote): boolean {
  if (step.op === 'set' || step.op === 'paste') return touchNumFmts(form, step.sheet, wrote)
  return step.op === 'format' ? touchFormats(form, step) : false
}

const sameText = (a: CellText | undefined, b: CellText) =>
  JSON.stringify(a ?? '') === JSON.stringify(b)

function touchNumFmts(form: FormStep[], sheet: string, wrote: Wrote): boolean {
  const byPlace = new Map(wrote.map((cell) => [`${cell.r}|${cell.c}`, cell]))
  let isCut = false
  for (const [i, held] of [...form.entries()].reverse()) {
    if (!isWrite(held) || held.sheet !== sheet) continue
    held.cells = held.cells.flatMap((cell): FormCell[] => {
      const other = byPlace.get(`${cell.r}|${cell.c}`)
      if (cell.numFmtNow === undefined || !other || other.numFmtNow === cell.numFmtNow)
        return [cell]
      if (!sameText(other.now, cell.before)) return [cell]
      isCut = true
      if (sameText(cell.text, cell.before)) return []
      const { numFmtNow: _numFmtNow, ...rest } = cell
      return [{ ...rest, numFmt: other.numFmtNow ?? null }]
    })
    if (!held.cells.length) form.splice(i, 1)
  }
  return isCut
}

function touchFormats(form: FormStep[], step: FormatStep): boolean {
  const props = new Set([...Object.keys(step.set ?? {}), ...(step.unset ?? [])])
  const meets = (r: string, c: string) =>
    step.ranges.some(([rows, cols]) => (!rows || runsHave(rows, r)) && (!cols || runsHave(cols, c)))
  let isCut = false
  const kept: FormatStep[] = []
  for (const held of form) {
    if (held.op !== 'format' || !held.expect || held.sheet !== step.sheet) continue
    const { prop } = held.expect
    if (!props.has(prop)) continue
    const value = step.set?.[prop]
    held.ranges = held.ranges.flatMap(([rows, cols]): FormatStep['ranges'] => {
      if (rows && cols) {
        const rowIds = fromRuns(rows)
        const columns = fromRuns(cols).map((c) => ({ c, ids: rowIds.filter((r) => !meets(r, c)) }))
        if (columns.every(({ ids }) => ids.length === rowIds.length)) return [[rows, cols]]
        isCut = true
        return columns.flatMap(({ c, ids }): FormatStep['ranges'] =>
          ids.length ? [[toRuns(ids), toRuns([c])]] : [],
        )
      }
      const axis: Axis = rows ? 'row' : 'col'
      const all = fromRuns(rows ?? cols ?? [])
      const ids = all.filter((id) => {
        const crossed: Run[][] = []
        for (const [otherRows, otherCols] of step.ranges) {
          const [along, across] = axis === 'row' ? [otherRows, otherCols] : [otherCols, otherRows]
          if (along && !runsHave(along, id)) continue
          if (!across) return false
          crossed.push(across)
        }
        if (value !== undefined)
          for (const across of crossed) {
            const at: [Run[], Run[]] =
              axis === 'row' ? [toRuns([id]), across] : [across, toRuns([id])]
            const set = { [prop]: value }
            kept.push({
              op: 'format',
              sheet: held.sheet,
              ranges: [at],
              set,
              expect: { prop, value },
            })
          }
        return true
      })
      if (ids.length === all.length) return [[rows, cols]]
      isCut = true
      if (!ids.length) return []
      return [rows ? [toRuns(ids), null] : [null, toRuns(ids)]]
    })
  }
  form.push(...kept)
  return isCut
}

export function movesForms(step: Step): boolean {
  return step.op === 'sort' || step.op === 'move' || (step.op === 'name' && step.to != null)
}

export function follow(form: FormStep[], step: Step, before: Lists, after: Lists): void {
  const shift = step.op === 'move' ? shiftOf(step, before, after) : null
  const ids = (text: CellText, sheet: string | null): CellText => {
    if (shift) return moveRefs(text, sheet, shift)
    return step.op === 'name' && step.to != null ? renameRefs(text, step.name, step.to) : text
  }
  const moves = step.op === 'sort' ? sortedRows(step) : null
  const rowMoved = (sheet: string, r: string, c: string | null) => {
    if (step.op !== 'sort' || sheet !== step.sheet) return undefined
    const isCovered = c === null ? !step.cols : !step.cols || runsHave(step.cols, c)
    return isCovered ? moves?.get(r) : undefined
  }
  const cell = (
    held: { r: string; c: string; text: CellText; before: CellText },
    sheet: string,
  ) => {
    const to = rowMoved(sheet, held.r, held.c)
    const next = (text: CellText) =>
      to ? carry(text, sheet, before, { rows: to.by }) : ids(text, sheet)
    ;[held.text, held.before] = [next(held.text), next(held.before)]
    if (to) held.r = to.to
  }
  const value = (held: ObjectValue | null, { type, sheet }: PutStep): ObjectValue | null => {
    if (!held) return held
    let next = held
    if (step.op === 'sort') next = sortedObject(next, type, sheet, step)
    if (shift && shift.step.sheet === sheet) next = movedObject(next, shift)
    return next.formula === undefined ? next : { ...next, formula: ids(next.formula, sheet) }
  }
  for (const held of form) {
    if (isWrite(held)) {
      for (const one of held.cells) cell(one, held.sheet)
      for (const one of held.cut?.cells ?? []) cell(one, held.cut?.sheet ?? '')
    } else if (held.op === 'unsort') {
      for (const one of held.cells) cell(one, held.sheet)
      if (step.op === 'sort' && step.sheet === held.sheet)
        held.isCrossed ||= held.places.some((id) => runsHave(step.rows, id))
    } else if (held.op === 'restore') {
      for (const one of held.cells) one[2] = ids(one[2], held.sheet)
    } else if (held.op === 'name') {
      if (held.formula !== null) held.formula = ids(held.formula, null)
      if (held.before !== null) held.before = ids(held.before, null)
    } else if (held.op === 'put' && held.sheet !== null) {
      held.value = value(held.value, held)
      held.before = value(held.before, held)
    } else if (held.op === 'format') {
      held.ranges = held.ranges.flatMap(([rows, cols]): FormatStep['ranges'] => {
        if (!rows || !cols) return [[rows, cols]]
        const columns = fromRuns(cols)
        const rowIds = fromRuns(rows)
        if (!rowIds.some((r) => columns.some((c) => rowMoved(held.sheet, r, c))))
          return [[rows, cols]]
        return columns.map((c): [Run[], Run[]] => [
          toRuns(rowIds.map((r) => rowMoved(held.sheet, r, c)?.to ?? r)),
          toRuns([c]),
        ])
      })
    } else if (
      (held.op === 'delete' || held.op === 'move' || held.op === 'insert') &&
      held.axis === 'row'
    ) {
      const whole = (id: string) => rowMoved(held.sheet, id, null)?.to ?? id
      if (held.op !== 'insert') held.ids = toRuns(fromRuns(held.ids).map(whole))
      if (held.op !== 'delete' && held.before !== null) held.before = whole(held.before)
    }
  }
}

type Wrote = NonNullable<StepResult['cells']>

function undoneCells(cells: Wrote): FormCell[] {
  return cells.flatMap(({ status, r, c, was, now, numFmtWas, numFmtNow }): FormCell[] => {
    if (status !== 'write') return []
    const cell = { r, c, text: was ?? '', before: now ?? '', numFmt: numFmtWas ?? null }
    return [numFmtNow === undefined ? cell : { ...cell, numFmtNow }]
  })
}

export function undoForm(
  steps: readonly Step[],
  results: readonly StepResult[],
  rev: number,
  lists: Lists,
): FormStep[] {
  const form: FormStep[] = []
  const withIds = (value: ObjectValue | null, sheet: string) =>
    isFormula(value?.formula) ? { ...value, formula: toIds(value.formula, sheet, lists) } : value
  for (const [i, step] of [...steps.entries()].reverse()) {
    const result = results[i] ?? {}
    const sorted = steps[i - 1]?.op === 'sort' ? results[i - 1]?.moved : undefined
    if (step.op === 'set' && sorted) {
      const wrote = new Map((result.cells ?? []).map((cell) => [`${cell.r}|${cell.c}`, cell]))
      for (const moved of sorted) {
        const cell = wrote.get(`${moved.r}|${moved.c}`)
        if (cell?.status === 'write') moved.next = cell.now ?? ''
      }
      continue
    }
    const { status } = result
    if (status === 'skip' || status === 'stopped' || status === 'same') continue
    if (step.op === 'set' || step.op === 'paste') {
      const emptied = undoneCells(result.cut ?? [])
      if (emptied.length && step.cut)
        form.push({ op: 'set', sheet: step.cut.sheet, cells: emptied })
      const cells = undoneCells(result.cells ?? [])
      if (cells.length) form.push({ op: 'set', sheet: step.sheet, cells })
    } else if (step.op === 'insert')
      form.push({ op: 'delete', sheet: step.sheet, axis: step.axis, ids: [step.ids], if_empty: 1 })
    else if (step.op === 'restore')
      form.push(
        'axis' in step
          ? { op: 'delete', sheet: step.sheet, axis: step.axis, ids: step.ids }
          : { op: 'tab', do: 'delete', sheet: step.sheet },
      )
    else if (step.op === 'tab' && step.do === 'add')
      form.push({ op: 'tab', do: 'delete', sheet: step.sheet, if_empty: 1 })
    else if (step.op === 'tab' && step.do === 'duplicate')
      form.push({ op: 'tab', do: 'delete', sheet: step.sheet, if_empty: 1, made: rev })
    else if (step.op === 'sort')
      form.push({
        op: 'unsort',
        sheet: step.sheet,
        cols: step.cols,
        places: result.rows ?? [],
        homes: step.order,
        cells: (result.moved ?? []).map(({ r, c, home, ids, next }) => ({
          r,
          c,
          home,
          text: ids,
          before: next,
        })),
      })
    else if (step.op === 'put' && step.sheet === null)
      form.push({ ...step, value: step.before, before: step.value })
    else if (step.op === 'put' && step.type === 'extent') {
      const { added: _added, taken: _taken, ...put } = step
      const { before, after } = result.sizes ?? { before: step.before, after: step.value }
      const { added, taken } = result
      form.push({
        ...put,
        value: before,
        before: after,
        ...(added && { added }),
        ...(taken && { taken }),
      })
    } else if (step.op === 'put')
      form.push({
        ...step,
        value: withIds(objectIn(result), step.sheet),
        before: withIds(step.value, step.sheet),
      })
    else if (step.op === 'name') {
      const now =
        typeof step.formula === 'string' ? toIds(`=${step.formula}`, null, lists) : step.formula
      const was = textIn(result)
      form.push(
        step.to === undefined
          ? { op: 'name', name: step.name, formula: was, before: now }
          : { op: 'name', name: step.to, to: step.name, formula: was, before: now },
      )
    } else if (step.op === 'format')
      for (const undo of result.undo ?? []) {
        if (undo.op === 'format') form.push(expecting(undo, step))
      }
    else for (const undo of result.undo ?? []) if (isFormStep(undo)) form.push(undo)
  }
  return structuredClone(form)
}

function expecting(undo: FormatStep, done: FormatStep): FormatStep {
  const prop = Object.keys(undo.set ?? {})[0] ?? undo.unset?.[0]
  if (prop === undefined) return undo
  const value = done.set?.[prop]
  return { ...undo, expect: value === undefined ? { prop } : { prop, value } }
}

function objectIn({ was }: StepResult): ObjectValue | null {
  return was && typeof was === 'object' && !Array.isArray(was) ? was : null
}

function textIn({ was }: StepResult): CellText | null {
  return typeof was === 'string' || Array.isArray(was) ? was : null
}

type Undone = FormatStep | SizeStep | LineStep | RestoreTabStep | TabStep

function isFormStep(step: Step): step is Undone {
  return ['format', 'size', 'delete', 'move', 'restore', 'tab'].includes(step.op)
}
