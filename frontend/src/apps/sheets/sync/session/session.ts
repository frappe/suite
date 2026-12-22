import type { OpenedCopy, SavedCopy } from '../copy'
import { openFast } from '../fastFile'
import type { Run } from '../ids'
import { fromIds } from '../refs'
import { APPLY_VERSION } from '../version'
import type { SharedWorkbook } from '../workbook'
import {
  gzip,
  openDevice,
  randomHex,
  type CopyPlace,
  type Device,
  type Leftover,
  type ListsAt,
} from './device'
import { textsIn } from './edits'
import { isWrite, waitsForServer, type SavedChange } from './forms'
import { holdLock, type HeldLock } from './locks'
import {
  ask,
  browserNumber,
  changesAfter,
  downloadCopy,
  isSavedChange,
  loadCopies,
  pullAfter,
  readOpening,
  readReply,
  refusalOf,
  SyncRefusal,
  type Opening,
  type Reply,
} from './opening'
import type { OwnTexts } from './ownTexts'
import { refusalKind, REOPENS, troubleOf } from './refusals'
import {
  actionOf,
  Replica,
  type Made,
  type PushedChange,
  type ReplicaOptions,
  type Sender,
  type Told,
  type Unsent,
} from './replica'
import type {
  CellArea,
  CopiedCells,
  DroppedCell,
  Edit,
  EditResult,
  KeptEdits,
  LiveEvent,
  Notice,
  NoticeKind,
  NotOpened,
  OpenSheet,
  RoomKeys,
  SessionEvents,
  SessionHost,
  SessionStatus,
  SheetSession,
  SheetUpdate,
  Trouble,
} from './types'

const CELLS_MAX = 1_000_000
const SLICE_MS = 50
const RECALCULATE_MS = 1000
const POLL_MS = 5000
const HOLE_MS = 500
const OWN_HEARD_MS = 2000
const MISSED_MAX = 3
const RETRY_MS = 1000
const RETRY_SPREAD_MS = 29_000
const GZIP_CHARS = 64 * 1024
const KEEPALIVE_BYTES = 60_000
const ROOM_REFRESH_SHARE = 0.8
const MS_PER_S = 1000
const HTTP_LOCKED = 423

const RECOVERABLE = new Set<Trouble>(['signed-out', 'locked'])
const KEPT: Partial<Record<NoticeKind, KeptEdits['reason']>> = {
  'too-old': 'too-old',
  refused: 'refused',
  'too-large': 'refused',
}

const spreadRetry = () => RETRY_MS + Math.random() * RETRY_SPREAD_MS

function filledCells({ chunks }: SavedCopy): number {
  let count = 0
  for (const { rows } of Object.values(chunks))
    for (const [, texts] of rows) for (const text of texts) if (typeof text !== 'number') count++
  return count
}

function openedFast({ head }: SavedCopy, fast: Opening['fast']): OpenedCopy | null {
  try {
    return openFast(head, fast ?? null, APPLY_VERSION)
  } catch {
    return null
  }
}

const placeOf = ({ lineage, epoch, apply, canWrite }: Opening): CopyPlace => ({
  lineage,
  epoch,
  apply,
  canWrite,
})

interface Start {
  host: SessionHost
  device: Device | null
  own: Sender
  opening: Opening
  copies: Map<number, SavedCopy>
  isOffline: boolean
}

async function openedOffline(device: Device | null, error: unknown): Promise<Opening> {
  const held = error instanceof SyncRefusal ? null : await device?.copy().catch(() => null)
  if (!held) throw error
  const head = held.changes.at(-1)?.rev ?? held.copy.head.rev
  return { ...held, head, rooms: null }
}

export const openSheet: OpenSheet = async (host) =>
  openSession(host, await openDevice(host.user, host.node))

