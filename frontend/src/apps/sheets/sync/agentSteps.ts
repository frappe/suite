import { SHEETS_MAX, VALUES_MAX, type Value } from '../collab/agent'
import { BORDER_STYLES } from '../engine/borders'
import {
  chartBox,
  DEFAULT_CHART_SIZE,
  type ChartConfig,
  type ChartEncoding,
  type ChartPosition,
  type ChartSnapshot,
} from '../engine/charts'
import type { CfRule, CfSnapshot } from '../engine/cond-format'
import { newItemId, newItemNumber } from '../engine/item-id'
import { parseA1Range } from '../engine/ref-remap'
import type { FilterSpec } from '../engine/sortFilter'
import type { Rect } from '../engine/types'
import { cellId, colLabel } from '../utils/cells'
import { MAX_COL, MAX_ROW, validSheetName } from '../utils/legacy-sheet'
import { coveredIn, type Kept } from './agentBase'
import {
  CHART_FIELDS,
  chartOptionsOf,
  chartSide,
  chartTypeOf,
  hasLook,
  pixelsAt,
  RULE_FIELDS,
  ruleLook,
  VALIDATION_FIELDS,
  validationOf,
  type RuleLook,
} from './agentObjects'
import { a1, areaOf, type Area } from './agentRead'
import { inStep, Refusal, refuse, refuseField } from './agentRefusal'
import type { AgentWrite } from './agentRequest'
import { savedNumFmt } from './editor/commands'
import type { GlueStores, Store } from './editor/glueStores'
import { numberOf, ObjectIds } from './editor/objectIds'
import { readObjects, writeObjects } from './editor/storeObjects'
import { isRecord } from './editor/values'
import { fromRuns, toRuns, type Axis, type Run } from './ids'
import type { Lists, Tab } from './lists'
import type { Box } from './objects'
import { fromIds, toIds } from './refs'
import { composeSteps } from './session/compose'
import { addedLines, toForm } from './session/edits'
import { listsAfter, type FormStep, type WriteForm } from './session/forms'
import type { Edit, SortKey } from './session/types'
import type { CellEdit, HeldObject, Json, ObjectType, Step } from './steps'
import type { SharedWorkbook } from './workbook'

export const STEPS_MAX = 100
const CELLS_MAX = 10_000
const LINES_MAX = 10_000
const FREEZE_MAX = 1000
const SORT_KEYS_MAX = 10
const HEIGHTS: [number, number] = [16, 400]
const WIDTHS: [number, number] = [16, 1000]
const FONT_SIZES: [number, number] = [6, 400]
const TEXT_MAX = 200

type Fields = Record<string, unknown>
type Ranges = [Run[] | null, Run[] | null]

type Check = (value: unknown) => value is Json

const oneOf =
  (...allowed: string[]) =>
  (value: unknown): value is string =>
    typeof value === 'string' && allowed.includes(value)
const isHex = (value: unknown): value is string =>
  typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)
const isText = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= TEXT_MAX
const isBorder = (value: unknown): value is Record<string, string> =>
  isRecord(value) &&
  oneOf(...BORDER_STYLES)(value.style) &&
  (value.color === undefined || isHex(value.color)) &&
  Object.keys(value).every((key) => key === 'style' || key === 'color')
const isBetween =
  ([least, most]: [number, number]) =>
  (value: unknown): value is number =>
    typeof value === 'number' && value >= least && value <= most
const isTrue = (value: unknown): value is true => value === true

const FORMAT_FIELDS = new Map<string, Check>([
  ['bold', isTrue],
  ['italic', isTrue],
  ['underline', isTrue],
  ['strikethrough', isTrue],
  ['fontSize', isBetween(FONT_SIZES)],
  ['fontFamily', isText],
  ['color', isHex],
  ['backgroundColor', isHex],
  ['align', oneOf('left', 'center', 'right')],
  ['valign', oneOf('top', 'middle', 'bottom')],
  ['textWrap', oneOf('wrap', 'clip', 'overflow')],
  ['numberFormat', isText],
  ['borderTop', isBorder],
  ['borderBottom', isBorder],
  ['borderLeft', isBorder],
  ['borderRight', isBorder],
])

const FILTER_OPERATORS = ['contains', 'equals', 'gt', 'lt', 'empty', 'notempty', 'inSet']

const isWholeRows = (box: Box) => box[1] === 0 && box[3] === MAX_COL - 1
const isWholeCols = (box: Box) => box[0] === 0 && box[2] === MAX_ROW - 1
const meets = (one: Box, other: Box) =>
  one[0] <= other[2] && other[0] <= one[2] && one[1] <= other[3] && other[1] <= one[3]
const lineName = (axis: Axis, pos: number) =>
  axis === 'row' ? `row ${pos + 1}` : `column ${colLabel(pos)}`

interface Named {
  sheet: string
  axis: Axis
  ids: string[]
  from: number
}

interface Group {
  forms: FormStep[]
  tabs: Map<string, string>
  lines: Named[]
  cells: Map<string, string>
  kept: (Kept & { before: string })[]
  checks: ((head: SharedWorkbook) => void)[]
}

function known(step: Fields, fields: readonly string[]) {
  for (const field of Object.keys(step)) if (!fields.includes(field)) refuseField(field)
}

function whole(value: unknown, field: string, least: number, most: number): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < least || value > most)
    refuseField(field)
  return value
}

function colNumber(value: unknown, field: string): number {
  if (typeof value !== 'string' || !/^[A-Z]{1,3}$/i.test(value)) refuseField(field)
  let col = 0
  for (const letter of value.toUpperCase()) col = col * 26 + letter.charCodeAt(0) - 64
  if (col > MAX_COL) refuseField(field)
  return col - 1
}

