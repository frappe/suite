import * as yjs from 'yjs'

import { classifyRefusal, type AccessRoom } from './access'
import {
  HTTP_CONFLICT,
  HTTP_LOCKED,
  HTTP_OK,
  HTTP_TOO_LARGE,
  readReply,
  type Reply,
} from './answers'
import { backoffMs } from './backoff'
import type { Copier } from './copier'
import { encodePush, type Limits, type PushHeader } from './frames'
import type { Live } from './live'
import {
  KEEPALIVE_QUOTA,
  MAX_HEADER_BYTES,
  MAX_KEEPALIVE_BYTES,
  MAX_PUSH_BYTES,
  type Entry,
  type Outbox,
} from './outbox'
import { PIECE_BYTES, putPieces, stageFor, type Staging } from './pieces'
import { isRecoverable, type Held, type SaveState } from './types'
import type { SuspectReport } from './verdict'

export interface SenderRoom extends AccessRoom {
  readonly lineage: string
  readonly limits: Limits | null
  readonly bound: boolean
  readonly closed: boolean
  readonly held: Held | null
  readonly appliedThrough: number
  readonly saveState: SaveState
  readonly ownOutbox: Outbox
  readonly outboxes: readonly Outbox[]
  readonly realtime: Pick<Live, 'live' | 'pushed' | 'pullHoleLater'> | null
  readonly suspect: Pick<SuspectReport, 'isJudging'>
  readonly copier: Pick<Copier, 'committed' | 'serverCopied'>
  pull(): Promise<void>
  acknowledge(box: Outbox, through: number): void
  setPaused(reason: string | null): void
  setHeld(held: Held | null): void
  markNeedsRebuild(): void
  stopForGood(reason: string): Promise<void>
  restoreLanded(rev: number, bytes: Uint8Array): void
  restoreLost(): Promise<void>
  onServerHeard(): void
  onUnreachable(): void
}

const DEFAULT_PACE_MS = 500
const MAX_PACE_MS = 10_000
export const BUSY_RETRY_MS = 1000
const KEEPALIVE_PAIR_SIZE = 2

interface PushRange {
  box: Outbox
  to: number
}
interface KeepalivePush {
  header: { from: number; to: number }
  body: Uint8Array<ArrayBuffer>
}
interface PreparedPush {
  box: Outbox
  header: PushHeader
  body: Uint8Array<ArrayBuffer>
  pieces?: { stage: string; update: Uint8Array }
}

function paceWithinRange(paceMs: unknown) {
  if (typeof paceMs !== 'number' || !Number.isFinite(paceMs)) {
    return DEFAULT_PACE_MS
  }

  return Math.min(Math.max(paceMs, 0), MAX_PACE_MS)
}

function restoreIn(box: Outbox, header: PushHeader) {
  const landed = box.pending.filter((entry) => entry.restore && entry.seq <= header.to)
  if (!header.restore || !landed.length) {
    return null
  }

  return yjs.mergeUpdates(landed.map((entry) => entry.bytes))
}

export class Sender {
  inFlight: Promise<void> | null = null
  retrying: Promise<void> | null = null
  private inFlightRange: PushRange | null = null
  private sendTimer: ReturnType<typeof setTimeout> | null = null
  private paceMs = DEFAULT_PACE_MS
  private lastPushStartedAt = 0
  private retryTimer: ReturnType<typeof setTimeout> | null = null
  private endRetry: (() => void) | null = null
  private staging: Staging | null = null

  constructor(private readonly room: SenderRoom) {}

  sendNow = () => {
    this.cancelQueuedSend()
    if (this.inFlight) {
      this.sendKeepalivePair()
      return
    }

    this.endRetry?.()
    void this.send({ keepalive: true })
  }

  scheduleSend() {
    if (this.sendTimer) return

    const paceEndsAt = this.lastPushStartedAt + this.paceMs
    const wait = Math.max(0, paceEndsAt - Date.now())
    const sendQueued = () => {
      this.sendTimer = null
      void this.send()
    }

    this.sendTimer = setTimeout(sendQueued, wait)
  }

  setPace(paceMs: unknown) {
    this.paceMs = paceWithinRange(paceMs)
    if (this.sendTimer) {
      this.cancelQueuedSend()
      this.scheduleSend()
    }
  }

  retryNow() {
    if (!this.retrying) return

    this.endRetry?.()
    void this.send()
  }

  clearTimers() {
    this.cancelQueuedSend()
    this.endRetry?.()
  }

  send(request: { keepalive?: boolean } = {}): Promise<void> {
    if (this.inFlight || this.retrying) {
      return this.inFlight ?? this.retrying!
    }

    const prepared = this.preparePush(request.keepalive)
    if (!prepared) {
      return Promise.resolve()
    }

    this.cancelQueuedSend()
    this.lastPushStartedAt = Date.now()

    const { box, header } = prepared
    this.inFlightRange = { box, to: header.to }
    this.inFlight = Promise.resolve()
      .then(() => this.push(prepared, request))
      .then(
        (reply) => this.settlePush(reply, box, header),
        () => this.onPushFailed(),
      )
      .finally(() => this.endPush())
    this.room.notifyListeners()
    return this.inFlight
  }

