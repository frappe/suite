import { displayNumber } from '../../utils/format-number'
import { fromRuns, runsHave, toRuns, type Run } from '../ids'
import type { Lists } from '../lists'
import type { Box } from '../objects'
import { carry, fromIds, hasDead, type CellText } from '../refs'
import type { CellEdit, FormatStep, ObjectValue, Step, WriteStep } from '../steps'
import type { SharedWorkbook } from '../workbook'
import {
  boxIn,
  isWrite,
  lineOf,
  listsAfter,
  liveRuns,
  noOldTabs,
  waitsForServer,
  writesAgain,
  type FormCell,
  type FormStep,
  type SortForm,
  type UnsortForm,
  type WriteForm,
} from './forms'
import { OwnTexts } from './ownTexts'
import type { CellPlace, NoticeKind, SortKey } from './types'

export interface Drop {
  drop: NoticeKind | null
}

export interface Composed {
  steps: Step[]
  gone: CellPlace[]
}

interface Composing {
  form: FormStep[]
  asIds: boolean
  lists: Lists
  gone: CellPlace[]
  rewrites: Rewrites | null
}

interface Rewrites {
  wrote: OwnTexts
  kept: ReadonlyMap<FormCell, CellText>
}

export interface ComposeSource {
  workbook: SharedWorkbook
  touchedAt: ReadonlyMap<string, number>
}

const BLOCK_CELLS = 50
const GONE: Drop = { drop: 'gone' }
const CANT_UNDO: Drop = { drop: 'cant-undo' }
const NOTHING: Drop = { drop: null }

const isDrop = (part: Step[] | Drop): part is Drop => 'drop' in part

export function shownSteps(form: FormStep[], asIds: boolean, workbook: SharedWorkbook): Step[] {
  const { lists } = workbook
  const rewrites = rewritesOf(form, workbook)
  return form.flatMap((held): Step[] => {
    if (isWrite(held)) return lists.tab(held.sheet) ? [writeStep(held, asIds, lists, rewrites)] : []
    if (held.op === 'put' && held.sheet !== null) return [putStep(held, lists)]
    return held.op === 'format' || held.op === 'size' || held.op === 'put' ? [held] : []
  })
}

export function composeSteps(
  form: FormStep[],
  asIds: boolean,
  sheet: ComposeSource,
): Composed | Drop {
  const at: Composing = {
    form,
    asIds,
    lists: sheet.workbook.lists,
    gone: [],
    rewrites: rewritesOf(form, sheet.workbook),
  }
  const steps: Step[] = []
  for (const held of form) {
    const part = stepsOf(held, at, sheet)
    if (isDrop(part)) return part
    for (const step of part) {
      steps.push(step)
      if (step.op !== 'load') at.lists = listsAfter(at.lists, step, noOldTabs)
    }
  }
  return steps.length ? { steps, gone: at.gone } : NOTHING
}