export async function openSession(
  host: SessionHost,
  device: Device | null,
): Promise<{ state: 'open'; session: Session } | { state: NotOpened }> {
  const own: Sender = { sid: randomHex(), browser: null, openedAt: Date.now() }
  const copies = new Map<number, SavedCopy>()
  let opening: Opening | NotOpened
  let isOffline = false
  try {
    opening = await readOpening(host)
  } catch (error) {
    if (error instanceof SyncRefusal && error.isLost) await device?.forgetCopy().catch(() => {})
    opening = await openedOffline(device, error)
    isOffline = true
  }
  if (typeof opening === 'string') return { state: opening }
  if (opening.canWrite && !isOffline) {
    try {
      own.browser = await browserNumber(host, own)
    } catch (error) {
      if (!(error instanceof SyncRefusal)) throw error
      const trouble = troubleOf(error, 'lost-edit')
      if (trouble && trouble !== 'lost-edit') throw error
      if (trouble) opening.canWrite = false
    }
  }
  if (!isOffline) await loadCopies(host, opening.changes, copies)
  const session = new Session({ host, device, own, opening, copies, isOffline })
  await session.start()
  return { state: 'open', session }
}

export class Session implements SheetSession {
  replica: Replica
  private readonly host: SessionHost
  private readonly device: Device | null
  private readonly copies: Map<number, SavedCopy>
  private readonly listeners = new Set<SessionEvents>()
  private readonly awaited = new Set<string>()
  private readonly unheard: Notice[] = []
  private readonly clashes: Notice[] = []
  private readonly locks: HeldLock[] = []
  private readonly closing = new AbortController()
  private readonly stored = new Map<string, Pick<Unsent, 'from' | 'seq'>>()
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>()
  private own: Sender
  private place: CopyPlace
  private trouble: Trouble | null = null
  private head: number
  private isReachable: boolean
  private isOpenedOffline: boolean
  private isJoined = false
  private hasLeftovers = false
  private heardHead = 0
  private missed = 0
  private readonly unkept = new Set<string>()
  private mustPull = false
  private isOneByOne = false
  private isActing = false
  private isWaiting = false
  private recalculatedAt = 0
  private textsRev = -1
  private pushing: Promise<void> | null = null
  private pulling: Promise<void> | null = null
  private reopening: Promise<void> | null = null
  private clipboard: { area: CellArea; isCut: boolean } | null = null
  private lastStatus = ''

  constructor({ host, device, own, opening, copies, isOffline }: Start) {
    this.host = host
    this.device = device
    this.own = own
    this.copies = copies
    this.isReachable = !isOffline
    this.isOpenedOffline = isOffline
    this.place = placeOf(opening)
    this.head = opening.head
    this.replica = this.openReplica(opening)
    if (opening.apply !== APPLY_VERSION) this.trouble = 'new-version'
    if (filledCells(opening.copy) > CELLS_MAX) this.trouble = 'too-many-cells'
    this.recalculate()
    if (!isOffline) this.keepCopy(opening)
    this.join(opening.rooms)
  }

  private newReplica(
    copy: SavedCopy,
    extra: Pick<ReplicaOptions, 'badRev' | 'opened'> = {},
  ): Replica {
    return new Replica({
      copy,
      copies: this.copies,
      apply: APPLY_VERSION,
      own: this.own,
      tell: (told: Told) => this.tell(told),
      dropped: (cells, rewritten) => this.dropped(cells, rewritten),
      updated: (update: SheetUpdate) => this.updated(update),
      ...extra,
    })
  }

  private openReplica({ copy, fast, changes }: Opening): Replica {
    const opened = openedFast(copy, fast)
    const replica = this.newReplica(copy, opened ? { opened } : {})
    replica.receive(changes)
    if (!replica.hasFailed) return replica
    const badRev = replica.rev + 1
    replica.free()
    const stopped = this.newReplica(copy, { badRev })
    stopped.receive(changes)
    return stopped
  }

  async start(): Promise<void> {
    const lock = await holdLock(this.lockName(this.own))
    if (lock) this.locks.push(lock)
    await this.device?.keepSender(this.own, this.place.lineage).catch(() => {})
    await this.takeLeftovers()
    this.device?.onOtherTab(() => void this.takeLeftovers(), this.closing.signal)
    this.poll()
    if (this.own.browser === null && this.isReachable) this.pull()
    this.afterChange()
  }

  private get isClosed(): boolean {
    return this.closing.signal.aborted
  }

  get workbook(): SharedWorkbook {
    return this.replica.workbook
  }

