import { decodeBase64 } from './bytes'

export interface JoinAnswer {
  pid: number
  arrival: number | null
  count: number
  roster: object[]
  carets: object[]
}

interface RowContent {
  bytes: Uint8Array
  schema: number
}

export interface HeardRow {
  rev: number
  content: RowContent | null
  compressed: RowContent | null
}

export interface HeardMember {
  room: string
  pid: number
  user: string
  arrival: number | null
}

export interface CaretBatch {
  room: string
  states: object[]
}

export interface HeardCaret {
  pid: number
  clock: number
  cursor: unknown
  typed: number
  following: number | null
  at: number | null
  idleFor: number | null
  hiddenFor: number | null
}

export interface Departure {
  room: string
  pid: number
}

function fieldsOf(heard: unknown): Record<string, unknown> {
  if (!heard || typeof heard !== 'object') {
    return {}
  }

  // SAFETY: heard is a non-null object; arbitrary fields remain unknown and each payload parser checks the fields it consumes.
  return heard as Record<string, unknown>
}

function objectsIn(raw: unknown): object[] {
  if (!Array.isArray(raw)) {
    return []
  }

  return raw.filter((element) => element && typeof element === 'object')
}

function arrivalOf(raw: unknown) {
  return typeof raw === 'number' ? raw : null
}

function decodedOrNull(base64: string) {
  try {
    return decodeBase64(base64)
  } catch {
    return null
  }
}

export function parseJoinAnswer(heard: unknown): JoinAnswer | null {
  const { pid, arrival, count, roster, carets } = fieldsOf(heard)
  if (typeof pid !== 'number') {
    return null
  }

  return {
    pid,
    arrival: arrivalOf(arrival),
    count: typeof count === 'number' ? count : 0,
    roster: objectsIn(roster),
    carets: objectsIn(carets),
  }
}

export function parseRow(heard: unknown, lineage: string): HeardRow | null {
  const { lineage: rowLineage, rev, schema, u, z } = fieldsOf(heard)
  if (rowLineage !== lineage || typeof rev !== 'number') {
    return null
  }

  let content: RowContent | null = null
  let compressed: RowContent | null = null
  if (typeof u === 'string' && typeof schema === 'number') {
    const bytes = decodedOrNull(u)
    content = bytes && { bytes, schema }
  } else if (typeof z === 'string' && typeof schema === 'number') {
    const bytes = decodedOrNull(z)
    compressed = bytes && { bytes, schema }
  }

  return {
    rev,
    content,
    compressed,
  }
}

export function lineageOf(heard: unknown) {
  return fieldsOf(heard).lineage
}

export function parseMember(heard: unknown): HeardMember | null {
  const { room, pid, user, arrival } = fieldsOf(heard)
  const isMember = typeof room === 'string' && typeof pid === 'number' && typeof user === 'string'
  if (!isMember) {
    return null
  }

  return { room, pid, user, arrival: arrivalOf(arrival) }
}

export function parseCaretBatch(heard: unknown): CaretBatch | null {
  const { room, states } = fieldsOf(heard)
  if (typeof room !== 'string') {
    return null
  }

  return {
    room,
    states: objectsIn(states),
  }
}

export function parseCaret(heard: unknown): HeardCaret | null {
  const { pid, n: clock, state } = fieldsOf(heard)
  if (typeof pid !== 'number' || typeof clock !== 'number') {
    return null
  }

  const { cursor, typed, following, at, idleFor, hiddenFor } = fieldsOf(state)
  return {
    pid,
    clock,
    cursor,
    typed: Number(typed) || 0,
    following: Number.isSafeInteger(following) ? Number(following) : null,
    at: typeof at === 'number' ? at : null,
    idleFor: durationOf(idleFor),
    hiddenFor: durationOf(hiddenFor),
  }
}

function durationOf(heard: unknown) {
  const isDuration = typeof heard === 'number' && Number.isFinite(heard) && heard >= 0
  if (!isDuration) {
    return null
  }

  return heard
}

export function parseDeparture(heard: unknown): Departure | null {
  const { room, pid } = fieldsOf(heard)
  if (typeof room !== 'string' || typeof pid !== 'number') {
    return null
  }

  return {
    room,
    pid,
  }
}
