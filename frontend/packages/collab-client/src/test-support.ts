import { digest } from 'lib0/hash/sha256'
import { afterEach, vi } from 'vitest'
import * as yjs from 'yjs'

import { hex } from './bytes'
import { openRoom } from './open'
import { REMOTE } from './origins'
import { Room } from './room'
import { openDeviceStore, type DeviceStore } from './store'
import type { Answer, CollabEndpoints, CollabRoom, OpenOptions } from './types'

interface StoredCheckpoint {
  base: number
  bytes: Uint8Array
}

interface PublishedRow {
  rev: number
  schema: unknown
  u: string | null
  restore?: boolean
}

const KEY_EPOCH_MS = 150_000
const START_OF_A_KEY_EPOCH = KEY_EPOCH_MS * 12_000_000

export function reply(status: number, body: unknown): Answer {
  return {
    status,
    bytes: new TextEncoder().encode(JSON.stringify(body)),
  }
}

export function frame(
  header: unknown,
  rows: { rev: number; bytes: Uint8Array }[] = [],
  checkpoint: Uint8Array = new Uint8Array(),
): Answer {
  const json = new TextEncoder().encode(JSON.stringify(header))
  const size =
    4 +
    json.length +
    8 +
    checkpoint.length +
    rows.reduce((sum, row) => sum + 12 + row.bytes.length, 0)
  const frameBytes = new Uint8Array(size)
  const view = new DataView(frameBytes.buffer)
  let at = 0
  view.setUint32(at, json.length)
  frameBytes.set(json, (at += 4))
  at += json.length
  view.setUint32(at, checkpoint.length)
  frameBytes.set(checkpoint, (at += 4))
  at += checkpoint.length
  view.setUint32(at, rows.length)
  at += 4
  for (const row of rows) {
    view.setBigUint64(at, BigInt(row.rev))
    view.setUint32((at += 8), row.bytes.length)
    frameBytes.set(row.bytes, (at += 4))
    at += row.bytes.length
  }

  return { status: 200, bytes: frameBytes }
}

interface FakeSession {
  cid: number
  acked: number
  shas: string[]
}

interface SeqRange {
  from: number
  to: number
  shas: string[]
}

function hasShaConflict(session: FakeSession, range: SeqRange) {
  for (let seq = range.from; seq <= Math.min(range.to, session.acked); seq++) {
    if (session.shas[seq] !== range.shas[seq - range.from]) {
      return true
    }
  }

  return false
}