function checkedRows(rows: unknown): Value[][] {
  const isValue = (value: unknown) =>
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean' ||
    (typeof value === 'number' && Number.isFinite(value))
  if (!Array.isArray(rows) || !rows.every((row) => Array.isArray(row) && row.every(isValue)))
    refuseField('rows')
  return rows
}

function checkedSteps(steps: unknown): Fields[] {
  if (!Array.isArray(steps) || !steps.length || steps.length > STEPS_MAX) refuse('steps')
  return steps.map((step, at) =>
    inStep(at, () => {
      if (!isRecord(step) || typeof step.op !== 'string' || !BUILDERS.has(step.op))
        refuseField('op')
      return step
    }),
  )
}

export function stepsWritten(
  workbook: SharedWorkbook,
  typist: AgentWrite,
  given: unknown,
  atHead: (() => SharedWorkbook) | null,
): Step[] {
  const steps = checkedSteps(given)
  if (steps.some(({ op }) => op === 'sort') && workbook.hasTypedOver(VALUES_MAX))
    refuse('sort_too_large')
  const build = new StepsBuild(workbook, typist)
  const groups = steps.map((step, at) => inStep(at, () => build.add(step)))
  if (!atHead) return build.steps
  workbook.free()
  const head = atHead()
  if (steps.some(({ op }) => op === 'sort') && head.hasTypedOver(VALUES_MAX))
    refuse('sort_too_large')
  return groups.flatMap((group, at) =>
    inStep(at, () => {
      checkAlive(head, group)
      for (const check of group.checks) check(head)
      checkKept(head, group)
      return composedOn(head, group)
    }),
  )
}

function checkAlive(workbook: SharedWorkbook, group: Group) {
  const { lists } = workbook
  for (const [id, name] of group.tabs) if (!lists.tab(id)) refuse('gone_sheet', name)
  for (const { sheet, axis, ids, from } of group.lines) {
    const line = lists.line(sheet, axis)
    const dead = ids.findIndex((id) => (line?.pos(id) ?? -1) < 0)
    if (dead >= 0) refuse('gone', group.tabs.get(sheet), lineName(axis, from + dead))
  }
}

function checkKept(workbook: SharedWorkbook, group: Group) {
  const { lists } = workbook
  for (const { sheet, r, c, cell, before } of group.kept)
    if (toIds(workbook.cellText(sheet, r, c) ?? '', sheet, lists) !== before)
      refuse('changed', group.tabs.get(sheet), cell)
}

function composedOn(workbook: SharedWorkbook, group: Group) {
  const composed = composeSteps(structuredClone(group.forms), false, {
    workbook,
    touchedAt: new Map(),
  })
  const nameOf = (sheet: string) => group.tabs.get(sheet) ?? ''
  const cellOf = (sheet: string, r: string, c: string) => group.cells.get(`${sheet}|${r}|${c}`)
  if ('drop' in composed) {
    const first = [...group.tabs.values()][0]
    if (composed.drop === 'sort-merged') refuse('sort_merged', first)
    if (composed.drop === null) return []
    refuse('gone_sheet', first)
  }
  const [gone] = composed.gone
  if (gone) refuse('gone', nameOf(gone.sheet), cellOf(gone.sheet, gone.row, gone.col))
  const { results } = workbook.try(composed.steps)
  composed.steps.forEach((step, at) => {
    if (step.op !== 'set' && step.op !== 'paste') return
    for (const { r, c, status } of results[at]?.cells ?? []) {
      if (status === 'dead') refuse('gone', nameOf(step.sheet), cellOf(step.sheet, r, c))
      if (status === 'skip' || status === 'stopped')
        refuse('changed', nameOf(step.sheet), cellOf(step.sheet, r, c))
    }
  })
  checkCovered(workbook, composed.steps, group)
  return composed.steps
}

function checkCovered(workbook: SharedWorkbook, steps: readonly Step[], group: Group) {
  for (const step of steps) {
    if (step.op !== 'set' || !('cells' in step)) continue
    const tab = workbook.lists.tab(step.sheet)
    const reasonAt = tab && coveredIn(workbook, tab)
    for (const [r, c] of step.cells) {
      const cell = group.cells.get(`${step.sheet}|${r}|${c}`)
      const reason = tab && cell && reasonAt?.(tab.rows.pos(r), tab.cols.pos(c))
      if (reason) refuse(reason, group.tabs.get(step.sheet), cell)
    }
  }
}

type Builder = (build: StepsBuild, step: Fields, group: Group) => Edit[]

class StepsBuild {
  readonly steps: Step[] = []
  private cellCount = 0
  private keptSeen = 0

  constructor(
    readonly workbook: SharedWorkbook,
    readonly typist: AgentWrite,
  ) {}

  add(step: Fields): Group {
    const group: Group = {
      forms: [],
      tabs: new Map(),
      lines: [],
      cells: new Map(),
      kept: [],
      checks: [],
    }
    const build = BUILDERS.get(String(step.op))
    if (!build) refuseField('op')
    const edits = build(this, step, group)
    group.forms = [...this.typed(group), ...toForm(edits, this.workbook)]
    const composed = composeSteps(structuredClone(group.forms), false, {
      workbook: this.workbook,
      touchedAt: new Map(),
    })
    if ('drop' in composed) {
      if (composed.drop === 'sort-merged') refuse('sort_merged', [...group.tabs.values()][0])
      if (composed.drop !== null) throw new Error(`An agent step was dropped: ${composed.drop}`)
      return group
    }
    const { results } = this.workbook.try(composed.steps)
    if (results.some(({ status }) => status === 'skip' || status === 'stopped'))
      throw new Error('An agent step was skipped on the sheet it was made on')
    this.steps.push(...composed.steps)
    return group
  }