function stepsOf(held: FormStep, at: Composing, sheet: ComposeSource): Step[] | Drop {
  const { lists } = at
  const { workbook } = sheet
  const tab = 'sheet' in held && held.sheet !== null ? lists.tab(held.sheet) : null
  const makesTab =
    (held.op === 'tab' && (held.do === 'add' || held.do === 'duplicate')) ||
    (held.op === 'restore' && !('axis' in held))
  if (tab === undefined && !makesTab) return GONE
  switch (held.op) {
    case 'set':
    case 'paste':
      return writtenCells(held, at)
    case 'sort':
      return sortedSteps(held, workbook)
    case 'unsort':
      return unsortedSteps(held, workbook)
    case 'restore': {
      if (!('axis' in held)) return [{ ...held, name: freeName(held.name, lists, 'copy') }]
      const line = lineOf(lists, held)
      const isDeleted = fromRuns(held.ids).every((id) => line?.find(id)?.alive === false)
      return isDeleted ? [held] : CANT_UNDO
    }
    case 'insert': {
      const line = lineOf(lists, held)
      if (!line || held.before === null || line.pos(held.before) >= 0) return [held]
      return [{ ...held, before: line.at(line.find(held.before)?.slot ?? line.length) }]
    }
    case 'move': {
      const line = lineOf(lists, held)
      const ids = line ? liveRuns(line, held.ids) : []
      if (!line || !ids.length) return NOTHING
      let { before } = held
      if (before !== null && line.pos(before) < 0)
        before = line.at(line.find(before)?.slot ?? line.length)
      while (before !== null && runsHave(ids, before)) before = line.at(line.pos(before) + 1)
      return [{ ...held, ids, before }]
    }
    case 'delete': {
      const line = lineOf(lists, held)
      const ids = line ? liveRuns(line, held.ids) : []
      if (!ids.length) return NOTHING
      if (held.if_empty && !isEmpty(held.sheet, at.form, workbook, { axis: held.axis, ids }))
        return CANT_UNDO
      return [{ ...held, ids }]
    }
    case 'format': {
      const ranges = held.ranges.flatMap(([rows, cols]): FormatStep['ranges'] => {
        const live: [Run[] | null, Run[] | null] = [
          rows && tab ? liveRuns(tab.rows, rows) : null,
          cols && tab ? liveRuns(tab.cols, cols) : null,
        ]
        return live[0]?.length === 0 || live[1]?.length === 0 ? [] : [live]
      })
      return ranges.length ? [{ ...held, set: held.set ?? {}, ranges }] : []
    }
    case 'size': {
      const line = lineOf(lists, held)
      const ids = line ? liveRuns(line, held.ids) : []
      return ids.length ? [{ ...held, ids }] : []
    }
    case 'put': {
      if (held.sheet === null) return [held]
      const step = putStep(held, lists)
      const { value } = step
      if (!value?.range || boxIn(lists, held.sheet, value.range)) return [step]
      const box = workbook.range(held.sheet, value.range)
      const range = box && tab ? cornersOf(box, tab) : null
      return range ? [{ ...step, value: { ...value, range } }] : GONE
    }
    case 'tab': {
      if (held.do === 'delete') {
        const { made, ...step } = held
        if (!held.if_empty) return [step]
        const isUntouched =
          made === undefined
            ? isEmpty(held.sheet, at.form, workbook)
            : (sheet.touchedAt.get(held.sheet) ?? 0) <= made
        return isUntouched ? [step] : CANT_UNDO
      }
      if (held.do === 'rename') return [held]
      if (held.do === 'move')
        return [{ ...held, before: liveAfter(held.before, held.sheet, lists) }]
      const before = held.before !== null && lists.tab(held.before) ? held.before : null
      const { mayRename, ...step } = held
      if (held.do === 'duplicate' && !lists.tab(held.from)) return GONE
      const name = mayRename ? freeName(held.name, lists, held.do) : held.name
      return [{ ...step, name, before }]
    }
    case 'name': {
      const { formula, before } = held
      const said = (text: CellText) => fromIds(text, null, lists).slice(1)
      return [
        {
          ...held,
          formula: formula === null || hasDead(formula, null, lists) ? formula : said(formula),
          before: before === null ? null : said(before),
        },
      ]
    }
    case 'load':
      return [held]
  }
}

function liveAfter(before: string | null, moved: string, lists: Lists): string | null {
  if (before === null || lists.tab(before)) return before
  const tabs = lists.all()
  const at = tabs.findIndex(({ id }) => id === before)
  if (at < 0) return null
  return tabs.slice(at + 1).find(({ id, alive }) => alive && id !== moved)?.id ?? null
}

function freeName(name: string, lists: Lists, kind: 'add' | 'duplicate' | 'copy'): string {
  const base = kind === 'copy' ? name : name.replace(/ ?\(?\d*\)?$/, '')
  let free = name
  for (let n = 2; lists.named(free); n++) free = kind === 'add' ? `${base}${n}` : `${base} (${n})`
  return free
}

function cornersOf(
  [top, left, bottom, right]: Box,
  { rows, cols }: NonNullable<ReturnType<Lists['tab']>>,
): ObjectValue['range'] {
  const corners = [rows.at(top), cols.at(left), rows.at(bottom), cols.at(right)] as const
  const [a, b, c, d] = corners
  return a && b && c && d ? [a, b, c, d] : undefined
}

function putStep<
  Put extends { sheet: string; value: ObjectValue | null; before: ObjectValue | null },
>(held: Put, lists: Lists): Put {
  const said = (value: ObjectValue | null) =>
    value?.formula === undefined
      ? value
      : { ...value, formula: say(value.formula, held.sheet, lists) }
  return { ...held, value: said(held.value), before: said(held.before) }
}

const say = (text: CellText, sheet: string, lists: Lists): CellText =>
  hasDead(text, sheet, lists) ? text : fromIds(text, sheet, lists)

function writtenCells(held: WriteForm, at: Composing): Step[] | Drop {
  const { lists, form } = at
  const isLive = (sheet: string, { r, c }: FormCell) => {
    const tab = lists.tab(sheet)
    return !!tab && tab.rows.pos(r) >= 0 && tab.cols.pos(c) >= 0
  }
  const dead = held.cells.filter((cell) => !isLive(held.sheet, cell))
  if (dead.length) {
    const needsAll = form.some(
      (other) => other !== held && (isWrite(other) || waitsForServer(other)),
    )
    if (held.cut || needsAll || dead.length === held.cells.length) return GONE
    held.cells = held.cells.filter((cell) => !dead.includes(cell))
    at.gone.push(...dead.map(({ r, c }) => ({ sheet: held.sheet, row: r, col: c })))
  }
  const { cut } = held
  const emptied = cut?.cells.filter((cell) => isLive(cut.sheet, cell))
  const left: WriteForm = { op: held.op, sheet: held.sheet, cells: held.cells }
  if (cut && emptied?.length) left.cut = { sheet: cut.sheet, cells: emptied }
  return [writeStep(left, at.asIds, lists, at.rewrites)]
}

