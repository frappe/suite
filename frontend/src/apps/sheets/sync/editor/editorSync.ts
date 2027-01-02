import { toast } from 'frappe-ui'

import { translate as __ } from '@/platform/translation'

import type { WorkbookClient } from '../../core/client'
import { validateCommand } from '../../core/commands'
import { typedInput } from '../../core/date-order'
import type { FormatSheet } from '../../engine/formats'
import type { NamedRangesSnapshot } from '../../engine/named-ranges'
import type { CopiedArea, SheetCell, SheetRect, SortRequest } from '../../engine/types'
import { cellId, parseCellId } from '../../utils/cells'
import { Lists, type Tab } from '../lists'
import { fromIds, isFormula, toIds } from '../refs'
import { NEEDS_RELOAD, noticeText, troubleText } from '../session/notices'
import type {
  CellArea,
  EditResult,
  KeptEdits,
  PeerSelection,
  SessionStatus,
  SheetPresence,
} from '../session/types'
import type { CellRange } from '../steps'
import { commandEdits, joined, lineEdit } from './commands'
import { formatsOf } from './formatLayers'
import { STORE_NAMES } from './glueStores'
import { offerKept } from './keptEdits'
import type { FromWorker, PageEdit, Shown, ToWorker } from './messages'
import { idsOf, readSource, rectOf } from './places'
import { peopleHere, type Person, type PresenceResult } from './presence'
import {
  landOn,
  type Banner,
  type LineChange,
  type RemoteChange,
  type RestoreNotice,
  type Selection,
  type ServerEdits,
  type SheetSync,
  type SyncEvents,
  type SyncStatus,
  type UndoResult,
} from './sheetSync'
import { StoreEdits, type EditorStores } from './storeEdits'
import { writeObjects } from './storeObjects'
import { isRecord } from './values'

type Reply = Extract<FromWorker, { kind: 'done' | 'copied' }>
export type PreparedRestore =
  | { rev: number }
  | { refused: 'offline' | 'preparing' | 'old' | 'failed' }
type TabEdit = PageEdit & { op: 'tab' }

interface Memo {
  sheet: string
  range: CellRange
}

function memoOfPeer({ sheet, row, col, lastRow, lastCol }: PeerSelection): Memo {
  return { sheet, range: [row, col, lastRow, lastCol] }
}

function peerOfMemo(memo: Memo | null): PeerSelection | null {
  const [row, col, lastRow, lastCol] = memo?.range ?? []
  if (!memo || !row || !col || !lastRow || !lastCol) return null
  return { sheet: memo.sheet, row, col, lastRow, lastCol }
}

export interface EditorSyncOptions {
  client: WorkbookClient
  stores: EditorStores
  getSelection: () => Selection | null
  post: (message: ToWorker) => void
  presence: SheetPresence
  prepareRestore: (version: number) => Promise<PreparedRestore>
  shown: Shown
  status: SessionStatus
  close: () => void
  crashed: (reason: string) => void
}

const CLOSED: ReadonlySet<string> = new Set(['lost-edit', 'lost-read', 'too-many-cells'])

const SAVING_MS = 5000
const PENDING_UNDO_MS = 3000

type Refused = Extract<PreparedRestore, { refused: unknown }>['refused']

function refusedText(refused: Refused): string {
  if (refused === 'offline')
    return __("You're offline, so the version was not restored. Try again when you're back online.")
  if (refused === 'preparing')
    return __('This version is still being prepared. Try again in a minute.')
  if (refused === 'old')
    return __(
      "This version is from before the sheet moved to the new format, so it can't be restored. Make a copy of it instead.",
    )
  return __('The version was not restored')
}

function isMemo(value: unknown): value is Memo {
  return isRecord(value) && typeof value.sheet === 'string' && Array.isArray(value.range)
}

