import type { OpenedCopy, SavedCopy } from '../copy'
import type { Run } from '../ids'
import { Lists, type TabLines } from '../lists'
import type { Change, Step } from '../steps'
import { SharedWorkbook, type StepResult } from '../workbook'
import { composeSteps, shownSteps } from './compose'
import { cellKey, movedBack, movesIn, stillOwn, toForm, type Moved } from './edits'
import {
  changesLists,
  follow,
  isFollowed,
  isWrite,
  listsAfter,
  movesForms,
  namedTabs,
  piecesOf,
  sheetsOf,
  touchedBy,
  touchLooks,
  undoForm,
  waitsForServer,
  walkOf,
  type FormCell,
  type FormStep,
  type SavedChange,
} from './forms'
import { LandedWork, type LandedText } from './landed'
import { OwnTexts } from './ownTexts'
import type { CellPlace, DroppedCell, Edit, Notice, NoticeKind, SheetUpdate } from './types'

export interface Sender {
  sid: string
  browser: number | null
  openedAt: number
}

export interface Unsent {
  from: Sender
  seq: number
  kind: 'edit' | 'undo' | 'redo'
  form: FormStep[]
  tries: number
  seen: number
  undoes?: number
  after?: number
  memo?: unknown
  group?: string
}

export interface StoredUnsent {
  unsent: Unsent
  rev: number
}

export interface SavedWork {
  rev: number
  lists: TabLines[]
  texts: LandedText[]
  textsRev: number
  unsent: StoredUnsent[]
}

export interface PushedChange {
  seq: number
  tries: number
  change: Change
}

export interface Told extends Omit<Notice, 'actions'> {
  action: string
  unsent?: Unsent
  rest?: Unsent[]
}

interface Done {
  parts: Unsent[]
  form: FormStep[]
  rev: number
  memo: unknown
  moves: Moved[]
}

interface Shown {
  steps: Step[]
  results: StepResult[]
  takeBack: () => void
}

interface Rewrote {
  at: number
  key: string
  text: FormCell['before']
}

export interface ReplicaOptions {
  copy: SavedCopy
  opened?: OpenedCopy
  copies: ReadonlyMap<number, SavedCopy>
  apply: number
  own: Sender
  badRev?: number
  tell(told: Told): void
  dropped(cells: readonly DroppedCell[], rewritten: readonly Unsent[]): void
  updated(update: SheetUpdate): void
}

export type Made =
  | { state: 'shown' | 'pending'; kind: Unsent['kind']; memo: unknown; form: FormStep[] }
  | { state: 'nothing' }

const PUSHED_CHANGES = 48
const PUSHED_CELLS = 20_000
const TRIES_MAX = 30
const PART_CHARS = 2 ** 20
const HOLD_CELLS = 5_000
const UNDO_STEPS = 1_000
const NOTHING: Made = { state: 'nothing' }

export const actionOf = ({ from, seq }: Pick<Unsent, 'from' | 'seq'>) => `${from.sid}:${seq}`

const isDateOrder = (step: FormStep) =>
  step.op === 'put' && step.sheet === null && step.type === 'dateOrder'
const waits = (unsent: Unsent) => unsent.form.some(waitsForServer)
const changesValues = ({ op }: Step) => op !== 'format' && op !== 'size' && op !== 'put'
const goesAlone = ({ form }: Unsent) =>
  form.some((step) => step.op === 'sort' || step.op === 'unsort' || 'if_empty' in step)
const cellCount = ({ form }: Unsent) => {
  let count = 0
  for (const step of form) count += isWrite(step) ? step.cells.length : 1
  return count
}

export class Replica {
  readonly workbook: SharedWorkbook
  readonly unsent: Unsent[] = []
  rev: number
  needRev = 0
  isOutdated = false
  hasFailed = false
  isStale = false
  private open: Unsent | null = null
  private readonly wanted = new Map<Done, 'undo' | 'redo'>()
  private lastSeq = 0
  private lastId = 0
  private isApplying = false
  private listsThen: Lists
  private undone: Done[] = []
  private done: Done[] = []
  readonly landed: LandedWork
  private readonly waiting = new Map<number, SavedChange>()
  private readonly voided = new Set<number>()
  private readonly shown = new Map<Unsent, Shown[]>()
  private notShown: OwnTexts | null = null
  private readonly heldAt = new Map<number, number>()
  readonly touchedAt = new Map<string, number>()
  private readonly senders: Sender[]

