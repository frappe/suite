import { createStore, del, delMany, entries, keys, set, type UseStore } from 'idb-keyval'
import { ref } from 'vue'

import type { ComposeMailData } from '@/apps/mail/types'

export interface DraftCopy {
  key: string
  user: string
  account: string
  ids: string[]
  savedAt: number
  uploading: string[]
  mail: DraftCopyMail
  lastSavedAt?: string
}

export const DRAFT_COPY_FIELDS = [
  'from_email',
  'to',
  'cc',
  'bcc',
  'subject',
  'html_body',
  'quoted_content',
  'attachments',
  'in_reply_to',
  'in_reply_to_id',
  'forwarded_from_id',
] as const satisfies readonly (keyof ComposeMailData)[]

export type DraftCopyMail = Pick<ComposeMailData, (typeof DRAFT_COPY_FIELDS)[number]>

export const pickDraftCopyMail = (mail: DraftCopyMail): DraftCopyMail =>
  JSON.parse(
    JSON.stringify(Object.fromEntries(DRAFT_COPY_FIELDS.map((field) => [field, mail[field]]))),
  )

const PREFIX = 'suite.mail.draftCopy.v1'
export const draftCopiesVersion = ref(0)
if (typeof window !== 'undefined')
  window.addEventListener('storage', ({ key }) => {
    if (!key || key.startsWith(PREFIX)) draftCopiesVersion.value++
  })

export const DRAFT_COPY_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000

const storageKey = (user: string, account: string, key: string) =>
  `${PREFIX}:${encodeURIComponent(user)}:${encodeURIComponent(account)}:${key}`
const userPrefix = (user: string) => `${PREFIX}:${encodeURIComponent(user)}:`

const storedKeys = (prefix: string): string[] => {
  try {
    return Object.keys(localStorage).filter((key) => key.startsWith(prefix))
  } catch {
    return []
  }
}

const readStored = (key: string) => {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

const DISK_WAIT_MS = 1000
let disk: UseStore | undefined
const onDisk = async <T>(act: (store: UseStore) => Promise<T>): Promise<T | undefined> => {
  try {
    if (typeof indexedDB === 'undefined') return undefined
    return await act((disk ??= createStore('suite-mail-draft-copies', 'copies')))
  } catch {
    return undefined
  }
}
const withinWait = <T>(work: Promise<T>): Promise<T | undefined> =>
  Promise.race([
    work,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), DISK_WAIT_MS)),
  ])

const removeStored = (key: string) => {
  try {
    localStorage.removeItem(key)
  } catch {}
  return onDisk((store) => del(key, store))
}

const isDraftCopy = (value: unknown): value is DraftCopy =>
  typeof value === 'object' &&
  value !== null &&
  'key' in value &&
  !!value.key &&
  'mail' in value &&
  !!value.mail &&
  'ids' in value &&
  Array.isArray(value.ids) &&
  'savedAt' in value &&
  typeof value.savedAt === 'number'

const parse = (raw: string | null): DraftCopy | undefined => {
  if (!raw) return undefined
  try {
    const copy: unknown = JSON.parse(raw)
    return isDraftCopy(copy) ? copy : undefined
  } catch {
    return undefined
  }
}

const isExpired = (copy: DraftCopy, now: number) => now - copy.savedAt > DRAFT_COPY_MAX_AGE_MS

export const writeDraftCopy = (copy: DraftCopy): boolean => {
  const key = storageKey(copy.user, copy.account, copy.key)
  const raw = JSON.stringify(copy)
  try {
    localStorage.setItem(key, raw)
  } catch {
    return false
  }
  void onDisk((store) => set(key, raw, store))
  draftCopiesVersion.value++
  return true
}

export const removeDraftCopy = (user: string, account: string, key: string) => {
  void removeStored(storageKey(user, account, key))
  draftCopiesVersion.value++
}

