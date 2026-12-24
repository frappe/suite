import { createWorkbookClient, type WorkbookClient, type WorkerPort } from '../../core/client'
import { createSheetValues } from '../../engine/sheet-values'
import type { SortFilterSnapshot } from '../../engine/sortFilter'
import type { SheetCell } from '../../engine/types'
import { cellId, parseCellId } from '../../utils/cells'
import type { PageHost } from '../session/page'
import { openSession } from '../session/session'
import { TestServer, type Push } from '../session/simulation/server'
import type { LiveEvent, PeerSelection, SheetPeer, SyncAnswer, SyncRequest } from '../session/types'
import type { DateOrder } from '../steps'
import { emptyCopy } from '../test-workbook'
import type { PreparedRestore } from './editorSync'
import { SyncHost } from './host'
import type { FromWorker, ToWorker } from './messages'
import { openEditorSync, type WorkerLink } from './open'
import type { SheetSync, SyncEvents } from './sheetSync'
import { makeStores } from './test-stores'
import { isRecord } from './values'

export function allStores() {
  let filters: SortFilterSnapshot = {}
  return {
    ...makeStores(),
    sortFilter: {
      snapshot: () => structuredClone(filters),
      restore: (next: SortFilterSnapshot) => (filters = next),
    },
    hiddenGridlines: createSheetValues<boolean>(),
    tabColors: createSheetValues<string>(),
  }
}

export type AllStores = ReturnType<typeof allStores>

export class Sheet {
  readonly server: TestServer
  private readonly listeners = new Set<(event: LiveEvent) => void>()
  isOnline = true
  canWrite = true
  ready: PreparedRestore = { rev: 0 }
  readonly peersSeenBy = new Map<string, SheetPeer[]>()
  readonly selectedBy = new Map<string, PeerSelection | null>()
  readonly viewedBy = new Map<string, PeerSelection | null>()
  readonly followingBy = new Map<string, number | null>()

  constructor({ maxChars }: { maxChars?: number } = {}) {
    this.server = new TestServer(emptyCopy.head.tabs, { maxChars })
  }

  async request({ address, after, body }: SyncRequest): Promise<SyncAnswer> {
    if (!this.isOnline) throw new TypeError('Failed to fetch')
    const text = body && (await unpacked(body))
    return {
      status: 200,
      bytes: new TextEncoder().encode(JSON.stringify(this.answer(address, after, text))),
    }
  }

  private answer(address: SyncRequest['address'], after = 0, body = '') {
    const { server } = this
    const { lineage, epoch, apply, head } = server
    const live = { state: 'live', lineage, epoch, apply, head, rooms: null }
    if (address === 'copy') return { files: 1, ...emptyCopy }
    if (address === 'open')
      return { ...live, copy: 0, can_write: this.canWrite, changes: server.changes(0) }
    if (address === 'pull') return { ...live, changes: server.changes(after) }
    const sent: unknown = JSON.parse(body)
    if (address === 'session')
      return { browser: server.session(isRecord(sent) ? String(sent.sid) : '') }
    const answer = server.push(asPush(sent))
    const changes = server.changes(head)
    const message = { lineage, epoch, head: server.head, changes }
    setTimeout(() => this.tell({ kind: 'changes', message }), 0)
    return answer
  }

  tell(event: LiveEvent): void {
    for (const heard of this.listeners) heard(event)
  }

  setOnline(isOnline: boolean): void {
    this.isOnline = isOnline
    this.tell({ kind: isOnline ? 'online' : 'offline' })
  }

  hostFor(user: string): PageHost {
    const { peersSeenBy, selectedBy, viewedBy, followingBy } = this
    return {
      node: 'sheet',
      user,
      request: (request) => this.request(request),
      joinRooms: () => {},
      presence: {
        get peers() {
          return peersSeenBy.get(user) ?? []
        },
        ownPid: 1,
        ownArrival: 1,
        select: (selection) => void selectedBy.set(user, selection),
        type() {},
        view: (view) => void viewedBy.set(user, view),
        follow: (pid) => void followingBy.set(user, pid),
        onChange: () => () => {},
      },
      close() {},
      listen: (heard) => {
        this.listeners.add(heard)
        heard({ kind: 'joined' })
        return () => this.listeners.delete(heard)
      },
    }
  }
}