  private async push({ header, body, pieces }: PreparedPush, request: { keepalive?: boolean }) {
    const { endpoints } = this.room.options
    const compress = !!this.room.limits?.accepts_gzip
    if (!pieces) {
      return readReply(await endpoints.push(body, { ...request, compress }))
    }

    const { lineage, expected_user, sid, from, to } = header
    const place = { lineage, expected_user, sid, from, to }
    const refused = await putPieces(endpoints, pieces.stage, place, pieces.update, compress)
    if (refused) {
      return refused
    }

    return readReply(await endpoints.push(body, { compress }))
  }

  private onPushFailed() {
    this.room.onUnreachable()
    this.retryAfter(backoffMs())
  }

  private endPush() {
    this.inFlight = null
    this.inFlightRange = null
    this.room.notifyListeners()
  }

  private sendKeepalivePair() {
    const pending = this.inFlightRange?.box.pending ?? []
    const lastUnsent = pending[pending.length - 1]?.seq
    const overlapAlone = this.keepalivePush(null, KEEPALIVE_QUOTA)
    if (overlapAlone && overlapAlone.header.to === lastUnsent) {
      this.sendKeepalive(overlapAlone.body)
      return
    }

    const tail = this.keepalivePush(this.inFlightRange, KEEPALIVE_QUOTA / KEEPALIVE_PAIR_SIZE)
    const overlap = this.keepalivePush(null, KEEPALIVE_QUOTA - (tail?.body.byteLength ?? 0))
    if (tail && overlap) {
      this.sendKeepalive(tail.body)
      this.sendKeepalive(overlap.body)
      return
    }

    const alone = overlapAlone ?? this.keepalivePush(this.inFlightRange, KEEPALIVE_QUOTA)
    if (alone) {
      this.sendKeepalive(alone.body)
    }
  }

  private sendKeepalive(body: Uint8Array<ArrayBuffer>) {
    void this.room.options.endpoints.push(body, { keepalive: true }).catch(() => {})
  }

  private keepalivePush(
    after: PushRange | null,
    quota: number,
    maxBytes = quota - MAX_HEADER_BYTES,
  ): KeepalivePush | null {
    const prepared = this.preparePush(true, after, maxBytes)
    if (!prepared || prepared.pieces) {
      return null
    }

    const overshoot = prepared.body.byteLength - quota
    if (overshoot <= 0) {
      return prepared
    }

    if (prepared.header.from === prepared.header.to) {
      return null
    }

    return this.keepalivePush(after, quota, maxBytes - overshoot)
  }

  private cancelQueuedSend() {
    if (this.sendTimer) {
      clearTimeout(this.sendTimer)
    }

    this.sendTimer = null
  }

  private preparePush(
    keepalive?: boolean,
    after: PushRange | null = null,
    maxBytes = keepalive ? MAX_KEEPALIVE_BYTES : MAX_PUSH_BYTES,
  ): PreparedPush | null {
    const batch = this.nextBatch(after, maxBytes)
    if (!batch) {
      return null
    }

    const header = this.pushHeader(batch.box, batch.entries, !!keepalive)
    const update = yjs.mergeUpdates(batch.entries.map((entry) => entry.bytes))
    if (update.byteLength <= PIECE_BYTES) {
      return { box: batch.box, header, body: encodePush(header, update) }
    }

    return this.stagedPush(batch.box, header, update)
  }

  private nextBatch(after: PushRange | null, maxBytes: number) {
    const room = this.room
    const box = after?.box ?? room.outboxes.find((other) => other.pending.length) ?? room.ownOutbox
    const cannotSend =
      room.closed || !room.bound || room.suspect.isJudging || room.saveState === 'failed'
    if (!box.pending.length || cannotSend || box.awaitsClaim) {
      return null
    }

    const entries = box.nextBatch(maxBytes, after?.to)
    if (!entries.length) {
      return null
    }

    return { box, entries }
  }

  private pushHeader(box: Outbox, entries: Entry[], isFinal: boolean): PushHeader {
    const room = this.room
    const header: PushHeader = {
      proto: 1,
      lineage: room.lineage,
      expected_user: room.options.expectedUser,
      schema: room.options.adapter.schemaVersion,
      sid: box.sid,
      from: entries[0].seq,
      to: entries[entries.length - 1].seq,
      cid: box.cid,
      seen_rev: Math.min(...entries.map((entry) => entry.seenRev)),
      shas: entries.map((entry) => entry.sha),
      final: isFinal,
    }
    if (entries[0].restore) {
      header.restore = entries[0].restore
    }

    return header
  }

