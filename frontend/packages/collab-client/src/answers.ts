import type { Answer, OpenOptions, VersionRestored } from './types'

export const HTTP_OK = 200
export const HTTP_ACCEPTED = 202
export const HTTP_BAD_REQUEST = 400
export const HTTP_UNAUTHORIZED = 401
export const HTTP_FORBIDDEN = 403
export const HTTP_NOT_FOUND = 404
export const HTTP_CONFLICT = 409
export const HTTP_TOO_LARGE = 413
export const HTTP_LOCKED = 423

export interface ReplyBody {
  collab?: string
  exc_type?: string
  client_id?: number
  claim?: string
  dup?: boolean
  acked?: number
  rev?: number
  head?: number
  reason?: string
  retry_ms?: number
  pace_ms?: number
  copy?: boolean
  copied?: number
  judged?: number
  verdict?: string
  token?: string
  retry_s?: number
}

export type Reply = ReplyBody & { status: number }

export function readReply(answer: Answer): Reply {
  try {
    const text = new TextDecoder().decode(answer.bytes)
    const body = JSON.parse(text)
    if (!body || typeof body !== 'object') {
      return { status: answer.status }
    }

    return { ...body, status: answer.status }
  } catch {
    return { status: answer.status }
  }
}

export function isStaleSession(reply: Reply) {
  return reply.status === HTTP_BAD_REQUEST && reply.exc_type === 'CSRFTokenError'
}

export class CollabOpenError extends Error {
  constructor(
    readonly status: number,
    readonly reason: string | null,
  ) {
    const cause = reason ?? status
    super(`Could not open the collaborative document (${cause})`)
    this.name = 'CollabOpenError'
  }
}

export function signInChange(options: OpenOptions): 'signed_out' | 'other_user' | null {
  const signedIn = options.signedIn()
  if (signedIn === 'Guest') {
    return 'signed_out'
  }

  if (signedIn !== options.expectedUser) {
    return 'other_user'
  }

  return null
}

export function toOpenError(answer: Answer, options: OpenOptions) {
  const reply = readReply(answer)
  if (isStaleSession(reply)) {
    return new CollabOpenError(reply.status, 'stale_session')
  }

  const reason = reply.collab ?? null
  if (reply.status !== HTTP_FORBIDDEN && reply.status !== HTTP_NOT_FOUND) {
    return new CollabOpenError(reply.status, reason)
  }

  const change = signInChange(options)
  if (change === 'signed_out') {
    return new CollabOpenError(HTTP_UNAUTHORIZED, 'signed_out')
  }

  if (change === 'other_user') {
    return new CollabOpenError(reply.status, 'user_changed')
  }

  return new CollabOpenError(reply.status, reason)
}

export function readRestored(heard: Record<string, unknown>): VersionRestored {
  const by = typeof heard.by === 'string' ? heard.by : null
  const wire = heard.version
  if (!wire || typeof wire !== 'object') return { by, version: null }
  const seq = 'seq' in wire ? wire.seq : undefined
  const label = 'label' in wire ? wire.label : undefined
  const takenAt = 'taken_at' in wire ? wire.taken_at : undefined
  const isLabel = label === null || typeof label === 'string'
  if (typeof seq !== 'number' || typeof takenAt !== 'string' || !isLabel) {
    return { by, version: null }
  }

  return { by, version: { seq, label, takenAt } }
}