async function unpacked(body: Uint8Array): Promise<string> {
  const isGzip = body[0] === 0x1f && body[1] === 0x8b
  if (!isGzip) return new TextDecoder().decode(body)
  const stream = new Blob([new Uint8Array(body)]).stream()
  return new Response(stream.pipeThrough(new DecompressionStream('gzip'))).text()
}

function asPush(value: unknown): Push {
  // SAFETY: the session under test made this push, and the test server checks it as the real one does.
  return value as Push
}

function sameThread(): WorkerLink & { delay(until: Promise<unknown>): void } {
  let heard: (message: FromWorker) => void = () => {}
  const FROM_SERVER: ReadonlySet<string> = new Set(['answer', 'heard'])
  let delayed: Promise<unknown> = Promise.resolve()
  const later = (work: () => void) => void setTimeout(work, 0)
  const host = new SyncHost(
    (message) => {
      const sent = structuredClone(message)
      later(() => heard(sent))
    },
    (page) => openSession(page, null),
  )
  return {
    post(message: ToWorker) {
      const sent = structuredClone(message)
      if (FROM_SERVER.has(sent.kind)) later(() => void host.handle(sent))
      else void delayed.then(() => later(() => void host.handle(sent)))
    },
    listen: (listener) => (heard = listener),
    close: () => {},
    delay: (until) => (delayed = until),
  }
}

export interface Editor {
  delay(until: Promise<unknown>): void
  stores: AllStores
  client: WorkbookClient
  sync: SheetSync
  remote: Parameters<SyncEvents['remote']>[0][]
  refused: SheetCell[][]
}

export async function openEditor(
  sheet: Sheet,
  user: string,
  newSheetOrder: DateOrder = 'dmy',
  startClient: (port: WorkerPort) => Promise<WorkbookClient> = (port) =>
    createWorkbookClient({ port }),
): Promise<Editor> {
  const stores = allStores()
  const link = sameThread()
  let client: WorkbookClient | undefined
  const opened = await openEditorSync({
    host: sheet.hostFor(user),
    link,
    stores,
    getSelection: () => null,
    newSheetOrder,
    keepWaiting: () => Promise.resolve(false),
    prepareRestore: () => Promise.resolve(sheet.ready),
    startEngine: async (port) => (client = await startClient(port)),
  })
  if (opened.state !== 'live' || !client) throw new Error('not opened')
  const remote: Editor['remote'] = []
  const refused: Editor['refused'] = []
  opened.sync.listen({
    status() {},
    remote: (change) => remote.push(change),
    people() {},
    undo() {},
    dateOrder() {},
    refused: (cells) => refused.push(cells),
  })
  return { stores, client, sync: opened.sync, remote, refused, delay: link.delay }
}

let commands = 0
export const command = (type: string, payload: unknown) => ({
  id: `t${++commands}`,
  actor: 'test',
  ts: 0,
  type,
  payload,
})

export async function type(editor: Editor, cells: Record<string, string>, sheet = 'Main') {
  const inputs = Object.entries(cells).map(([id, input]) => {
    const { row, col } = parseCellId(id) ?? { row: 0, col: 0 }
    return command('setInput', { sheet, row: row + 1, col: col + 1, input })
  })
  editor.sync.dispatch(command('batch', { commands: inputs }))
  await editor.sync.commit()
}

export async function shownIn(
  { client }: Editor,
  sheet = 'Main',
  withInput = false,
): Promise<Record<string, string>> {
  const { cells } = await client.usedCells({ sheet })
  const places = []
  for (let i = 0; i < cells.length; i += 2)
    places.push({ row: cells[i] ?? 0, col: cells[i + 1] ?? 0 })
  const read = await client.readCells({ sheet, cells: places, what: ['input', 'display'] })
  return Object.fromEntries(
    read.cells.map(({ row, col, input, display }) => [
      cellId(row - 1, col - 1),
      withInput ? `${input} ${display}` : (display ?? ''),
    ]),
  )
}

export const settle = (ms = 60) => new Promise((resolve) => setTimeout(resolve, ms))
