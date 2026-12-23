import { bytesIn, createWorkerHost } from '../../core/worker'
import { fromRuns } from '../ids'
import { Lists } from '../lists'
import { fromIds } from '../refs'
import { addedLines } from '../session/edits'
import { OwnTexts } from '../session/ownTexts'
import type {
  CellPlace,
  DroppedCell,
  Edit,
  EditResult,
  OpenSheet,
  SessionHost,
  SheetSession,
  SheetUpdate,
  SyncAnswer,
  TypedCell,
} from '../session/types'
import { editsOf, type DateOrder, type Step } from '../steps'
import type { SharedWorkbook } from '../workbook'
import { savedNumFmt } from './commands'
import type { FromWorker, PageEdit, Shown, ToWorker } from './messages'
import { readsOf } from './reads'
import { changesSince, openVersion } from './storedVersion'
import { tabShown } from './tabShown'
import { UsedCells } from './usedCells'
import { isRecord } from './values'

type Post = (message: FromWorker, transfer?: Transferable[]) => void
type TabStep = Edit & { op: 'tab' }

const NO_TEXT = { text: '', base: '' }
const CHANGES_LOOKS: ReadonlySet<string> = new Set(['format', 'sort', 'restore', 'load'])

function changedCells(steps: readonly Step[]): Shown['changedCells'] {
  const cells: NonNullable<Shown['changedCells']> = []
  for (const step of steps) {
    switch (step.op) {
      case 'set':
      case 'paste':
        for (const [row, col] of editsOf(step)) cells.push([step.sheet, row, col])
        if (step.cut)
          for (const [row, col] of step.cut.cells) cells.push([step.cut.sheet, row, col])
        break
      case 'put':
        if (step.type === 'defaultSize') return null
        break
      case 'tab':
        break
      default:
        return null
    }
  }
  return cells
}

function tabStep(edit: TabStep, lists: Lists): Step {
  if (edit.do === 'rename') return { ...edit, was: lists.tab(edit.sheet)?.name ?? '' }
  return edit
}

export class SyncHost {
  private readonly client = createWorkerHost(() => readsOf(() => this.source()))
  private readonly requests = new Map<number, (answer: SyncAnswer | null) => void>()
  private readonly tabIds = new Map<string, string>()
  private readonly used = new UsedCells()
  private readonly pivots = new Map<string, string[][]>()
  private session: SheetSession | null = null
  private waitingTabs: TabStep[] = []
  private version = 1
  private seen = 0
  private requested = 0
  private typing: (CellPlace & { text: string; meaning: string }) | null = null
  private readonly offered = new Set<string>()
  private newSheetOrder: DateOrder | null = null
  private isActing = false
  private isEditing = false

  constructor(
    private readonly post: Post,
    private readonly open: OpenSheet,
  ) {}

  async handle(message: ToWorker): Promise<void> {
    if (message.kind === 'open') await this.start(message.host, message.newSheetOrder)
    else if (message.kind === 'openVersion') await this.startVersion(message.bytes)
    else if (message.kind === 'compare') await this.compare(message.bytes, message.now)
    else if (message.kind === 'answer') this.answered(message.n, message.answer)
    else if (this.session) await this.run(this.session, message)
  }

  private async start(page: Pick<SessionHost, 'node' | 'user'>, order: DateOrder): Promise<void> {
    const opened = await this.open({
      ...page,
      request: (request) =>
        new Promise((resolve, reject) => {
          const n = ++this.requested
          this.requests.set(n, (answer) =>
            answer ? resolve(answer) : reject(new Error('offline')),
          )
          this.post({ kind: 'request', n, request })
        }),
      joinRooms: (rooms) => this.post({ kind: 'rooms', rooms }),
    }).catch((error: unknown) => this.failed(error))
    if (opened?.state !== 'open') {
      if (opened) this.post({ kind: 'notOpened', state: opened.state })
      return
    }
    const { workbook } = opened.session
    const isNew = workbook.lists.live().every(({ id }) => workbook.filled(id).next().done)
    this.newSheetOrder = isNew ? order : null
    this.use(opened.session)
  }

  private async startVersion(bytes: Uint8Array<ArrayBuffer>): Promise<void> {
    const session = await openVersion(bytes).catch((error: unknown) => this.failed(error))
    if (session) this.use(session)
  }

