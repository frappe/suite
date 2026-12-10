import { fromRuns, GRID, runsHave } from '../../ids'
import type { Lists, Tab } from '../../lists'
import {
  carry,
  fromIds,
  hasDead,
  isFormula,
  moveRefs,
  renameRefs,
  shiftOf,
  toIds,
  type CellText,
  type Formula,
} from '../../refs'
import { isLayout, type SortStep, type Step } from '../../steps'
import type { SharedWorkbook, StepResult } from '../../workbook'
import { compareValues } from '../compose'
import { isHiddenBy, isWrite, type FormStep, type SavedChange } from '../forms'
import type { Unsent } from '../replica'

interface Meant {
  sheet: string
  r: string
  c: string
  truth: CellText
  saw: CellText
}

interface Authored {
  who: string
  seen: number
  kind: Unsent['kind']
  form: FormStep[]
  cells: Meant[]
  landed?: number
}

interface Held {
  truth: CellText
  rev: number
  by: string | null
  key: string | null
  token: number
}

interface Walked {
  step: Step
  before: Lists
  after: Lists
}

export interface Failure {
  kind: string
  rev: number
  why: string
  detail?: unknown
}

const keyOf = (sheet: string, r: string, c: string) => `${sheet}|${r}|${c}`

function partsOf(key: string): [string, string, string] {
  const [sheet = '', r = '', c = ''] = key.split('|')
  return [sheet, r, c]
}

function norm(text: string): string {
  if (!isFormula(text)) return text
  const long = (digits: string) => String(Number(Number(digits).toPrecision(15)))
  return text
    .replace(/\s+/g, '')
    .toUpperCase()
    .replace(/\d+\.\d{15,}/g, long)
}

function sortMap({ rows, order }: SortStep): Map<string, { r: string; by: number }> {
  const ids = fromRuns(rows)
  const map = new Map<string, { r: string; by: number }>()
  for (const [to, from] of order.entries()) {
    const [source, target] = [ids[from], ids[to]]
    if (from !== to && source && target) map.set(source, { r: target, by: to - from })
  }
  return map
}

const QUIET = new Set(['format', 'size', 'delete', 'move', 'sort', 'unsort'])
const isQuiet = (step: FormStep) =>
  QUIET.has(step.op) || (step.op === 'tab' && (step.do === 'delete' || step.do === 'move'))

export class Judge {
  readonly failures: Failure[] = []
  readonly told = new Map<string, string[]>()
  readonly restored = { fine: 0, broken: 0 }
  private readonly authored = new Map<string, Authored>()
  private readonly must: { key: string; why: string; rev: number }[] = []
  private readonly tries = new Map<string, number>()
  private readonly sortedCells = new Map<number, Map<string, Held>>()
  private readonly replaced = new Map<number, Map<string, Held>>()
  private readonly past: { rev: number; steps: Walked[] }[] = []
  private cells = new Map<string, Held>()
  private graves = new Map<string, Held>()
  private tokens = 0
  private rev = 0
  private key = ''
  private author: Authored | undefined
  private aims = new Map<string, Meant>()
  private steps: Walked[] = []
  private before: Lists
  private undone: number | undefined

  constructor(workbook: SharedWorkbook) {
    this.before = workbook.lists
    this.readAll(workbook)
  }

  private readAll(workbook: SharedWorkbook): void {
    this.cells = new Map()
    for (const { id } of workbook.lists.live())
      for (const [r, c] of workbook.filled(id)) {
        const truth = workbook.cellMeaning(id, r, c) ?? ''
        const held = { truth, rev: 0, by: null, key: null, token: ++this.tokens }
        this.cells.set(keyOf(id, r, c), held)
      }
  }

  fail(kind: string, why: string, detail?: unknown): void {
    if (this.failures.length < 20) this.failures.push({ kind, rev: this.rev, why, detail })
  }

  acted(who: string, key: string, { seen, kind, form }: Unsent): void {
    const cells: Meant[] = []
    for (const step of form) {
      if (!isWrite(step)) continue
      for (const { r, c, text, before } of step.cells)
        cells.push({ sheet: step.sheet, r, c, truth: text, saw: before })
      const { cut } = step
      for (const { r, c, before } of cut?.cells ?? [])
        cells.push({ sheet: cut?.sheet ?? '', r, c, truth: '', saw: before })
    }
    this.authored.set(key, structuredClone({ who, seen, kind, form, cells }))
  }

