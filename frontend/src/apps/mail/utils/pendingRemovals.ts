import { api, client } from '@/api'

export type PendingRemoval =
  | { kind: 'messages'; names: string[] }
  | { kind: 'draft'; account: string; id: string }
  | { kind: 'unsubscribe'; account: string; id: string }

const KEY = 'suite.mail.pendingRemovals'

const UNDO_WINDOW_MS = 15_000

type Stored = Record<string, { removal: PendingRemoval; due: number; tab?: string; page?: string }>

const PAGE = Math.random().toString(36).slice(2)

const TAB_KEY = 'suite.mail.tab'
const thisTab = (): string => {
  try {
    let id = sessionStorage.getItem(TAB_KEY)
    if (!id) sessionStorage.setItem(TAB_KEY, (id = Math.random().toString(36).slice(2)))
    return id
  } catch {
    return ''
  }
}

function isPendingRemoval(value: unknown): value is PendingRemoval {
  if (!value || typeof value !== 'object' || !('kind' in value)) return false
  if (value.kind === 'messages')
    return (
      'names' in value &&
      Array.isArray(value.names) &&
      value.names.every((name) => typeof name === 'string')
    )
  return (
    (value.kind === 'draft' || value.kind === 'unsubscribe') &&
    'account' in value &&
    typeof value.account === 'string' &&
    'id' in value &&
    typeof value.id === 'string'
  )
}

function isStoredRemoval(value: unknown): value is Stored[string] {
  return (
    !!value &&
    typeof value === 'object' &&
    'removal' in value &&
    isPendingRemoval(value.removal) &&
    'due' in value &&
    typeof value.due === 'number' &&
    (!('tab' in value) || value.tab === undefined || typeof value.tab === 'string') &&
    (!('page' in value) || value.page === undefined || typeof value.page === 'string')
  )
}

const read = (): Stored => {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(KEY) || '{}')
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {}
    return Object.fromEntries(
      Object.entries(raw).flatMap(([key, entry]): [string, Stored[string]][] => {
        if (isPendingRemoval(entry)) return [[key, { removal: entry, due: 0 }]]
        return isStoredRemoval(entry) ? [[key, entry]] : []
      }),
    )
  } catch {
    return {}
  }
}
const write = (stored: Stored) => {
  try {
    if (Object.keys(stored).length) localStorage.setItem(KEY, JSON.stringify(stored))
    else localStorage.removeItem(KEY)
  } catch {}
}

export const sendRemoval = (removal: PendingRemoval): Promise<unknown> => {
  if (removal.kind === 'unsubscribe')
    return client.mutation(api.mail.messages.unsubscribe, {
      account: removal.account,
      id: removal.id,
    })
  if (removal.kind === 'draft')
    return client.mutation(api.mail.messages.deleteDraft, {
      account: removal.account,
      id: removal.id,
    })
  if (!removal.names.length) return Promise.resolve()
  return client.mutation(api.mail.messages.delete, { names: removal.names })
}

export const rememberRemoval = (removal: PendingRemoval): string => {
  const key = `${Date.now()}-${Math.random().toString(36).slice(2)}`
  write({
    ...read(),
    [key]: { removal, due: Date.now() + UNDO_WINDOW_MS, tab: thisTab(), page: PAGE },
  })
  return key
}

export const forgetRemoval = (key: string) => {
  const { [key]: _forgotten, ...rest } = read()
  write(rest)
}

export const resumeRemovals = async (
  onSent?: () => void,
  drafts?: { hold: (id: string) => void; release: (id: string) => void },
): Promise<void> => {
  const now = Date.now()
  const tab = thisTab()
  const entries = Object.entries(read())
  const leftByReload = (entry: Stored[string]) => !!tab && entry.tab === tab && entry.page !== PAGE
  const due = entries.filter(([, entry]) => entry.due <= now || leftByReload(entry))
  const draftId = (removal: PendingRemoval) => (removal.kind === 'draft' ? removal.id : undefined)
  for (const [, entry] of due) {
    const id = draftId(entry.removal)
    if (id) drafts?.hold(id)
  }
  for (const [key, entry] of due) {
    await sendRemoval(entry.removal).catch(() => {
      const id = draftId(entry.removal)
      if (id) drafts?.release(id)
    })
    forgetRemoval(key)
  }
  if (due.length) onSent?.()
  const next = Math.min(...entries.filter(([, entry]) => entry.due > now).map(([, e]) => e.due))
  if (Number.isFinite(next)) setTimeout(() => void resumeRemovals(onSent, drafts), next - now + 50)
}