export function fakeServer(state = 'live', lineage = 'L') {
  const rows: { rev: number; bytes: Uint8Array }[] = []
  const sessions = new Map<string, FakeSession>()
  interface ServerAccess {
    refuse: Answer | null
    canWrite: boolean
    online: boolean
  }
  const access: ServerAccess = { refuse: null, canWrite: true, online: true }
  interface ReplyPace {
    ms: number | undefined
  }
  const pace: ReplyPace = { ms: undefined }
  const calls: string[] = []
  const pulls: number[] = []
  const finals: boolean[] = []
  const schemas: number[] = []
  interface ServerEpoch {
    now: number
    sent: (number | undefined)[]
  }
  const epoch: ServerEpoch = { now: 0, sent: [] }
  const schema = { now: 1 }
  const checkpoint: StoredCheckpoint = { base: 0, bytes: new Uint8Array() }
  interface JudgeFixture {
    judged: number
    verdict: string | undefined
    held: string | undefined
    reports: number[]
    answer(): Answer
  }
  const judge: JudgeFixture = {
    judged: 0,
    verdict: undefined,
    held: undefined,
    reports: [],
    answer: (): Answer => reply(202, { collab: 'judging', judged: judge.judged }),
  }
  const stages = new Map<string, Map<number, Uint8Array>>()
  const pieces: { stage: string; idx: number }[] = []
  const shas = new Map<string, string>()
  interface ReadableCopyFixture {
    wanted: boolean
    copied: number
    renders: { rev: number; q_epoch: number; sid: string; lineage: string; html: string }[]
  }
  const copy: ReadableCopyFixture = {
    wanted: false,
    copied: 0,
    renders: [],
  }
  const renderHeaders = new Map<
    string,
    { rev: number; q_epoch: number; sid: string; lineage: string }
  >()
  let nextClient = 1
  const committed = new Map<number, number>()
  function commit(bytes: Uint8Array) {
    for (const struct of yjs.decodeUpdate(bytes).structs) {
      if (struct instanceof yjs.Skip) continue

      const { client, clock } = struct.id
      committed.set(client, Math.max(committed.get(client) ?? 0, clock + struct.length))
    }
  }

  interface CountedState {
    state: number | null
  }
  const counted: CountedState = { state: null }
  function limits() {
    return {
      fragment: 256 * 1024,
      edit_max: 4 * 2 ** 20,
      state_max: 4 * 2 ** 20,
      state_bytes: counted.state ?? checkpoint.bytes.byteLength,
      tail_bound: rows
        .filter((row) => row.rev > checkpoint.base)
        .reduce((sum, row) => sum + row.bytes.byteLength, 0),
      accepts_gzip: true,
    }
  }

  function splitPush(body: Uint8Array) {
    const length = new DataView(body.buffer, body.byteOffset).getUint32(0)
    const header = JSON.parse(new TextDecoder().decode(body.subarray(4, 4 + length)))
    return { length, header, bytes: body.slice(4 + length) }
  }

  interface RealtimeFixture {
    answers: boolean
    publishing: boolean
    sockets: FakeSocket[]
  }
  const realtime: RealtimeFixture = { answers: true, publishing: true, sockets: [] }
  function roomKeys() {
    const now = Date.now() / 1000
    const epochSeconds = KEY_EPOCH_MS / 1000
    const at = Math.floor(now / epochSeconds)
    const nextAt = at + 1
    const keys = [`sc:${lineage}:${at}`, `sc:${lineage}:${nextAt}`]
    return { epoch: at, keys, epoch_seconds: epochSeconds, server_time: now }
  }

  function publish(event: string, message: unknown) {
    if (!message || typeof message !== 'object')
      throw new Error('Expected a realtime message object')
    if (!realtime.publishing) return

    const room = roomKeys().keys[0]
    for (const listener of realtime.sockets) {
      if (listener.connected && listener.joined.has(room)) {
        listener.hear(event, { lineage, ...message })
      }
    }
  }

  function socket() {
    const created = fakeSocket(realtime)
    realtime.sockets.push(created)
    return created
  }

  function recordCall(call: string) {
    if (!access.online) {
      throw new TypeError('Failed to fetch')
    }

    calls.push(call)
  }

  function endpoints(): CollabEndpoints {
    return {
      async open() {
        recordCall('open')
        let tail: { rev: number; bytes: Uint8Array }[] = []
        if (state === 'live') {
          tail = rows.filter((row) => row.rev > checkpoint.base)
        }

        const header = {
          state,
          proto: 1,
          lineage,
          can_write: access.canWrite,
          pace_ms: pace.ms,
          base: checkpoint.base,
          q_epoch: epoch.now,
          schema: schema.now,
          limits: limits(),
          rooms: roomKeys(),
          restoring_ms: restoringMs(),
          restore_rev: restore.rev,
          copied: copy.copied,
        }
        return frame(header, tail, checkpoint.bytes)
      },
      async pull(since, seen) {
        recordCall('pull')
        pulls.push(since)
        epoch.sent.push(seen)
        if (access.refuse) {
          return access.refuse
        }

        if (seen !== undefined && seen < epoch.now) {
          return frame({ state: 'rebuild', proto: 1, q_epoch: epoch.now })
        }

        return frame(
          {
            state,
            proto: 1,
            q_epoch: epoch.now,
            judged: judge.judged,
            verdict: judge.verdict,
            held: judge.held,
            schema: schema.now,
            limits: limits(),
            rooms: roomKeys(),
            restoring_ms: restoringMs(),
            restore_rev: restore.rev,
            restored: restore.notice,
            copied: copy.copied,
          },
          rows.filter((row) => row.rev > since),
        )
      },
      async session(sid, claim) {
        recordCall(claim ? 'claim' : 'session')
        if (!access.canWrite) {
          return reply(403, { collab: 'forbidden' })
        }

        if (claim) {
          if (claim.lineage !== lineage) {
            return reply(200, { claim: 'lineage' })
          }

          const taken = [...sessions.entries()].some(
            ([other, session]) => other !== sid && session.cid === claim.cid,
          )
          if (taken || (sessions.has(sid) && sessions.get(sid)!.cid !== claim.cid)) {
            return reply(200, { claim: 'clash' })
          }

          if (!sessions.has(sid)) {
            sessions.set(sid, { cid: claim.cid, acked: 0, shas: [] })
          }

          return reply(200, { claim: 'ok' })
        }

        if (!sessions.has(sid)) {
          sessions.set(sid, { cid: nextClient++, acked: 0, shas: [] })
        }

        return reply(200, { client_id: sessions.get(sid)!.cid })
      },
      async suspect(rev) {
        recordCall('suspect')
        judge.reports.push(rev)
        return judge.answer()
      },
      async stage(stage, idx, body) {
        recordCall('stage')
        if (access.refuse) {
          return access.refuse
        }

        const { header, bytes } = splitPush(body)
        pieces.push({ stage, idx })
        if ((sessions.get(header.sid)?.acked ?? 0) >= header.to) {
          return reply(200, { dup: true })
        }

        if (header.purpose === 'render') {
          const { rev, q_epoch, sid } = header
          renderHeaders.set(stage, { rev, q_epoch, sid, lineage: header.lineage })
        }

        if (!stages.has(stage)) {
          stages.set(stage, new Map())
        }

        shas.set(stage, header.sha_total)
        stages.get(stage)!.set(idx, bytes)
        return reply(200, { staged: idx })
      },
      async push(body) {
        recordCall('push')
        if (access.refuse) {
          return access.refuse
        }

        if (judge.held) {
          return reply(423, { collab: 'paused', reason: 'suspect', retry_ms: 300_000 })
        }

        const { length, header, bytes: inline } = splitPush(body)
        finals.push(header.final)
        schemas.push(header.schema)
        const session = sessions.get(header.sid)
        if (length > 4096 || header.shas?.length !== header.to - header.from + 1) {
          return reply(400, { collab: 'malformed' })
        }

        if (!session || session.cid !== header.cid) {
          return reply(409, { collab: 'client_conflict' })
        }

        if (header.from <= session.acked) {
          if (hasShaConflict(session, header)) {
            return reply(409, { collab: 'seq_conflict' })
          }

          if (header.to <= session.acked) {
            return reply(200, {
              dup: true,
              acked: session.acked,
              head: rows.length,
              copy: copy.wanted,
              copied: copy.copied,
            })
          }
        }

        const isRestore = header.restore !== undefined
        const sameFence = header.restore === restore.token && !!restoringMs()
        if (isRestore && (!sameFence || header.seen_rev !== rows.length)) {
          return reply(409, { collab: 'restore_lost' })
        }

        if (!isRestore && restoringMs()) {
          return reply(423, RESTORING)
        }

        if (header.seen_rev < restore.rev) {
          return reply(409, { collab: 'restored', restore_rev: restore.rev })
        }

        if (header.from > session.acked + 1) {
          return reply(409, { collab: 'seq', acked: session.acked })
        }

        let bytes: Uint8Array = inline
        if (header.stage_id) {
          const staged = assemble(header.stage_id)
          if (!staged) {
            return reply(409, { collab: 'stage_incomplete' })
          }

          bytes = staged
        }

        if (header.from <= session.acked) {
          bytes = yjs.diffUpdate(
            bytes,
            yjs.encodeStateVectorFromUpdate(yjs.mergeUpdates(rows.map((row) => row.bytes))),
          )
        }

        const unclosed = unclosedRow(bytes, header.cid, committed)
        if (unclosed) {
          return reply(409, unclosed)
        }

        for (const [index, sha] of header.shas.entries()) {
          session.shas[header.from + index] = sha
        }

        rows.push({ rev: rows.length + 1, bytes })
        commit(bytes)
        session.acked = header.to
        let encodedRow: string | null = null
        if (bytes.byteLength <= 32 * 1024) {
          encodedRow = base64(bytes)
        }

        const row: PublishedRow = {
          rev: rows.length,
          schema: header.schema,
          u: encodedRow,
        } satisfies Record<string, unknown>
        if (isRestore) {
          restore.rev = rows.length
          restore.until = 0
          restore.token = ''
          row.restore = true
        }

        publish('suite_collab_row', row)
        if (isRestore) {
          restore.notice = { restore_rev: restore.rev }
          publish('suite_collab_ctl', { kind: 'restored', restore_rev: restore.rev })
        }

        const answer = { rev: rows.length, head: rows.length, acked: header.to, pace_ms: pace.ms }
        return reply(200, { ...answer, copy: copy.wanted, copied: copy.copied })
      },
      async render(stage) {
        recordCall('render')
        if (access.refuse) {
          return access.refuse
        }

        const placed = renderHeaders.get(stage)
        const bytes = assemble(stage)
        if (!placed || !bytes) {
          return reply(409, { collab: 'stage_incomplete' })
        }

        copy.renders.push({ ...placed, html: new TextDecoder().decode(bytes) })
        return reply(202, { render: 'queued' })
      },
      async beginRestore(seenRev, version) {
        recordCall(`beginRestore ${seenRev} ${version}`)
        if (restoringMs()) {
          return reply(409, { collab: 'restoring' })
        }

        if (seenRev !== rows.length) {
          return reply(409, { collab: 'behind', head: rows.length })
        }

        return reply(200, { token: fence(FENCE_MS), base_rev: rows.length, fence_ms: FENCE_MS })
      },
      async cancelRestore(token) {
        recordCall('cancelRestore')
        if (token === restore.token && restoringMs()) {
          fence(null)
        }

        return reply(200, { cancelled: 1 })
      },
    }
  }

  function assemble(stage: string) {
    const staged = stages.get(stage) ?? new Map<number, Uint8Array>()
    const ordered = [...staged.keys()].sort((left, right) => left - right)
    if (!ordered.length || ordered.some((idx, at) => idx !== at)) {
      return null
    }

    const bytes = new Uint8Array(ordered.reduce((sum, idx) => sum + staged.get(idx)!.length, 0))
    let at = 0
    for (const idx of ordered) {
      bytes.set(staged.get(idx)!, at)
      at += staged.get(idx)!.length
    }

    stages.delete(stage)

    const isWhole = hex(digest(bytes)) === shas.get(stage)
    return isWhole ? bytes : null
  }

  function compact() {
    checkpoint.bytes = yjs.mergeUpdates(rows.map((row) => row.bytes))
    checkpoint.base = rows.length
  }

  function quarantine(rev: number) {
    rows[rev - 1].bytes = new Uint8Array()
    epoch.now++
    publish('suite_collab_ctl', { kind: 'quarantine', q_epoch: epoch.now })
  }

  interface RestoreFixture {
    until: number
    rev: number
    token: string
    notice: Record<string, unknown> | undefined
  }
  const restore: RestoreFixture = {
    until: 0,
    rev: 0,
    token: '',
    notice: undefined,
  }
  function restoringMs() {
    return Math.max(0, restore.until - Date.now()) || undefined
  }

  function fence(ms: number | null, kind = 'restore_ended') {
    restore.until = Date.now() + (ms ?? 0)
    restore.token = ''
    if (ms) {
      restore.token = 'f'.repeat(32)
      publish('suite_collab_ctl', { kind: 'restoring', fence_ms: ms })
    } else {
      publish('suite_collab_ctl', { kind })
    }

    return restore.token
  }

  function landRestore(
    bytes: Uint8Array,
    lost?: 'row' | 'notice',
    notice?: Record<string, unknown>,
  ) {
    rows.push({ rev: rows.length + 1, bytes })
    commit(bytes)
    restore.rev = rows.length
    restore.until = 0
    if (lost !== 'row') {
      publish('suite_collab_row', { rev: rows.length, schema: 0, u: base64(bytes), restore: true })
    }

    restore.notice = notice && { ...notice, restore_rev: restore.rev }
    if (lost !== 'notice') {
      publish('suite_collab_ctl', { kind: 'restored', restore_rev: restore.rev })
    }
  }

  function threadsChanged() {
    publish('suite_collab_ctl', { kind: 'threads' })
  }

  function installCopy(rev: number) {
    copy.copied = rev
    publish('suite_collab_ctl', { kind: 'copied', rev, q_epoch: epoch.now })
  }

  function hold(why?: string) {
    judge.held = why
    publish('suite_collab_ctl', { kind: why ? 'held' : 'released' })
  }

  return {
    rows,
    sessions,
    stages,
    pieces,
    copy,
    endpoints,
    access,
    pace,
    calls,
    pulls,
    finals,
    schemas,
    epoch,
    schema,
    judge,
    counted,
    compact,
    quarantine,
    hold,
    fence,
    landRestore,
    threadsChanged,
    installCopy,
    realtime,
    socket,
    roomKeys,
  }
}