  private async compare(bytes: Uint8Array<ArrayBuffer>, now: Uint8Array): Promise<void> {
    const cells = await changesSince(bytes, JSON.parse(new TextDecoder().decode(now)))
    this.post({ kind: 'compared', cells })
  }

  private failed(error: unknown): void {
    const { status, reason } = isRecord(error) ? error : {}
    this.post({
      kind: 'failed',
      message: error instanceof Error ? error.message : String(error),
      status: typeof status === 'number' ? status : null,
      reason: typeof reason === 'string' ? reason : null,
    })
  }

  private use(session: SheetSession): void {
    this.session = session
    session.listen({
      updated: (update) => this.updated(session, update),
      recalculated: () => {
        this.version++
        this.post({ kind: 'recalculated' })
      },
      reopened: () => {
        this.used.forget()
        this.show(this.everything(session))
      },
      dropped: (cells) => {
        this.unsee(session, cells)
        this.post({
          kind: 'dropped',
          cells: cells.map(({ sheet, row, col }) => ({ sheet, row, col })),
        })
      },
      noticed: (notice) => {
        this.used.forget()
        this.post({ kind: 'notice', notice })
        void this.offerKept(session)
      },
      statusChanged: (status) => {
        if (!status.unsent && !this.isActing && this.waitingTabs.length) {
          this.waitingTabs = []
          this.show(this.everything(session))
        }
        this.post({ kind: 'status', status })
        if (status.trouble === 'lost-edit') void this.offerKept(session)
      },
    })
    this.post({ kind: 'opened', shown: this.everything(session), status: session.status })
    void this.offerKept(session)
  }

  private async offerKept(session: SheetSession): Promise<void> {
    const edits = (await session.kept()).filter(({ id }) => !this.offered.has(id))
    for (const { id } of edits) this.offered.add(id)
    if (edits.length) this.post({ kind: 'kept', edits })
  }

  private answered(n: number, answer: SyncAnswer | null): void {
    this.requests.get(n)?.(answer)
    this.requests.delete(n)
  }

  private async run(
    session: SheetSession,
    message: Exclude<ToWorker, { kind: 'open' | 'openVersion' | 'compare' | 'answer' }>,
  ): Promise<void> {
    if ('n' in message) this.seen = message.n
    switch (message.kind) {
      case 'client': {
        const response = this.client.handle(message.message)
        this.post({ kind: 'client', message: response }, bytesIn(response))
        return
      }
      case 'edit':
        return this.done(message.n, this.edit(session, message.edits))
      case 'finish':
        if (!this.isActing) return this.done(message.n, { state: 'nothing' })
        this.isActing = false
        return this.done(
          message.n,
          this.ownWork(() => session.finish(message.memo)),
        )
      case 'again':
        return this.done(message.n, session[message.which]())
      case 'show':
        return this.show({
          ...this.shown(session, message.tabs, { looks: message.tabs }),
          changedCells: [],
        })
      case 'pivot':
        this.pivots.set(message.id, message.table)
        session.workbook.showPivot(message.id, message.table)
        session.workbook.evaluate()
        this.version++
        return this.post({ kind: 'recalculated' })
      case 'copy':
        return session.copy(message.area)
      case 'copied':
        return this.post({ kind: 'copied', n: message.n, copied: session.copied() })
      case 'typing':
        this.typing = message.cell && this.seenNow(session, message.cell)
        return
      case 'discard':
        for (const id of message.ids) await session.discardKept(id)
        return
      case 'contents': {
        const bytes = new TextEncoder().encode(JSON.stringify(session.workbook.save(0)))
        return this.post({ kind: 'contents', bytes }, [bytes.buffer])
      }
      case 'heard':
        return session.heard(message.event)
      case 'access':
        return session.accessChanged()
      case 'send':
        return session.sendNow()
      case 'close':
        await session.close()
        return this.post({ kind: 'closed' })
    }
  }

  private done(n: number, result: EditResult): void {
    this.post({ kind: 'done', n, result })
  }

  private ownWork<Result>(work: () => Result): Result {
    this.isEditing = true
    try {
      return work()
    } finally {
      this.isEditing = false
    }
  }