  noticed(key: string, kind: string): void {
    const kinds = this.told.get(key) ?? []
    this.told.set(key, kinds)
    kinds.push(kind)
  }

  pushed(key: string, tries: number): void {
    this.tries.set(key, tries)
  }

  save() {
    const { cells, graves, must, sortedCells, replaced } = this
    return structuredClone({ cells, graves, must, sortedCells, replaced })
  }

  takeBack(saved: ReturnType<Judge['save']>): void {
    this.cells = saved.cells
    this.graves = saved.graves
    this.must.splice(0, this.must.length, ...saved.must)
    if (this.author) delete this.author.landed
  }

  begin({ rev, change }: SavedChange, key: string): void {
    this.rev = rev
    this.undone = change.undo
    this.key = key
    this.steps = []
    this.aims = new Map()
    this.author = this.authored.get(key)
    const { author } = this
    if (!author) {
      this.fail('GHOST', 'a change nobody made landed', key)
      return
    }
    if (author.landed) this.fail('TWICE', `landed at ${author.landed} and ${rev}`, key)
    author.landed = rev
    for (const meant of structuredClone(author.cells)) {
      for (const { rev: at, steps } of this.past)
        if (at > author.seen) for (const walked of steps) carryMeant(meant, walked)
      this.aims.set(keyOf(meant.sheet, meant.r, meant.c), meant)
    }
  }

  beforeStep(step: Step, workbook: SharedWorkbook): void {
    this.before = workbook.lists.clone()
    if (step.op !== 'sort') return
    this.checkSorted(step, workbook)
    this.sortedCells.set(this.rev, structuredClone(this.cells))
  }

  private checkSorted(step: SortStep, workbook: SharedWorkbook): void {
    const sort = this.author?.form.find((held) => held.op === 'sort')
    if (sort?.op !== 'sort') return
    const ids = fromRuns(step.rows)
    workbook.evaluate()
    const values = sort.by.map(({ col }) => ids.map((r) => workbook.sortValue(step.sheet, r, col)))
    const order = ids.map((_, i) => i)
    order.sort((a, b) => {
      for (const [k, { direction }] of sort.by.entries()) {
        const compared = compareValues(values[k]?.[a] ?? '', values[k]?.[b] ?? '', direction)
        if (compared) return compared
      }
      return 0
    })
    const shown = (rows: number[]) =>
      JSON.stringify(rows.map((i) => values.map((value) => value[i])))
    const isTyped = sort.by.every(({ col }) =>
      ids.every((r) => {
        const text = workbook.cellText(step.sheet, r, col)
        return text ? !isFormula(text) : workbook.sortValue(step.sheet, r, col) === ''
      }),
    )
    if (isTyped && (this.tries.get(this.key) ?? 0) < 2 && shown(order) !== shown(step.order))
      this.fail('NOT SORTED', 'a sort left its rows out of order', this.key)
  }

  afterStep(step: Step, result: StepResult, workbook: SharedWorkbook): void {
    const { author, before } = this
    if (!author) return
    const after = workbook.lists
    if (!(step.op === 'name' && result.status !== 'write'))
      this.steps.push({ step, before, after: after.clone() })
    if (result.status === 'stopped' || result.status === 'skip') {
      this.mustTell(this.key, `${author.kind}: a step was skipped`)
      return
    }
    if (step.op === 'set' || step.op === 'paste') {
      for (const cell of result.cells ?? []) this.wroteCell(step.sheet, cell, workbook, author)
      for (const cell of result.cut ?? [])
        this.wroteCell(step.cut?.sheet ?? '', cell, workbook, author)
    } else if (step.op === 'sort') this.sorted(step, before, author)
    else if (step.op === 'move' || (step.op === 'name' && step.to !== undefined)) {
      const maps = [this.cells, this.graves, ...this.sortedCells.values()]
      for (const held of maps)
        for (const [key, cell] of held)
          cell.truth = carryText(cell.truth, partsOf(key)[0], { step, before, after })
    } else if (step.op === 'delete' || step.op === 'load' || step.op === 'tab')
      this.changedLines(step, workbook, author)
    else if (step.op === 'restore') {
      for (const [key, cell] of [...this.graves]) {
        if (!isLive(after, ...partsOf(key))) continue
        this.graves.delete(key)
        if (cell.truth !== '') this.cells.set(key, cell)
      }
    } else if (step.op === 'put' && step.type === 'merge' && step.value)
      this.merged(step, workbook, author)
  }

