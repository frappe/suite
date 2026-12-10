import type { Held } from './types'

const UINT32_BYTES = 4
const UINT64_BYTES = 8
const TEXT_DECODER = new TextDecoder()
const TEXT_ENCODER = new TextEncoder()

export type OpenState = 'live' | 'disabled' | 'unconverted'

export interface Limits {
  fragment: number
  edit_max: number
  state_max: number
  state_bytes: number
  tail_bound: number
  accepts_gzip?: boolean
}

export interface RoomKeys {
  epoch: number
  keys: string[]
  epoch_seconds: number
  server_time: number
}

interface DocumentHeader {
  proto: number
  q_epoch?: number
  schema?: number
  limits?: Limits
  rooms?: RoomKeys
  restore_rev?: number
  restoring_ms?: number
  copied?: number
}

export interface LiveOpenHeader extends DocumentHeader {
  state: 'live'
  lineage: string
  can_write?: boolean
  client_id?: number
  pace_ms?: number
  base?: number
}

interface UnavailableOpenHeader extends DocumentHeader {
  state: Exclude<OpenState, 'live'>
}

export type OpenHeader = LiveOpenHeader | UnavailableOpenHeader

export interface PullHeader extends DocumentHeader {
  restored?: Record<string, unknown>
  state: 'live' | 'rebuild'
  judged?: number
  verdict?: string
  held?: unknown
}

export function parseHeld(held: unknown): Held | null {
  if (!held) {
    return null
  }

  return held === 'bad_checkpoint' ? 'bad_checkpoint' : 'change'
}

export interface PushHeader {
  proto: number
  lineage: string
  expected_user: string
  schema: number
  sid: string
  from: number
  to: number
  cid: number
  seen_rev: number
  shas: string[]
  final: boolean
  stage_id?: string
  restore?: string
}

export type PiecePlace = Pick<PushHeader, 'lineage' | 'expected_user' | 'sid'> &
  (Pick<PushHeader, 'from' | 'to'> | { purpose: 'render'; rev: number; q_epoch: number })

export type PieceHeader = PiecePlace & {
  total_len: number
  sha_total: string
}

export interface Row {
  rev: number
  bytes: Uint8Array
}

class FrameReader {
  private readonly view: DataView
  private offset = 0

  constructor(private readonly bytes: Uint8Array) {
    this.view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  }

  private requireBytes(length: number) {
    if (this.offset + length > this.bytes.byteLength) {
      throw new RangeError('Truncated collab frame')
    }
  }

  readUint32() {
    this.requireBytes(UINT32_BYTES)
    this.offset += UINT32_BYTES
    return this.view.getUint32(this.offset - UINT32_BYTES)
  }

  readUint64() {
    this.requireBytes(UINT64_BYTES)
    const value = Number(this.view.getBigUint64(this.offset))
    this.offset += UINT64_BYTES
    return value
  }

  readBytes(length: number) {
    this.requireBytes(length)
    this.offset += length
    return this.bytes.slice(this.offset - length, this.offset)
  }
}

interface DecodedFrame<Header> {
  header: Header
  checkpoint: Uint8Array | null
  rows: Row[]
}

export function decodeFrame<Header>(bytes: Uint8Array): DecodedFrame<Header> {
  const reader = new FrameReader(bytes)
  const headerBytes = reader.readBytes(reader.readUint32())
  const headerText = TEXT_DECODER.decode(headerBytes)
  // SAFETY: Header is the caller's collab endpoint contract; the authenticated collab server owns its fields, while FrameReader checks byte framing bounds.
  const header = JSON.parse(headerText) as Header

  const checkpoint = reader.readBytes(reader.readUint32())

  const rows: Row[] = []
  for (let count = reader.readUint32(); count > 0; count--) {
    const rev = reader.readUint64()
    rows.push({
      rev,
      bytes: reader.readBytes(reader.readUint32()),
    })
  }

  return {
    header,
    checkpoint: checkpoint.byteLength ? checkpoint : null,
    rows,
  }
}

export function encodePush(
  header: PushHeader | PieceHeader,
  update: Uint8Array,
): Uint8Array<ArrayBuffer> {
  const headerBytes = TEXT_ENCODER.encode(JSON.stringify(header))
  const body = new Uint8Array(UINT32_BYTES + headerBytes.byteLength + update.byteLength)
  new DataView(body.buffer).setUint32(0, headerBytes.byteLength)
  body.set(headerBytes, UINT32_BYTES)
  body.set(update, UINT32_BYTES + headerBytes.byteLength)
  return body
}
