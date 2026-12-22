import { colLabel } from '../utils/cells'
import { coveredIn } from './agentBase'
import { inStep, refuse } from './agentRefusal'
import { isRecord } from './editor/values'
import { fromRuns, type Axis } from './ids'
import type { Lists } from './lists'
import { composeSteps } from './session/compose'
import { stillOwn } from './session/edits'
import {
  follow,
  isFollowed,
  isWrite,
  namedTabs,
  noOldTabs,
  touchedBy,
  undoForm,
  walkOf,
  type FormStep,
} from './session/forms'
import { editsOf, type Change, type SizeStep, type Step } from './steps'
import type { SharedWorkbook } from './workbook'

export function undoneRev(steps: unknown): number | null {
  const [step] = Array.isArray(steps) ? steps : []
  return isRecord(step) && step.op === 'undo' && typeof step.rev === 'number' ? step.rev : null
}

export function undoneSteps(
  workbook: SharedWorkbook,
  rev: number,
  revs: readonly number[],
  changes: readonly Change[],
): Step[] {
  return inStep(0, () => {
    const at = revs.indexOf(rev)
    const target = changes[at]
    if (at < 0 || !target) return refuse('cant_undo')
    for (const change of changes.slice(0, at)) workbook.apply(change)
    const results = workbook.apply(target)
    const form = undoForm(target.ops, results, rev, workbook.lists)
    const sized = sizesSetBy(target.ops)
    const putBack = sizesSetBy(form.filter((step): step is SizeStep => step.op === 'size'))
    const touchedAt = new Map<string, number>()
    changes.slice(at + 1).forEach((change, i) => {
      followChange(workbook, form, change, revs[at + 1 + i] ?? rev, touchedAt)
    })
    return undoneAtHead(workbook, form, touchedAt, { sized, putBack })
  })
}

function followChange(
  workbook: SharedWorkbook,
  form: FormStep[],
  change: Change,
  rev: number,
  touchedAt: Map<string, number>,
) {
  if (change.ops.some(({ op }) => op === 'load')) refuse('cant_undo')
  const walk = walkOf(workbook.lists, change.ops, noOldTabs)
  const results = workbook.apply(change)
  walk.forEach(({ step, before, after }, i) => {
    const result = results[i] ?? {}
    for (const sheet of namedTabs(step)) touchedAt.set(sheet, rev)
    touchedBy([form], step, result)
    if (isFollowed(step, result)) follow(form, step, before, after)
  })
}

function undoneAtHead(
  workbook: SharedWorkbook,
  form: FormStep[],
  touchedAt: ReadonlyMap<string, number>,
  sizes: { sized: SizesSet; putBack: SizesSet },
): Step[] {
  const { lists } = workbook
  const owned = stillOwn(form, workbook)
  if (owned.isCut) refuseCut(lists, form, owned.form)
  const composed = composeSteps(structuredClone(owned.form), true, { workbook, touchedAt })
  if ('drop' in composed) {
    if (composed.drop === null) refuseLeft(workbook, owned.form, touchedAt)
    if (composed.drop === 'gone') refuse('undo_gone', goneSheet(lists, form))
    refuse('cant_undo')
  }
  const [gone] = composed.gone
  if (gone) refuse('undo_gone', nameOf(lists, gone.sheet))
  checkSizes(workbook, sizes.sized, sizes.putBack)
  checkProtected(workbook, composed.steps)
  const { results, takeBack } = workbook.try(composed.steps)
  takeBack()
  composed.steps.forEach((step, at) => {
    const result = results[at] ?? {}
    if (step.op === 'set' || step.op === 'paste') {
      for (const { r, c, status } of result.cells ?? []) {
        if (status === 'dead') refuse('undo_gone', nameOf(lists, step.sheet))
        if (status === 'skip' || status === 'stopped')
          refuse('undo_changed', nameOf(lists, step.sheet), cellName(lists, step.sheet, r, c))
      }
      return
    }
    if (result.status !== 'skip' && result.status !== 'stopped') return
    const isLook = step.op === 'format' || step.op === 'size' || step.op === 'put'
    if (isLook && step.sheet !== null) refuse('undo_looks', nameOf(lists, step.sheet))
    refuse('cant_undo')
  })
  return composed.steps
}

function refuseLeft(
  workbook: SharedWorkbook,
  form: readonly FormStep[],
  touchedAt: ReadonlyMap<string, number>,
): never {
  const isNothing = (step: FormStep) => {
    const alone = composeSteps(structuredClone([step]), true, { workbook, touchedAt })
    return 'drop' in alone && alone.drop === null
  }
  const emptied = form.filter(isNothing)
  if (emptied.length === form.length) refuse('undo_nothing')
  const [step] = emptied
  if (step && 'sheet' in step && typeof step.sheet === 'string')
    refuse('undo_gone', nameOf(workbook.lists, step.sheet))
  return refuse('cant_undo')
}