  private mustTell(key: string | null, why: string): void {
    if (key) this.must.push({ key, why, rev: this.rev })
  }

  private sorted(step: SortStep, before: Lists, author: Authored): void {
    const map = sortMap(step)
    const next = new Map<string, Held>()
    for (const [key, cell] of this.cells) {
      const [sheet, r, c] = partsOf(key)
      const isIn = sheet === step.sheet && (!step.cols || runsHave(step.cols, c))
      const to = isIn ? map.get(r) : undefined
      if (to) cell.truth = carry(cell.truth, sheet, before, { rows: to.by })
      next.set(to ? keyOf(sheet, to.r, c) : key, cell)
    }
    this.cells = next
    if (author.kind === 'edit') return
    const undone = this.undone
    const was = undone === undefined ? undefined : this.sortedCells.get(undone)
    for (const [key, cell] of this.cells) {
      const [sheet, , c] = partsOf(key)
      if (sheet !== step.sheet || (step.cols && !runsHave(step.cols, c))) continue
      const held = was?.get(key)
      const isOwn = cell.rev === held?.rev || cell.by === author.who
      if (held?.token === cell.token && isOwn) cell.truth = held.truth
    }
  }

  private changedLines(step: Step, workbook: SharedWorkbook, author: Authored): void {
    const after = workbook.lists
    if (step.op === 'tab' && step.do === 'duplicate') {
      for (const key of [...this.cells.keys()]) {
        const [sheet, r, c] = partsOf(key)
        if (sheet !== step.from || !isLive(after, step.sheet, r, c)) continue
        const truth = workbook.cellMeaning(step.sheet, r, c) ?? ''
        const held = { truth, rev: this.rev, by: author.who, key: this.key, token: ++this.tokens }
        this.cells.set(keyOf(step.sheet, r, c), held)
      }
      return
    }
    for (const [key, cell] of [...this.cells]) {
      if (step.op !== 'load' && isLive(after, ...partsOf(key))) continue
      this.cells.delete(key)
      this.graves.set(key, cell)
      if (cell.truth === '' || cell.by === author.who) continue
      if ('if_empty' in step && step.if_empty)
        this.fail('LOST', 'the undo of an insert deleted text of someone else', { key, cell })
      else if (cell.rev > author.seen)
        this.mustTell(cell.key, 'their new text was deleted by someone who had not seen it')
    }
    if (step.op !== 'load') return
    this.graves = new Map()
    this.sortedCells.clear()
    this.readAll(workbook)
  }

  private merged(
    { sheet, value }: Step & { op: 'put' },
    workbook: SharedWorkbook,
    author: Authored,
  ): void {
    const range = value && 'range' in value ? value.range : undefined
    const box = range && sheet !== null && workbook.range(sheet, range)
    const tab = sheet === null ? undefined : workbook.lists.tab(sheet)
    if (!box || !tab) return
    for (const [key, cell] of this.cells) {
      const [at, r, c] = partsOf(key)
      if (at !== sheet || cell.truth === '' || cell.by === author.who || cell.rev <= author.seen)
        continue
      const [row, col] = [tab.rows.pos(r), tab.cols.pos(c)]
      if (row >= 0 && col >= 0 && isHiddenBy(box, row, col))
        this.mustTell(cell.key, 'their new text was hidden by a merge')
    }
  }