  constructor(private readonly options: ReplicaOptions) {
    const { copy, copies } = options
    this.senders = [options.own]
    this.workbook = new SharedWorkbook(options.opened ?? copy, (rev) => {
      const found = copies.get(rev)
      if (!found) throw new Error(`No saved copy at ${rev}`)
      return found
    })
    this.landed = new LandedWork(this.workbook, options.tell)
    this.rev = copy.head.rev
    this.listsThen = this.workbook.lists
  }

  get isStuck(): boolean {
    return this.isOutdated || this.hasFailed
  }

  get canUndo(): boolean {
    return this.done.length > 0
  }

  get canRedo(): boolean {
    return this.undone.length > 0
  }

  get missingCopy(): number | null {
    const next = this.waiting.get(this.rev + 1)
    for (const step of next?.change.ops ?? [])
      if (step.op === 'load' && !this.options.copies.has(step.rev)) return step.rev
    return null
  }

  get isBehind(): boolean {
    return this.rev < this.needRev
  }

  private oldTabs = (rev: number): TabLines[] => this.options.copies.get(rev)?.head.tabs ?? []

  newIds(count: number): Run | null {
    const { browser } = this.options.own
    if (browser === null) return null
    const first = this.lastId + 1
    this.lastId += count
    return [browser, first, count]
  }

  begin(): void {
    this.open ??= this.add('edit', [])
  }

  private get isHolding(): boolean {
    return !!this.open && cellCount(this.open) >= HOLD_CELLS
  }

  finish(memo?: unknown): Made {
    if (this.isHolding) this.applyWaiting()
    const { open } = this
    this.open = null
    this.heldAt.clear()
    if (!open) return NOTHING
    if (!open.form.length) {
      this.remove(open)
      return NOTHING
    }
    open.memo = memo
    const parts = this.split(open)
    this.remember(parts)
    return this.stateOf(parts)
  }

  cancel(): Made {
    const { open } = this
    this.open = null
    this.heldAt.clear()
    if (open) this.remove(open)
    this.applyWaiting()
    return NOTHING
  }

  edit(edits: readonly Edit[], memo?: unknown): Made {
    const form = toForm(edits, this.workbook, this.waitingTexts)
    if (!form.length) return NOTHING
    if (!this.open) {
      const parts = this.addParts('edit', form)
      for (const part of parts) part.memo = memo
      this.remember(parts)
      this.tellShown(parts)
      return this.stateOf(parts)
    }
    this.open.form.push(...structuredClone(form))
    this.show(this.open, form)
    const steps = this.shown.get(this.open)?.at(-1)?.steps
    if (steps) this.options.updated(updateOf(steps, 'self'))
    return this.stateOf([this.open])
  }

  get waitingTexts(): OwnTexts {
    if (this.notShown) return this.notShown
    const texts = new OwnTexts()
    for (const unsent of this.unsent)
      if (unsent.from === this.options.own && !this.shown.has(unsent)) noteTexts(texts, unsent.form)
    this.notShown = texts
    return texts
  }

  private stateOf(parts: readonly Unsent[]): Made {
    const alive = parts.filter((part) => this.unsent.includes(part))
    const [first] = alive
    if (!first) return NOTHING
    const isShown = alive.every((part) => this.shown.has(part))
    const form = alive.flatMap((part) => part.form)
    return { state: isShown ? 'shown' : 'pending', kind: first.kind, memo: first.memo, form }
  }

  private tellShown(parts: readonly Unsent[]): void {
    const steps = parts.flatMap((unsent) =>
      (this.shown.get(unsent) ?? []).flatMap((part) => part.steps),
    )
    if (steps.length) this.options.updated(updateOf(steps, 'self'))
  }

  private addParts(kind: Unsent['kind'], form: FormStep[], undoes?: number): Unsent[] {
    return grouped(piecesOf(form, PART_CHARS).map((piece) => this.add(kind, piece, undoes)))
  }

