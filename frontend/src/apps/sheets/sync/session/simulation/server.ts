import { fromRuns, GRID, Line, runsHave, toRuns, type LineRun, type Run } from '../../ids'
import { Lists, type Tab, type TabLines } from '../../lists'
import { editsOf, isLayout, type Change, type ObjectValue, type Step } from '../../steps'
import { APPLY_VERSION } from '../../version'
import { listsAfter, type SavedChange } from '../forms'

export interface EditMax {
  bytes: number
  sizeOf(change: Change): number
}

interface Write {
  sheet: string | null
  rows: Run[] | null
  cols: Run[] | null
  isPlain: boolean
}

interface Labels {
  layout: 0 | 1 | 2
  writes: Write[]
  sorts: Write[]
  tabs: (string | null)[]
}

interface Sender {
  sid: string
  seq: number
  counter: number
}

interface Pushed {
  seq: number
  tries: number
  change: Change
}

export interface Push {
  lineage: string
  epoch: number
  apply: number
  session: number
  changes: Pushed[]
}

export interface Answer {
  seq: number
  rev?: number
  saved?: true
  refused?: string
}

interface Checking {
  since: Labels[]
  browser: number
  counter: number
  tries: number
  frame: number
  lists: Lists
}

const NUMBER = /^[+-]?(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?%?$/
const LABEL_RUNS = 32

const looksLikeFormula = (text: unknown) =>
  typeof text === 'string' && /^[=+-]/.test(text) && !NUMBER.test(text)

const runsMeet = (a: Run[] | null, b: Run[] | null) =>
  !a ||
  !b ||
  a.some((x) => b.some((y) => x[0] === y[0] && x[1] < y[1] + y[2] && y[1] < x[1] + x[2]))

function cover(ids: readonly string[]): Run[] | null {
  const order = (id: string) => id.split('.').map(Number)
  const sorted = [...new Set(ids)].sort((a, b) => {
    const [[p = 0, q = 0], [r = 0, s = 0]] = [order(a), order(b)]
    return p - r || q - s
  })
  const runs = toRuns(sorted)
  return runs.length > LABEL_RUNS ? null : runs
}

function newIds(step: Step): Run | null {
  if (step.op === 'insert') return step.ids
  if (step.op !== 'tab' || (step.do !== 'add' && step.do !== 'duplicate')) return null
  return toRuns([step.sheet])[0] ?? null
}

function writesOf(step: Step, lists: Lists): Write[] {
  if (step.op === 'set' || step.op === 'paste') {
    const isPlain = step.op === 'set'
    const write = (sheet: string, cells: readonly (readonly [string, string, ...unknown[]])[]) => ({
      sheet,
      rows: cover(cells.map(([r]) => r)),
      cols: cover(cells.map(([, c]) => c)),
      isPlain,
    })
    const { cut } = step
    const writes = [write(step.sheet, editsOf(step))]
    return cut?.cells.length ? [...writes, write(cut.sheet, cut.cells)] : writes
  }
  if (step.op === 'put' && step.sheet !== null) return rangesOf(step, lists)
  if (step.op === 'restore') {
    const rows = 'axis' in step && step.axis === 'row' ? step.ids : null
    const cols = 'axis' in step && step.axis === 'col' ? step.ids : null
    return [{ sheet: step.sheet, rows, cols, isPlain: false }]
  }
  if (step.op === 'load') return [{ sheet: null, rows: null, cols: null, isPlain: false }]
  if (step.op === 'sort')
    return [{ sheet: step.sheet, rows: step.rows, cols: step.cols, isPlain: false }]
  return []
}

function rangesOf(
  {
    sheet,
    value,
    before,
  }: { sheet: string; value: ObjectValue | null; before: ObjectValue | null },
  lists: Lists,
): Write[] {
  const tab = lists.tab(sheet)
  const between = (line: Line | undefined, a: string, b: string) => {
    const [x, y] = [line?.pos(a) ?? -1, line?.pos(b) ?? -1]
    return line && x >= 0 && y >= 0 ? line.between(Math.min(x, y), Math.max(x, y)) : null
  }
  return [value?.range, before?.range].flatMap((range) => {
    if (!range) return []
    const [row, col, lastRow, lastCol] = range
    const rows = between(tab?.rows, row, lastRow)
    return [{ sheet, rows, cols: between(tab?.cols, col, lastCol), isPlain: false }]
  })
}

function formulaIn(step: Step): 'text' | 'ids' | null {
  const texts: unknown[] = []
  if (step.op === 'set' || step.op === 'paste') {
    for (const [, , text, , before] of editsOf(step)) texts.push(text, before)
    for (const [, , text] of step.cut?.cells ?? []) texts.push(text)
  } else if (step.op === 'restore') for (const [, , text] of step.cells) texts.push(text)
  else if (step.op === 'put' && step.sheet !== null)
    texts.push(step.value?.formula, step.before?.formula)
  else if (step.op === 'name') return 'text'
  if (texts.some(looksLikeFormula)) return 'text'
  return texts.some(Array.isArray) ? 'ids' : null
}

function forget(line: Line, dead: readonly Run[]): Line {
  const runs = line.toJSON().flatMap(([browser, first, count, alive]): LineRun[] => {
    if (alive) return [[browser, first, count, alive]]
    const left = fromRuns([[browser, first, count]]).filter((id) => !runsHave(dead, id))
    return toRuns(left).map((run): LineRun => [...run, 0])
  })
  return new Line(runs)
}

export class TestServer {
  readonly lineage = 'L1'
  apply = APPLY_VERSION
  epoch = 1
  head = 0
  trimmed = 0
  lists: Lists
  readonly log = new Map<number, SavedChange>()
  readonly copies: Map<number, readonly TabLines[]>
  readonly senders = new Map<number, Sender>()
  private lastLayout = 0
  private readonly labels = new Map<number, Labels>()
  private readonly done = new Map<string, number>()
  private readonly maxChars: number
  private readonly editMax: EditMax | null

  constructor(
    tabs: readonly TabLines[],
    {
      maxChars = 64 * 2 ** 20,
      editMax = null,
    }: { maxChars?: number; editMax?: EditMax | null } = {},
  ) {
    this.lists = new Lists(tabs)
    this.copies = new Map([[0, tabs]])
    this.maxChars = maxChars
    this.editMax = editMax
  }

  private copied = (rev: number) => this.copies.get(rev) ?? []

  session(sid: string): number {
    for (const [browser, sender] of this.senders) if (sender.sid === sid) return browser
    const browser = this.senders.size + 1
    this.senders.set(browser, { sid, seq: 0, counter: 0 })
    return browser
  }

  push(push: Push): { epoch: number; head: number; answers: Answer[] } {
    const sender = this.senders.get(push.session)
    const whole = this.refusedWhole(push, sender)
    const done = (answers: Answer[]) => ({ epoch: this.epoch, head: this.head, answers })
    if (whole || !sender)
      return done(push.changes.map(({ seq }) => ({ seq, refused: whole ?? 'session' })))
    let isBlocked = false
    const answers = push.changes.map(({ seq, tries, change }): Answer => {
      if (seq <= sender.seq) {
        const rev = this.done.get(`${push.session}:${seq}`)
        return rev === undefined ? { seq, saved: true } : { seq, rev }
      }
      if (isBlocked) return { seq, refused: 'behind' }
      const refused = this.check(change, sender, push.session, tries)
      if (refused) {
        isBlocked = true
        return { seq, refused }
      }
      sender.seq = seq
      return { seq, rev: this.land(change, sender, push.session, seq) }
    })
    return done(answers)
  }

  private refusedWhole(push: Push, sender?: Sender): string | null {
    if (push.lineage !== this.lineage) return 'lineage'
    if (!sender) return 'session'
    if (push.epoch !== this.epoch) return 'epoch'
    return push.apply === this.apply ? null : 'version'
  }

  private since(frame: number): Labels[] {
    const out: Labels[] = []
    for (let rev = frame + 1; rev <= this.head; rev++) {
      const labels = this.labels.get(rev)
      if (labels) out.push(labels)
    }
    return out
  }

  private check(change: Change, sender: Sender, browser: number, tries: number): string | null {
    if (change.v !== 1) return 'v'
    if (JSON.stringify(change).length > this.maxChars) return 'size'
    if (this.editMax && this.editMax.sizeOf(change) > this.editMax.bytes) return 'size'
    if (change.frame < this.trimmed) return 'old'
    if (change.frame > this.head) return 'frame'
    const checking: Checking = {
      since: this.since(change.frame),
      browser,
      counter: sender.counter,
      tries,
      frame: change.frame,
      lists: this.lists,
    }
    for (const step of change.ops) {
      const refused = this.checkStep(step, checking)
      if (refused) return refused
      checking.lists = listsAfter(checking.lists, step, this.copied)
    }
    return null
  }

  private checkStep(step: Step, at: Checking): string | null {
    const tab = 'sheet' in step && step.sheet !== null ? at.lists.tab(step.sheet) : undefined
    return (
      this.checkNames(step, at, tab) ??
      this.checkFormulas(step, at) ??
      this.checkSorted(step, at) ??
      this.checkAlive(step, at, tab) ??
      this.checkSort(step, at, tab) ??
      this.checkEmpty(step, at) ??
      checkRepeats(step)
    )
  }

  private checkNames(step: Step, at: Checking, tab: Tab | undefined): string | null {
    const fresh = newIds(step)
    if (fresh) {
      if (fresh[0] !== at.browser || fresh[1] <= at.counter || fresh[2] < 1) return 'id'
      at.counter = fresh[1] + fresh[2] - 1
    }
    const named = (step.op === 'tab' || step.op === 'restore') && 'name' in step ? step.name : null
    const holder = named === null ? undefined : at.lists.named(named)
    if (holder && 'sheet' in step && holder.id !== step.sheet) return 'name'
    if (step.op !== 'tab' || !tab) return null
    if (step.do === 'rename' && tab.name !== step.was) return 'was'
    return step.do === 'delete' && at.lists.live().length === 1 ? 'last-tab' : null
  }

  private checkFormulas(step: Step, { frame }: Checking): string | null {
    const from = step.op === 'paste' && step.clip !== undefined ? Math.min(step.clip, frame) : frame
    const formula = this.lastLayout > from ? formulaIn(step) : null
    if (!formula) return null
    const least = formula === 'ids' ? 1 : 0
    return from < this.trimmed || this.since(from).some(({ layout }) => layout > least) ? 'a' : null
  }

  private checkSorted(step: Step, { since, frame, lists }: Checking): string | null {
    const sorts = this.lastLayout > frame ? since.flatMap((labels) => labels.sorts) : []
    if (!sorts.length) return null
    const isWhole =
      'axis' in step && step.axis === 'row' && ['delete', 'move', 'insert'].includes(step.op)
    const isHit = (sheet: string, rows: Run[] | null, cols: Run[] | null) =>
      sorts.some((sort) => {
        if (sort.sheet !== sheet || !runsMeet(rows, sort.rows)) return false
        return isWhole ? !sort.cols : runsMeet(cols, sort.cols)
      })
    if (isWhole && 'axis' in step) {
      const rows = step.op === 'insert' ? [] : [...step.ids]
      if ('before' in step && step.before !== null) rows.push(...toRuns([step.before]))
      return isHit(step.sheet, rows, null) ? 'b' : null
    }
    if (step.op === 'format')
      return step.ranges.some(([rows, cols]) => rows && cols && isHit(step.sheet, rows, cols))
        ? 'b'
        : null
    if (step.op !== 'set' && step.op !== 'paste' && step.op !== 'put') return null
    const named = writesOf(step, lists)
    return named.some(({ sheet, rows, cols }) => isHit(sheet ?? '', rows, cols)) ? 'b' : null
  }

  private checkAlive(step: Step, { lists, since }: Checking, tab: Tab | undefined): string | null {
    if (step.op === 'restore') {
      const line = 'axis' in step ? lists.line(step.sheet, step.axis) : undefined
      const isDead =
        'axis' in step
          ? fromRuns(step.ids).every((id) => line?.find(id)?.alive === false)
          : lists.all().find(({ id }) => id === step.sheet)?.alive === 0
      if (!isDead || since.some(({ tabs }) => tabs.includes(null))) return 'restore'
    } else if (!isAlive(step, lists, tab)) return 'c'
    if (step.op === 'delete' && 'axis' in step) {
      const length = lists.line(step.sheet, step.axis)?.length ?? 0
      if (fromRuns(step.ids).length >= length) return 'last-line'
    }
    if (step.op === 'load') return this.copies.has(step.rev) ? null : 'copy'
    if (!('axis' in step) || (step.op !== 'insert' && step.op !== 'restore')) return null
    const added = step.op === 'insert' ? step.ids[2] : fromRuns(step.ids).length
    const length = lists.line(step.sheet, step.axis)?.length ?? 0
    return length + added > GRID[step.axis] ? 'grid' : null
  }

  private checkSort(step: Step, { since, tries }: Checking, tab: Tab | undefined): string | null {
    if (step.op !== 'sort' || !tab) return null
    const places = fromRuns(step.rows).map((id) => tab.rows.pos(id))
    if (places.some((at, i) => at < 0 || at !== (places[0] ?? 0) + i)) return 'd'
    const isRelaxed = tries >= 2
    const isHit = ({ sheet, rows, cols, isPlain }: Write) =>
      !(isRelaxed && isPlain) &&
      (sheet === null || sheet === step.sheet) &&
      runsMeet(rows, step.rows) &&
      runsMeet(cols, step.cols)
    return since.some(({ writes }) => writes.some(isHit)) ? 'd' : null
  }

  private checkEmpty(step: Step, { since }: Checking): string | null {
    if (!('if_empty' in step) || !step.if_empty) return null
    if (step.op === 'tab') {
      const isNamed = ({ tabs }: Labels) => tabs.includes(step.sheet) || tabs.includes(null)
      return since.some(isNamed) ? 'e' : null
    }
    const isHit = ({ sheet, rows, cols }: Write) =>
      (sheet === null || sheet === step.sheet) &&
      runsMeet(step.axis === 'row' ? rows : cols, step.ids)
    return since.some(({ writes }) => writes.some(isHit)) ? 'e' : null
  }

  private land(change: Change, sender: Sender, browser: number, seq: number): number {
    const rev = ++this.head
    const labels: Labels = { layout: 0, writes: [], sorts: [], tabs: [] }
    for (const step of change.ops) {
      const fresh = newIds(step)
      if (fresh) sender.counter = fresh[1] + fresh[2] - 1
      if (isLayout(step)) {
        const layout = step.op === 'move' || step.op === 'name' ? 2 : 1
        labels.layout = layout > labels.layout ? layout : labels.layout
      }
      labels.tabs.push(step.op === 'load' ? null : 'sheet' in step ? (step.sheet ?? '') : '')
      const writes = writesOf(step, this.lists)
      labels.writes.push(...writes)
      if (step.op === 'sort') labels.sorts.push(...writes)
      this.lists = listsAfter(this.lists, step, this.copied)
    }
    if (labels.layout) this.lastLayout = rev
    this.labels.set(rev, labels)
    this.log.set(rev, { rev, session: browser, seq, change })
    this.done.set(`${browser}:${seq}`, rev)
    return rev
  }

  void(bad: number): number {
    const rev = ++this.head
    this.log.set(rev, {
      rev,
      session: 0,
      seq: 0,
      change: { v: 1, frame: rev - 1, ops: [], voids: bad },
    })
    this.epoch++
    const voided = new Set([...this.log.values()].map(({ change }) => change.voids))
    const from = Math.max(...[...this.copies.keys()].filter((copied) => copied < bad))
    this.lists = new Lists(this.copied(from))
    for (const [at, { change }] of this.log)
      if (at > from && !voided.has(at))
        for (const step of change.ops) this.lists = listsAfter(this.lists, step, this.copied)
    const everything: Write = { sheet: null, rows: null, cols: null, isPlain: false }
    this.labels.set(rev, { layout: 2, writes: [everything], sorts: [], tabs: [null] })
    this.lastLayout = rev
    return rev
  }

  deploy(version: number): void {
    this.apply = version
    const rev = ++this.head
    const change: Change = { v: 1, frame: rev - 1, ops: [{ op: 'version', version }] }
    this.log.set(rev, { rev, session: 0, seq: 0, change })
    this.labels.set(rev, { layout: 0, writes: [], sorts: [], tabs: [] })
  }

  trim(through: number): void {
    const left = this.lists.toJSON().filter((tab) => {
      const copied = this.copied(through).find(({ id }) => id === tab.id)
      return tab.alive || !copied || copied.alive
    })
    const dead = (runs: readonly LineRun[]) =>
      runs.flatMap(([browser, first, count, alive]): Run[] =>
        alive ? [] : [[browser, first, count]],
      )
    this.lists = new Lists(
      left.map((tab) => {
        const copied = this.copied(through).find(({ id }) => id === tab.id)
        if (!copied) return tab
        const rows = forget(new Line(tab.rows), dead(copied.rows)).toJSON()
        return { ...tab, rows, cols: forget(new Line(tab.cols), dead(copied.cols)).toJSON() }
      }),
    )
    for (const [rev, { session, seq }] of [...this.log]) {
      if (rev > through) continue
      this.done.delete(`${session}:${seq}`)
      this.log.delete(rev)
      this.labels.delete(rev)
    }
    this.trimmed = Math.max(this.trimmed, through)
  }

  changes(after: number): SavedChange[] {
    return [...this.log.values()].filter(({ rev }) => rev > after).sort((a, b) => a.rev - b.rev)
  }
}

function isAlive(step: Step, lists: Lists, tab: Tab | undefined): boolean {
  if (step.op === 'name' || step.op === 'load' || step.op === 'version') return true
  if (step.sheet === null) return true
  if (step.op === 'tab') {
    if ('before' in step && step.before !== null && !lists.tab(step.before)) return false
    if (step.do === 'add') return true
    return !!lists.tab(step.do === 'duplicate' ? step.from : step.sheet)
  }
  if (!tab) return false
  const all = (line: Line, runs: readonly Run[] | null) =>
    !runs || fromRuns(runs).every((id) => line.pos(id) >= 0)
  const isCell = (held: Tab, [r, c]: readonly [string, string, ...unknown[]]) =>
    held.rows.pos(r) >= 0 && held.cols.pos(c) >= 0
  switch (step.op) {
    case 'set':
    case 'paste': {
      const { cut } = step
      const source = cut && lists.tab(cut.sheet)
      if (cut && !(source && cut.cells.every((cell) => isCell(source, cell)))) return false
      return editsOf(step).every((cell) => isCell(tab, cell))
    }
    case 'format':
      return step.ranges.every(([rows, cols]) => all(tab.rows, rows) && all(tab.cols, cols))
    case 'put': {
      const range = step.value?.range
      return !range || (isCell(tab, [range[0], range[1]]) && isCell(tab, [range[2], range[3]]))
    }
    case 'sort':
      return all(tab.rows, step.rows) && all(tab.cols, step.cols)
    case 'restore':
      return true
    default: {
      const line = step.axis === 'row' ? tab.rows : tab.cols
      const before = 'before' in step ? step.before : null
      if (before !== null && line.pos(before) < 0) return false
      if (step.op === 'insert') return true
      return all(line, step.ids) && !(before !== null && runsHave(step.ids, before))
    }
  }
}

function checkRepeats(step: Step): string | null {
  if (step.op !== 'put' || step.sheet === null) return null
  const lines = [step.added, step.taken].flatMap((one) => Object.values(one ?? {}))
  const repeats = (runs: Run[]) => new Set(fromRuns(runs)).size !== fromRuns(runs).length
  return lines.some(repeats) ? 'malformed' : null
}
