import { inject, provide, watch, type InjectionKey } from 'vue'

import { prefetchConversation, type OpenInput } from '@/apps/mail/utils/conversationContent'
import { whenIdle } from '@/platform/idle'

/** A row whose conversation is worth reading ahead, as a list's rows carry it. */
export interface PrefetchedRow {
  thread_id: string
  account?: string
  view_mailbox?: string
  // A search row's: the message it was found by, which the conversation opens on.
  match_id?: string
}

const PREFETCH: InjectionKey<(row: PrefetchedRow) => void> = Symbol('conversationPrefetch')

// How many of a list's first rows are read ahead once the page is idle.
const FIRST_ROWS = 5

/**
 * Read ahead the conversations a reader is likely to open next (implementation.md §Decisions): the
 * list's first rows once the page is idle, the rows beside the open one, the row the keys put the
 * cursor on, and (see useRowPrefetch) the row under the pointer. Call it in the list's setup.
 */
export function useConversationPrefetch(deps: {
  rows: () => readonly PrefetchedRow[]
  openThread: () => string | undefined
  focusedThreads: () => readonly string[]
  inputFor: (row: PrefetchedRow) => OpenInput | undefined
}) {
  const prefetch = (row: PrefetchedRow | undefined) => {
    const input = row && deps.inputFor(row)
    if (input) prefetchConversation(input)
  }
  const byThread = (id: string) => deps.rows().find((row) => row.thread_id === id)

  watch(
    () =>
      deps
        .rows()
        .slice(0, FIRST_ROWS)
        .map((row) => row.thread_id)
        .join(),
    () => whenIdle(() => deps.rows().slice(0, FIRST_ROWS).forEach(prefetch)),
    { immediate: true },
  )
  watch(deps.openThread, (open) => {
    const rows = deps.rows()
    const at = rows.findIndex((row) => row.thread_id === open)
    if (at !== -1) [rows[at + 1], rows[at - 1]].forEach(prefetch)
  })
  watch(
    () => deps.focusedThreads().join(),
    () => deps.focusedThreads().forEach((id) => prefetch(byThread(id))),
  )
  provide(PREFETCH, prefetch)
}

/** The list's read-ahead for a row the pointer rests on. Call it in a row's setup. */
export const useRowPrefetch = () => inject(PREFETCH, () => {})