  count(cells: number) {
    this.cellCount += cells
    if (this.cellCount > CELLS_MAX) refuse('too_many_cells')
  }

  area(step: Fields, group: Group, field = 'range'): Area {
    let area: Area
    try {
      area = areaOf(this.workbook, step[field])
    } catch (error) {
      if (error instanceof Refusal && error.refused.reason === 'range') refuseField(field)
      throw error
    }
    group.tabs.set(area.tab.id, area.tab.name)
    return area
  }

  pendingTab(tab: Tab): Tab {
    return this.pendingLists().tab(tab.id) ?? tab
  }

  tab(step: Fields, group: Group): Tab {
    const { sheet } = step
    if (typeof sheet !== 'string') refuseField('sheet')
    const tab = this.workbook.lists.named(sheet) ?? refuse('no_sheet', sheet)
    group.tabs.set(tab.id, tab.name)
    return tab
  }

  lineRuns(tab: Tab, axis: Axis, from: number, to: number, group: Group): Run[] {
    const line = axis === 'row' ? tab.rows : tab.cols
    const length = line.length
    const last = to === (axis === 'row' ? MAX_ROW : MAX_COL) - 1 ? length - 1 : to
    const at = this.typist.reach(tab, axis, last + 1)
    const held = line.between(from, Math.min(last, length - 1))
    if (from < length) group.lines.push({ sheet: tab.id, axis, ids: fromRuns(held), from })
    const added: string[] = []
    for (let pos = Math.max(from, length); pos <= last; pos++) added.push(at(pos))
    return [...held, ...toRuns(added)]
  }

  idAt(tab: Tab, axis: Axis, pos: number): string {
    return this.typist.reach(tab, axis, pos + 1)(pos)
  }

  objects(stores: GlueStores, tab: Tab): Edit[] {
    const ids = new ObjectIds()
    ids.remember(tab.id, this.workbook.objects(tab.id))
    const lists = this.pendingLists()
    return [...readObjects(stores, lists, ids)].map(([id, object]): Edit => ({
      op: 'put',
      id,
      ...object,
    }))
  }

  held(tab: Tab, type: ObjectType): [id: string, range: Box | null][] {
    return heldIn(this.workbook, tab, type)
  }

  private pendingLists(): Lists {
    let lists = this.workbook.lists
    for (const step of this.pending) lists = listsAfter(lists, step, () => [])
    return lists
  }

  private pending: Step[] = []

  takeTyped(): void {
    this.pending.push(...this.typist.take())
  }

  private typed(group: Group): FormStep[] {
    this.takeTyped()
    const steps = this.pending.splice(0)
    let lists = this.workbook.lists
    const forms = steps.map((step): FormStep => {
      let form: FormStep
      if (step.op === 'set' && 'cells' in step)
        form = this.writeForm(step.sheet, step.cells, lists, group)
      else if (step.op === 'insert' || step.op === 'format') form = step
      else throw new Error(`An agent step made a ${step.op} step`)
      lists = listsAfter(lists, step, () => [])
      return form
    })
    for (const one of this.typist.kept.slice(this.keptSeen)) {
      const text = this.workbook.cellText(one.sheet, one.r, one.c) ?? ''
      group.kept.push({ ...one, before: toIds(text, one.sheet, this.workbook.lists) })
    }
    this.keptSeen = this.typist.kept.length
    return forms
  }

  private writeForm(sheet: string, cells: CellEdit[], lists: Lists, group: Group): WriteForm {
    const tab = lists.tab(sheet)
    const before = this.workbook.lists.tab(sheet)
    if (!tab) throw new Error('An agent step set cells of a sheet it does not hold')
    return {
      op: 'set',
      sheet,
      cells: cells.map(([r, c, text, numFmt]) => {
        const name = colLabel(tab.cols.pos(c)) + (tab.rows.pos(r) + 1)
        group.cells.set(`${sheet}|${r}|${c}`, name)
        for (const [axis, id] of [
          ['row', r],
          ['col', c],
        ] as const) {
          const pos = (axis === 'row' ? before?.rows : before?.cols)?.pos(id) ?? -1
          if (pos >= 0) group.lines.push({ sheet, axis, ids: [id], from: pos })
        }
        return {
          r,
          c,
          text: typeof text === 'string' ? toIds(text, sheet, lists) : text,
          before: toIds(this.workbook.cellText(sheet, r, c) ?? '', sheet, lists),
          numFmt,
        }
      }),
    }
  }
}

function lineRange(build: StepsBuild, step: Fields, group: Group, axis: Axis) {
  const area = build.area(step, group)
  const isLines = axis === 'row' ? isWholeRows(area.box) : isWholeCols(area.box)
  if (!isLines || area.isWhole) refuseField('range')
  const [first, last] = axis === 'row' ? [area.box[0], area.box[2]] : [area.box[1], area.box[3]]
  return { tab: area.tab, first, last, line: axis === 'row' ? area.tab.rows : area.tab.cols }
}

function rangesOf(build: StepsBuild, { tab, box, isWhole }: Area, group: Group): Ranges {
  if (isWhole) return [null, tab.cols.between(0, tab.cols.length - 1)]
  if (isWholeCols(box)) return [null, build.lineRuns(tab, 'col', box[1], box[3], group)]
  if (isWholeRows(box)) return [build.lineRuns(tab, 'row', box[0], box[2], group), null]
  return [
    build.lineRuns(tab, 'row', box[0], box[2], group),
    build.lineRuns(tab, 'col', box[1], box[3], group),
  ]
}

