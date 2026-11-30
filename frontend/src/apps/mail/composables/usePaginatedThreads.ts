import { useIntersectionObserver } from '@vueuse/core'
import { computed, nextTick, onMounted, ref, useTemplateRef, watch } from 'vue'

import type { InfiniteQueryState } from '@/api'
import type { Thread } from '@/apps/mail/types'
import { beginListRead } from '@/apps/mail/utils/draftsInList'

export const PAGE_LENGTH = 25

const MAX_FILL_WINDOWS = 20

export type ThreadListState = 'loading' | 'error' | 'empty' | 'list'

interface Options {
  query: () => InfiniteQueryState<unknown>
  rows: () => Thread[]
  openThreadID: () => string | undefined
  onEdgeThread: (id: string, action: 'open' | 'focus') => void
  threadKey?: (thread: Thread) => string
  fillProgress?: () => number
  framed?: () => boolean
  busy?: () => boolean
  asked?: () => boolean
}
export function usePaginatedThreads({
  query,
  rows,
  openThreadID,
  onEdgeThread,
  threadKey = (row) => row.thread_id,
  fillProgress,
  framed = () => false,
  busy = () => false,
  asked = () => true,
}: Options) {
  const container = useTemplateRef<HTMLElement>('mailList')
  const sentinel = useTemplateRef<HTMLElement>('loadMoreSentinel')
  const hasMore = computed(() => query().hasNext)
  const loadingMore = computed(() => query().isFetchingNext)
  const isFetching = computed(() => query().isFetching)
  const threadIDs = computed(() => rows().map(threadKey))
  const threadByOffset = (offset: number, from = openThreadID()) =>
    threadIDs.value[threadIDs.value.indexOf(from ?? '') + offset]
  let pendingEdge = false
  let nextWindow: Promise<void> | undefined
  function loadMore() {
    if (nextWindow) return nextWindow
    if (!hasMore.value || isFetching.value) return Promise.resolve()
    const pending = (async () => {
      try {
        await query().fetchNext()
      } catch {}
    })()
    nextWindow = pending
    void pending.then(() => {
      if (nextWindow === pending) nextWindow = undefined
      topUpIfShort()
    })
    return pending
  }
  async function loadMoreThenOpenEdge(offset: number, action: 'open' | 'focus') {
    if (pendingEdge || offset < 0 || !hasMore.value) return
    const anchor = action === 'open' ? openThreadID() : threadIDs.value.at(-1)
    pendingEdge = true
    try {
      await loadMore()
      const next = threadByOffset(1, anchor)
      if (next) onEdgeThread(next, action)
    } finally {
      pendingEdge = false
    }
  }
  onMounted(() =>
    watch(
      () => !!openThreadID() && threadIDs.value.at(-1) === openThreadID(),
      (atEnd) => atEnd && void loadMore(),
      { immediate: true },
    ),
  )
  function refetch() {
    const settleDrafts = beginListRead()
    return query()
      .refetch()
      .then(() => settleDrafts(rows()))
      .catch(() => {})
  }
  const refreshOwed = ref(false)
  let settleOwed: (() => void) | undefined
  let owed: Promise<void> | undefined
  function refresh(): Promise<void> {
    if (!isFetching.value) return refetch()
    refreshOwed.value = true
    owed ??= new Promise((resolve) => (settleOwed = resolve))
    return owed
  }
  watch(
    () => refreshOwed.value && !isFetching.value,
    (due) => {
      if (!due) return
      refreshOwed.value = false
      const settle = settleOwed
      owed = settleOwed = undefined
      void refetch().then(settle)
    },
  )
  let fillWindows = 0
  let lastProgress = 0
  const visible = ref(false)
  useIntersectionObserver(
    sentinel,
    ([entry]) => {
      if (entry?.isIntersecting && !visible.value) {
        fillWindows = 0
        lastProgress = 0
      }
      visible.value = !!entry?.isIntersecting
      if (visible.value) void loadMore()
    },
    {
      root: container,
    },
  )
  function topUpIfShort() {
    if (!visible.value || !hasMore.value || fillWindows >= MAX_FILL_WINDOWS) return
    void nextTick(() => {
      if (nextWindow || isFetching.value) return
      const el = container.value,
        marker = sentinel.value
      if (!el || !marker) return
      const bounds = el.getBoundingClientRect(),
        end = marker.getBoundingClientRect()
      if (end.top >= bounds.bottom || end.bottom <= bounds.top) return
      const progress = fillProgress?.() ?? rows().length
      if (progress <= lastProgress) return
      lastProgress = progress
      fillWindows += 1
      void loadMore()
    })
  }
  onMounted(() => watch(isFetching, (fetching) => !fetching && topUpIfShort()))
  const listState = computed<ThreadListState>(() => {
    const state = query()
    if (busy()) return 'loading'
    if (rows().length) return 'list'
    if (!asked()) return 'empty'
    if (state.status === 'pending' || state.isFetching) return 'loading'
    return state.status === 'error' ? 'error' : 'empty'
  })
  const listFramed = computed(
    () => listState.value === 'list' || listState.value === 'loading' || framed(),
  )
  return {
    listState,
    listFramed,
    container,
    refetch,
    refresh,
    hasMore,
    loadingMore,
    isFetching,
    canGoNext: hasMore,
    threadIDs,
    threadByOffset,
    loadMoreThenOpenEdge,
    topUpIfShort,
    scrollListToTop: () =>
      container.value?.scrollTo({
        top: 0,
      }),
  }
}