  private split(unsent: Unsent): Unsent[] {
    const [first, ...rest] = piecesOf(unsent.form, PART_CHARS)
    const at = this.unsent.indexOf(unsent)
    if (!first || !rest.length || at < 0 || unsent.seq !== this.lastSeq) return [unsent]
    this.takeBackFrom(at)
    unsent.form = first
    const later = rest.map((form): Unsent => ({ ...unsent, seq: ++this.lastSeq, form }))
    this.unsent.splice(at + 1, 0, ...later)
    this.showFrom(at)
    return grouped([unsent, ...later])
  }

  private laterParts(unsent: Unsent): Unsent[] {
    const { group, from, seq } = unsent
    if (group === undefined) return []
    return this.unsent.filter((one) => one.group === group && one.from === from && one.seq > seq)
  }

  private add(kind: Unsent['kind'], form: FormStep[], undoes?: number): Unsent {
    const from = this.options.own
    const unsent: Unsent = { from, seq: ++this.lastSeq, kind, form, tries: 0, seen: this.rev }
    if (undoes !== undefined) unsent.undoes = undoes
    this.unsent.push(unsent)
    this.show(unsent)
    return unsent
  }

  private remember(
    parts: readonly Unsent[],
    moves = movesIn(
      parts.flatMap((part) => part.form),
      this.workbook,
    ),
  ): void {
    const alive = parts.filter((part) => this.unsent.includes(part))
    const [first] = alive
    if (!first || alive.every((part) => part.form.every(isDateOrder))) return
    if (first.kind === 'edit') this.undone = []
    const stack = first.kind === 'undo' ? this.undone : this.done
    stack.push({ parts: alive, form: [], rev: 0, memo: first.memo, moves })
    if (stack.length > UNDO_STEPS) stack.splice(0, stack.length - UNDO_STEPS)
  }

  next(kind: 'undo' | 'redo'): FormStep[] {
    const last = (kind === 'undo' ? this.done : this.undone).at(-1)
    return last ? [...last.parts.flatMap((part) => part.form), ...last.form] : []
  }

  get sender(): Sender {
    return this.options.own
  }

  evaluate(): void {
    this.isStale = false
    if (!this.isStuck) this.workbook.evaluate()
  }

  knows({ sid }: Sender): boolean {
    return this.senders.some((sender) => sender.sid === sid)
  }

  undo(): Made {
    this.finish()
    return this.again('undo')
  }

  redo(): Made {
    this.finish()
    return this.again('redo')
  }

  private again(kind: 'undo' | 'redo', wanted?: Done): Made {
    const stack = kind === 'undo' ? this.done : this.undone
    const last = wanted ?? stack.findLast((done) => !this.wanted.has(done))
    if (!last || !stack.includes(last)) return NOTHING
    const { parts } = last
    const waiting = parts.find((part) => !this.shown.has(part))
    if (waiting) {
      this.wanted.set(last, kind)
      const form = parts.flatMap((part) => part.form)
      return { state: 'pending', kind: waiting.kind, memo: waiting.memo, form }
    }
    stack.splice(stack.indexOf(last), 1)
    const shownUndo = parts
      .toReversed()
      .flatMap((part) =>
        (this.shown.get(part) ?? [])
          .toReversed()
          .flatMap(({ steps, results }) => this.undoOf(steps, results)),
      )
    const undo = [...shownUndo, ...last.form]
    const { moves } = last
    const back = kind === 'undo' && moves.length ? movedBack(moves, undo, this.workbook) : undo
    if (!back) {
      this.options.tell({ kind: 'cant-undo', action: '', cells: cellsOf(undo) })
      return NOTHING
    }
    const { form, isCut } = stillOwn(back, this.workbook)
    if (isCut) this.options.tell({ kind: 'cant-undo', action: '', cells: [] })
    if (!form.length) return wanted || isCut ? NOTHING : this.again(kind)
    const made = this.addParts(kind, form, parts.length ? undefined : last.rev)
    for (const part of made) part.memo = last.memo
    this.remember(made, moves)
    this.tellShown(made)
    return this.stateOf(made)
  }

  private undoWanted(): void {
    const wanted = [...this.wanted]
    this.wanted.clear()
    for (const [done, kind] of wanted) this.again(kind, done)
  }

  private undoOf(steps: readonly Step[], results: readonly StepResult[]): FormStep[] {
    return undoForm(steps, results, this.rev, this.workbook.lists)
  }