function cellBox(build: StepsBuild, step: Fields, group: Group): Area {
  const area = build.area(step, group)
  if (area.isWhole || isWholeRows(area.box) || isWholeCols(area.box)) refuseField('range')
  return area
}

function set(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range', 'rows'])
  const { tab, box } = build.area(step, group)
  const rows = checkedRows(step.rows)
  build.count(rows.reduce((cells, row) => cells + Math.max(1, row.length), 0))
  build.typist.type(tab, { row: box[0], col: box[1] }, rows)
  return []
}

function format(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range', 'set', 'clear'])
  const area = build.area(step, group)
  const setting: Record<string, Json> = {}
  const unset: string[] = []
  if (step.set !== undefined) {
    if (!isRecord(step.set)) refuseField('set')
    for (const [field, value] of Object.entries(step.set)) {
      const isRight = FORMAT_FIELDS.get(field) ?? refuseField(`set.${field}`)
      if (value === false || value === null) unset.push(field)
      else if (isRight(value)) setting[field] = value
      else refuseField(`set.${field}`)
    }
  }
  if (step.clear !== undefined) {
    const { clear } = step
    if (!Array.isArray(clear) || !clear.every((field) => FORMAT_FIELDS.has(field)))
      refuseField('clear')
    unset.push(...clear.filter((field) => !(field in setting)))
  }
  if (!Object.keys(setting).length && !unset.length) refuseField('set')
  const { tab, box } = area
  const ranges = rangesOf(build, area, group)
  const edit: Edit = { op: 'format', sheet: tab.id, ranges: [ranges], set: setting }
  const edits: Edit[] = [unset.length ? { ...edit, unset: [...new Set(unset)] } : edit]
  if (!unset.includes('numberFormat')) return edits
  const { workbook } = build
  const cells = [...workbook.filled(tab.id)].flatMap(([row, col]) => {
    const [at, across] = [tab.rows.pos(row), tab.cols.pos(col)]
    const isInside = at >= box[0] && at <= box[2] && across >= box[1] && across <= box[3]
    if (!isInside || savedNumFmt(workbook.numFmt(tab.id, row, col)) === '') return []
    return [{ row, col, text: workbook.cellText(tab.id, row, col) ?? '', numFmt: '' }]
  })
  return cells.length ? [{ op: 'set', sheet: tab.id, cells }, ...edits] : edits
}

function insertLines(axis: Axis): Builder {
  return (build, step, group) => {
    known(step, ['op', 'range'])
    const { tab, first, last, line } = lineRange(build, step, group, axis)
    const count = last - first + 1
    if (count > LINES_MAX) refuseField('range')
    if (first > line.length) build.idAt(tab, axis, first - 1)
    build.takeTyped()
    const [browser, start] = build.typist.newIds(count).split('.').map(Number)
    const before = line.at(first) ?? null
    const like = before ?? line.at(first - 1) ?? null
    const numberFormats: [string, string][] = []
    if (like)
      for (const [r, c] of build.workbook.filled(tab.id, { axis, ids: toRuns([like]) })) {
        const numFmt = savedNumFmt(build.workbook.numFmt(tab.id, r, c))
        if (numFmt) numberFormats.push([axis === 'row' ? c : r, numFmt])
      }
    const ids: Run = [browser ?? 0, start ?? 0, count]
    return addedLines(build.workbook, { sheet: tab.id, axis, ids, before }, like, numberFormats)
  }
}

function deleteLines(axis: Axis): Builder {
  return (build, step, group) => {
    known(step, ['op', 'range'])
    const { tab, first, last, line } = lineRange(build, step, group, axis)
    if (first >= line.length) return []
    const ids = build.lineRuns(tab, axis, first, Math.min(last, line.length - 1), group)
    const count = fromRuns(ids).length
    const leaves = (workbook: SharedWorkbook) => {
      const now = workbook.lists.line(tab.id, axis)
      if (now && count >= now.length) refuse('last_line', tab.name)
    }
    leaves(build.workbook)
    group.checks.push(leaves)
    return [{ op: 'delete', sheet: tab.id, axis, ids }]
  }
}

function moveLines(axis: Axis): Builder {
  return (build, step, group) => {
    known(step, ['op', 'range', 'to'])
    const { tab, first, last, line } = lineRange(build, step, group, axis)
    if (last >= line.length) refuseField('range')
    const count = last - first + 1
    const to =
      axis === 'row'
        ? whole(step.to, 'to', 1, line.length - count + 1) - 1
        : colNumber(step.to, 'to')
    if (to > line.length - count) refuseField('to')
    if (to === first) return []
    const ids = build.lineRuns(tab, axis, first, last, group)
    const before = line.at(to < first ? to : to + count)
    return [{ op: 'move', sheet: tab.id, axis, ids, before }]
  }
}

function sizeLines(axis: Axis): Builder {
  return (build, step, group) => {
    known(step, ['op', 'range', 'size'])
    const { tab, box, isWhole } = build.area(step, group)
    const { size } = step
    if (typeof size !== 'number' || !isBetween(axis === 'row' ? HEIGHTS : WIDTHS)(size))
      refuseField('size')
    const [first, last] = axis === 'row' ? [box[0], box[2]] : [box[1], box[3]]
    const ids = isWhole
      ? (axis === 'row' ? tab.rows : tab.cols).between(0, MAX_ROW)
      : build.lineRuns(tab, axis, first, last, group)
    const setting = axis === 'row' ? { size, manual: true } : { size }
    return [{ op: 'size', sheet: tab.id, axis, ids, set: setting }]
  }
}