export class EditorSync implements SheetSync, ServerEdits {
  readonly server = this
  private lists = new Lists([])
  private typing: { tab: string; lists: Lists } | null = null
  private readonly edits: StoreEdits
  private readonly waiting = new Map<number, (reply: Reply) => void>()
  private readonly contents: ((bytes: Uint8Array) => void)[] = []
  private events: SyncEvents | null = null
  private session: SessionStatus
  private selected: Memo | null = null
  private sent = 0
  private isActing = false
  private ownTabs: { n: number; edit: TabEdit }[] = []
  private copiedTabs = new Set<string>()
  private spare: PageEdit[] = []
  private arranging: ((isShown: boolean) => void)[] = []
  private readonly undoing = new Set<{
    before: Set<string>
    back: Set<string>
    done: () => void
  }>()
  private isShowingPivot = false
  private hasMissedValues = false
  private missedCells: Shown['changedCells'] = []
  private isOffered = false
  isDayFirst = false
  readonly splitsLargeChanges = true

  constructor(private readonly options: EditorSyncOptions) {
    this.session = options.status
    this.edits = new StoreEdits(options.stores)
    this.apply(options.shown)
  }

  get status(): SyncStatus {
    const { canEdit, saving, unsent, isKeptOnDevice, trouble } = this.session
    const isClosed = !canEdit && (trouble === null || CLOSED.has(trouble))
    const paused = isClosed ? 'closed' : 'paused'
    return {
      saveState: ({ saved: 'clean', saving: 'saving', unsent: 'unsaved' } as const)[saving],
      editingState: canEdit ? 'editing' : paused,
      banner: this.banner(),
      canArrange: trouble !== 'offline',
      hasUnsent: unsent > 0,
      isKeptOnDevice,
      undoneChange: null,
      shouldReopen: false,
    }
  }

  private banner(): Banner | null {
    const { trouble } = this.session
    if (!trouble) return null
    return { text: troubleText(trouble, this.session), canReload: NEEDS_RELOAD.has(trouble) }
  }

  get canUndo(): boolean {
    return this.session.canUndo
  }

  get canRedo(): boolean {
    return this.session.canRedo
  }

  listen(events: SyncEvents): () => void {
    this.events = events
    const stopHearing = this.options.presence.onChange(events.people)
    return () => {
      stopHearing()
      this.events = null
    }
  }

  heard(message: FromWorker): void {
    if (message.kind === 'done' || message.kind === 'copied') {
      this.waiting.get(message.n)?.(message)
      this.waiting.delete(message.n)
    } else if (message.kind === 'crashed') this.options.crashed(message.message)
    else if (message.kind === 'shown') this.show(message.shown)
    else if (message.kind === 'recalculated') void this.options.client.refresh()
    else if (message.kind === 'kept') this.offer(message.edits)
    else if (message.kind === 'contents') this.contents.shift()?.(message.bytes)
    else if (message.kind === 'notice') toast.info(noticeText(message.notice))
    else if (message.kind === 'dropped')
      this.events?.refused(
        this.placesOf(message.cells.map(({ sheet, row, col }) => [sheet, row, col])),
      )
    else if (message.kind === 'status') {
      const { canUndo, canRedo } = this.session
      this.session = message.status
      this.events?.status()
      if (canUndo !== this.canUndo || canRedo !== this.canRedo) this.events?.undo()
    }
  }

  private offer(edits: KeptEdits[]): void {
    if (this.isOffered && edits.every(({ reason }) => reason === 'lost-edit')) return
    offerKept(edits, (ids) => this.options.post({ kind: 'discard', ids }))
  }

  dispatch = (input: unknown): void => {
    if (this.isShowingPivot) return
    const command = validateCommand(input)
    const commands = command.type === 'batch' ? command.payload.commands : [command]
    const edits = commands.flatMap((one) => {
      const made = commandEdits(one, this.lists)
      for (const edit of made) if (edit.op === 'tab') this.changeTab(edit)
      return made
    })
    const isOutside = commands.some(({ type }) => type === 'setInput') && !edits.length
    if (isOutside) toast.info(noticeText({ kind: 'grid-full' }))
    if (edits.length) void this.send(joined(edits))
    this.options.client.dispatch(command)
  }