  private wroteCell(
    sheet: string,
    { r, c, status }: NonNullable<StepResult['cells']>[number],
    workbook: SharedWorkbook,
    author: Authored,
  ): void {
    const key = keyOf(sheet, r, c)
    const old = this.cells.get(key)
    const aim = this.aims.get(key)
    if (status !== 'write' && status !== 'same') {
      this.mustTell(this.key, `${author.kind}: a cell was skipped`)
      return
    }
    if (!aim) {
      if (author.kind === 'edit')
        this.fail('WRONG CELL', `wrote ${key}, which its author never pointed at`, this.key)
      return
    }
    if (status === 'same') return
    const { lists } = workbook
    const said = (text: CellText) => norm(fromIds(text, sheet, lists))
    const isUnseen = !!old && old.truth !== '' && old.rev > author.seen && old.by !== author.who
    if (isUnseen && said(aim.saw) !== said(old.truth))
      this.fail('OVERWRITTEN', 'erased text its author had not seen', { key, old, by: this.key })
    const changed = this.replaced.get(this.rev) ?? new Map<string, Held>()
    this.replaced.set(this.rev, changed)
    if (old) changed.set(key, old)
    const changes = author.kind === 'edit' ? [] : [...this.replaced.values()].reverse()
    const earlier = changes.find((change) => change !== changed && change.has(key))?.get(key)
    const isBack = !!earlier && said(earlier.truth) === said(aim.truth)
    const token = isBack ? earlier.token : ++this.tokens
    const held = { truth: aim.truth, rev: this.rev, by: author.who, key: this.key, token }
    if (aim.truth === '') this.cells.delete(key)
    else this.cells.set(key, held)
    if (aim.truth !== '' && isCovered(workbook, sheet, r, c))
      this.mustTell(this.key, 'their text is hidden under a merged cell')
  }

  end(workbook: SharedWorkbook): void {
    const { lists } = workbook
    let filled = 0
    for (const { id, rows, cols } of lists.live()) {
      const size = workbook.savedExtent(id)
      const isFit = (n: number, most: number) => n >= 1 && n <= most
      if (
        !isFit(size.rows, GRID.row) ||
        !isFit(size.cols, GRID.col) ||
        !rows.length ||
        !cols.length
      )
        this.fail('SIZE', 'a tab has no rows or columns, or more than the grid', { id, size })
      for (const [r, c] of workbook.filled(id))
        if (rows.pos(r) >= size.rows || cols.pos(c) >= size.cols)
          this.fail('SIZE', 'a filled cell is outside the sheet', { id, r, c, size })
    }
    for (const { id } of lists.live())
      for (const [r, c] of workbook.filled(id)) {
        filled++
        const key = keyOf(id, r, c)
        const text = workbook.cellText(id, r, c) ?? ''
        const cell = this.cells.get(key)
        if (!cell) this.fail('CONTENT', 'text in a cell that should be empty', { key, text })
        else this.checkCell(key, cell, text, id, lists)
      }
    const expected = [...this.cells].filter(
      ([key, { truth }]) => truth !== '' && isLive(lists, ...partsOf(key)),
    )
    if (filled !== expected.length && !this.failures.length) {
      const missing = expected.find(([key]) => !workbook.cellText(...partsOf(key)))
      this.fail('CONTENT', 'text is missing from the sheet', missing)
    }
    this.past.push({ rev: this.rev, steps: this.steps.filter(({ step }) => isLayout(step)) })
  }

  private checkCell(key: string, { truth, key: by }: Held, text: string, id: string, lists: Lists) {
    const want = fromIds(truth, id, lists)
    if (norm(want) === norm(text)) return
    const why = wrongRef(truth, text, id, lists)
    this.fail(isFormula(text) ? 'WRONG FORMULA' : 'CONTENT', why, { key, want, text, by })
  }

  finish(): void {
    const isTold = (key: string) => this.told.has(key)
    for (const { key, why, rev } of this.must)
      if (!isTold(key)) this.fail('NOT TOLD', why, { key, rev })
    const last = new Map<string, number>()
    for (const [key, { who, landed, form, kind }] of this.authored) {
      if (!landed) {
        if (!isTold(key) && !form.every(isQuiet))
          this.fail('LOST', `${kind} never landed and its author was not told`, { key, form })
        continue
      }
      if (landed < (last.get(who) ?? 0))
        this.fail('ORDER', `${key} landed before an earlier change of the same person`)
      last.set(who, landed)
    }
  }
}

