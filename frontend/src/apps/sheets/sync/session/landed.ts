import { fromRuns, runsHave } from '../ids'
import type { Lists } from '../lists'
import { fromIds, isFormula } from '../refs'
import { sortedRows, type Change, type Step } from '../steps'
import type { SharedWorkbook, StepResult } from '../workbook'
import { boxIn, isHiddenBy, isWrite, type FormStep } from './forms'
import type { Told } from './replica'
import type { CellPlace, NoticeKind } from './types'

export interface LandedText {
  rev: number
  sheet: string
  r: string
  c: string
  action: string
}

const KEPT_MAX = 400

const placeOf = ({ sheet, r, c }: LandedText): CellPlace => ({ sheet, row: r, col: c })

const tidy = (formula: string) => formula.replace(/\s/g, '').toUpperCase()

const isSameText = (a: string | null, b: string) =>
  a === b || (isFormula(a) && isFormula(b) && tidy(a) === tidy(b))

export class LandedWork {
  private texts: LandedText[]

  constructor(
    private readonly workbook: SharedWorkbook,
    private readonly tell: (told: Told) => void,
    texts: readonly LandedText[] = [],
  ) {
    this.texts = texts.map((text) => ({ ...text }))
  }

  get lastRev(): number | undefined {
    return this.texts.at(-1)?.rev
  }

  toJSON(): LandedText[] {
    return this.texts
  }

  private add(texts: readonly LandedText[]): void {
    this.texts = [...this.texts, ...texts].slice(-KEPT_MAX)
    const covered = texts.filter(({ sheet, r, c }) => this.isHidden(sheet, r, c))
    this.tellOf(covered, 'covered')
  }

  private tellOf(texts: readonly LandedText[], kind: NoticeKind): void {
    const cells = new Map<string, CellPlace[]>()
    for (const text of texts)
      cells.set(text.action, [...(cells.get(text.action) ?? []), placeOf(text)])
    for (const [action, places] of cells) this.tell({ kind, action, cells: places })
  }

  private isHidden(sheet: string, r: string, c: string): boolean {
    const merges = this.workbook.merges(sheet)
    const tab = merges.length ? this.workbook.lists.tab(sheet) : undefined
    return !!tab && merges.some((box) => isHiddenBy(box, tab.rows.pos(r), tab.cols.pos(c)))
  }

  wrote(rev: number, action: string, { ops }: Change, results: readonly StepResult[]): void {
    const nowhere: LandedText = { rev, sheet: '', r: '', c: '', action }
    const texts = ops.flatMap((step, i): LandedText[] => {
      if (step.op !== 'set' && step.op !== 'paste') return []
      const { sheet } = step
      return (results[i]?.cells ?? []).flatMap(({ r, c, status, now }) =>
        status === 'write' && now !== '' ? [{ rev, sheet, r, c, action }] : [],
      )
    })
    this.add(texts.length ? texts : [nowhere])
  }

  wroteWhileAway(rev: number, action: string, form: readonly FormStep[]): void {
    const { workbook } = this
    const texts: LandedText[] = []
    const missing: CellPlace[] = []
    for (const step of form) {
      if (!isWrite(step)) continue
      const { sheet } = step
      for (const { r, c, text } of step.cells) {
        if (text !== '') texts.push({ rev, sheet, r, c, action })
        const meant = fromIds(text, sheet, workbook.lists)
        if (!isSameText(workbook.cellText(sheet, r, c), meant))
          missing.push({ sheet, row: r, col: c })
      }
    }
    this.add(texts)
    const isUnsure = form.some((step) => step.op === 'put' || step.op === 'name')
    if (missing.length || isUnsure) this.tell({ kind: 'check', action, cells: missing })
  }

  follow(step: Step): void {
    if (step.op !== 'sort') return
    const moves = sortedRows(step)
    for (const text of this.texts)
      if (text.sheet === step.sheet && (!step.cols || runsHave(step.cols, text.c)))
        text.r = moves.get(text.r)?.to ?? text.r
  }

  othersChanged({ ops, seen: acted, frame }: Change, lists: Lists, isHere: boolean): void {
    const seen = acted ?? frame
    const unseen = this.texts.filter(({ rev, sheet, r, c }) => {
      if (rev <= seen || !sheet) return false
      return !isHere || !!this.workbook.cellText(sheet, r, c)
    })
    for (const step of ops) {
      if (step.op === 'load') {
        const others = this.texts.filter(({ rev, sheet }) => rev > seen && !sheet)
        for (const { action } of others) this.tell({ kind: 'deleted', action, cells: [] })
        this.tellOf(unseen, 'deleted')
      } else if (step.op === 'delete') {
        const ids = new Set(fromRuns(step.ids))
        const isGone = ({ sheet, r, c }: LandedText) =>
          sheet === step.sheet && ids.has(step.axis === 'row' ? r : c)
        this.tellOf(unseen.filter(isGone), 'deleted')
      } else if (step.op === 'tab' && step.do === 'delete')
        this.tellOf(
          unseen.filter(({ sheet }) => sheet === step.sheet),
          'deleted',
        )
      else if (step.op === 'put' && step.type === 'merge' && step.sheet !== null) {
        const { sheet: merged } = step
        const box = step.value?.range && boxIn(lists, merged, step.value.range)
        const tab = lists.tab(merged)
        if (!box || !tab) continue
        const isHidden = ({ sheet, r, c }: LandedText) =>
          sheet === merged && isHiddenBy(box, tab.rows.pos(r), tab.cols.pos(c))
        this.tellOf(unseen.filter(isHidden), 'covered')
      }
    }
  }

  join(earlier: LandedWork): void {
    this.texts = [...earlier.texts, ...this.texts].slice(-KEPT_MAX)
  }
}
