import { computed, onScopeDispose, ref, watch } from 'vue'

import { api, client, type InputOf, type OutputOf } from '@/api'
import type { Thread } from '@/apps/mail/types'
import {
  afterUndoing,
  BACKGROUND_OVER,
  raiseOptimisticToast,
  raiseResumedToast,
} from '@/apps/mail/utils'
import {
  keepOffList,
  lockHere,
  offerRun,
  rereadLists,
  startRun,
  type Run,
} from '@/apps/mail/utils/runningActs'
import { translate as __ } from '@/platform/translation'

type ActInput = InputOf<typeof api.mail.conversations.act>
export type ConversationAction = ActInput['action']
export type Acted = OutputOf<typeof api.mail.conversations.act>

export const actingOn = (
  view: string,
  rows: Pick<Thread, 'thread_id' | 'match_copies'>[],
): Pick<ActInput, 'thread_ids' | 'ids'> => {
  const thread_ids = rows.map((row) => row.thread_id)
  if (view !== 'search') return { thread_ids }
  return { thread_ids, ids: rows.flatMap((row) => (row.match_copies ?? []).map((copy) => copy.id)) }
}

// The token a lock holds while its action is being sent, before the job has one.
const SENDING = 'sending:'

const POLL_MS = 1000
const POLL_RETRIES = 5

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

async function settled(token: string, run: Run, until: () => 'done' | 'undone') {
  let refused = 0
  for (;;) {
    await wait(POLL_MS)
    let progress
    try {
      progress = await client.query(api.mail.conversations.progress, { token })
      refused = 0
    } catch (error) {
      if (++refused > POLL_RETRIES) throw error
      continue
    }
    run.done = progress.done
    run.total = progress.total
    if (progress.state === 'undoing') run.phase = 'undoing'
    if (progress.state === 'failed')
      throw new Error(__('Could not complete the action. Your mail is as it was.'))
    if (progress.state === 'undone' || (progress.state === 'done' && until() === 'done'))
      return progress
  }
}

// A running action is remembered in the tab, so that a reload keeps its rows off the list and its
// toast up until it ends.
type Remembered = {
  token: string
  phase: 'running' | 'undoing'
  total: number
  account?: string
  leaves?: string | null
  thread_ids?: string[]
}

const KEY = 'suite.mail.runningActs'

const isRemembered = (value: unknown): value is Remembered =>
  typeof value === 'object' &&
  value !== null &&
  'token' in value &&
  typeof value.token === 'string' &&
  'phase' in value &&
  (value.phase === 'running' || value.phase === 'undoing') &&
  'total' in value &&
  typeof value.total === 'number'

const remembered = (): Remembered[] => {
  try {
    const stored: unknown = JSON.parse(sessionStorage.getItem(KEY) || '[]')
    return Array.isArray(stored) ? stored.filter(isRemembered) : []
  } catch {
    return []
  }
}

const keep = (list: Remembered[]) => {
  try {
    if (list.length) sessionStorage.setItem(KEY, JSON.stringify(list))
    else sessionStorage.removeItem(KEY)
  } catch {
    // Storage refused: a reload then forgets the action, as it did before.
  }
}

const remember = (entry: Remembered) =>
  keep([...remembered().filter((other) => other.token !== entry.token), entry])

const forget = (token: string) => keep(remembered().filter((other) => other.token !== token))

const UNDONE: Acted = { ids: [], undo: null, left_inbox: false, running: false }

// Resolves when the change is made, though a long conversation's is made by a job: it then waits
// for the job. One stopped meanwhile resolves as an action that reached nothing, with nothing to undo.
// Past 200 messages reached, every action runs as a job (suite/mail/conversation_actions.py); a
// star reaches only the row's own message, so it isn't judged long from the rows.
const REACHES_ALL = new Set<string>([
  'read',
  'unread',
  'pin',
  'unpin',
  'archive',
  'unarchive',
  'move',
  'junk',
  'not_junk',
  'trash',
  'snooze',
  'unsnooze',
  'add_to_folder',
  'remove_from_folder',
  'delete',
  'discard',
])

// What a finished job acted on, for its Undo to lock while it puts it back.
const actedOn = new WeakMap<object, ActInput>()