  private show(unsent: Unsent, part: FormStep[] = unsent.form): void {
    if (this.isApplying || this.isStuck) {
      this.notShown = null
      return
    }
    const at = this.unsent.indexOf(unsent)
    const isHeld = this.unsent
      .slice(0, at + 1)
      .some(
        (earlier) =>
          waits(earlier) &&
          (earlier === unsent ||
            earlier.form.some((step) => step.op === 'load' || this.meet(step, part))),
      )
    if (isHeld) {
      this.takeBack(unsent)
      if (this.notShown && unsent.from === this.options.own) noteTexts(this.notShown, part)
      return
    }
    const steps = shownSteps(part, unsent.kind !== 'edit', this.workbook)
    if (!steps.length) return
    this.isStale ||= steps.some(changesValues)
    try {
      const { results, takeBack } = this.workbook.try(steps)
      const parts = this.shown.get(unsent) ?? []
      this.shown.set(unsent, [...parts, { steps, results, takeBack }])
      this.notShown = null
    } catch {
      this.drop(unsent, 'refused')
    }
  }

  private meet(step: FormStep, part: FormStep[]): boolean {
    const sheets = sheetsOf(step)
    return part.flatMap(sheetsOf).some((sheet) => sheets.includes(sheet))
  }

  private takeBack(unsent: Unsent): void {
    if (this.shown.has(unsent)) this.notShown = null
    for (const { steps, takeBack } of (this.shown.get(unsent) ?? []).toReversed()) {
      this.isStale ||= steps.some(changesValues)
      takeBack()
    }
    this.shown.delete(unsent)
  }

  private takeBackFrom(first: number): void {
    for (let i = this.unsent.length - 1; i >= first; i--) {
      const unsent = this.unsent[i]
      if (unsent) this.takeBack(unsent)
    }
  }

  private showFrom(first: number): void {
    for (const unsent of this.unsent.slice(first)) this.show(unsent)
  }

  private remove(unsent: Unsent): void {
    const at = this.unsent.indexOf(unsent)
    if (at < 0) return
    if (!this.isApplying) this.takeBackFrom(at)
    this.unsent.splice(at, 1)
    this.notShown = null
    if (!this.isApplying) this.showFrom(at)
    for (const done of [...this.done, ...this.undone])
      done.parts = done.parts.filter((part) => part !== unsent)
    const isKept = (done: Done) => done.parts.length > 0 || done.form.length > 0
    this.done = this.done.filter(isKept)
    this.undone = this.undone.filter(isKept)
  }

  private drop(unsent: Unsent, kind: NoticeKind | null): void {
    if (!this.unsent.includes(unsent)) return
    const rest = this.laterParts(unsent)
    const parts = [unsent, ...rest]
    const cells = parts.flatMap((part) => cellsOf(part.form))
    const dropped = parts.flatMap((part) => droppedCells(part.form))
    const rewritten = this.unwrite(unsent, dropped, parts)
    for (const part of parts.toReversed()) this.remove(part)
    this.options.dropped(dropped, rewritten)
    if (kind) this.options.tell({ kind, action: actionOf(unsent), cells, unsent, rest })
  }

  private unwrite(
    unsent: Unsent,
    dropped: readonly DroppedCell[],
    parts: readonly Unsent[],
  ): Unsent[] {
    const later = new Map<string, { cell: FormCell; owner: Unsent }>()
    const owners = this.unsent.slice(this.unsent.indexOf(unsent) + 1)
    for (const owner of owners.filter((one) => !parts.includes(one)))
      for (const { sheet, cell } of writtenCells(owner.form)) {
        const key = cellKey(sheet, cell.r, cell.c)
        if (!later.has(key)) later.set(key, { cell, owner })
      }
    const rewritten = new Set<Unsent>()
    for (const { sheet, row, col, text, before } of dropped) {
      const next = later.get(cellKey(sheet, row, col))
      if (!next || JSON.stringify(next.cell.before) !== JSON.stringify(text)) continue
      next.cell.before = before
      rewritten.add(next.owner)
    }
    return [...rewritten]
  }