function hideLines(isHidden: boolean): Builder {
  return (build, step, group) => {
    known(step, ['op', 'range'])
    const { tab, box, isWhole } = build.area(step, group)
    const axis: Axis | null = isWhole
      ? null
      : isWholeRows(box)
        ? 'row'
        : isWholeCols(box)
          ? 'col'
          : null
    if (!axis) refuseField('range')
    const [first, last] = axis === 'row' ? [box[0], box[2]] : [box[1], box[3]]
    const ids = build.lineRuns(tab, axis, first, last, group)
    return [{ op: 'size', sheet: tab.id, axis, ids, set: { hidden: isHidden || null } }]
  }
}

function unmerged(build: StepsBuild, tab: Tab, box: Box, keep?: string): Edit[] {
  return build
    .held(tab, 'merge')
    .flatMap(([id, held]): Edit[] =>
      id !== keep && held && meets(held, box)
        ? [{ op: 'put', sheet: tab.id, type: 'merge', id, value: null }]
        : [],
    )
}

function merge(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range'])
  const { tab, box } = cellBox(build, step, group)
  if (box[0] === box[2] && box[1] === box[3]) refuseField('range')
  rangesOf(build, { tab, box, isWhole: false }, group)
  build.takeTyped()
  const [r, c] = [box[0], box[1]]
  const master = { r, c, rowSpan: box[2] - r + 1, colSpan: box[3] - c + 1 }
  const slice = { masterMap: { [cellId(r, c)]: master }, slaveMap: {} }
  const made = build.objects(
    { merge: { snapshot: () => ({ [tab.name]: slice }), restore: () => {} } },
    tab,
  )
  const id = made[0]?.op === 'put' ? made[0].id : undefined
  return [...unmerged(build, tab, box, id), ...made]
}

function unmerge(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range'])
  const { tab, box } = build.area(step, group)
  return unmerged(build, tab, box)
}

function freeze(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'sheet', 'rows', 'cols'])
  const tab = build.tab(step, group)
  if (step.rows === undefined && step.cols === undefined) refuseField('rows')
  const rows = step.rows === undefined ? 0 : whole(step.rows, 'rows', 0, FREEZE_MAX)
  const cols = step.cols === undefined ? 0 : whole(step.cols, 'cols', 0, FREEZE_MAX)
  if (rows || cols) {
    const view = { [tab.name]: { freezeRows: rows, freezeCols: cols } }
    return build.objects({ view: { snapshot: () => view, restore: () => {} } }, tab)
  }
  const held = build.held(tab, 'freeze')
  return held.map(([id]): Edit => ({ op: 'put', sheet: tab.id, type: 'freeze', id, value: null }))
}

function tabName(build: StepsBuild, step: Fields, group: Group, except?: Tab): string {
  const { name } = step
  if (typeof name !== 'string' || !validSheetName(name)) refuse('name', String(name))
  const free = (workbook: SharedWorkbook) => {
    const taken = workbook.lists.named(name)
    if (taken && taken.id !== except?.id) refuse('taken', name)
  }
  free(build.workbook)
  group.checks.push(free)
  return name
}

function newTab(build: StepsBuild, group: Group): string {
  const room = (workbook: SharedWorkbook) => {
    if (workbook.lists.live().length + 1 > SHEETS_MAX) refuse('too_many_sheets')
  }
  room(build.workbook)
  group.checks.push(room)
  return build.typist.newIds(1)
}

function addTab(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'name', 'at'])
  const name = tabName(build, step, group)
  const live = build.workbook.lists.live()
  const at = step.at === undefined ? live.length + 1 : whole(step.at, 'at', 1, live.length + 1)
  const sheet = newTab(build, group)
  return [{ op: 'tab', do: 'add', sheet, name, before: live[at - 1]?.id ?? null }]
}

function renameTab(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'sheet', 'name'])
  const tab = build.tab(step, group)
  if (step.name === tab.name) return []
  const name = tabName(build, step, group, tab)
  return [{ op: 'tab', do: 'rename', sheet: tab.id, name }]
}

function deleteTab(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'sheet'])
  const tab = build.tab(step, group)
  const others = (workbook: SharedWorkbook) => {
    if (workbook.lists.live().length <= 1) refuse('last_sheet', tab.name)
  }
  others(build.workbook)
  group.checks.push(others)
  return [{ op: 'tab', do: 'delete', sheet: tab.id }]
}

function moveTab(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'sheet', 'to'])
  const tab = build.tab(step, group)
  const live = build.workbook.lists.live()
  const to = whole(step.to, 'to', 1, live.length) - 1
  if (live[to] === tab) return []
  const others = live.filter((other) => other !== tab)
  return [{ op: 'tab', do: 'move', sheet: tab.id, before: others[to]?.id ?? null }]
}

function duplicateTab(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'sheet', 'name'])
  const from = build.tab(step, group)
  const name = tabName(build, step, group)
  const live = build.workbook.lists.live()
  const before = live[live.indexOf(from) + 1]?.id ?? null
  const sheet = newTab(build, group)
  return [{ op: 'tab', do: 'duplicate', sheet, from: from.id, name, before }]
}

function heldIn(workbook: SharedWorkbook, tab: Tab, type: ObjectType) {
  return workbook.objects(tab.id).flatMap(([id, held, { range }]): [string, Box | null][] => {
    if (held !== type) return []
    return [[id, range ? workbook.range(tab.id, range) : null]]
  })
}