  private changeTab(edit: TabEdit): void {
    this.ownTabs.push({ n: this.sent + 1, edit })
    this.showTab(edit)
    if (edit.do !== 'duplicate') return
    this.copiedTabs.add(edit.sheet)
    this.edits.ids.copy(edit.from, edit.sheet)
    queueMicrotask(() => this.settleCopies())
  }

  private showTab(edit: TabEdit): void {
    const was = this.lists.tab(edit.sheet)?.name ?? ''
    this.lists.apply(edit.do === 'rename' ? { ...edit, was } : edit)
  }

  private ask(message: (n: number) => ToWorker): Promise<Reply> {
    const n = ++this.sent
    this.options.post(message(n))
    return new Promise((resolve) => this.waiting.set(n, resolve))
  }

  private async act(message: (n: number) => ToWorker, isTold = true): Promise<EditResult> {
    const reply = await this.ask(message)
    const result: EditResult = reply.kind === 'done' ? reply.result : { state: 'nothing' }
    if (isTold && result.state === 'refused') toast.info(noticeText(result.notice))
    return result
  }

  private async send(edits: PageEdit[], isTold = true): Promise<EditResult> {
    this.isActing = true
    const result = await this.act((n) => ({ kind: 'edit', n, edits }), isTold)
    if (result.state === 'refused') this.events?.refused(this.placesOf(writtenIn(edits)))
    return result
  }

  private settleCopies(): void {
    const copied = this.copiedTabs
    if (!copied.size) return
    this.copiedTabs = new Set()
    const rest = this.edits
      .take(this.lists)
      .filter((edit) => !('sheet' in edit && edit.sheet && copied.has(edit.sheet)))
    this.spare.push(...rest)
  }

  private changedStores(): PageEdit[] {
    this.settleCopies()
    return [...this.spare.splice(0), ...this.edits.take(this.lists)]
  }

  private sendUnsaid(): void {
    const edits = this.changedStores()
    if (edits.length && this.session.canEdit) void this.send(edits)
  }

  commit = async (): Promise<void> => {
    const edits = this.changedStores()
    if (edits.length) void this.send(edits)
    if (!this.isActing) return
    this.isActing = false
    const memo = this.memoOf(this.options.getSelection())
    await this.act((n) => ({ kind: 'finish', n, memo }))
  }

  startTyping(cell: SheetCell | null): void {
    const tab = cell && this.lists.named(cell.sheet)
    const [row, col] = [cell && tab?.rows.at(cell.row), cell && tab?.cols.at(cell.col)]
    const at = tab && row && col ? { sheet: tab.id, row, col } : null
    this.typing = at && { tab: at.sheet, lists: this.lists.clone() }
    this.options.post({ kind: 'typing', cell: at })
  }

  followTyping(text: string): string {
    const { typing, lists } = this
    if (!typing) return text
    this.typing = { ...typing, lists: lists.clone() }
    if (!isFormula(text)) return text
    const meant = toIds(text, typing.tab, typing.lists)
    const followed = fromIds(meant, typing.tab, lists)
    const asTyped = fromIds(meant, typing.tab, typing.lists)
    return followed === asTyped ? text : followed
  }

  async arrange(change: LineChange): Promise<boolean> {
    const edit = lineEdit(change, this.lists)
    if (!edit) return false
    const sent = this.send([edit])
    void this.commit()
    if ((await sent).state === 'refused') return false
    return new Promise((resolve) => this.arranging.push(resolve))
  }