  nextPush(most = PUSHED_CHANGES): { from: Sender; changes: PushedChange[] } | null {
    if (this.isStuck || this.isBehind) return null
    while (this.unsent.length) {
      const changes: PushedChange[] = []
      let first: Unsent | undefined
      let cells = 0
      for (const unsent of [...this.unsent]) {
        if (unsent === this.open || unsent.from.browser === null) break
        first ??= unsent
        const isFull = changes.length >= most || cells >= PUSHED_CELLS
        if (changes.length && (unsent.from !== first.from || goesAlone(unsent) || isFull)) break
        const composed = composeSteps(unsent.form, unsent.kind !== 'edit', this)
        if ('drop' in composed) {
          this.drop(unsent, composed.drop)
          break
        }
        if (composed.gone.length)
          this.options.tell({ kind: 'gone', action: actionOf(unsent), cells: composed.gone })
        const change: Change = { v: 1, frame: this.rev, ops: structuredClone(composed.steps) }
        if (unsent.undoes !== undefined) change.undo = unsent.undoes
        if (unsent.seen !== this.rev) change.seen = unsent.seen
        changes.push({ seq: unsent.seq, tries: unsent.tries, change })
        cells += cellCount(unsent)
        if (waits(unsent)) break
      }
      if (changes.length && first) return { from: first.from, changes }
      if (!first || this.unsent.includes(first)) return null
    }
    return null
  }

  forget(from: Sender, seq: number): void {
    const unsent = this.find(from, seq)
    if (unsent) this.remove(unsent)
  }

  refused(from: Sender, seq: number, kind: NoticeKind | null): void {
    const unsent = this.find(from, seq)
    if (!unsent) return
    unsent.tries++
    if (kind) this.drop(unsent, kind)
    else if (unsent.tries >= TRIES_MAX) this.drop(unsent, 'refused')
  }

  find(from: Sender, seq: number): Unsent | undefined {
    return this.unsent.find((unsent) => unsent.from === from && unsent.seq === seq)
  }

  receive(changes: readonly SavedChange[], isFull: () => boolean = () => false): boolean {
    this.take(changes)
    return !this.isHolding && this.applyWaiting(isFull)
  }

  private take(changes: readonly SavedChange[]): void {
    for (const saved of changes) {
      if (saved.change.voids !== undefined) this.voided.add(saved.change.voids)
      if (saved.rev <= this.rev) continue
      this.waiting.set(saved.rev, saved)
      if (this.open && !this.heldAt.has(saved.rev))
        this.heldAt.set(saved.rev, this.open.form.length)
    }
  }

  private applyWaiting(isFull: () => boolean = () => false): boolean {
    if (!this.canGoOn()) return false
    const updates: SheetUpdate[] = []
    for (let landed = this.landShown(); landed; landed = this.landShown()) {
      if (landed.update) updates.push(landed.update)
      if (!this.canGoOn() || isFull()) {
        this.notShown = null
        if (!this.open) this.undoWanted()
        for (const update of updates) this.options.updated(update)
        return this.canGoOn()
      }
    }
    const wasShown = new Set(this.shown.keys())
    this.takeBackFrom(0)
    this.isApplying = true
    const rewrote: Rewrote[] = []
    do {
      const next = this.waiting.get(this.rev + 1)
      if (!next) break
      this.waiting.delete(next.rev)
      const update = this.applyNext(next, wasShown, rewrote)
      if (update) updates.push(update)
    } while (this.canGoOn() && !isFull())
    this.isApplying = false
    this.notShown = null
    if (this.open && rewrote.length) this.seeRewrites(this.open, rewrote)
    this.showFrom(0)
    if (!this.open) this.undoWanted()
    for (const update of updates) this.options.updated(update)
    return this.canGoOn()
  }

  private landShown(): { update: SheetUpdate | null } | null {
    const saved = this.waiting.get(this.rev + 1)
    const [unsent] = this.unsent
    const shown = unsent && unsent !== this.open ? this.shown.get(unsent) : undefined
    if (!saved || !unsent || !shown?.length) return null
    const { rev, session, seq, change } = saved
    const isVoid = change.voids !== undefined || this.voided.has(rev)
    if (isVoid || unsent.from.browser !== session || unsent.seq !== seq) return null
    const steps = shown.flatMap((part) => part.steps)
    if (JSON.stringify(steps) !== JSON.stringify(change.ops)) return null
    const results = shown.flatMap((part) => part.results)
    const walk = this.walk(change.ops)
    this.waiting.delete(rev)
    this.heldAt.delete(rev)
    this.shown.delete(unsent)
    this.unsent.shift()
    this.notShown = null
    this.rev = rev
    for (const [i, { step, before, after }] of walk.entries())
      this.followStep(step, results[i] ?? {}, { before, after, rev, isOwn: true })
    const isWhole = this.landedOwn(unsent, saved, results)
    return { update: isWhole ? null : updateOf(change.ops, 'self') }
  }