  private seenNow(session: SheetSession, cell: CellPlace) {
    const { workbook } = session
    const { row, col } = cell
    const sheet = this.idOf(session, cell.sheet)
    const meaning = JSON.stringify(workbook.cellMeaning(sheet, row, col) ?? '')
    return { sheet, row, col, text: workbook.cellText(sheet, row, col) ?? '', meaning }
  }

  private unsee({ workbook }: SheetSession, cells: readonly DroppedCell[]): void {
    const { typing } = this
    if (!typing) return
    const refused = cells.find(
      ({ sheet, row, col, text }) =>
        sheet === typing.sheet &&
        row === typing.row &&
        col === typing.col &&
        JSON.stringify(text) === typing.meaning,
    )
    if (!refused) return
    const text = fromIds(refused.before, refused.sheet, workbook.lists)
    this.typing = { ...typing, text, meaning: JSON.stringify(refused.before) }
  }

  private asSeen(session: SheetSession, sheet: string, cell: TypedCell): TypedCell {
    const { typing } = this
    if (typing?.sheet !== sheet || typing.row !== cell.row || typing.col !== cell.col) return cell
    this.typing = null
    const isChanged = this.seenNow(session, typing).meaning !== typing.meaning
    return isChanged ? { ...cell, saw: typing.text } : cell
  }

  private edit(session: SheetSession, edits: readonly PageEdit[]): EditResult {
    const { workbook } = session
    const before = this.waitingTabs.length
    const made = new OwnTexts()
    const real = edits.flatMap((edit) => {
      const some = this.realEdits(session, edit, made)
      for (const one of some)
        if (one.op === 'set')
          for (const { row, col, text } of one.cells)
            made.set(one.sheet, row, col, { text, base: '' })
      return some
    })
    if (!real.length) return { state: 'nothing' }
    if (real.some((edit) => edit.op === 'delete' && !this.leavesALine(workbook, edit)))
      return { state: 'refused', notice: { kind: 'last-line', actions: [], cells: [] } }
    if (!this.isActing) session.begin()
    this.isActing = true
    const result = this.ownWork(() => session.edit([...real, ...this.firstOrder(session, real)]))
    if (result.state !== 'refused') return result
    this.waitingTabs.length = before
    this.show(this.everything(session))
    return result
  }

  private firstOrder({ workbook }: SheetSession, edits: readonly Edit[]): Edit[] {
    const isChosen = edits.some((edit) => edit.op === 'put' && edit.type === 'dateOrder')
    if (!this.newSheetOrder || workbook.savedDateOrder || isChosen) return []
    const value = { order: this.newSheetOrder }
    return [{ op: 'put', sheet: null, type: 'dateOrder', id: 'dateOrder', value }]
  }

  private idOf(session: SheetSession, id: string): string {
    if (!id.startsWith('new:')) return id
    const known = this.tabIds.get(id)
    if (known) return known
    const run = session.newIds(1)
    const made = run ? `${run[0]}.${run[1]}` : id
    this.tabIds.set(id, made)
    return made
  }

  private realEdits(session: SheetSession, edit: PageEdit, made: OwnTexts): Edit[] {
    const { workbook } = session
    if ('sheet' in edit && edit.sheet !== null)
      edit = { ...edit, sheet: this.idOf(session, edit.sheet) }
    switch (edit.op) {
      case 'clear': {
        const rows = new Set(fromRuns(edit.rows))
        const filled = new OwnTexts()
        const cols = new Set(fromRuns(edit.cols))
        for (const tab of this.shownTabs(workbook, edit.sheet)) {
          for (const [row, col] of workbook.filled(tab, { axis: 'col', ids: edit.cols }))
            filled.set(edit.sheet, row, col, NO_TEXT)
          for (const texts of [session.waitingTexts, made])
            for (const [row, col] of texts.in(tab))
              if (cols.has(col)) filled.set(edit.sheet, row, col, NO_TEXT)
        }
        const cells = [...filled.in(edit.sheet)].flatMap(([row, col]) =>
          rows.has(row) ? [this.asSeen(session, edit.sheet, { row, col, text: '' })] : [],
        )
        return cells.length ? [{ op: 'set', sheet: edit.sheet, cells }] : []
      }
      case 'numFmt': {
        const { sheet, row, col } = edit
        const text = this.heldText(session, made, sheet, row, col)
        return [{ op: 'set', sheet, cells: [{ row, col, text, numFmt: savedNumFmt(edit.numFmt) }] }]
      }
      case 'set':
        return [
          { ...edit, cells: edit.cells.map((cell) => this.asSeen(session, edit.sheet, cell)) },
        ]
      case 'addLines':
        return this.addedLines(session, edit)
      case 'tab': {
        const step =
          edit.do === 'duplicate' ? { ...edit, from: this.idOf(session, edit.from) } : edit
        this.waitingTabs.push(step)
        return [step]
      }
      case 'put': {
        if (edit.type === 'extent') return this.grown(workbook, edit)
        const parts = edit.id.split('/')
        const isCopied = parts.length > 1 && parts.some((part) => part.startsWith('new:'))
        if (!isCopied) return [edit]
        return [{ ...edit, id: parts.map((part) => this.idOf(session, part)).join('/') }]
      }
      case 'moveCells': {
        const { from, to } = edit
        const [source, target] = [this.idOf(session, from.sheet), this.idOf(session, to.sheet)]
        return [{ ...edit, from: { ...from, sheet: source }, to: { ...to, sheet: target } }]
      }
      default:
        return [edit]
    }
  }