  get status(): SessionStatus {
    const { replica, trouble } = this
    const isLost = trouble !== null && !RECOVERABLE.has(trouble)
    const canEdit = this.place.canWrite && !isLost && (this.isReachable || this.isKept)
    const unsent = replica.finished.length
    const saving = this.pushing ? 'saving' : 'unsent'
    return {
      canEdit,
      canChangeLayout: canEdit && this.isReachable && this.own.browser !== null,
      unsent,
      saving: unsent ? saving : 'saved',
      isBehind: replica.isBehind || replica.knownRev < this.head,
      isKeptOnDevice: this.isKept,
      isOpenedOffline: this.isOpenedOffline,
      canUndo: replica.canUndo,
      canRedo: replica.canRedo,
      trouble: trouble ?? (this.isReachable ? null : 'offline'),
    }
  }

  listen(events: SessionEvents): () => void {
    this.listeners.add(events)
    for (const notice of this.unheard.splice(0)) events.noticed?.(notice)
    return () => this.listeners.delete(events)
  }

  newIds(count: number): Run | null {
    return this.replica.newIds(count)
  }

  get waitingTexts(): OwnTexts {
    return this.replica.waitingTexts
  }

  edit(edits: Edit | readonly Edit[], memo?: unknown): EditResult {
    const list: readonly Edit[] = 'op' in edits ? [edits] : edits
    const refused = this.refusal(list.some(waitsForServer))
    return refused ?? this.act(() => this.replica.edit(list, memo))
  }

  begin(): void {
    this.replica.begin()
  }

  finish(memo?: unknown): EditResult {
    return this.act(() => this.replica.finish(memo))
  }

  cancel(): void {
    this.act(() => this.replica.cancel())
  }

  undo(): EditResult {
    return this.again('undo')
  }

  redo(): EditResult {
    return this.again('redo')
  }

  private again(kind: 'undo' | 'redo'): EditResult {
    const refused = this.refusal(this.replica.next(kind).some(waitsForServer))
    return refused ?? this.act(() => this.replica[kind](), kind)
  }

  private refusal(isLayout: boolean): EditResult | null {
    const { canEdit, canChangeLayout } = this.status
    if (canEdit && (!isLayout || canChangeLayout)) return null
    const kind = canEdit ? 'needs-internet' : 'read-only'
    return { state: 'refused', notice: { kind, actions: [], cells: [] } }
  }

  private act(work: () => Made, again?: 'undo' | 'redo'): EditResult {
    this.isActing = true
    const made = work()
    this.isActing = false
    if (this.replica.isOutdated) this.setTrouble('new-version')
    if (this.replica.hasFailed) this.reopen()
    if (this.replica.isStale) this.recalculate()
    this.afterChange()
    if (made.state === 'nothing') return made
    const { memo } = made
    const result: EditResult =
      memo === undefined ? { state: made.state } : { state: made.state, memo }
    return again ? { ...result, tabs: tabsBack(again, made) } : result
  }

  private afterChange(): void {
    if (this.isClosed) return
    this.storeUnsent()
    this.recalculateSoon()
    this.send()
    this.tellClashes()
    this.tellStatus()
  }

  copy(area: CellArea, isCut = false): void {
    this.clipboard = { area, isCut }
  }

  copied(): CopiedCells | null {
    const texts = this.clipboard && textsIn(this.clipboard.area, this.workbook)
    return this.clipboard && texts && { ...this.clipboard, texts }
  }

  private each(tell: (events: SessionEvents) => void): void {
    for (const events of this.listeners) tell(events)
  }

  private tellStatus(): void {
    const { status } = this
    const text = JSON.stringify(status)
    if (text === this.lastStatus) return
    this.lastStatus = text
    this.each((events) => events.statusChanged?.(status))
  }

  private tell({ kind, action, cells, unsent, rest = [] }: Told): void {
    const reason = KEPT[kind]
    if (unsent && reason) this.setAside([unsent, ...rest], reason)
    const notice: Notice = { kind, actions: action ? [action] : [], cells }
    if (kind !== 'changed') {
      this.announce(notice)
      return
    }
    this.clashes.push(notice)
  }

  private tellClashes(): void {
    if (this.pushing) return
    const clashes = this.clashes.splice(0)
    if (!clashes.length) return
    const actions = clashes.flatMap((clash) => clash.actions)
    const cells = clashes.flatMap((clash) => clash.cells)
    this.announce({ kind: 'changed', actions, cells })
  }

  private announce(notice: Notice): void {
    if (!this.listeners.size) this.unheard.push(notice)
    this.each((events) => events.noticed?.(notice))
  }