export const listDraftCopies = (user: string, now = Date.now()): DraftCopy[] => {
  for (const key of storedKeys(`${PREFIX}:`)) {
    try {
      const copy = parse(localStorage.getItem(key))
      if (!copy || (copy.user !== user && isExpired(copy, now))) void removeStored(key)
    } catch {}
  }
  const copies: DraftCopy[] = []
  for (const key of storedKeys(userPrefix(user))) {
    try {
      const copy = parse(localStorage.getItem(key))
      if (copy) copies.push(copy)
    } catch {}
  }
  return copies.sort((a, b) => b.savedAt - a.savedAt)
}

export const draftCopiesOf = (account: string, ids: string[]): DraftCopy[] =>
  storedKeys(`${PREFIX}:`).flatMap((key) => {
    const copy = parse(readStored(key))
    return copy?.account === account && copy.ids.some((id) => ids.includes(id)) ? [copy] : []
  })

export const clearDraftCopies = async (user: string) => {
  const prefix = userPrefix(user)
  storedKeys(prefix).forEach((key) => void removeStored(key))
  await withinWait(
    onDisk(async (store) => {
      const kept = await keys<string>(store)
      await delMany(
        kept.filter((key) => key.startsWith(prefix)),
        store,
      )
    }),
  )
}

const lockName = (key: string) => `${PREFIX}:${key}`

const heldHere = new Map<string, number>()
const countHeld = (key: string, release: () => void) => {
  heldHere.set(key, (heldHere.get(key) ?? 0) + 1)
  let released = false
  return () => {
    if (released) return
    released = true
    const left = (heldHere.get(key) ?? 1) - 1
    if (left) heldHere.set(key, left)
    else heldHere.delete(key)
    release()
  }
}

export const holdDraftCopy = (key: string): (() => void) => {
  if (typeof navigator === 'undefined' || !navigator.locks) return () => {}
  let release = () => {}
  const held = new Promise<void>((resolve) => (release = resolve))
  navigator.locks.request(lockName(key), () => held).catch(() => {})
  return countHeld(key, release)
}

export const claimDraftCopy = (key: string): Promise<(() => void) | undefined> =>
  new Promise((resolve) => {
    if (typeof navigator === 'undefined' || !navigator.locks) return resolve(() => {})
    navigator.locks
      .request(lockName(key), { ifAvailable: true }, (lock) => {
        if (!lock) return resolve(undefined)
        return new Promise<void>((release) => resolve(countHeld(key, release)))
      })
      .catch(() => resolve(() => {}))
  })

export const heldDraftCopyKeys = async (): Promise<Set<string>> => {
  try {
    const { held = [] } = await navigator.locks.query()
    return new Set(
      held
        .map((lock) => lock.name ?? '')
        .filter((name) => name.startsWith(`${PREFIX}:`))
        .map((name) => name.slice(PREFIX.length + 1)),
    )
  } catch {
    return new Set()
  }
}

const putBackFromDisk = async () => {
  const held = await heldDraftCopyKeys()
  const kept = await withinWait(onDisk((store) => entries<string, string>(store)))
  for (const [key, raw] of kept ?? []) {
    const copy = parse(raw)
    if (!copy || held.has(copy.key)) continue
    const current = parse(readStored(key))
    if (current && current.savedAt > copy.savedAt) continue
    try {
      localStorage.setItem(key, raw)
    } catch {}
  }
  if (kept?.length) draftCopiesVersion.value++
}

let putBack: Promise<void> | undefined
export const restoreDraftCopies = () => (putBack ??= putBackFromDisk())

export const draftCopyKeysHeldElsewhere = async () =>
  new Set([...(await heldDraftCopyKeys())].filter((key) => !heldHere.has(key)))

let heldElsewhere = new Set<string>()
const noteHeldElsewhere = async () => (heldElsewhere = await draftCopyKeysHeldElsewhere())
export const isDraftCopyHeldElsewhere = (key: string) => heldElsewhere.has(key)
if (typeof window !== 'undefined') {
  void noteHeldElsewhere()
  window.addEventListener('storage', ({ key }) => {
    if (!key || key.startsWith(PREFIX)) void noteHeldElsewhere()
  })
  window.addEventListener('focus', () => void noteHeldElsewhere())
}
