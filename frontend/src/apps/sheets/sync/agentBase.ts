import { colLabel } from '../utils/cells'
import { fromRuns, type Axis, type Run } from './ids'
import type { Lists } from './lists'
import { toIds } from './refs'
import { composeSteps } from './session/compose'
import { listsAfter, type FormStep, type WriteForm } from './session/forms'
import type { CellEdit, Step } from './steps'
import type { SharedWorkbook } from './workbook'

type BaseReason = 'gone' | 'changed' | 'old'

interface BaseRefused {
  reason: BaseReason
  sheet?: string
  cell?: string
}

export class BaseRefusal extends Error {
  constructor(readonly refused: BaseRefused) {
    super(refused.reason)
  }
}

function refuse(reason: BaseReason, sheet?: string, cell?: string): never {
  const refused: BaseRefused = { reason }
  if (sheet !== undefined) refused.sheet = sheet
  if (cell !== undefined) refused.cell = cell
  throw new BaseRefusal(refused)
}

export function checkBase(base: number, copyRev: number) {
  if (base < copyRev) refuse('old')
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

  constructor(workbook: SharedWorkbook, steps: readonly Step[]) {
    const base = workbook.lists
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
    const before = base.tab(sheet)
    return {
      op: 'set',
      sheet,
      cells: cells.map(([r, c, text, numFmt]) => {
        const name = colLabel(tab?.cols.pos(c) ?? 0) + ((tab?.rows.pos(r) ?? 0) + 1)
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
    const composed = composeSteps(this.form, false, { workbook, touchedAt: new Map() })
    if ('drop' in composed) {
      if (composed.drop === null) return []
      return refuse('gone')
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
    return composed.steps
  }

  private checkAlive(head: Lists) {
    for (const sheet of this.sheetNames.keys())
      if (!head.tab(sheet)) refuse('gone', this.nameOf(sheet))
    for (const { sheet, axis, id, name } of this.lines)
      if ((head.line(sheet, axis)?.pos(id) ?? -1) < 0) refuse('gone', this.nameOf(sheet), name)
  }

  private nameOf(sheet: string): string {
    return this.sheetNames.get(sheet) ?? sheet
  }

  private cellName(sheet: string, r: string, c: string): string {
    return this.cellNames.get(`${sheet}|${r}|${c}`) ?? ''
  }
}