  sort({ sheet, rect, col, dir }: SortRequest): boolean {
    const tab = this.lists.named(sheet)
    const key = tab?.cols.at(col)
    if (!tab || !key) return false
    const rows = tab.rows.between(rect.r0, rect.r1)
    const cols = tab.cols.between(rect.c0, rect.c1)
    void this.send([{ op: 'sort', sheet: tab.id, rows, cols, by: [{ col: key, direction: dir }] }])
    void this.commit()
    return true
  }

  moveCells(from: SheetRect, to: SheetCell): boolean {
    const area = this.areaOf(from)
    const tab = this.lists.named(to.sheet)
    const [row, col] = [tab?.rows.at(to.row), tab?.cols.at(to.col)]
    if (!area || !tab || !row || !col) return false
    void this.send([{ op: 'moveCells', from: area, to: { sheet: tab.id, row, col } }])
    void this.options.client.refresh()
    return true
  }

  private areaOf({ sheet, r0, c0, r1, c1 }: SheetRect): CellArea | null {
    const tab = this.lists.named(sheet)
    return (
      (tab && { sheet: tab.id, rows: tab.rows.between(r0, r1), cols: tab.cols.between(c0, c1) }) ??
      null
    )
  }

  copy(source: SheetRect): void {
    const area = this.areaOf(source)
    if (area) this.options.post({ kind: 'copy', area })
  }

  async copied(): Promise<CopiedArea | null> {
    const reply = await this.ask((n) => ({ kind: 'copied', n }))
    const copied = reply.kind === 'copied' ? reply.copied : null
    const tab = copied && this.lists.tab(copied.area.sheet)
    const [r0, c0] = [copied?.area.rows[0], copied?.area.cols[0]]
    if (!copied || !tab || !r0 || !c0) return null
    const [top, left] = [tab.rows.pos(`${r0[0]}.${r0[1]}`), tab.cols.pos(`${c0[0]}.${c0[1]}`)]
    const [height, width] = [copied.texts.length, copied.texts[0]?.length ?? 0]
    const rect = { r0: top, c0: left, r1: top + height - 1, c1: left + width - 1 }
    return { rect, inputs: copied.texts }
  }

  showPivot(id: string, table: readonly unknown[][], write: () => void): void {
    this.sendUnsaid()
    this.isShowingPivot = true
    try {
      write()
    } finally {
      this.isShowingPivot = false
      this.edits.forgetFormats()
    }
    const typed = (value: unknown) => {
      const text = String(value ?? '')
      return typedInput(text, this.isDayFirst ? 'dmy' : 'mdy')
    }
    this.options.post({ kind: 'pivot', id, table: table.map((row) => row.map(typed)) })
  }

  undo = (): Promise<UndoResult> => this.again('undo')
  redo = (): Promise<UndoResult> => this.again('redo')

  private async again(which: 'undo' | 'redo'): Promise<UndoResult> {
    await this.commit()
    const tabsBefore = new Set(this.lists.live().map(({ id }) => id))
    const result = await this.act((n) => ({ kind: 'again', n, which }))
    if (result.state !== 'shown' && result.state !== 'pending') return { done: false }
    const tabsBack = new Set(result.tabs)
    if (result.state === 'pending') await this.tabsChanged(tabsBefore, tabsBack)
    await this.options.client.refresh()
    const selection = this.selectionAt(isMemo(result.memo) ? result.memo : null)
    const back = this.lists.live().find(({ id }) => tabsBack.has(id))
    return { done: true, selection: landOn(selection, back?.name) }
  }

  private tabsChanged(before: Set<string>, back: Set<string>): Promise<void> {
    return new Promise((resolve) => {
      const waiter = { before, back, done: () => {} }
      const timer = setTimeout(() => waiter.done(), PENDING_UNDO_MS)
      waiter.done = () => {
        clearTimeout(timer)
        this.undoing.delete(waiter)
        resolve()
      }
      this.undoing.add(waiter)
    })
  }