  private dropped(cells: readonly DroppedCell[], rewritten: readonly Unsent[]): void {
    for (const unsent of rewritten) this.stored.delete(actionOf(unsent))
    this.each((events) => events.dropped?.(cells))
  }

  private setAside(unsent: readonly Unsent[], reason: KeptEdits['reason']): void {
    const { lists } = this.workbook
    const cells: KeptEdits['cells'] = []
    const objects: KeptEdits['objects'] = []
    for (const step of unsent.flatMap(({ form }) => form)) {
      if (step.op === 'put' && step.sheet !== null && step.value)
        objects.push([step.id, step.type, step.value])
      if (!isWrite(step)) continue
      const tab = lists.all().find(({ id }) => id === step.sheet)
      for (const { r, c, text } of step.cells) {
        const [row, col] = [tab?.rows.find(r)?.slot ?? 0, tab?.cols.find(c)?.slot ?? 0]
        cells.push({ tab: tab?.name ?? '', row, col, text: fromIds(text, step.sheet, lists) })
      }
    }
    if (!cells.length && !objects.length) return
    this.onDevice((device) => device.keep({ at: Date.now(), reason, cells, objects }))
  }

  private updated(update: SheetUpdate): void {
    if (this.isActing && this.replica.isStale) this.recalculate()
    this.each((events) => events.updated?.(update))
  }

  private recalculate(): void {
    this.replica.evaluate()
    this.recalculatedAt = Date.now()
  }

  private recalculateSoon(): void {
    if (!this.replica.isStale) return
    const wait = this.status.isBehind ? this.recalculatedAt + RECALCULATE_MS - Date.now() : 0
    this.later('recalculate', Math.max(0, wait), () => {
      if (!this.replica.isStale) return
      this.recalculate()
      this.each((events) => events.recalculated?.())
    })
  }

  private later(name: string, ms: number, work: () => void): void {
    if (this.timers.has(name) || this.isClosed) return
    const run = () => {
      this.timers.delete(name)
      work()
    }
    this.timers.set(name, setTimeout(run, ms))
  }

  private stopTimer(name: string): void {
    clearTimeout(this.timers.get(name))
    this.timers.delete(name)
  }

  private get isKept(): boolean {
    return this.device !== null && !this.unkept.size
  }

  private onDevice(work: (device: Device) => Promise<void>): void {
    if (this.device) work(this.device).catch(() => {})
  }

  private keepUnsent(unsent: Unsent, at: ListsAt): void {
    const { device } = this
    const action = actionOf(unsent)
    this.stored.set(action, unsent)
    const settled = (isKept: boolean) => {
      if (isKept) this.unkept.delete(action)
      else if (this.stored.delete(action)) this.unkept.add(action)
      this.tellStatus()
    }
    device?.keepUnsent(unsent.from, this.place.lineage, unsent, at).then(
      () => settled(true),
      () => settled(false),
    )
  }

  private keepCopy({ copy, changes }: Opening): void {
    this.onDevice((device) => device.keepCopy(this.place, copy, changes))
  }

  private storeUnsent(): void {
    const { replica } = this
    const { lineage } = this.place
    const now = new Map(replica.finished.map((unsent) => [actionOf(unsent), unsent]))
    let held: ListsAt | null = null
    const at = () => (held ??= { rev: replica.rev, lists: replica.lists })
    for (const [action, unsent] of now) if (!this.stored.has(action)) this.keepUnsent(unsent, at())
    for (const action of this.unkept) if (!now.has(action)) this.unkept.delete(action)
    for (const [action, { from, seq }] of this.stored) {
      if (now.has(action)) continue
      this.stored.delete(action)
      this.onDevice((device) => device.dropUnsent(from, seq))
    }
    const last = replica.landed.lastRev ?? this.textsRev
    if (last === this.textsRev) return
    this.textsRev = last
    this.onDevice((device) => device.keepTexts(this.own, lineage, at(), replica.landed.toJSON()))
  }

  private canSend(): boolean {
    if (this.trouble !== null || this.pushing || this.reopening || this.own.browser === null)
      return false
    return this.isReachable && !this.mustPull && !this.isWaiting && !this.hasLeftovers
  }