function refsOf(struct: yjs.Item | yjs.GC | yjs.Skip) {
  if (!(struct instanceof yjs.Item)) {
    return []
  }

  const refs = [struct.origin, struct.rightOrigin]
  if (struct.parent instanceof yjs.ID) {
    refs.push(struct.parent)
  }

  return refs
}

function unclosedRow(bytes: Uint8Array, cid: number, committed: ReadonlyMap<number, number>) {
  const { structs, ds } = yjs.decodeUpdate(bytes)
  const known = new Map(committed)
  const next = known.get(cid) ?? 0
  if (structs.length && structs[0].id.clock !== next) {
    return { collab: 'clock_gap', clock: next }
  }

  for (const struct of structs) {
    const missing = refsOf(struct).find((ref) => ref && ref.clock >= (known.get(ref.client) ?? 0))
    if (missing) {
      return { collab: 'missing_dep', client: missing.client, clock: missing.clock }
    }

    known.set(cid, struct.id.clock + struct.length)
  }

  for (const [client, ranges] of ds.clients) {
    const knownClock = known.get(client) ?? 0
    const past = ranges.find(({ clock, len }) => clock + len > knownClock)
    if (past) {
      return { collab: 'missing_dep', client, clock: Math.max(past.clock, knownClock) }
    }
  }

  return null
}