  private stagedPush(box: Outbox, header: PushHeader, update: Uint8Array): PreparedPush {
    this.staging = stageFor(this.staging, header)
    const staged: PushHeader = { ...header, final: false, stage_id: this.staging.id }
    const pieces = { stage: this.staging.id, update }
    return { box, header: staged, body: encodePush(staged, new Uint8Array()), pieces }
  }

  private async settlePush(reply: Reply, box: Outbox, header: PushHeader) {
    if (reply.pace_ms !== undefined) {
      this.setPace(reply.pace_ms)
    }

    if (reply.status !== HTTP_LOCKED) {
      this.room.setPaused(null)
    }

    if (reply.status === HTTP_OK) {
      return this.onCommitted(reply, box, header)
    }

    const isSeqConflict = reply.status === HTTP_CONFLICT && reply.collab === 'seq'
    if (isSeqConflict && typeof reply.acked === 'number') {
      return this.onSeqConflict(box, reply.acked)
    }

    const stageFailed = reply.collab === 'stage_conflict' || reply.collab === 'stage_incomplete'
    if (reply.status === HTTP_CONFLICT && stageFailed) {
      return this.restage(reply.collab === 'stage_conflict')
    }

    if (reply.status === HTTP_LOCKED) {
      return this.onBusy(reply)
    }

    return this.onRefused(reply)
  }

  private onSeqConflict(box: Outbox, acked: number) {
    if (acked < box.acked) {
      return this.room.stopForGood('seq')
    }

    this.room.acknowledge(box, acked)
    if (box.hasGap) {
      return this.room.stopForGood('seq')
    }

    return this.retryAfter(0)
  }

  private restage(isRefused: boolean) {
    if (isRefused) {
      this.staging = null
    }

    return this.retryAfter(backoffMs())
  }

  private async onBusy(reply: Reply) {
    const room = this.room
    if (reply.collab === 'doc_full') {
      await room.stopForGood('document_full')
      return room.markNeedsRebuild()
    }

    if (reply.reason === 'suspect') {
      room.setHeld(room.held ?? 'change')
    }

    room.setPaused(reply.reason ?? reply.collab ?? 'busy')
    return this.retryAfter(reply.retry_ms ?? BUSY_RETRY_MS)
  }

  private async onRefused(reply: Reply) {
    const room = this.room
    const blocked = classifyRefusal(room, reply, 'lost_edit')
    if (blocked && isRecoverable(blocked)) {
      return this.retryAfter(backoffMs())
    }

    if (blocked) {
      return
    }

    if (!reply.collab) {
      if (reply.status === HTTP_TOO_LARGE) {
        room.setPaused('upload_refused')
      }

      return this.retryAfter(backoffMs())
    }

    if (reply.collab === 'restore_lost') {
      return room.restoreLost()
    }

    await room.stopForGood(reply.collab)
    if (reply.collab === 'client_closed' || reply.collab === 'restored') {
      room.markNeedsRebuild()
    }
  }

  private onCommitted(reply: Reply, box: Outbox, header: PushHeader) {
    const room = this.room
    room.onServerHeard()
    this.acknowledge(reply, box, header)
    if (!reply.dup && typeof reply.rev === 'number') {
      room.realtime?.pushed(reply.rev)
    }

    const head = reply.head ?? 0
    let committedRev = head
    if (!reply.dup && typeof reply.rev === 'number') {
      committedRev = reply.rev
    }

    room.copier.serverCopied(reply.copied)
    room.copier.committed(committedRev, reply.copy)
    const rowsAhead = head > room.appliedThrough
    if (rowsAhead && room.realtime?.live) {
      room.realtime.pullHoleLater(() => room.appliedThrough < head)
    } else if (rowsAhead) {
      void room.pull()
    }

    if (room.unsent) {
      this.scheduleSend()
    }
  }

  private acknowledge(reply: Reply, box: Outbox, header: PushHeader) {
    const restore = restoreIn(box, header)
    let ackedThrough = header.to
    if (reply.dup) {
      ackedThrough = reply.acked ?? header.to
    }

    this.room.acknowledge(box, ackedThrough)
    if (restore && typeof reply.rev === 'number') {
      this.room.restoreLanded(reply.rev, restore)
    }
  }

  private retryAfter(delayMs: number) {
    if (this.room.closed) return

    this.endRetry?.()
    const waitForRetry = (resolve: () => void) => {
      this.endRetry = () => {
        if (this.retryTimer) {
          clearTimeout(this.retryTimer)
        }

        this.retryTimer = null
        this.retrying = null
        this.endRetry = null
        resolve()
      }

      this.retryTimer = setTimeout(() => this.retryNow(), delayMs)
    }

    this.retrying = new Promise<void>(waitForRetry)
  }
}