  private send(keepalive = false): void {
    if (!this.canSend()) return
    const push = this.replica.nextPush(this.isOneByOne ? 1 : undefined)
    this.storeUnsent()
    if (!push) return
    this.pushing = this.push(push.from, push.changes, keepalive)
      .catch(() => this.unreachable())
      .finally(() => {
        this.pushing = null
        this.afterChange()
      })
  }

  private async push(from: Sender, changes: PushedChange[], keepalive: boolean): Promise<void> {
    const { lineage, epoch } = this.place
    const push = { lineage, epoch, apply: APPLY_VERSION, session: from.browser, changes }
    const text = JSON.stringify(push)
    const body = text.length > GZIP_CHARS ? await gzip(text) : new TextEncoder().encode(text)
    const isSmall = keepalive && body.byteLength < KEEPALIVE_BYTES
    const answer = await this.host.request({ address: 'push', body, keepalive: isSmall })
    if (!this.isClosed) this.settle(readReply(answer), from, changes)
  }

  private settle(reply: Reply, from: Sender, changes: PushedChange[]): void {
    const { answers, head, epoch } = reply.body
    if (reply.status !== 200 || !Array.isArray(answers) || typeof head !== 'number') {
      this.refusedWhole(reply, from, changes)
      return
    }
    this.reached()
    this.isOneByOne = false
    const reasons = answers.map((answer: { refused?: unknown }) => String(answer.refused))
    if (epoch !== this.place.epoch || reasons.some((reason) => REOPENS.has(reason))) {
      this.reopen(reasons.includes('session'))
      return
    }
    if (reasons.includes('version')) {
      this.setTrouble('new-version')
      return
    }
    const landed: SavedChange[] = []
    for (const [i, { rev, saved, refused }] of answers.entries()) {
      const sent = changes[i]
      const unsent = sent && this.replica.find(from, sent.seq)
      if (!sent || !unsent) continue
      const isNew = typeof rev === 'number' && rev > this.replica.rev
      if (isNew && from.browser !== null)
        landed.push({ rev, session: from.browser, seq: sent.seq, change: sent.change })
      else if (saved || typeof rev === 'number') this.replica.forget(from, sent.seq)
      else this.replica.refused(from, sent.seq, refusalKind(String(refused), unsent))
    }
    this.head = Math.max(this.head, head)
    this.replica.needRev = Math.max(this.replica.needRev, head)
    if (landed.length) this.later('heard', OWN_HEARD_MS, () => this.checkHeard(head))
    this.receive(landed)
    if (this.replica.knownRev < head)
      this.later('pull', this.isJoined ? HOLE_MS : 0, () => this.pull())
  }

  private checkHeard(head: number): void {
    this.missed = this.heardHead >= head ? 0 : this.missed + 1
    if (this.missed >= MISSED_MAX) this.isJoined = false
  }

  private refusedWhole(reply: Reply, from: Sender, changes: PushedChange[]): void {
    const trouble = troubleOf(refusalOf(reply), 'lost-edit')
    if (trouble) {
      this.setTrouble(trouble)
      return
    }
    const [only] = changes
    const isWrong = reply.status === 413 || reply.status === 400
    this.isOneByOne = isWrong && changes.length > 1
    if (isWrong && only && changes.length === 1)
      this.replica.refused(from, only.seq, reply.status === 413 ? 'too-large' : 'refused')
    if (isWrong) return
    const { retry_ms: retryMs } = reply.body
    this.retryIn(typeof retryMs === 'number' ? retryMs : RETRY_MS)
  }

  private retryIn(ms: number): void {
    this.isWaiting = true
    this.stopTimer('retry')
    this.later('retry', ms, () => {
      this.isWaiting = false
      if (this.mustPull) this.pull()
      else this.afterChange()
    })
  }

  private setTrouble(trouble: Trouble | null): void {
    if (trouble === this.trouble) return
    this.trouble = trouble
    if (trouble === 'lost-edit' || trouble === 'lost-read') this.loseUnsent()
    if (trouble === 'lost-read') this.onDevice((device) => device.forgetCopy())
    this.tellStatus()
  }

  private loseUnsent(): void {
    this.place = { ...this.place, canWrite: false }
    const unsent = this.replica.finished
    this.setAside(unsent, 'lost-edit')
    for (const { from, seq } of unsent) this.replica.forget(from, seq)
    this.storeUnsent()
  }