const RESTORING = { collab: 'paused', reason: 'restoring', retry_ms: 1000 }
const FENCE_MS = 120_000

export function base64(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
}

export type FakeServer = ReturnType<typeof fakeServer>
export type FakeSocket = ReturnType<typeof fakeSocket>

export function fakeSocket(realtime: { answers: boolean }) {
  type Handler = (message: unknown) => void
  const handlers = new Map<string, Set<Handler>>()
  const socket = {
    connected: true,
    joined: new Set<string>(),
    connects: 0,
    on(event: string, handler: Handler) {
      if (!handlers.has(event)) {
        handlers.set(event, new Set())
      }

      handlers.get(event)!.add(handler)
    },
    off(event: string, handler?: Handler) {
      if (handler) {
        handlers.get(event)?.delete(handler)
      }
    },
    emit(event: string, payload: { rooms: string[] }, ack: (answer: unknown) => void) {
      if (event !== 'suite_collab_rooms' || !socket.connected || !realtime.answers) return

      socket.joined = new Set(payload.rooms)
      queueMicrotask(() =>
        ack({ rooms: payload.rooms, pid: 2 ** 31, roster: [], count: 0, carets: [] }),
      )
    },
    connect() {
      socket.connects++
    },
    hear(event: string, message?: unknown) {
      for (const handler of handlers.get(event) ?? []) {
        handler(message)
      }
    },
    drop() {
      socket.connected = false
      socket.joined.clear()
      socket.hear('disconnect')
    },
    back() {
      socket.connected = true
      socket.hear('connect')
    },
  }
  return socket
}

