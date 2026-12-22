import type { SavedCopy } from '../copy'
import type { SavedChange } from './forms'
import type { NotOpened, RoomKeys, SessionHost, SyncAnswer, SyncRequest } from './types'

const HTTP_OK = 200
const HTTP_FORBIDDEN = 403
const HTTP_NOT_FOUND = 404
const OPEN_TRIES = 3

export interface Reply {
  status: number
  body: Record<string, unknown>
}

export interface Opening {
  lineage: string
  epoch: number
  apply: number
  head: number
  canWrite: boolean
  rooms: RoomKeys | null
  copy: SavedCopy
  fast?: Uint8Array | null
  changes: SavedChange[]
}

export interface Pulled {
  lineage: string
  epoch: number
  apply: number
  head: number
  rooms: RoomKeys | null
  changes: SavedChange[]
}

export class SyncRefusal extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | null,
  ) {
    super(`Could not open the spreadsheet (${reason ?? status})`)
    this.name = 'SyncRefusal'
  }

  get isLost(): boolean {
    return this.status === HTTP_FORBIDDEN || this.status === HTTP_NOT_FOUND
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  !!value && typeof value === 'object' && !Array.isArray(value)

export function readReply({ status, bytes }: SyncAnswer): Reply {
  try {
    const body: unknown = JSON.parse(new TextDecoder().decode(bytes))
    return { status, body: isRecord(body) ? body : {} }
  } catch {
    return { status, body: {} }
  }
}

export function refusalOf({ status, body }: Reply): SyncRefusal {
  if (typeof body.collab === 'string') return new SyncRefusal(status, body.collab)
  return new SyncRefusal(status, body.exc_type === 'CSRFTokenError' ? 'stale_session' : null)
}

export async function ask(host: SessionHost, request: SyncRequest): Promise<Reply> {
  return readReply(await host.request(request))
}

export function isSavedChange(value: unknown): value is SavedChange {
  if (!isRecord(value) || !isRecord(value.change)) return false
  const isNumbered = [value.rev, value.session, value.seq].every(Number.isSafeInteger)
  return isNumbered && Array.isArray(value.change.ops)
}

function isRoomKeys(value: unknown): value is RoomKeys {
  return isRecord(value) && Array.isArray(value.keys) && typeof value.epoch === 'number'
}

function isHead(value: unknown): value is SavedCopy['head'] {
  return isRecord(value) && typeof value.rev === 'number' && Array.isArray(value.tabs)
}

function isChunks(value: unknown): value is SavedCopy['chunks'] {
  return isRecord(value) && Object.values(value).every((chunk) => isRecord(chunk))
}

export function readPulled({ body }: Reply): Pulled | null {
  const { lineage, epoch, apply, head, rooms, changes } = body
  if (body.state !== 'live' || typeof lineage !== 'string' || typeof epoch !== 'number') return null
  if (typeof apply !== 'number' || typeof head !== 'number' || !Array.isArray(changes)) return null
  if (!changes.every(isSavedChange)) return null
  return { lineage, epoch, apply, head, changes, rooms: isRoomKeys(rooms) ? rooms : null }
}

export async function downloadCopy(host: SessionHost, rev: number): Promise<SavedCopy> {
  const read = async (file: number) => {
    const reply = await ask(host, { address: 'copy', rev, file })
    if (reply.status !== HTTP_OK) throw refusalOf(reply)
    return reply.body
  }
  const first = await read(0)
  const count = typeof first.files === 'number' ? first.files : 1
  const rest = await Promise.all(Array.from({ length: count - 1 }, (_, i) => read(i + 1)))
  const chunks: SavedCopy['chunks'] = {}
  for (const part of [first, ...rest]) {
    const held = part.chunks ?? {}
    if (!isChunks(held)) throw new SyncRefusal(HTTP_OK, 'malformed')
    Object.assign(chunks, held)
  }
  if (!isHead(first.head)) throw new SyncRefusal(HTTP_OK, 'malformed')
  return { head: first.head, chunks }
}

async function downloadFast(host: SessionHost, rev: number): Promise<Uint8Array | null> {
  try {
    const { status, bytes } = await host.request({ address: 'copy', rev, file: 'fast' })
    return status === HTTP_OK ? bytes : null
  } catch {
    return null
  }
}

export async function pullAfter(host: SessionHost, after: number): Promise<Pulled | 'rebuild'> {
  const reply = await ask(host, { address: 'pull', after })
  if (reply.status !== HTTP_OK) throw refusalOf(reply)
  return readPulled(reply) ?? 'rebuild'
}

export async function changesAfter(
  host: SessionHost,
  after: number,
  through: number,
): Promise<SavedChange[] | null> {
  const changes: SavedChange[] = []
  let rev = after
  while (rev < through) {
    const pulled = await pullAfter(host, rev)
    const last = pulled === 'rebuild' ? undefined : pulled.changes.at(-1)
    if (pulled === 'rebuild' || !last) return null
    changes.push(...pulled.changes)
    rev = last.rev
  }
  return changes
}

const isNotOpened = (state: unknown): state is NotOpened =>
  state === 'old' || state === 'unmoved' || state === 'preparing' || state === 'failed'

export async function readOpening(host: SessionHost): Promise<Opening | NotOpened> {
  for (let tries = 1; ; tries++) {
    const reply = await ask(host, { address: 'open' })
    if (reply.status !== HTTP_OK) throw refusalOf(reply)
    const { state } = reply.body
    if (isNotOpened(state)) return state
    const pulled = readPulled(reply)
    const { copy: copyRev, can_write: canWrite, fast: hasFast } = reply.body
    if (!pulled || typeof copyRev !== 'number') throw new SyncRefusal(HTTP_OK, 'malformed')
    try {
      const from = pulled.changes.at(-1)?.rev ?? copyRev
      const [copy, rest, fast] = await Promise.all([
        downloadCopy(host, copyRev),
        changesAfter(host, from, pulled.head),
        hasFast === true ? downloadFast(host, copyRev) : null,
      ])
      if (rest) {
        const changes = [...pulled.changes, ...rest]
        return { ...pulled, canWrite: !!canWrite, copy, fast, changes }
      }
      if (tries === OPEN_TRIES) throw new SyncRefusal(HTTP_OK, 'rebuild')
    } catch (error) {
      if (!(error instanceof SyncRefusal) || error.reason !== 'not_found' || tries === OPEN_TRIES)
        throw error
    }
  }
}

export async function loadCopies(
  host: SessionHost,
  changes: readonly SavedChange[],
  copies: Map<number, SavedCopy>,
): Promise<void> {
  const revs = changes.flatMap(({ change }) =>
    change.ops.flatMap((step) => (step.op === 'load' ? [step.rev] : [])),
  )
  for (const rev of new Set(revs))
    if (!copies.has(rev)) copies.set(rev, await downloadCopy(host, rev))
}

export async function browserNumber(host: SessionHost, { sid }: { sid: string }): Promise<number> {
  const body = new TextEncoder().encode(JSON.stringify({ sid }))
  const reply = await ask(host, { address: 'session', body })
  const { browser } = reply.body
  if (reply.status !== HTTP_OK || typeof browser !== 'number') throw refusalOf(reply)
  return browser
}