  private reached(): void {
    this.isReachable = true
    if (this.trouble && RECOVERABLE.has(this.trouble)) this.trouble = null
  }

  private unreachable(): void {
    this.isReachable = false
    this.mustPull = true
    this.retryIn(spreadRetry())
    this.tellStatus()
  }

  private pull(): void {
    if (this.isClosed) return
    if (this.pulling || this.reopening) {
      this.later('pull', HOLE_MS, () => this.pull())
      return
    }
    this.pulling = this.pullChanges()
      .catch((error: unknown) => this.pullFailed(error))
      .finally(() => {
        this.pulling = null
        this.afterChange()
      })
  }

  private pullFailed(error: unknown): void {
    if (!(error instanceof SyncRefusal)) {
      this.unreachable()
      return
    }
    const trouble = troubleOf(error, 'lost-read')
    if (trouble) {
      this.setTrouble(trouble)
      return
    }
    this.mustPull = true
    this.retryIn(error.status === HTTP_LOCKED ? RETRY_MS : spreadRetry())
  }

  private async pullChanges(): Promise<void> {
    const pulled = await pullAfter(this.host, this.replica.knownRev)
    if (this.isClosed || this.reopening) return
    this.reached()
    if (pulled === 'rebuild') {
      this.reopen()
      return
    }
    const { lineage, epoch, apply, head, rooms, changes } = pulled
    if (lineage !== this.place.lineage || epoch !== this.place.epoch) {
      this.reopen()
      return
    }
    this.join(rooms)
    this.head = Math.max(this.head, head)
    if (apply !== APPLY_VERSION) this.setTrouble('new-version')
    this.receive(changes)
    if (changes.length && this.replica.knownRev < head) {
      await this.pullChanges()
      return
    }
    await this.getNumbers()
    if (this.hasLeftovers || this.isOpenedOffline) await this.takeLeftovers()
    this.mustPull = false
    this.isOpenedOffline = false
    this.replica.needRev = Math.max(this.replica.needRev, head)
  }

  private async getNumbers(): Promise<void> {
    if (!this.place.canWrite) return
    const senders = new Set([this.own, ...this.replica.unsent.map(({ from }) => from)])
    for (const sender of senders) {
      if (sender.browser !== null) continue
      try {
        sender.browser = await browserNumber(this.host, sender)
      } catch (error) {
        if (!(error instanceof SyncRefusal) || !error.isLost) throw error
        this.setTrouble('lost-edit')
        return
      }
      this.onDevice((device) => device.keepSender(sender, this.place.lineage))
    }
  }

  private poll(): void {
    this.later('poll', POLL_MS, () => {
      if (!this.isJoined || this.replica.rev < this.head) this.pull()
      this.poll()
    })
  }

  private join(rooms: RoomKeys | null): void {
    if (!rooms) return
    const endsIn = (rooms.epoch + 1) * rooms.epoch_seconds - rooms.server_time
    const spread = Math.random() * ROOM_REFRESH_SHARE * rooms.epoch_seconds
    this.stopTimer('rooms')
    this.later('rooms', Math.max(0, endsIn + spread) * MS_PER_S, () => this.pull())
    this.host.joinRooms(rooms)
  }

  heard(event: LiveEvent): void {
    if (this.isClosed) return
    if (event.kind === 'changes') {
      this.heardChanges(event.message)
      return
    }
    if (event.kind === 'access' && !this.isAbout(event.message)) return
    if (event.kind === 'joined' || event.kind === 'left') this.isJoined = event.kind === 'joined'
    if (event.kind === 'offline') {
      this.isReachable = false
      this.mustPull = true
    } else if (event.kind !== 'left') {
      this.isWaiting = false
      this.pull()
    }
    this.tellStatus()
  }

  private isAbout(message: unknown): boolean {
    if (!message || typeof message !== 'object' || !('lineage' in message)) return false
    return message.lineage === this.place.lineage
  }