// `messages`, what the rows acted on hold, lets a long action show its progress from the start.
export const actOnConversations = (input: ActInput, messages = 0): Promise<Acted> => {
  const expected = REACHES_ALL.has(input.action) && input.view !== 'search' ? messages : 0
  const run = startRun('sending', expected)
  let stopped = false
  run.stop = () => void (stopped = true)
  return afterUndoing(() => client.mutation(api.mail.conversations.act, input)).then(
    async (acted) => {
      const token = acted.undo
      if (!acted.running || !token) return acted
      const back = input.leaves
        ? keepOffList(input.account, input.leaves, input.thread_ids)
        : undefined
      const entry: Remembered = {
        token,
        phase: 'running',
        total: acted.ids.length,
        account: input.account,
        leaves: input.leaves,
        thread_ids: input.thread_ids,
      }
      remember(entry)
      const { lock, release } = lockHere(input.account, input.thread_ids, {
        token,
        action: input.action,
        mailbox: input.mailbox ?? null,
        state: 'running',
        done: 0,
        total: acted.ids.length,
      })
      const stop = () => {
        run.stop = () => {}
        run.phase = 'undoing'
        lock.state = 'undoing'
        remember({ ...entry, phase: 'undoing' })
        offerRun(run)
        void client.mutation(api.mail.conversations.undo, { token }).catch(() => {})
      }
      run.phase = 'running'
      run.total = acted.ids.length
      run.stop = stop
      if (stopped) stop()
      try {
        const progress = await settled(token, run, () =>
          run.phase === 'undoing' ? 'undone' : 'done',
        )
        if (progress.state === 'undone') return UNDONE
        const done = { ...acted, left_inbox: progress.left_inbox }
        actedOn.set(done, input)
        return done
      } finally {
        forget(token)
        release()
        back?.()
      }
    },
  )
}

export const undoActed = (acted: Pick<Acted, 'undo'> & Partial<Pick<Acted, 'running' | 'ids'>>) => {
  const token = acted.undo
  if (!token) return Promise.resolve([])
  if (!acted.running) return client.mutation(api.mail.conversations.undo, { token })
  const run = startRun('undoing')
  run.total = acted.ids?.length ?? 0
  remember({ token, phase: 'undoing', total: run.total })
  const input = actedOn.get(acted)
  const locked =
    input &&
    lockHere(input.account, input.thread_ids, {
      token,
      action: input.action,
      mailbox: input.mailbox ?? null,
      state: 'undoing',
      done: 0,
      total: run.total,
    })
  return client
    .mutation(api.mail.conversations.undo, { token })
    .then(async (ids) => {
      await settled(token, run, () => 'undone')
      return ids
    })
    .finally(() => {
      forget(token)
      locked?.release()
    })
}

// Whether acting on rows holding `messages` runs as a job. A star reaches the row's own message
// alone, whatever the conversation holds.
export const isLong = (action: ConversationAction, view: string, messages: number) =>
  REACHES_ALL.has(action) && view !== 'search' && messages > BACKGROUND_OVER

let sending = 0

// An action on long conversations changes nothing on the page while it runs: the rows stay where
// they are, locked, saying how far the job is, and the lists and the open conversation read
// themselves again once it ends. So does its Undo. `told` says what the toast says once each is
// done; without it, no toast. `after` hears how each ended, with the lists' read that follows.
export type LongEnd = 'done' | 'undone' | 'failed'
export const actLong = (
  input: ActInput,
  messages: number,
  told: { done: string; undone?: string } | null,
  after: (end: LongEnd, reread: Promise<unknown>) => unknown = () => {},
): Promise<boolean> => {
  const sent = lockHere(input.account, input.thread_ids, {
    token: `${SENDING}${++sending}`,
    action: input.action,
    mailbox: input.mailbox ?? null,
    state: 'running',
    done: 0,
    total: messages,
  })
  const settle = (end: LongEnd) => void after(end, rereadLists())
  const forward = actOnConversations({ ...input, leaves: null }, messages).finally(sent.release)
  forward.then(
    (acted) => settle(acted.undo ? 'done' : 'undone'),
    () => settle('failed'),
  )
  const { undone } = told ?? {}
  const undo = undone
    ? () =>
        void forward.then((acted) => {
          if (!acted.undo) return
          const back = undoActed(acted)
          back.then(
            () => settle('undone'),
            () => settle('failed'),
          )
          raiseOptimisticToast(back, { onAnswer: undone })
        })
    : undefined
  if (told) raiseOptimisticToast(forward, { onAnswer: told.done }, undo)
  return forward.then(
    () => true,
    () => false,
  )
}

