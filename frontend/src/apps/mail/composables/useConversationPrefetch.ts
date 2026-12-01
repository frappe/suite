import { inject, provide, watch, type InjectionKey } from 'vue'

import { prefetchConversation, type OpenInput } from '@/apps/mail/utils/conversationContent'
import { whenIdle } from '@/platform/idle'

export interface PrefetchedRow {
  thread_id: string
  account?: string
  view_mailbox?: string
  match_id?: string
}

const PREFETCH: InjectionKey<(row: PrefetchedRow) => void> = Symbol('conversationPrefetch')

const FIRST_ROWS = 5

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

export const useRowPrefetch = () => inject(PREFETCH, () => {})