  private heardChanges(message: unknown): void {
    if (!message || typeof message !== 'object') return
    if (!('lineage' in message && 'epoch' in message && 'head' in message)) return
    const { lineage, epoch, head } = message
    if (lineage !== this.place.lineage || typeof head !== 'number') return
    if (this.reopening) {
      this.later('pull', HOLE_MS, () => this.pull())
      return
    }
    if (epoch !== this.place.epoch) {
      this.reopen()
      return
    }
    this.heardHead = Math.max(this.heardHead, head)
    this.missed = 0
    this.isJoined = true
    this.head = Math.max(this.head, head)
    const heard: unknown[] =
      'changes' in message && Array.isArray(message.changes) ? message.changes : []
    this.receive(heard.filter(isSavedChange))
    if (this.replica.knownRev < this.head)
      this.later('pull', heard.length ? HOLE_MS : Math.random() * HOLE_MS, () => this.pull())
  }

  private receive(changes: readonly SavedChange[]): void {
    if (changes.length) this.onDevice((device) => device.keepChanges(this.place, changes))
    this.apply(changes)
  }

  private apply(changes: readonly SavedChange[] = []): void {
    if (this.isClosed) return
    const { replica } = this
    const started = Date.now()
    const hasMore = replica.receive(changes, () => Date.now() - started > SLICE_MS)
    if (replica.isOutdated) this.setTrouble('new-version')
    if (replica.hasFailed) {
      this.reopen()
      return
    }
    const { missingCopy } = replica
    if (missingCopy !== null) this.getCopy(missingCopy)
    if (hasMore) this.later('apply', 0, () => this.apply())
    this.afterChange()
  }

  private getCopy(rev: number): void {
    downloadCopy(this.host, rev).then(
      (copy) => {
        this.copies.set(rev, copy)
        this.apply()
      },
      () => this.later('apply', RETRY_MS, () => this.apply()),
    )
  }

  private reopen(isNewSender = false): void {
    if (this.isClosed) return
    this.stopTimer('reopen')
    this.reopening ??= this.openAgain(isNewSender)
      .catch((error: unknown) => {
        this.pullFailed(error)
        if (!this.trouble) this.later('reopen', spreadRetry(), () => this.reopen(isNewSender))
      })
      .finally(() => {
        this.reopening = null
        this.afterChange()
      })
  }

  private async openAgain(isNewSender: boolean): Promise<void> {
    const opening = await readOpening(this.host)
    if (typeof opening === 'string') {
      this.setTrouble('moved')
      return
    }
    const since = await this.missedIn(opening)
    await loadCopies(this.host, [...opening.changes, ...(since ?? [])], this.copies)
    if (isNewSender) {
      const sid = randomHex()
      const browser = await browserNumber(this.host, { sid })
      this.own = { sid, browser, openedAt: Date.now() }
    }
    if (this.isClosed) return
    this.replaceReplica(opening, since)
    if (isNewSender) this.replica.restart()
    this.join(opening.rooms)
    this.reached()
    this.mustPull = true
    this.later('pull', 0, () => this.pull())
  }

  private async missedIn({ lineage, copy, changes, head }: Opening): Promise<SavedChange[] | null> {
    if (lineage !== this.place.lineage) return null
    const { rev } = this.replica
    return rev >= copy.head.rev ? changes : changesAfter(this.host, rev, head)
  }

  private replaceReplica(opening: Opening, since: SavedChange[] | null): void {
    const old = this.replica
    old.finish()
    const saved = old.save()
    this.place = placeOf(opening)
    this.head = opening.head
    this.replica = this.openReplica(opening)
    if (old.sender === this.own) this.replica.continueFrom(old)
    this.replica.adopt(saved, since?.filter(({ rev }) => rev > saved.rev) ?? null)
    old.free()
    this.recalculate()
    this.keepCopy(opening)
    this.each((events) => events.reopened?.())
  }

  private lockName({ sid }: Sender): string {
    return `sheets-sync:${this.host.node}:${sid}`
  }

  private async takeLeftovers(): Promise<void> {
    this.hasLeftovers = false
    if (!this.device || !this.place.canWrite) return
    const leftovers = await this.device.leftovers().catch(() => [])
    const others = leftovers
      .filter(({ from }) => !this.replica.knows(from) && !this.awaited.has(from.sid))
      .sort((a, b) => a.from.openedAt - b.from.openedAt)
    for (const { from } of others) {
      this.awaited.add(from.sid)
      const lock = await holdLock(this.lockName(from))
      if (lock) await this.takeLocked(from, lock)
      else void this.takeWhenLeft(from)
    }
  }