function rewritesOf(form: readonly FormStep[], workbook: SharedWorkbook): Rewrites | null {
  if (!writesAgain(form)) return null
  const written = new OwnTexts()
  const earlier: { cell: FormCell; sheet: string; r: string; c: string; text: CellText }[] = []
  for (const step of form) {
    if (!isWrite(step)) continue
    const { sheet } = step
    for (const cell of step.cells) {
      const { r, c, before, isAgain } = cell
      const isTyped = typeof before === 'string' && !/^[=+-]/.test(before)
      if (isAgain && !isTyped && !written.get(sheet, r, c))
        earlier.push({ cell, sheet, r, c, text: before })
      written.note(sheet, cell)
    }
  }
  const texts = workbook.keptAs(earlier)
  const kept = new Map(earlier.map(({ cell, text }, i) => [cell, texts[i] ?? text]))
  return { wrote: new OwnTexts(), kept }
}

function writeStep(
  { op, sheet, cells, cut }: WriteForm,
  asIds: boolean,
  lists: Lists,
  rewrites: Rewrites | null,
): WriteStep {
  const { wrote, kept } = rewrites ?? {}
  const edits = cells.map((cell): CellEdit => {
    const { r, c, text, numFmt, before, isAgain } = cell
    const isOwn = isAgain && wrote?.get(sheet, r, c) !== undefined
    return [
      r,
      c,
      asIds ? text : say(text, sheet, lists),
      numFmt,
      isOwn ? null : fromIds(kept?.get(cell) ?? before, sheet, lists),
    ]
  })
  for (const cell of cells) wrote?.note(sheet, cell)
  for (const cell of cut?.cells ?? []) wrote?.note(cut?.sheet ?? sheet, cell)
  const step: WriteStep = asBlock(op, sheet, edits) ?? { op, sheet, cells: edits }
  if (!cut) return step
  return {
    ...step,
    cut: {
      sheet: cut.sheet,
      cells: cut.cells.map(({ r, c, before }) => [r, c, fromIds(before, cut.sheet, lists)]),
    },
  }
}

function asBlock(op: WriteStep['op'], sheet: string, edits: CellEdit[]): WriteStep | null {
  if (edits.length < BLOCK_CELLS) return null
  const rows = [...new Set(edits.map(([r]) => r))]
  const cols = [...new Set(edits.map(([, c]) => c))]
  if (rows.length * cols.length !== edits.length) return null
  if (
    !edits.every(
      ([r, c], i) => r === rows[Math.floor(i / cols.length)] && c === cols[i % cols.length],
    )
  )
    return null
  const byRow = <Value>(pick: (edit: CellEdit) => Value): Value[][] =>
    rows.map((_, i) => edits.slice(i * cols.length, (i + 1) * cols.length).map(pick))
  const step = {
    op,
    sheet,
    rows: toRuns(rows),
    cols: toRuns(cols),
    texts: byRow((edit) => edit[2]),
  }
  const before = byRow((edit) => edit[4])
  if (edits.every((edit) => edit[3] === null)) return { ...step, before }
  return { ...step, before, fmts: byRow((edit) => edit[3]) }
}

function isEmpty(
  sheet: string,
  form: FormStep[],
  workbook: SharedWorkbook,
  within?: Parameters<SharedWorkbook['filled']>[1],
): boolean {
  const left = new Map<string, string>()
  const removed = new Set<string>()
  for (const step of form) {
    if (step.op === 'put' && step.sheet === sheet && step.value === null) removed.add(step.id)
    if (!isWrite(step) || step.sheet !== sheet) continue
    for (const { r, c, text, before } of step.cells) {
      const now = left.get(`${r}|${c}`) ?? workbook.cellText(sheet, r, c)
      if (now === fromIds(before, sheet, workbook.lists))
        left.set(`${r}|${c}`, fromIds(text, sheet, workbook.lists))
    }
  }
  for (const [r, c] of workbook.filled(sheet, within))
    if (left.get(`${r}|${c}`) !== '') return false
  if (within) return true
  return !workbook
    .objects(sheet)
    .some(([id, , { range }]) => !removed.has(id) && range && workbook.range(sheet, range))
}