  private seeRewrites(open: Unsent, rewrote: readonly Rewrote[]): void {
    const written = new Set<string>()
    for (const unsent of this.unsent)
      if (unsent !== open)
        for (const { sheet, cell } of writtenCells(unsent.form))
          written.add(cellKey(sheet, cell.r, cell.c))
    const latest = new Map<string, Rewrote[]>()
    for (const one of rewrote) {
      const list = latest.get(one.key) ?? []
      list.push(one)
      latest.set(one.key, list)
    }
    for (const [at, step] of open.form.entries())
      for (const { sheet, cell } of writtenCells([step])) {
        const key = cellKey(sheet, cell.r, cell.c)
        if (written.has(key)) continue
        written.add(key)
        const seen = latest.get(key)?.findLast((one) => one.at <= at)
        if (seen) cell.before = seen.text
      }
  }

  private canGoOn(): boolean {
    const isNext = this.waiting.has(this.rev + 1) && this.rev + 1 !== this.options.badRev
    return isNext && !this.isStuck && this.missingCopy === null
  }

  private applyNext(
    saved: SavedChange,
    wasShown: ReadonlySet<Unsent>,
    rewrote: Rewrote[],
  ): SheetUpdate | null {
    const { rev, session, seq, change } = saved
    const heldAt = this.heldAt.get(rev)
    this.heldAt.delete(rev)
    if (change.voids !== undefined || this.voided.has(rev)) {
      this.rev = rev
      return null
    }
    if (change.ops.some((step) => step.op === 'version' && step.version !== this.options.apply)) {
      this.listsThen = this.workbook.lists
      this.isOutdated = true
      return null
    }
    const isOwn = this.senders.some(({ browser }) => browser === session)
    const unsent = this.unsent.find((one) => one.from.browser === session && one.seq === seq)
    if (!isOwn) this.landed.othersChanged(change, this.workbook.lists, true)
    const walk = this.walk(change.ops)
    let results: StepResult[]
    try {
      results = this.workbook.apply(change)
    } catch {
      this.hasFailed = true
      return null
    }
    this.rev = rev
    this.isStale ||= change.ops.some(changesValues)
    if (!isOwn && heldAt !== undefined) rewrote.push(...this.rewrites(heldAt, change.ops, results))
    if (unsent) this.unsent.splice(this.unsent.indexOf(unsent), 1)
    if (change.ops.some((step) => step.op === 'load')) this.forgetUndo()
    for (const [i, { step, before, after }] of walk.entries())
      this.followStep(step, results[i] ?? {}, { before, after, rev, isOwn })
    const isWhole = !unsent || this.landedOwn(unsent, saved, results)
    if (unsent && isWhole && wasShown.has(unsent)) return null
    return updateOf(change.ops, isOwn ? 'self' : 'others')
  }

  private rewrites(at: number, steps: readonly Step[], results: StepResult[]): Rewrote[] {
    return steps.flatMap((step, i) => {
      if (step.op !== 'set' && step.op !== 'paste') return []
      const { cells = [], cut = [] } = results[i] ?? {}
      const wrote = (done: typeof cells, sheet: string) =>
        done.flatMap(({ r, c, status }) =>
          status === 'write'
            ? [
                {
                  at,
                  key: cellKey(sheet, r, c),
                  text: this.workbook.cellMeaning(sheet, r, c) ?? '',
                },
              ]
            : [],
        )
      return [...wrote(cells, step.sheet), ...wrote(cut, step.cut?.sheet ?? step.sheet)]
    })
  }

  private walk(steps: readonly Step[]) {
    const walk = walkOf(this.workbook.lists, steps, this.oldTabs)
    this.listsThen = walk[0]?.before ?? this.workbook.lists
    return walk
  }

  private forgetUndo(): void {
    this.done = []
    this.undone = []
    for (const unsent of this.unsent.filter(({ kind }) => kind !== 'edit'))
      this.drop(unsent, 'cant-undo')
  }