function isProtected(workbook: SharedWorkbook, tab: Tab, box: Box): boolean {
  const objects = workbook.objects(tab.id)
  if (objects.some(([, type, value]) => type === 'lock' && value.locked === true)) return true
  return heldIn(workbook, tab, 'protectedRange').some(([, held]) => !!held && meets(held, box))
}

function sortedBox(workbook: SharedWorkbook, sheet: string, rows: Run[], cols: Run[]) {
  const tab = workbook.lists.tab(sheet)
  if (!tab) return null
  const span = (line: Tab['rows'], ids: Run[]) => {
    let [least, most] = [Infinity, -1]
    for (const id of fromRuns(ids)) {
      const pos = line.pos(id)
      if (pos < 0) continue
      least = Math.min(least, pos)
      most = Math.max(most, pos)
    }
    return most < 0 ? null : [least, most]
  }
  const [down, across] = [span(tab.rows, rows), span(tab.cols, cols)]
  if (!down || !across) return null
  const box: Box = [down[0], across[0], down[1], across[1]]
  return { tab, box }
}

function sort(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range', 'by', 'header'])
  const { tab, box, isWhole } = build.area(step, group)
  if (isWhole || isWholeRows(box)) refuseField('range')
  if (step.header !== undefined && typeof step.header !== 'boolean') refuseField('header')
  const { by } = step
  if (!Array.isArray(by) || !by.length || by.length > SORT_KEYS_MAX) refuseField('by')
  const keys = by.flatMap((key): SortKey[] => {
    if (!isRecord(key) || !Object.keys(key).every((field) => field === 'col' || field === 'order'))
      refuseField('by')
    const col = colNumber(key.col, 'by')
    if (col < box[1] || col > box[3]) refuseField('by')
    if (key.order !== undefined && !oneOf('asc', 'desc')(key.order)) refuseField('by')
    const id = tab.cols.at(col)
    return id ? [{ col: id, direction: key.order === 'desc' ? 'desc' : 'asc' }] : []
  })
  const top = box[0] + (step.header ? 1 : 0)
  const bottom = Math.min(box[2], tab.rows.length - 1)
  const right = Math.min(box[3], tab.cols.length - 1)
  if (bottom <= top || !keys.length) return []
  const rows = build.lineRuns(tab, 'row', top, bottom, group)
  const cols = build.lineRuns(tab, 'col', box[1], right, group)
  const unprotected = (workbook: SharedWorkbook) => {
    const sorted = sortedBox(workbook, tab.id, rows, cols)
    if (sorted && isProtected(workbook, sorted.tab, sorted.box))
      refuse('protected', sorted.tab.name, a1(sorted.box))
  }
  unprotected(build.workbook)
  group.checks.push(unprotected)
  return [{ op: 'sort', sheet: tab.id, rows, cols, by: keys }]
}

function filterSpec(spec: unknown): FilterSpec {
  if (!isRecord(spec) || !oneOf(...FILTER_OPERATORS)(spec.operator)) refuseField('columns')
  const { operator, value, values } = spec
  const isValue = value === undefined || typeof value === 'string' || typeof value === 'number'
  const texts =
    Array.isArray(values) && values.every((one): one is string => typeof one === 'string')
      ? values
      : null
  const fields = Object.keys(spec).every((field) => ['operator', 'value', 'values'].includes(field))
  if (!isValue || (values !== undefined && !texts) || !fields) refuseField('columns')
  return {
    operator,
    ...(value !== undefined && { value }),
    ...(texts && { values: texts }),
  }
}

function filter(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range', 'columns'])
  const { tab, box } = cellBox(build, step, group)
  const byCol: Record<string, FilterSpec> = {}
  if (step.columns !== undefined) {
    if (!isRecord(step.columns)) refuseField('columns')
    for (const [letters, spec] of Object.entries(step.columns)) {
      const col = colNumber(letters, 'columns')
      if (col < box[1] || col > box[3]) refuseField('columns')
      byCol[col] = filterSpec(spec)
    }
  }
  rangesOf(build, { tab, box, isWhole: false }, group)
  build.takeTyped()
  const range = { r0: box[0], c0: box[1], r1: box[2], c1: box[3] }
  const filters = { [tab.name]: { range, byCol } }
  return build.objects({ sortFilter: { snapshot: () => filters, restore: () => {} } }, tab)
}

function clearFilter(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'sheet'])
  const tab = build.tab(step, group)
  return build
    .held(tab, 'filter')
    .map(([id]): Edit => ({ op: 'put', sheet: tab.id, type: 'filter', id, value: null }))
}

const shownStore = <Snapshot>(snapshot: Snapshot) => ({
  snapshot: () => snapshot,
  restore: () => {},
})

function heldObject(build: StepsBuild, step: Fields, type: ObjectType, group: Group) {
  const { id } = step
  if (typeof id !== 'string' && typeof id !== 'number') refuseField('id')
  const key = String(id)
  for (const tab of build.workbook.lists.live()) {
    const held = build.workbook.objects(tab.id).find(([one, kind]) => one === key && kind === type)
    if (!held) continue
    group.tabs.set(tab.id, tab.name)
    return { tab, id: key, value: held[2] }
  }
  return refuseField('id')
}

function holding<Snapshot>(first: Snapshot): Store<Snapshot> {
  let held = first
  return { snapshot: () => held, restore: (next) => (held = next) }
}

