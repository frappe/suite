import type { Call, CallError, JoinGrant, Participant } from '@frappe/finch'

export type {
  Call,
  CallOptions,
  CallSnapshot,
  InboundStats,
  MediaHealth,
  MediaProcessor,
  Source,
} from '@frappe/finch'

export type LocalInput = 'mic' | 'camera'
export type MediaGrant = JoinGrant

export interface MediaSdk {
  Call: typeof Call
  CallError: typeof CallError
}

export async function loadSdk(): Promise<MediaSdk> {
  return await import('@frappe/finch')
}

export function givenName({ name, userId }: Participant): string | undefined {
  return name === userId ? undefined : name
}

export function errorCodeOf(cause: unknown): string {
  if (!cause || typeof cause !== 'object') return ''
  if ('detail' in cause && typeof cause.detail === 'string') return cause.detail
  return 'code' in cause && typeof cause.code === 'string' ? cause.code : ''
}