  private memoOf(selection: Selection | null): Memo | null {
    const tab = selection && this.lists.named(selection.sheet)
    const range = tab && idsOf(tab, selection)
    return tab && range ? { sheet: tab.id, range } : null
  }

  private selectionAt(memo: Memo | null): Selection | null {
    const tab = memo ? this.lists.tab(memo.sheet) : undefined
    const rect = memo && tab && rectOf(tab, memo.range)
    return rect && tab ? { sheet: tab.name, ...rect } : null
  }

  setDayFirst(isDayFirst: boolean): void {
    const value = { order: isDayFirst ? ('dmy' as const) : ('mdy' as const) }
    void this.send([{ op: 'put', sheet: null, type: 'dateOrder', id: 'dateOrder', value }])
    void this.commit()
    this.isDayFirst = isDayFirst
    this.events?.dateOrder()
  }

  people(me: string, person: (user: string) => Person): PresenceResult {
    return peopleHere(
      this.options.presence,
      me,
      person,
      ({ selection: held, typed }) => {
        const selection = held && this.selectionAt(memoOfPeer(held))
        return selection && { selection, moveKey: JSON.stringify([held, typed]) }
      },
      ({ view, following }) => ({ view: view && this.selectionAt(memoOfPeer(view)), following }),
    )
  }

  shareSelection(selection: Selection | null): void {
    this.selected = this.memoOf(selection)
    this.options.presence.select(peerOfMemo(this.selected))
  }

  shareTyping(): void {
    this.options.presence.type()
  }

  shareView(view: Selection | null): void {
    this.options.presence.view(peerOfMemo(this.memoOf(view)))
  }

  shareFollowing(pid: number | null): void {
    this.options.presence.follow(pid)
  }

  sharedSelection(): Selection | null {
    return this.selectionAt(this.selected)
  }

  typedInputs(): null {
    return null
  }

  docState(): Promise<Uint8Array> {
    return new Promise((resolve) => {
      this.contents.push(resolve)
      this.options.post({ kind: 'contents' })
    })
  }

  async restore(version: number): Promise<RestoreNotice> {
    const isOffline = () => this.session.trouble === 'offline'
    const notRestored = (refused: Refused) => ({ isRestored: false, message: refusedText(refused) })
    if (isOffline()) return notRestored('offline')
    const prepared = await this.options.prepareRestore(version)
    if (isOffline()) return notRestored('offline')
    if ('refused' in prepared) return notRestored(prepared.refused)
    await this.commit()
    const loaded = this.send([{ op: 'load', rev: prepared.rev }], false)
    await this.commit()
    const result = await loaded
    if (result.state === 'refused') return { isRestored: false, message: noticeText(result.notice) }
    return { isRestored: true, message: __('Version restored') }
  }

  async flush(): Promise<void> {
    this.options.post({ kind: 'send' })
    const until = Date.now() + SAVING_MS
    while (this.canStillSave() && Date.now() < until)
      await new Promise((resolve) => setTimeout(resolve, 50))
  }

  private canStillSave(): boolean {
    return this.session.saving !== 'saved' && this.session.trouble === null
  }

  async loseAccess(): Promise<void> {
    this.isOffered = this.session.unsent > 0
    this.options.post({ kind: 'access' })
  }

  async regainAccess(): Promise<void> {
    this.options.post({ kind: 'access' })
  }

  async close(): Promise<void> {
    this.options.post({ kind: 'close' })
    this.options.close()
  }