  private grown(workbook: SharedWorkbook, edit: Edit & { op: 'put' }): Edit[] {
    const { sheet, value } = edit
    if (!workbook.lists.tab(sheet) || !value) return []
    const [shown, saved] = [workbook.shownExtent(sheet), workbook.savedExtent(sheet)]
    const wanted = { rows: Number(value.rows), cols: Number(value.cols) }
    const isWider = (axis: 'rows' | 'cols') => wanted[axis] > shown[axis]
    if (!isWider('rows') && !isWider('cols')) return []
    const size = (axis: 'rows' | 'cols') => (isWider(axis) ? wanted[axis] : saved[axis])
    return [{ ...edit, value: { rows: size('rows'), cols: size('cols') } }]
  }

  private leavesALine(workbook: SharedWorkbook, edit: Edit & { op: 'delete' }): boolean {
    const tab = workbook.lists.tab(edit.sheet)
    if (!tab) return true
    const line = edit.axis === 'row' ? tab.rows : tab.cols
    const end = workbook.shownExtent(edit.sheet)[edit.axis === 'row' ? 'rows' : 'cols']
    let inside = 0
    for (const id of fromRuns(edit.ids)) {
      const at = line.pos(id)
      if (at >= 0 && at < end) inside++
    }
    return inside < end
  }

  private addedLines(
    session: SheetSession,
    { sheet, axis, count, before, like, numberFormats }: PageEdit & { op: 'addLines' },
  ): Edit[] {
    const ids = session.newIds(count) ?? [0, 0, count]
    return addedLines(session.workbook, { sheet, axis, ids, before }, like, numberFormats)
  }

  private source() {
    if (!this.session) throw new Error('The spreadsheet is not open')
    const { workbook } = this.session
    const { version } = this
    const { used, pivotCells } = this
    return { workbook, version, used, pivotCells, lists: this.lists(this.session) }
  }

  private readonly pivotCells = (tabId: string): [row: number, col: number][] => {
    const workbook = this.session?.workbook
    const tab = workbook?.lists.tab(tabId)
    if (!workbook || !tab || !this.pivots.size) return []
    return workbook.objects(tabId).flatMap(([id, , { range }]) => {
      const [top, left] = range ? [tab.rows.pos(range[0]), tab.cols.pos(range[1])] : [-1, -1]
      return (this.pivots.get(id) ?? []).flatMap((values, i) =>
        values.flatMap((value, j): [number, number][] => {
          const [r, c] = [tab.rows.at(top + i), tab.cols.at(left + j)]
          const isTyped = r && c ? workbook.cellText(tabId, r, c) : 'none'
          return value === '' || isTyped ? [] : [[top + i, left + j]]
        }),
      )
    })
  }

