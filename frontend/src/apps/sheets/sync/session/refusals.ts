import type { SyncRefusal } from './opening'
import type { Unsent } from './replica'
import type { NoticeKind, Trouble } from './types'

export const REOPENS = new Set(['lineage', 'session', 'epoch'])

const REFUSED = new Map<string, NoticeKind>(
  Object.entries({
    size: 'too-large',
    malformed: 'refused',
    v: 'refused',
    frame: 'refused',
    id: 'refused',
    old: 'too-old',
    was: 'renamed',
    'last-tab': 'last-tab',
    'last-line': 'last-line',
    copy: 'no-version',
    grid: 'grid-full',
  } as const),
)

export function refusalKind(reason: string, { form }: Unsent): NoticeKind | null {
  if (reason !== 'name') return REFUSED.get(reason) ?? null
  const choosesName = form.some(
    (step) => step.op === 'restore' || (step.op === 'tab' && 'mayRename' in step && step.mayRename),
  )
  return choosesName ? null : 'name-taken'
}

export function troubleOf({ status, reason }: SyncRefusal, lost: Trouble): Trouble | null {
  if (reason === 'signed_out') return 'signed-out'
  if (reason === 'locked') return 'locked'
  if (reason === 'user_changed') return 'other-user'
  if (reason === 'stale_session') return 'stale-session'
  if (status === 409 && (reason === 'old' || reason === 'moved')) return 'moved'
  return status === 403 || status === 404 ? lost : null
}