function storedShape(build: StepsBuild, tab: Tab, stores: GlueStores) {
  const { workbook } = build
  const objects = workbook.objects(tab.id).map(([id, type, value]): HeldObject => {
    const { formula } = value
    if (formula === undefined) return [id, type, value]
    return [id, type, { ...value, formula: fromIds(formula, tab.id, workbook.lists) }]
  })
  const state = { tab, objects, rows: [], cols: [] }
  writeObjects(stores, workbook.lists, [state])
}

function objectRect(build: StepsBuild, { tab, box }: Area, group: Group): Rect {
  const rows = fromRuns(build.lineRuns(tab, 'row', box[0], box[2], group)).length
  const cols = fromRuns(build.lineRuns(tab, 'col', box[1], box[3], group)).length
  build.takeTyped()
  return { r0: box[0], c0: box[1], r1: box[0] + rows - 1, c1: box[1] + cols - 1 }
}

function cellsIn({ r0, c0, r1, c1 }: Rect): [row: number, col: number][] {
  const cells: [number, number][] = []
  for (let row = r0; row <= r1; row++) for (let col = c0; col <= c1; col++) cells.push([row, col])
  return cells
}

function ordered(made: Edit[], order: number): Edit[] {
  return made.map((edit) =>
    edit.op === 'put' && edit.value ? { ...edit, value: { ...edit.value, order } } : edit,
  )
}

function ruleEdits(build: StepsBuild, tab: Tab, rule: CfRule, order: number): Edit[] {
  const made = build.objects({ condFormat: shownStore({ [tab.name]: [rule] }) }, tab)
  return ordered(made, order)
}

function addRule(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range', ...RULE_FIELDS])
  const look = ruleLook(step)
  const area = build.area(step, group)
  const range = objectRect(build, area, group)
  const orders = build.held(area.tab, 'condFormat').map(([id]) => {
    const held = build.workbook.objects(area.tab.id).find(([one]) => one === id)
    return typeof held?.[2].order === 'number' ? held[2].order : 0
  })
  const order = orders.length ? Math.max(...orders) + 1 : 0
  return ruleEdits(build, area.tab, { ...look, id: newItemNumber(), range }, order)
}

function updateRule(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'id', 'range', ...RULE_FIELDS])
  const held = heldObject(build, step, 'condFormat', group)
  const condFormat = holding<CfSnapshot>({})
  storedShape(build, held.tab, { condFormat })
  const rules = condFormat.snapshot()[held.tab.name] ?? []
  const rule = rules.find(({ id }) => id === numberOf(held.id)) ?? refuseField('id')
  const isOtherKind = step.kind !== undefined && step.kind !== rule.kind
  const look = hasLook(step) ? ruleLook(isOtherKind ? step : { ...lookOf(rule), ...step }) : null
  let { range } = rule
  if (step.range !== undefined) {
    const area = build.area(step, group)
    if (area.tab !== held.tab) refuseField('range')
    range = objectRect(build, area, group)
  }
  const next: CfRule = { id: rule.id, range, ...(look ?? ownLook(rule)) }
  const order = typeof held.value.order === 'number' ? held.value.order : 0
  return ruleEdits(build, build.pendingTab(held.tab), next, order)
}

function lookOf({ kind, condition, format, scale, bar, icons }: CfRule): Fields {
  const colors = scale && defined({ ...scale, variant: undefined, midPercent: undefined })
  return defined({
    kind,
    condition,
    format,
    scale: colors,
    bar,
    icons: icons && { set: icons.set },
  })
}

function defined(fields: Fields): Fields {
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
}

function ownLook({ kind, condition, format, scale, bar, icons }: CfRule): RuleLook {
  return {
    ...(kind && { kind }),
    ...(condition && { condition }),
    ...(format && { format }),
    ...(scale && { scale }),
    ...(bar && { bar }),
    ...(icons && { icons }),
  }
}

function removeObject(type: ObjectType): Builder {
  return (build, step, group) => {
    known(step, ['op', 'id'])
    const { tab, id } = heldObject(build, step, type, group)
    return [{ op: 'put', sheet: tab.id, type, id, value: null }]
  }
}

function setValidation(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range', ...VALIDATION_FIELDS])
  const rule = validationOf(step, build.workbook.dateOrder)
  const area = build.area(step, group)
  const rect = objectRect(build, area, group)
  const cells = cellsIn(rect)
  build.count(cells.length)
  const tab = build.pendingTab(area.tab)
  if (rule.type === 'checkbox') {
    const blank = (row: number, col: number) =>
      !build.workbook.cellText(tab.id, tab.rows.at(row) ?? '', tab.cols.at(col) ?? '')
    const rows: Value[][] = []
    for (let row = rect.r0; row <= rect.r1; row++) {
      const values: Value[] = []
      for (let col = rect.c0; col <= rect.c1; col++) values.push(blank(row, col) ? 'FALSE' : null)
      rows.push(values)
    }
    build.typist.type(tab, { row: rect.r0, col: rect.c0 }, rows)
  }
  const rules = Object.fromEntries(cells.map(([row, col]) => [cellId(row, col), rule]))
  return build.objects({ validation: shownStore({ [tab.name]: rules }) }, tab)
}

function clearValidation(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'range'])
  const { tab, box } = build.area(step, group)
  return build
    .held(tab, 'validation')
    .flatMap(([id, held]): Edit[] =>
      held && meets(held, box)
        ? [{ op: 'put', sheet: tab.id, type: 'validation', id, value: null }]
        : [],
    )
}

function cellArea(build: StepsBuild, step: Fields, field: string, group: Group): Area {
  const area = build.area(step, group, field)
  if (area.isWhole || isWholeRows(area.box) || isWholeCols(area.box)) refuseField(field)
  return area
}