export function compareValues(
  a: string | number,
  b: string | number,
  direction: SortKey['direction'],
) {
  if (a === '' || b === '') return a === b ? 0 : a === '' ? 1 : -1
  const [x, y] = [displayNumber(a), displayNumber(b)]
  const isNumbers = !Number.isNaN(x) && !Number.isNaN(y)
  const order = isNumbers ? x - y : String(a).localeCompare(String(b))
  return direction === 'asc' ? order : -order
}

function sortedSteps(held: SortForm, workbook: SharedWorkbook): Step[] | Drop {
  const { sheet, by } = held
  const tab = workbook.lists.tab(sheet)
  if (!tab || by.some(({ col }) => tab.cols.pos(col) < 0)) return GONE
  const rowsAt = fromRuns(held.rows).map((id) => tab.rows.pos(id))
  const colsAt = fromRuns(held.cols).map((id) => tab.cols.pos(id))
  const span = (places: number[]): [number, number] => {
    let [first, last] = [Infinity, -1]
    for (const at of places) {
      if (at < 0) continue
      first = Math.min(first, at)
      last = Math.max(last, at)
    }
    return [first, last]
  }
  const [top, bottom] = span(rowsAt)
  const [left, right] = span(colsAt)
  if (bottom <= top || right < left) return NOTHING
  for (const box of workbook.merges(sheet)) {
    if (box[0] === box[2]) continue
    if (box[0] <= bottom && box[2] >= top && box[1] <= right && box[3] >= left)
      return { drop: 'sort-merged' }
  }
  const rows = tab.rows.between(top, bottom)
  const ids = fromRuns(rows)
  workbook.evaluate()
  const values = by.map(({ col }) => ids.map((r) => workbook.sortValue(sheet, r, col)))
  const order = ids.map((_, i) => i)
  order.sort((a, b) => {
    for (const [k, { direction }] of by.entries()) {
      const compared = compareValues(values[k]?.[a] ?? '', values[k]?.[b] ?? '', direction)
      if (compared) return compared
    }
    return 0
  })
  return [
    { op: 'sort', sheet, rows, cols: hasBeside() ? tab.cols.between(left, right) : null, order },
  ]

  function hasBeside(): boolean {
    for (const [, c] of workbook.filled(sheet, { axis: 'row', ids: rows })) {
      const at = tab?.cols.pos(c) ?? -1
      if (at < left || at > right) return true
    }
    return false
  }
}

function looksBeyondItsRow(text: CellText, home: string): boolean {
  if (typeof text === 'string') return false
  return text.some((part) => {
    if (typeof part === 'string' || 'ghost' in part) return false
    return part.tab !== null || part.a.row !== home || (!!part.b && part.b.row !== home)
  })
}

function unsortedSteps(held: UnsortForm, workbook: SharedWorkbook): Step[] | Drop {
  const { sheet } = held
  const { lists } = workbook
  const tab = lists.tab(sheet)
  if (held.isCrossed || !tab) return CANT_UNDO
  const live = held.places
    .map((id, i) => ({ home: held.homes[i] ?? 0, pos: tab.rows.pos(id) }))
    .filter(({ pos }) => pos >= 0)
  if (live.length < 2) return NOTHING
  let [top, bottom] = [Infinity, -1]
  for (const { pos } of live) {
    top = Math.min(top, pos)
    bottom = Math.max(bottom, pos)
  }
  const rows = tab.rows.between(top, bottom)
  const ids = fromRuns(rows)
  const slots = live.map(({ pos }) => pos - top).sort((a, b) => a - b)
  const order = ids.map((_, i) => i)
  for (const [i, { pos }] of [...live].sort((a, b) => a.home - b.home).entries())
    order[slots[i] ?? 0] = pos - top
  const cols = held.cols && liveRuns(tab.cols, held.cols)
  if (cols && !cols.length) return NOTHING
  const goesTo = new Map(order.map((from, to) => [ids[from], to]))
  const cells = held.cells.flatMap((cell): CellEdit[] => {
    const to = goesTo.get(cell.r)
    const before = fromIds(cell.before, sheet, lists)
    if (to === undefined || ids[to] !== cell.home || cell.isTouched) return []
    if (workbook.cellText(sheet, cell.r, cell.c) !== before) return []
    const by = to - (tab.rows.pos(cell.r) - top)
    const after = fromIds(carry(cell.before, sheet, lists, { rows: by }), sheet, lists)
    const isSame = !hasDead(cell.text, sheet, lists) && fromIds(cell.text, sheet, lists) === after
    if (isSame && !looksBeyondItsRow(cell.text, cell.home)) return []
    return [[cell.home, cell.c, cell.text, workbook.numFmt(sheet, cell.r, cell.c), after]]
  })
  const sort: Step = { op: 'sort', sheet, rows, cols, order }
  return cells.length ? [sort, { op: 'set', sheet, cells }] : [sort]
}