export const browser = { signedIn: 'a@x.com' }

export const rooms: Room[] = []
afterEach(async () => {
  await Promise.all(rooms.splice(0).map((room) => room.close()))
  vi.useRealTimers()
  browser.signedIn = 'a@x.com'
})

export function adapterAt(schema: number) {
  return {
    app: 'test',
    schemaVersion: schema,
    toPeerPosition: (raw: unknown) => (raw && typeof raw === 'object' ? raw : null),
    toHtml: () => '',
  }
}

export async function join(endpoints: CollabEndpoints, extra: Partial<OpenOptions> = {}) {
  const opened = await openRoom({
    endpoints,
    expectedUser: 'a@x.com',
    adapter: adapterAt(1),
    signedIn: () => browser.signedIn,
    pollMs: 60_000,
    ...extra,
  })
  if (opened.state !== 'live') {
    throw new Error(opened.state)
  }

  const room = opened.room
  if (!(room instanceof Room)) throw new Error('Expected the package room implementation')
  rooms.push(room)
  return room
}

export function text(room: CollabRoom) {
  return room.doc.getText('t').toString()
}

export async function joinMidPace(server: FakeServer, endpoints: CollabEndpoints) {
  server.pace.ms = 60_000
  const room = await join(endpoints)
  room.doc.getMap('m').set('opened', true)
  await room.flush()
  return room
}