function isLive(lists: Lists, sheet: string, r: string, c: string): boolean {
  const tab = lists.tab(sheet)
  return !!tab && tab.rows.pos(r) >= 0 && tab.cols.pos(c) >= 0
}

export function isCovered(workbook: SharedWorkbook, sheet: string, r: string, c: string): boolean {
  const tab = workbook.lists.tab(sheet)
  if (!tab) return false
  return workbook.merges(sheet).some((box) => isHiddenBy(box, tab.rows.pos(r), tab.cols.pos(c)))
}

function carryText(text: CellText, sheet: string, { step, before, after }: Walked): CellText {
  if (step.op === 'move') {
    const shift = shiftOf(step, before, after)
    return shift ? moveRefs(text, sheet, shift) : text
  }
  return step.op === 'name' && step.to !== undefined ? renameRefs(text, step.name, step.to) : text
}

function carryMeant(meant: Meant, walked: Walked): void {
  const { step, before } = walked
  const { sheet } = meant
  if (step.op !== 'sort') {
    meant.truth = carryText(meant.truth, sheet, walked)
    meant.saw = carryText(meant.saw, sheet, walked)
    return
  }
  if (step.sheet !== sheet || (step.cols && !runsHave(step.cols, meant.c))) return
  const to = sortMap(step).get(meant.r)
  if (!to) return
  meant.r = to.r
  meant.truth = carry(meant.truth, sheet, before, { rows: to.by })
  meant.saw = carry(meant.saw, sheet, before, { rows: to.by })
}

type Ref = Exclude<Formula[number], string>

function refsIn(text: Formula): (Ref | '#REF!')[] {
  return text.flatMap((part): (Ref | '#REF!')[] => {
    if (typeof part !== 'string') return [part]
    const lost = part.replace(/"(?:[^"]|"")*"/g, '').match(/#REF!/g) ?? []
    return lost.map(() => '#REF!')
  })
}

function wrongRef(truth: CellText, text: string, sheet: string, lists: Lists): string {
  const now = toIds(text, sheet, lists)
  if (typeof now === 'string') return 'the text is not what was typed'
  if (typeof truth === 'string') return 'text became a formula'
  const want = refsIn(truth)
  const got = refsIn(now)
  if (want.length !== got.length) return 'a reference is missing'
  for (const [i, a] of want.entries()) {
    const b = got[i]
    if (b === '#REF!' || b === undefined) continue
    const wrong =
      a === '#REF!' ? 'a lost reference points somewhere' : wrongPlace(a, b, sheet, lists)
    if (wrong) return wrong
  }
  return hasDead(truth, sheet, lists)
    ? 'a lost reference changed'
    : 'a reference was not given back'
}

function wrongPlace(a: Ref, b: Ref, sheet: string, lists: Lists): string | null {
  if ('ghost' in a || 'ghost' in b)
    return JSON.stringify(a) === JSON.stringify(b) ? null : 'a reference to a missing tab changed'
  if ((a.tab ?? sheet) !== (b.tab ?? sheet)) return 'points at another tab'
  const tab: Tab | undefined = lists.all().find(({ id }) => id === (a.tab ?? sheet))
  if (!tab) return null
  for (const axis of ['row', 'col'] as const) {
    const line = axis === 'row' ? tab.rows : tab.cols
    const [first, last] = [a.a[axis], (a.b ?? a.a)[axis]]
    const [from, to] = [b.a[axis], (b.b ?? b.a)[axis]]
    if (JSON.stringify([first, last]) === JSON.stringify([from, to])) continue
    if (!a.b) return 'points at another cell'
    const slot = (spot: typeof first) =>
      typeof spot === 'string' ? line.find(spot)?.slot : undefined
    const [lo, hi, l, h] = [slot(first), slot(last), slot(from), slot(to)]
    if (lo === undefined || hi === undefined || l === undefined || h === undefined)
      return 'a range ends somewhere else'
    if (l < lo || h > hi) return 'a range grew'
  }
  return null
}