let resumed = false

// After a reload, picks up the actions this tab still had running. Once a page: the actions this
// page starts are its own.
export function resumeRunningActs() {
  if (resumed) return
  resumed = true
  for (const entry of remembered()) {
    const { token } = entry
    const run = startRun(entry.phase)
    run.total = entry.total
    const back =
      entry.account && entry.leaves
        ? keepOffList(entry.account, entry.leaves, entry.thread_ids ?? [])
        : undefined
    if (entry.phase === 'running')
      run.stop = () => {
        run.stop = () => {}
        run.phase = 'undoing'
        remember({ ...entry, phase: 'undoing' })
        void client.mutation(api.mail.conversations.undo, { token }).catch(() => {})
      }
    const outcome = settled(token, run, () =>
      run.phase === 'undoing' ? 'undone' : 'done',
    ).finally(() => {
      forget(token)
      back?.()
    })
    raiseResumedToast(run, outcome, () =>
      undoActed({ undo: token, running: true, ids: Array(entry.total).fill('') }),
    )
  }
}

type Acting = NonNullable<Thread['acting']>

const actingLabel = (action: string) => {
  switch (action) {
    case 'archive':
      return __('Archiving')
    case 'unarchive':
    case 'not_junk':
      return __('Moving to Inbox')
    case 'junk':
      return __('Moving to Spam')
    case 'trash':
      return __('Moving to Trash')
    case 'read':
      return __('Marking as read')
    case 'unread':
      return __('Marking as unread')
    case 'pin':
      return __('Pinning')
    case 'unpin':
      return __('Unpinning')
    case 'snooze':
      return __('Snoozing')
    case 'unsnooze':
      return __('Unsnoozing')
    case 'star':
      return __('Starring')
    case 'unstar':
      return __('Unstarring')
    case 'add_to_folder':
      return __('Adding to folder')
    case 'remove_from_folder':
      return __('Removing from folder')
    case 'delete':
    case 'discard':
      return __('Deleting')
    default:
      return __('Moving')
  }
}

// What a row whose conversation a job is changing says instead of its preview.
export const actingText = (acting: Acting) => {
  const what = acting.state === 'undoing' ? __('Putting back') : actingLabel(acting.action)
  return __('{0} · {1} of {2}', [what, acting.done.toLocaleString(), acting.total.toLocaleString()])
}

const ACTING_POLL_MS = 2000

// How far the job changing a row's conversation is, read again every two seconds while the row
// shows; when it ends, the lists read themselves again, which unlocks the row.
export function useActingProgress(
  acting: () => Acting | null | undefined,
  onEnd: () => unknown = () => {},
) {
  const live = ref<Acting | null>(null)
  const ended = ref<string | null>(null)
  let timer: ReturnType<typeof setTimeout> | undefined
  const end = (token: string) => {
    ended.value = token
    live.value = null
    void rereadLists()
    void onEnd()
  }
  const poll = async (token: string) => {
    try {
      const progress = await client.query(api.mail.conversations.progress, { token })
      const current = acting()
      if (current?.token !== token) return
      if (progress.state === 'running' || progress.state === 'undoing') {
        live.value = { ...current, ...progress }
        timer = setTimeout(() => void poll(token), ACTING_POLL_MS)
        return
      }
    } catch {
      // A job no longer known has ended or stalled: the next read says which.
    }
    end(token)
  }
  watch(
    () => acting()?.token,
    (token, before) => {
      clearTimeout(timer)
      live.value = null
      if (token && !token.startsWith(SENDING))
        timer = setTimeout(() => void poll(token), ACTING_POLL_MS)
      // The job let go before a poll saw it end: it has ended all the same.
      else if (!token && before && ended.value !== before) end(before)
    },
    { immediate: true },
  )
  onScopeDispose(() => clearTimeout(timer))
  return computed(() => {
    const current = acting()
    if (!current || current.token === ended.value) return null
    return live.value ?? current
  })
}
