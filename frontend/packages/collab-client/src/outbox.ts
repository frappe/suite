import { digest } from 'lib0/hash/sha256'
import * as yjs from 'yjs'

import { hex } from './bytes'
import type { StoredEntry } from './store'

const MAX_ENTRIES = 48
export const MAX_HEADER_BYTES = 4 * 1024
export const MAX_PUSH_BYTES = 256 * 1024
export const KEEPALIVE_QUOTA = 63 * 1024
export const MAX_KEEPALIVE_BYTES = KEEPALIVE_QUOTA - MAX_HEADER_BYTES

export interface Entry {
  seq: number
  bytes: Uint8Array
  sha: string
  seenRev: number
  restore?: string
}

export class Outbox {
  pending: Entry[]
  nextSeq: number
  acked: number
  awaitsClaim = false

  constructor(
    readonly sid: string,
    readonly cid: number,
    public release: () => void,
    readonly adopted = false,
    stored: StoredEntry[] = [],
  ) {
    this.pending = stored.map(({ seq, bytes, sha, seenRev }) => ({ seq, bytes, sha, seenRev }))
    this.nextSeq = 1
    this.acked = 0
    if (stored.length) {
      this.nextSeq = stored[stored.length - 1].seq + 1
      this.acked = stored[0].seq - 1
    }
  }

  createEntry(bytes: Uint8Array, seenRev: number, restore?: string): Entry {
    const sha = hex(digest(bytes))
    const entry: Entry = { seq: this.nextSeq++, bytes, sha, seenRev }
    if (restore) {
      entry.restore = restore
    }

    return entry
  }

  add(bytes: Uint8Array, seenRev: number, restore?: string): Entry {
    const entry = this.createEntry(bytes, seenRev, restore)
    this.pending.push(entry)
    return entry
  }

  acknowledge(through: number): Uint8Array | null {
    this.acked = Math.max(this.acked, through)
    const committed = this.pending.filter((entry) => entry.seq <= this.acked)
    if (!committed.length) {
      return null
    }

    this.pending = this.pending.filter((entry) => entry.seq > this.acked)
    return yjs.mergeUpdates(committed.map((entry) => entry.bytes))
  }

  holds(id: yjs.ID) {
    return this.pending.some((entry) => {
      const { from, to } = yjs.parseUpdateMeta(entry.bytes)
      const first = from.get(id.client) ?? Infinity
      const end = to.get(id.client) ?? 0
      return first <= id.clock && id.clock < end
    })
  }

  isStaleAfter(restoreRev: number) {
    return this.pending.some((entry) => !entry.restore && entry.seenRev < restoreRev)
  }

  dropRestore() {
    this.pending = this.pending.filter((entry) => !entry.restore)
  }

  get hasGap() {
    return this.pending.length > 0 && this.pending[0].seq !== this.acked + 1
  }

  nextBatch(maxBytes: number, afterSeq = 0): Entry[] {
    const batch: Entry[] = []
    let size = 0
    const unsent = this.pending.filter((entry) => entry.seq > afterSeq)
    for (const entry of unsent) {
      const tooMany = batch.length >= MAX_ENTRIES
      const tooBig = size + entry.bytes.byteLength > maxBytes
      const otherKind = batch.length > 0 && entry.restore !== batch[0].restore
      if (batch.length && (tooMany || tooBig || otherKind)) {
        break
      }

      batch.push(entry)
      size += entry.bytes.byteLength
    }

    return batch
  }

  toStoredEntries(doc: string, entries: Entry[] = this.pending): StoredEntry[] {
    const withSession = (entry: Entry): StoredEntry => ({
      doc,
      sid: this.sid,
      ...entry,
    })
    return entries.flatMap((entry) => (!entry.restore ? [withSession(entry)] : []))
  }
}
