// An action on a long conversation runs on the server as a job (suite/mail/conversation_actions.py).
// A Run is the browser's view of one: how far it is, and how to stop it. A toast raised in the same
// task as the action claims its runs, to show their progress; the rows the action takes off a list
// stay off it until the job ends, whatever the list reads meanwhile.
import { reactive } from 'vue'

import type { Thread } from '@/apps/mail/types'

export type Run = {
  phase: 'sending' | 'running' | 'undoing'
  done: number
  total: number
  stop: () => void
}

const offered = new Set<Run>()
let waiting: ((run: Run) => void) | undefined

// A run no toast claimed in its own task goes to the toast raised last, while that task lasts: an
// Undo starts its job a few promise steps after its toast is up.
export const offerRun = (run: Run) => {
  offered.add(run)
  queueMicrotask(() => {
    if (offered.delete(run)) waiting?.(run)
  })
}

export const awaitRuns = (take: (run: Run) => void) => {
  waiting = take
  setTimeout(() => {
    if (waiting === take) waiting = undefined
  })
}

export const startRun = (phase: Run['phase'] = 'sending', total = 0): Run => {
  const run: Run = reactive({ phase, done: 0, total, stop: () => {} })
  offerRun(run)
  return run
}

export const claimRuns = (): Run[] => {
  const runs = [...offered]
  offered.clear()
  return runs
}

type Leaving = { account: string; view: string; threads: Set<string> }

const leaving = reactive(new Set<Leaving>())

const rereads = new Set<() => Promise<unknown>>()

// A list registers how to read itself again, which it does when a job ends: its rows stay off
// the list until then, so a stale read can't show them for a moment.
export const onRunSettled = (reread: () => Promise<unknown>) => {
  rereads.add(reread)
  return () => void rereads.delete(reread)
}

export const rereadLists = () => Promise.allSettled([...rereads].map((reread) => reread()))

export const keepOffList = (account: string, view: string, threadIds: string[]) => {
  const entry: Leaving = { account, view, threads: new Set(threadIds) }
  leaving.add(entry)
  return () => void rereadLists().finally(() => leaving.delete(entry))
}

export const isLeavingList = (account: string, view: string, threadId: string) => {
  for (const entry of leaving)
    if (entry.account === account && entry.view === view && entry.threads.has(threadId)) return true
  return false
}

type Acting = NonNullable<Thread['acting']>

const lockedHere = reactive(new Map<string, Acting>())
const lockKey = (account: string, threadId: string) => `${account}|${threadId}`

// The conversations a job this tab started is changing, locked at once: reading the lists again
// for it would show the change half made, over the change the list already shows.
export const lockHere = (account: string, threadIds: string[], acting: Acting) => {
  const lock: Acting = reactive({ ...acting })
  const keys = threadIds.map((threadId) => lockKey(account, threadId))
  for (const key of keys) lockedHere.set(key, lock)
  const release = () => {
    for (const key of keys) if (lockedHere.get(key)?.token === lock.token) lockedHere.delete(key)
  }
  return { lock, release }
}

export const lockedHereFor = (account: string | undefined, threadId: string | undefined) =>
  account && threadId ? lockedHere.get(lockKey(account, threadId)) : undefined

// Whether a long action, here or elsewhere, has locked a row's conversation.
export const isLocked = (row: { account?: string; thread_id: string; acting?: unknown }) =>
  !!(row.acting ?? lockedHereFor(row.account, row.thread_id))

// Whether a long action has locked every one of these conversations: the client then neither
// patches the lists ahead of the server nor reads them again before the job ends.
export const heldHere = (account: unknown, threadIds: unknown) =>
  typeof account === 'string' &&
  Array.isArray(threadIds) &&
  threadIds.length > 0 &&
  threadIds.every(
    (threadId) => typeof threadId === 'string' && lockedHere.has(lockKey(account, threadId)),
  )

// Whether a long action's Undo, `token`, is putting back conversations locked here.
export const undoingHere = (token: unknown) =>
  typeof token === 'string' && [...lockedHere.values()].some((lock) => lock.token === token)
