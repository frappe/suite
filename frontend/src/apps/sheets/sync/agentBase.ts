import { colLabel } from '../utils/cells'
import { refuse } from './agentRefusal'
import { fromRuns, type Axis, type Run } from './ids'
import type { Lists, Tab } from './lists'
import { toIds } from './refs'
import { composeSteps } from './session/compose'
import { listsAfter, type FormStep, type WriteForm } from './session/forms'
import type { CellEdit, Step } from './steps'
import type { SharedWorkbook } from './workbook'

export function checkBase(base: number, copyRev: number) {
  if (base < copyRev) refuse('old')
}

export function coveredIn(workbook: SharedWorkbook, tab: Tab) {
  const objects = workbook.objects(tab.id)
  const boxes = objects.flatMap(([, type, { range }]) => {
    const box = range && workbook.range(tab.id, range)
    return box && (type === 'merge' || type === 'protectedRange') ? [{ type, box }] : []
  })
  const isLocked = objects.some(([, type, value]) => type === 'lock' && value.locked === true)
  return (row: number, col: number): 'protected' | 'merged' | undefined => {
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

export interface Kept {
  sheet: string
  r: string
  c: string
  cell: string
}

interface KeptAt extends Kept {
  before: string
}

interface Named {
  sheet: string
  axis: Axis
  id: string
  name: string
}

export class BaseForm {
  private readonly form: FormStep[] = []
  private readonly cellNames = new Map<string, string>()
  private readonly sheetNames = new Map<string, string>()
  private readonly lines: Named[] = []
  private readonly kept: KeptAt[]

  constructor(workbook: SharedWorkbook, steps: readonly Step[], kept: readonly Kept[] = []) {
    const base = workbook.lists
    this.kept = kept.map((one) => {
      this.sheetNames.set(one.sheet, base.tab(one.sheet)?.name ?? '')
      const before = toIds(workbook.cellText(one.sheet, one.r, one.c) ?? '', one.sheet, base)
      return { ...one, before }
    })
    let lists = base
    for (const step of steps) {
      if ('sheet' in step && step.sheet !== null) {
        const tab = base.tab(step.sheet)
        if (tab) this.sheetNames.set(step.sheet, tab.name)
      }
      if (step.op === 'set' && 'cells' in step)
        this.form.push(this.writeForm(workbook, base, lists, step.sheet, step.cells))
      else if (step.op === 'size') {
        this.nameLines(base, step.sheet, step.axis, step.ids)
        this.form.push(step)
      } else if (
        step.op === 'insert' ||
        step.op === 'format' ||
        step.op === 'tab' ||
        step.op === 'put'
      )
        this.form.push(step)
      else throw new Error(`An agent write made a ${step.op} step`)
      lists = listsAfter(lists, step, () => [])
    }
  }

  private writeForm(
    workbook: SharedWorkbook,
    base: Lists,
    lists: Lists,
    sheet: string,
    cells: CellEdit[],
  ): WriteForm {
    const tab = lists.tab(sheet)
    if (!tab) throw new Error(`An agent write set cells of a sheet it does not hold`)
    const before = base.tab(sheet)
    return {
      op: 'set',
      sheet,
      cells: cells.map(([r, c, text, numFmt]) => {
        const name = colLabel(tab.cols.pos(c)) + (tab.rows.pos(r) + 1)
        this.cellNames.set(`${sheet}|${r}|${c}`, name)
        const row = before?.rows.pos(r) ?? -1
        const col = before?.cols.pos(c) ?? -1
        if (row >= 0) this.lines.push({ sheet, axis: 'row', id: r, name })
        if (col >= 0) this.lines.push({ sheet, axis: 'col', id: c, name })
        return {
          r,
          c,
          text: typeof text === 'string' ? toIds(text, sheet, lists) : text,
          before: toIds(workbook.cellText(sheet, r, c) ?? '', sheet, lists),
          numFmt,
        }
      }),
    }
  }

  private nameLines(base: Lists, sheet: string, axis: Axis, ids: readonly Run[]) {
    const line = base.line(sheet, axis)
    for (const id of fromRuns(ids)) {
      const pos = line?.pos(id) ?? -1
      if (pos < 0) continue
      const name = axis === 'row' ? `row ${pos + 1}` : `column ${colLabel(pos)}`
      this.lines.push({ sheet, axis, id, name })
    }
  }

  movedTo(workbook: SharedWorkbook): Step[] {
    this.checkAlive(workbook.lists)
    this.checkKept(workbook)
    const composed = composeSteps(this.form, false, { workbook, touchedAt: new Map() })
    if ('drop' in composed) {
      if (composed.drop === null) return []
      throw new Error(`An agent write was dropped: ${composed.drop}`)
    }
    const [gone] = composed.gone
    if (gone) refuse('gone', this.nameOf(gone.sheet), this.cellName(gone.sheet, gone.row, gone.col))
    const { results, takeBack } = workbook.try(composed.steps)
    takeBack()
    composed.steps.forEach((step, at) => {
      if (step.op !== 'set' && step.op !== 'paste') return
      for (const { r, c, status } of results[at]?.cells ?? []) {
        const cell = this.cellName(step.sheet, r, c)
        if (status === 'dead') refuse('gone', this.nameOf(step.sheet), cell)
        if (status === 'skip' || status === 'stopped')
          refuse('changed', this.nameOf(step.sheet), cell)
      }
    })
    this.checkCovered(workbook, composed.steps)
    return composed.steps
  }

  private checkKept(workbook: SharedWorkbook) {
    const { lists } = workbook
    for (const { sheet, r, c, cell, before } of this.kept) {
      const tab = lists.tab(sheet)
      if (!tab || tab.rows.pos(r) < 0 || tab.cols.pos(c) < 0)
        refuse('gone', this.nameOf(sheet), cell)
      if (toIds(workbook.cellText(sheet, r, c) ?? '', sheet, lists) !== before)
        refuse('changed', this.nameOf(sheet), cell)
    }
  }

  private checkCovered(workbook: SharedWorkbook, steps: readonly Step[]) {
    for (const step of steps) {
      if (step.op !== 'set' || !('cells' in step)) continue
      const tab = workbook.lists.tab(step.sheet)
      if (!tab) continue
      const reasonAt = coveredIn(workbook, tab)
      for (const [r, c] of step.cells) {
        const reason = reasonAt(tab.rows.pos(r), tab.cols.pos(c))
        if (reason) refuse(reason, this.nameOf(step.sheet), this.cellName(step.sheet, r, c))
      }
    }
  }

  private checkAlive(head: Lists) {
    for (const sheet of this.sheetNames.keys())
      if (!head.tab(sheet)) refuse('gone_sheet', this.nameOf(sheet))
    for (const { sheet, axis, id, name } of this.lines)
      if ((head.line(sheet, axis)?.pos(id) ?? -1) < 0) refuse('gone', this.nameOf(sheet), name)
  }

  private nameOf(sheet: string): string {
    const name = this.sheetNames.get(sheet)
    if (name === undefined) throw new Error(`An agent write moved to a sheet it did not name`)
    return name
  }

  private cellName(sheet: string, r: string, c: string): string {
    const name = this.cellNames.get(`${sheet}|${r}|${c}`)
    if (name === undefined) throw new Error(`An agent write moved to a cell it did not name`)
    return name
  }
}