  private heldText(
    session: SheetSession,
    made: OwnTexts,
    sheet: string,
    row: string,
    col: string,
  ): string {
    const { workbook, waitingTexts } = session
    const from = workbook.lists.tab(sheet) ? undefined : this.copiedFrom(sheet)
    const isCopyWaiting = waitingTexts.copyOf(sheet) !== undefined
    const own =
      made.get(sheet, row, col)?.text ??
      waitingTexts.waitingFor(workbook, sheet, row, col) ??
      (isCopyWaiting ? waitingTexts.copiedFor(workbook, sheet, row, col) : undefined)
    if (own !== undefined) return fromIds(own, this.shownTab(workbook, sheet), workbook.lists)
    if (from === undefined) return workbook.cellText(sheet, row, col) ?? ''
    if (!isCopyWaiting) return this.heldText(session, made, from, row, col)
    return workbook.cellText(this.shownTab(workbook, from), row, col) ?? ''
  }

  private copiedFrom(sheet: string): string | undefined {
    const copy = this.waitingTabs.find((edit) => edit.sheet === sheet && edit.do === 'duplicate')
    return copy?.do === 'duplicate' ? copy.from : undefined
  }

  private shownTab(workbook: SheetSession['workbook'], sheet: string): string {
    return this.shownTabs(workbook, sheet).at(-1) ?? sheet
  }

  private shownTabs(workbook: SheetSession['workbook'], sheet: string): string[] {
    const from = workbook.lists.tab(sheet) ? undefined : this.copiedFrom(sheet)
    return from === undefined ? [sheet] : [sheet, ...this.shownTabs(workbook, from)]
  }

  private lists({ workbook }: SheetSession): Lists {
    if (!this.waitingTabs.length) return workbook.lists
    const lists = workbook.lists.clone()
    for (const edit of this.waitingTabs) lists.apply(tabStep(edit, lists))
    return lists
  }

  private updated(session: SheetSession, update: SheetUpdate): void {
    this.version++
    this.used.follow(session.workbook, update.steps)
    const tabSteps = update.steps.filter((step) => step.op === 'tab')
    if (update.from === 'self')
      this.waitingTabs = this.waitingTabs.filter(
        (edit) => !tabSteps.some((step) => step.sheet === edit.sheet && step.do === edit.do),
      )
    const hasPivots = update.steps.some((step) => step.op === 'put' && step.type === 'pivot')
    if (hasPivots || update.isLayout) queueMicrotask(() => this.showPivots(session))
    if (update.from === 'self' && this.isEditing && !update.isLayout) return
    const named = update.steps.flatMap((step) => ('sheet' in step && step.sheet) || [])
    const tabs = update.tabs === 'all' ? session.workbook.lists.live().map(({ id }) => id) : named
    const looks =
      update.isLayout || update.steps.some(({ op }) => CHANGES_LOOKS.has(op)) ? tabs : []
    const isWhole = update.isLayout || update.tabs === 'all'
    this.show({
      ...this.shown(session, isWhole ? null : tabs, { looks }),
      isLayout: isWhole,
      isArranged: update.isLayout && update.from === 'self',
      hasNewValues: isWhole || update.steps.some(({ op }) => op === 'set' || op === 'paste'),
      changedCells: isWhole ? null : changedCells(update.steps),
    })
  }

  private showPivots(session: SheetSession): void {
    if (!this.pivots.size) return
    for (const [id, table] of this.pivots) session.workbook.showPivot(id, table)
    session.workbook.evaluate()
    this.version++
    this.post({ kind: 'recalculated' })
  }

  private everything(session: SheetSession): Shown {
    const looks = session.workbook.lists.live().map(({ id }) => id)
    return { ...this.shown(session, null, { looks }), isLayout: true, hasNewValues: true }
  }

  private shown(
    session: SheetSession,
    only: string[] | null,
    { looks }: { looks: string[] },
  ): Shown {
    const { workbook } = session
    const ids = only ?? workbook.lists.live().map(({ id }) => id)
    const tabs = [...new Set(ids)].flatMap((id) => tabShown(workbook, id, looks.includes(id)) ?? [])
    return {
      seen: this.seen,
      isLayout: false,
      isArranged: false,
      hasNewValues: false,
      changedCells: null,
      lists: this.lists(session).toJSON(),
      tabs,
      names: workbook.names().map(({ name, formula }) => ({ name, formula })),
      dateOrder: workbook.savedDateOrder ?? this.newSheetOrder,
    }
  }

  private show(shown: Shown): void {
    this.post({ kind: 'shown', shown })
  }
}