export const BIG = 'x'.repeat(600_000)

export function breaksOn(room: CollabRoom, word: string) {
  room.doc.getText('t').observe((_, transaction) => {
    if (transaction.origin === REMOTE && text(room).includes(word)) {
      throw new Error('cannot place')
    }
  })
}

export async function judgedOnce(server: ReturnType<typeof fakeServer>, verdict: string) {
  const room = await join(server.endpoints())
  breaksOn(room, 'boom')
  const writer = await join(server.endpoints())
  writer.doc.getText('t').insert(0, 'boom')
  await writer.flush()
  await room.pull()
  server.judge.judged++
  server.judge.verdict = verdict
  await room.pull()
  return room
}

export const stores: DeviceStore[] = []
afterEach(() => {
  for (const store of stores.splice(0)) {
    store.close()
  }
})
let devices = 0
export async function device() {
  const store = (await openDeviceStore(`room-test-${devices++}`))!
  stores.push(store)
  return { store, doc: 'D' }
}

export function fakeTime() {
  return vi.useFakeTimers({
    now: START_OF_A_KEY_EPOCH,
    toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'],
  })
}

declare const setImmediate: (callback: () => void) => void
export async function idle() {
  for (let turn = 0; turn < 20; turn++) {
    await new Promise<void>((resolve) => setImmediate(resolve))
  }
}

export function fakeLocks() {
  const held = new Set<string>()
  async function request(
    name: string,
    _options: LockOptions,
    callback: (lock: Lock | null) => unknown,
  ) {
    if (held.has(name)) {
      return callback(null)
    }

    held.add(name)
    try {
      return await callback({ name, mode: 'exclusive' })
    } finally {
      held.delete(name)
    }
  }

  vi.stubGlobal('navigator', { ...navigator, locks: { request } })
}

export function heldPushes(server: FakeServer) {
  const gate = Promise.withResolvers<void>()
  const endpoints = { ...server.endpoints() }
  const push = endpoints.push
  endpoints.push = async (body, request) => {
    await gate.promise
    return push(body, request)
  }

  return { endpoints, release: gate.resolve }
}

export function offlinePushes(server: FakeServer) {
  const endpoints = { ...server.endpoints() }
  endpoints.push = async () => {
    throw new TypeError('Failed to fetch')
  }

  return endpoints
}