function refuseCut(lists: Lists, form: readonly FormStep[], owned: readonly FormStep[]): never {
  const kept = new Set(
    owned.flatMap((step) =>
      isWrite(step) ? step.cells.map(({ r, c }) => `${step.sheet}|${r}|${c}`) : [],
    ),
  )
  for (const step of form) {
    if (!isWrite(step)) continue
    const cut = step.cells.find(({ r, c }) => !kept.has(`${step.sheet}|${r}|${c}`))
    if (!cut) continue
    const tab = lists.tab(step.sheet)
    if (!tab || tab.rows.pos(cut.r) < 0 || tab.cols.pos(cut.c) < 0)
      refuse('undo_gone', nameOf(lists, step.sheet))
    refuse('undo_changed', nameOf(lists, step.sheet), cellName(lists, step.sheet, cut.r, cut.c))
  }
  const looks = form.find((step) => step.op === 'format')
  return looks?.op === 'format'
    ? refuse('undo_looks', nameOf(lists, looks.sheet))
    : refuse('cant_undo')
}

const SIZE_FIELDS = ['size', 'hidden', 'manual'] as const

type SizesSet = Map<string, { sheet: string; axis: Axis; set: Map<string, SizeStep['set']> }>

function sizesSetBy(steps: readonly Step[]): SizesSet {
  const sized: SizesSet = new Map()
  for (const step of steps) {
    if (step.op !== 'size') continue
    const key = `${step.sheet}|${step.axis}`
    const line = sized.get(key) ?? { sheet: step.sheet, axis: step.axis, set: new Map() }
    sized.set(key, line)
    for (const id of fromRuns(step.ids)) line.set.set(id, { ...line.set.get(id), ...step.set })
  }
  return sized
}

function checkSizes(workbook: SharedWorkbook, sized: SizesSet, putBack: SizesSet) {
  const { lists } = workbook
  for (const [key, { sheet, axis, set }] of sized) {
    const line = lists.line(sheet, axis)
    if (!line) continue
    const now = new Map(workbook.lineSizes(sheet, axis))
    for (const [id, fields] of set) {
      const at = line.pos(id)
      if (at < 0) continue
      const size = now.get(id)
      const holds = (want: SizeStep['set'] | undefined) =>
        want !== undefined &&
        SIZE_FIELDS.every(
          (field) => want[field] === undefined || (size?.[field] ?? null) === want[field],
        )
      if (holds(fields) || holds(putBack.get(key)?.set.get(id))) continue
      const name = axis === 'col' ? `column ${colLabel(at)}` : `row ${at + 1}`
      refuse('undo_size', nameOf(lists, sheet), name)
    }
  }
}

function checkProtected(workbook: SharedWorkbook, steps: readonly Step[]) {
  const { lists } = workbook
  for (const step of steps) {
    if (step.op !== 'set' && step.op !== 'paste') continue
    const tab = lists.tab(step.sheet)
    if (!tab) continue
    const reasonAt = coveredIn(workbook, tab)
    for (const [r, c] of editsOf(step))
      if (reasonAt(tab.rows.pos(r), tab.cols.pos(c)) === 'protected')
        refuse('protected', tab.name, cellName(lists, step.sheet, r, c))
  }
}

function nameOf(lists: Lists, sheet: string): string {
  const tab = lists.all().find(({ id }) => id === sheet)
  if (!tab) throw new Error('An agent undo named a sheet the lists never held')
  return tab.name
}

function goneSheet(lists: Lists, form: readonly FormStep[]): string {
  for (const step of form) {
    if (!('sheet' in step) || typeof step.sheet !== 'string') continue
    const tab = lists.tab(step.sheet)
    const isDead = ({ r, c }: { r: string; c: string }) =>
      !tab || tab.rows.pos(r) < 0 || tab.cols.pos(c) < 0
    if (!tab || (isWrite(step) && step.cells.some(isDead))) return nameOf(lists, step.sheet)
  }
  return refuse('cant_undo')
}

function cellName(lists: Lists, sheet: string, r: string, c: string): string {
  const tab = lists.tab(sheet)
  const [row, col] = [tab?.rows.pos(r) ?? -1, tab?.cols.pos(c) ?? -1]
  if (row < 0 || col < 0) throw new Error('An agent undo named a cell that is not on its sheet')
  return colLabel(col) + (row + 1)
}
