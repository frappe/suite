import type * as yjs from 'yjs'

import { randomHex } from './bytes'
import type { Limits } from './frames'
import type { Outbox } from './outbox'
import { putPieces } from './pieces'
import type { Blocked, OpenOptions, SaveState } from './types'

const RENDER_GAP_MS = 60_000
const STAGE_ID_BYTES = 16

export interface CopierRoom {
  readonly doc: yjs.Doc
  readonly options: OpenOptions
  readonly lineage: string
  readonly epoch: number
  readonly bound: boolean
  readonly closed: boolean
  readonly canWrite: boolean
  readonly needsRebuild: boolean
  readonly blocked: Blocked | null
  readonly limits: Limits | null
  readonly appliedThrough: number
  readonly saveState: SaveState
  readonly ownOutbox: Pick<Outbox, 'sid'>
}

export class Copier {
  private asked = false
  private committedRev = 0
  private sending = false
  private lastSentAt = -Infinity
  private renderedRev = 0
  private copiedRev = 0

  constructor(private readonly room: CopierRoom) {}

  committed(rev: number, copy: boolean | undefined) {
    this.committedRev = Math.max(this.committedRev, rev)
    if (copy && Date.now() - this.lastSentAt >= RENDER_GAP_MS) {
      this.asked = true
    }
  }

  serverCopied(rev: unknown) {
    if (typeof rev === 'number' && Number.isSafeInteger(rev)) {
      this.copiedRev = Math.max(this.copiedRev, rev)
    }
  }

  pageHidden() {
    if (this.room.saveState !== 'clean' || !this.isCovered) {
      this.asked = true
      this.sendWhenClean()
    }
  }

  sendWhenClean() {
    if (!this.asked || this.sending || !this.isClean) return

    this.asked = false
    if (this.isCovered) return

    this.sending = true
    this.lastSentAt = Date.now()
    void this.send()
      .catch(() => {})
      .finally(() => {
        this.sending = false
      })
  }

  private get isCovered() {
    return this.room.appliedThrough <= Math.max(this.renderedRev, this.copiedRev)
  }

  private get isClean() {
    const room = this.room
    const covered = room.appliedThrough >= Math.max(this.committedRev, 1)
    const settled = room.saveState === 'clean' && covered
    const canRender = room.bound && room.canWrite && !room.closed && !room.needsRebuild
    return settled && canRender && !room.blocked
  }

  private async send() {
    const room = this.room
    const html = new TextEncoder().encode(room.options.adapter.toHtml?.(room.doc) ?? '')
    if (!html.byteLength) return

    const { endpoints, expectedUser } = room.options
    const stageId = randomHex(STAGE_ID_BYTES)
    const rev = room.appliedThrough
    const place = {
      lineage: room.lineage,
      expected_user: expectedUser,
      sid: room.ownOutbox.sid,
      purpose: 'render' as const,
      rev,
      q_epoch: room.epoch,
    }
    const refused = await putPieces(endpoints, stageId, place, html, !!room.limits?.accepts_gzip)
    if (!refused) {
      await endpoints.render(stageId)
      this.renderedRev = rev
    }
  }
}