  private formsBefore(rev: number): FormStep[][] {
    const unsent = this.unsent.filter(({ after = 0 }) => after < rev)
    return [...unsent, ...this.done, ...this.undone].map(({ form }) => form)
  }

  private followStep(
    step: Step,
    result: StepResult,
    { before, after, rev, isOwn }: { before: Lists; after: Lists; rev: number; isOwn: boolean },
  ): void {
    const forms = this.formsBefore(rev)
    if (!isOwn) {
      for (const sheet of namedTabs(step)) this.touchedAt.set(sheet, rev)
      const wrote = touchedBy(forms, step, result)
      for (const unsent of this.unsent)
        if (
          unsent.kind !== 'edit' &&
          (unsent.after ?? 0) < rev &&
          touchLooks(unsent.form, step, wrote)
        )
          this.options.tell({ kind: 'cant-undo', action: actionOf(unsent), cells: [] })
    }
    if (!isFollowed(step, result)) return
    this.landed.follow(step)
    for (const form of forms) follow(form, step, before, after)
  }

  private landedOwn(unsent: Unsent, { rev, change }: SavedChange, results: StepResult[]): boolean {
    const action = actionOf(unsent)
    this.landed.wrote(rev, action, change, results)
    const skipped = skippedCells(change.ops, results)
    const isWhole =
      !skipped.length && !results.some(({ status }) => status === 'skip' || status === 'stopped')
    if (!isWhole) {
      const kind = unsent.kind === 'edit' ? 'changed' : 'cant-undo'
      this.options.tell({ kind, action, cells: skipped })
    }
    const done = [...this.done, ...this.undone].find((one) => one.parts.includes(unsent))
    if (!done) return isWhole
    done.parts = done.parts.filter((part) => part !== unsent)
    done.rev = rev
    done.form = [...this.undoOf(change.ops, results), ...done.form]
    if (done.form.length || done.parts.length) return isWhole
    this.done = this.done.filter((one) => one !== done)
    this.undone = this.undone.filter((one) => one !== done)
    return isWhole
  }

  get finished(): Unsent[] {
    return this.unsent.filter((one) => one !== this.open)
  }

  get knownRev(): number {
    let rev = this.rev
    while (this.waiting.has(rev + 1)) rev++
    return rev
  }

  get lists(): TabLines[] {
    return (this.isStuck ? this.listsThen : this.workbook.lists).toJSON()
  }

  save(): SavedWork {
    const { rev, lists } = this
    const texts = this.landed.toJSON()
    const unsent = this.finished.map((one) => ({
      unsent: one,
      rev: Math.max(rev, one.after ?? 0),
    }))
    return structuredClone({ rev, lists, texts, textsRev: rev, unsent })
  }

  adopt(saved: SavedWork, since: readonly SavedChange[] | null, from?: Sender): void {
    if (from) this.senders.push(from)
    const held = saved.unsent.map(({ unsent, rev }) => ({
      one: { ...unsent, from: from ?? this.senderOf(unsent.from), after: rev },
      at: rev,
    }))
    const tell = (kind: NoticeKind, unsent: Unsent) =>
      this.options.tell({ kind, action: actionOf(unsent), cells: cellsOf(unsent.form), unsent })
    if (!since) {
      for (const { one } of held) tell('too-old', one)
      return
    }
    this.take(since)
    this.applyWaiting()
    const earlier = new LandedWork(this.workbook, this.options.tell, saved.texts)
    const away: { one: Unsent; at: number }[] = []
    let lists = new Lists(saved.lists)
    for (const change of since) {
      const { rev, session, seq } = change
      if (rev > this.rev) break
      if (rev <= saved.rev || change.change.voids !== undefined) continue
      const at = held.findIndex(({ one }) => one.from.browser === session && one.seq === seq)
      const landed = at < 0 ? undefined : held.splice(at, 1)[0]?.one
      if (this.voided.has(rev)) {
        if (landed) tell('refused', landed)
        continue
      }
      const isOwn = this.senders.some(({ browser }) => browser === session)
      if (!isOwn && rev > saved.textsRev) earlier.othersChanged(change.change, lists, false)
      if (landed) away.push({ one: landed, at: rev })
      if (change.change.ops.some((step) => step.op === 'load'))
        for (const undo of held.filter(({ one }) => one.kind !== 'edit')) {
          held.splice(held.indexOf(undo), 1)
          tell('cant-undo', undo.one)
        }
      for (const step of change.change.ops) {
        const next = listsAfter(lists, step, this.oldTabs)
        if (movesForms(step)) {
          if (rev > saved.textsRev) earlier.follow(step)
          for (const { one, at: written } of [...held, ...away])
            if (rev > written) follow(one.form, step, lists, next)
        }
        lists = next
      }
    }
    for (const { one, at } of away) earlier.wroteWhileAway(at, actionOf(one), one.form)
    this.landed.join(earlier)
    this.needRev = Math.max(this.needRev, ...held.map(({ at: written }) => written))
    const oldest = held[0]?.one.from.openedAt ?? 0
    const first = this.unsent.findIndex((one) => one.from.openedAt > oldest)
    const at = first < 0 ? this.unsent.length : first
    this.takeBackFrom(at)
    this.unsent.splice(at, 0, ...held.map(({ one }) => one))
    this.showFrom(at)
  }