  private async takeWhenLeft(from: Sender): Promise<void> {
    const lock = await holdLock(this.lockName(from), this.closing.signal)
    if (lock) await this.takeLocked(from, lock)
  }

  private async takeLocked(from: Sender, lock: HeldLock): Promise<void> {
    const leftovers = (await this.device?.leftovers().catch(() => [])) ?? []
    const leftover = leftovers.find((one) => one.from.sid === from.sid)
    if (leftover && !this.isClosed && !this.replica.knows(from)) await this.take(leftover, lock)
    else lock.release()
    this.awaited.delete(from.sid)
  }

  private async take(leftover: Leftover, lock: HeldLock): Promise<void> {
    const { from, lineage, work } = leftover
    if (!work.unsent.length && !work.texts.length) {
      this.onDevice((device) => device.release(from))
      lock.release()
      return
    }
    let since: SavedChange[] | null
    try {
      const isSame = lineage === this.place.lineage
      const found = isSame ? await this.changesSince(work.rev) : null
      if (found === 'later' || this.isClosed) {
        this.takeLater(lock)
        return
      }
      since = found
      this.locks.push(lock)
      this.replica.adopt(work, since, from)
      for (const { unsent } of work.unsent) this.stored.set(actionOf(unsent), unsent)
    } catch {
      this.takeLater(lock)
      return
    }
    this.recalculate()
    this.storeUnsent()
    this.onDevice((device) => device.keepChanges(this.place, since ?? []))
    this.onDevice((device) => device.release(from))
    this.each((events) => events.reopened?.())
    if (this.isReachable) this.pull()
    this.afterChange()
  }

  private takeLater(lock: HeldLock): void {
    lock.release()
    this.hasLeftovers = true
    this.later('pull', RETRY_MS, () => this.pull())
  }

  private async changesSince(rev: number): Promise<SavedChange[] | null | 'later'> {
    if (!this.isReachable) {
      const held = await this.device?.copy()
      const isCovered = held && held.copy.head.rev <= rev
      return isCovered ? held.changes.filter((change) => change.rev > rev) : 'later'
    }
    for (;;) {
      const since = await changesAfter(this.host, rev, this.replica.rev)
      if (since) await loadCopies(this.host, since, this.copies)
      if (!since || (since.at(-1)?.rev ?? rev) >= this.replica.rev) return since
    }
  }

  async accessChanged(): Promise<void> {
    const reply = await ask(this.host, { address: 'open' }).catch(() => null)
    if (!reply || this.isClosed) return
    const canWrite = reply.body.can_write === true
    if (reply.status !== 200)
      this.setTrouble(troubleOf(refusalOf(reply), 'lost-read') ?? this.trouble)
    else if (!canWrite && this.place.canWrite) this.setTrouble('lost-edit')
    else if (canWrite) {
      const changed = !this.place.canWrite
      this.place = { ...this.place, canWrite }
      if (this.trouble === 'lost-edit' || this.trouble === 'lost-read') this.setTrouble(null)
      else if (changed) this.tellStatus()
    } else if (this.trouble === 'lost-read') {
      this.setTrouble(null)
    }
    this.pull()
  }

  sendNow(): void {
    this.isWaiting = false
    this.send(true)
  }

  async kept(): Promise<KeptEdits[]> {
    return (await this.device?.kept().catch(() => [])) ?? []
  }

  async discardKept(id: string): Promise<void> {
    await this.device?.discard(id)
  }

  stop(): void {
    this.closing.abort()
    for (const name of [...this.timers.keys()]) this.stopTimer(name)
    this.listeners.clear()
  }

  async close(): Promise<void> {
    if (this.isClosed) return
    this.act(() => this.replica.finish())
    this.stop()
    await this.pushing
    await this.device?.release(this.own).catch(() => {})
    for (const lock of this.locks) lock.release()
    this.replica.free()
  }
}

function tabsBack(kind: 'undo' | 'redo', made: Exclude<Made, { state: 'nothing' }>): string[] {
  const isWaiting = made.kind !== kind
  const { form } = made
  return form.flatMap((step) => {
    if (step.op === 'restore') return isWaiting || 'axis' in step ? [] : [step.sheet]
    if (step.op !== 'tab') return []
    const isBack = isWaiting ? step.do === 'delete' : step.do === 'add' || step.do === 'duplicate'
    return isBack ? [step.sheet] : []
  })
}