  private show(shown: Shown): void {
    this.sendUnsaid()
    void this.options.client.refresh()
    const isBehind = shown.seen < this.sent
    if (isBehind) this.options.post({ kind: 'show', tabs: shown.tabs.map(({ id }) => id) })
    const changedCells = this.missedCells &&
      shown.changedCells && [...this.missedCells, ...shown.changedCells]
    if (isBehind && !shown.isLayout) {
      this.hasMissedValues ||= shown.hasNewValues
      this.missedCells = changedCells
      return
    }
    const names = this.lists.live().map(({ name }) => name)
    this.apply(shown)
    const now = this.lists.live().map(({ name }) => name)
    const change: RemoteChange = {
      cells: shown.hasNewValues || this.hasMissedValues,
      sheets: names.join('\n') !== now.join('\n'),
      stores: [...STORE_NAMES],
      ...(changedCells && { changedCells: this.placesOf(changedCells) }),
    }
    this.hasMissedValues = false
    this.missedCells = []
    this.events?.remote(change)
    if (shown.isArranged) for (const tell of this.arranging.splice(0)) tell(true)
    const live = this.lists.live().map(({ id }) => id)
    for (const { before, back, done } of this.undoing) {
      const isChanged = live.length !== before.size || live.some((id) => !before.has(id))
      if (isChanged && [...back].every((id) => live.includes(id))) done()
    }
  }

  private placesOf(changedCells: NonNullable<Shown['changedCells']>): SheetCell[] {
    return changedCells.flatMap(([id, rowId, colId]) => {
      const tab = this.lists.tab(id)
      const [row, col] = [tab?.rows.pos(rowId) ?? -1, tab?.cols.pos(colId) ?? -1]
      return tab && row >= 0 && col >= 0 ? [{ sheet: tab.name, row, col }] : []
    })
  }

  private apply({ lists, tabs, names, dateOrder, seen, isLayout }: Shown): void {
    const { stores } = this.options
    const before = this.lists
    this.lists = new Lists(lists)
    this.ownTabs = this.ownTabs.filter(({ n }) => n > seen)
    for (const { edit } of this.ownTabs) this.showTab(edit)
    for (const { id, name } of before.live()) {
      const now = this.lists.tab(id)?.name
      if (now === undefined) stores.formats.deleteSheet(name)
      else if (now !== name) stores.formats.renameSheet(name, now)
    }
    const states = tabs.flatMap((state) => {
      const tab = this.lists.tab(state.id)
      return tab ? [{ ...state, tab }] : []
    })
    for (const state of states) {
      this.edits.ids.remember(state.id, state.objects)
      if (!state.looks) continue
      const looks = formatsOf(state.tab, state)
      stores.formats.load(state.tab.name, isLayout ? looks : this.withPivots(state.tab, looks))
    }
    writeObjects(stores, this.lists, states)
    stores.namedRanges?.restore({ entries: entriesOf(names) })
    this.edits.settle(this.lists)
    this.copiedTabs.clear()
    const isDayFirst = dateOrder === 'dmy'
    if (isDayFirst === this.isDayFirst) return
    this.isDayFirst = isDayFirst
    this.events?.dateOrder()
  }

  private withPivots({ name }: Tab, next: FormatSheet): FormatSheet {
    const { stores } = this.options
    for (const { outputSheet, _extent } of stores.pivot?.list() ?? []) {
      if (outputSheet !== name || !_extent) continue
      for (let row = _extent.r0; row <= _extent.r1; row++)
        for (let col = _extent.c0; col <= _extent.c1; col++) {
          const id = cellId(row, col)
          const look = stores.formats.getCellFormat(id, outputSheet)
          if (Object.keys(look).length) next.cells[id] = look
        }
    }
    return next
  }
}

function entriesOf(names: Shown['names']): NamedRangesSnapshot['entries'] {
  const entries: NamedRangesSnapshot['entries'] = {}
  for (const { name, formula } of names) {
    const source = readSource(formula, '')
    if (source?.sheet && parseCellId(source.range.split(':')[0] ?? ''))
      entries[name.toLowerCase()] = { name, ...source }
  }
  return entries
}

function writtenIn(edits: readonly PageEdit[]): [string, string, string][] {
  return edits.flatMap((edit) =>
    edit.op === 'set'
      ? edit.cells.map(({ row, col }): [string, string, string] => [edit.sheet, row, col])
      : [],
  )
}