  restart(): void {
    for (const unsent of this.unsent) {
      unsent.from = this.options.own
      unsent.seq = ++this.lastSeq
    }
  }

  private senderOf(from: Sender): Sender {
    const known = this.senders.find(({ sid }) => sid === from.sid)
    if (known) return known
    const sender = { ...from }
    this.senders.push(sender)
    return sender
  }

  continueFrom(earlier: Replica): void {
    this.lastSeq = earlier.lastSeq
    this.lastId = earlier.lastId
  }

  free(): void {
    this.workbook.free()
  }
}

export function cellsOf(form: readonly FormStep[]): CellPlace[] {
  return form.flatMap((step) =>
    isWrite(step) ? step.cells.map(({ r, c }) => ({ sheet: step.sheet, row: r, col: c })) : [],
  )
}

function writtenCells(form: readonly FormStep[]): { sheet: string; cell: FormCell }[] {
  return form.flatMap((step) => {
    if (!isWrite(step)) return []
    const { sheet, cells, cut } = step
    const moved = cut ? cut.cells.map((cell) => ({ sheet: cut.sheet, cell })) : []
    return [...cells.map((cell) => ({ sheet, cell })), ...moved]
  })
}

function noteTexts(texts: OwnTexts, form: readonly FormStep[]): void {
  for (const step of form) {
    for (const { sheet, cell } of writtenCells([step])) texts.note(sheet, cell)
    if (step.op === 'put' && step.sheet !== null) texts.notePut(step)
    else if (step.op === 'tab') texts.noteTab(step)
  }
}

function droppedCells(form: readonly FormStep[]): DroppedCell[] {
  const cells = new Map<string, DroppedCell>()
  for (const { sheet, cell } of writtenCells(form)) {
    const key = cellKey(sheet, cell.r, cell.c)
    const before = cells.get(key)?.before ?? cell.before
    cells.set(key, { sheet, row: cell.r, col: cell.c, text: cell.text, before })
  }
  return [...cells.values()]
}

function skippedCells(steps: readonly Step[], results: readonly StepResult[]): CellPlace[] {
  return steps.flatMap((step, i): CellPlace[] => {
    if (step.op !== 'set' && step.op !== 'paste') return []
    const { cells = [], cut = [] } = results[i] ?? {}
    const skippedIn = (wrote: typeof cells, sheet: string) =>
      wrote.flatMap(({ r, c, status }) =>
        status === 'write' || status === 'same' ? [] : [{ sheet, row: r, col: c }],
      )
    return [...skippedIn(cells, step.sheet), ...skippedIn(cut, step.cut?.sheet ?? step.sheet)]
  })
}

export function updateOf(steps: readonly Step[], from: SheetUpdate['from']): SheetUpdate {
  return { from, steps, tabs: tabsOf(steps), isLayout: steps.some(changesLists) }
}

function tabsOf(steps: readonly Step[]): string[] | 'all' {
  const isWhole = steps.some(
    (step) =>
      step.op === 'load' || step.op === 'name' || (step.op === 'put' && step.sheet === null),
  )
  return isWhole ? 'all' : [...new Set(steps.flatMap(namedTabs))]
}

function grouped(parts: Unsent[]): Unsent[] {
  const [first, ...rest] = parts
  if (first && rest.length) for (const part of parts) part.group = actionOf(first)
  return parts
}