function anchorOf(build: StepsBuild, step: Fields, group: Group) {
  const { tab, box } = cellArea(build, step, 'anchor', group)
  if (box[0] !== box[2] || box[1] !== box[3]) refuseField('anchor')
  return { tab, ...pixelsAt(build.workbook, tab, box[0], box[1]) }
}

function encodingOf(step: Fields, box: Box, held?: ChartEncoding): ChartEncoding {
  const width = box[3] - box[1] + 1
  const offset = (letters: unknown, field: string) => {
    const at = colNumber(letters, field) - box[1]
    if (at < 0 || at >= width) refuseField(field)
    return at
  }
  const x = step.x === undefined ? (held?.x ?? 0) : offset(step.x, 'x')
  if (step.y === undefined) {
    if (held && step.x === undefined) return { x, y: held.y }
    return { x, y: [...Array(width).keys()].filter((at) => at !== x) }
  }
  const { y } = step
  if (!Array.isArray(y) || !y.length || y.length > width) refuseField('y')
  const series = y.map((letters) => offset(letters, 'y'))
  if (new Set(series).size !== series.length) refuseField('y')
  return { x, y: series }
}

function chartFields(step: Fields, chart: ChartConfig): ChartConfig {
  const next = { ...chart }
  if (step.type !== undefined) next.chartType = chartTypeOf(step.type)
  if (step.title !== undefined) {
    const { title } = step
    if (typeof title !== 'string' || title.length > 200) refuseField('title')
    next.title = title
  }
  if (step.header !== undefined) {
    if (typeof step.header !== 'boolean') refuseField('header')
    next.hasHeader = step.header
  }
  if (step.options !== undefined)
    next.options = { ...chart.options, ...chartOptionsOf(step.options) }
  return next
}

function chartEdits(build: StepsBuild, tab: Tab, chart: ChartConfig): Edit[] {
  return build.objects({ charts: shownStore({ charts: { [chart.id]: chart } }) }, tab)
}

function addChart(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', ...CHART_FIELDS])
  if (step.type === undefined) refuseField('type')
  const source = cellArea(build, step, 'source', group)
  const { tab, x, y } = anchorOf(build, step, group)
  const width = step.width === undefined ? DEFAULT_CHART_SIZE.width : chartSide(step.width, 'width')
  const height =
    step.height === undefined ? DEFAULT_CHART_SIZE.height : chartSide(step.height, 'height')
  const chart = chartFields(step, {
    id: `chart_${newItemId()}`,
    sourceSheet: source.tab.name,
    sourceRange: a1(source.box),
    hasHeader: true,
    encoding: encodingOf(step, source.box),
    position: { sheet: tab.name, x, y, width, height },
  })
  return chartEdits(build, tab, chart)
}

function updateChart(build: StepsBuild, step: Fields, group: Group): Edit[] {
  known(step, ['op', 'id', ...CHART_FIELDS])
  const held = heldObject(build, step, 'chart', group)
  const charts = holding<ChartSnapshot>({ charts: {} })
  storedShape(build, held.tab, { charts })
  const chart = chartFields(step, charts.snapshot().charts[held.id] ?? refuseField('id'))
  const position: ChartPosition = { ...chartBox(chart.position), sheet: held.tab.name }
  if (step.anchor !== undefined) {
    const anchor = anchorOf(build, step, group)
    if (anchor.tab !== held.tab) refuseField('anchor')
    Object.assign(position, { x: anchor.x, y: anchor.y })
  }
  if (step.width !== undefined) position.width = chartSide(step.width, 'width')
  if (step.height !== undefined) position.height = chartSide(step.height, 'height')
  let box = sourceBox(chart.sourceRange)
  let encoding = chart.encoding
  if (step.source !== undefined) {
    const source = cellArea(build, step, 'source', group)
    Object.assign(chart, { sourceSheet: source.tab.name, sourceRange: a1(source.box) })
    box = source.box
    encoding = undefined
  }
  if (step.x !== undefined || step.y !== undefined || !encoding) {
    if (!box) refuseField('source')
    encoding = encodingOf(step, box, encoding)
  }
  return chartEdits(build, held.tab, { ...chart, encoding, position })
}

function sourceBox(range: string | undefined): Box | null {
  const rect = parseA1Range(range)
  return rect ? [rect.r0, rect.c0, rect.r1, rect.c1] : null
}

const BUILDERS = new Map<string, Builder>([
  ['set', set],
  ['format', format],
  ['insert_rows', insertLines('row')],
  ['insert_cols', insertLines('col')],
  ['delete_rows', deleteLines('row')],
  ['delete_cols', deleteLines('col')],
  ['move_rows', moveLines('row')],
  ['move_cols', moveLines('col')],
  ['height', sizeLines('row')],
  ['width', sizeLines('col')],
  ['hide', hideLines(true)],
  ['show', hideLines(false)],
  ['merge', merge],
  ['unmerge', unmerge],
  ['freeze', freeze],
  ['add_tab', addTab],
  ['rename_tab', renameTab],
  ['delete_tab', deleteTab],
  ['move_tab', moveTab],
  ['duplicate_tab', duplicateTab],
  ['sort', sort],
  ['filter', filter],
  ['clear_filter', clearFilter],
  ['add_rule', addRule],
  ['update_rule', updateRule],
  ['remove_rule', removeObject('condFormat')],
  ['set_validation', setValidation],
  ['clear_validation', clearValidation],
  ['add_chart', addChart],
  ['update_chart', updateChart],
  ['remove_chart', removeObject('chart')],
])
